import { createHash } from 'node:crypto';
import {
  classifyBlog, extractPageSignals, type PageSignals,
} from '../packages/core/src/site-finder/blog-detect.js';
import { dedupeByDomain } from '../packages/core/src/site-finder/dedupe.js';
import {
  ENGINE_FOR_KIND, resolveFetcherKind,
} from '../packages/core/src/site-finder/fetcher-config.js';
import { pageOffsetsFor, type SerpHit } from '../packages/core/src/site-finder/parse-google.js';
import type { HandlerContext } from './handlers.js';
import { BingSerpFetcher, bingOptionsFromEnv } from './site-finder/fetch-serp-bing.js';
import { BrowserSerpFetcher, browserOptionsFromEnv } from './site-finder/fetch-serp-browser.js';
import {
  DataForSeoSerpFetcher, GoogleScrapeFetcher, fetchPageHtml, waitForSlot, type SerpFetcher,
} from './site-finder/fetch-serp.js';

/**
 * `site_finder.run` — walks the run's SERP band (positions 3–30 by default) for one keyword
 * per job, stores one row per *domain*, confirms which are real blogs, then enqueues itself
 * for the next keyword until the list is exhausted.
 *
 * One keyword per job (not one job for the whole list) because a 9-page-per-keyword scrape
 * with a multi-second throttle between requests is minutes of wall clock per keyword. Job
 * granularity is what makes progress visible, the run resumable, and a shutdown mid-run
 * cheap — the handler contract's "chunk long work" rule (workers/handlers.ts).
 *
 * ## Deviation from the throws-on-failure contract, on purpose
 *
 * A Google block is recorded as `status='blocked'` and the job **completes** rather than
 * throwing. Throwing would hand it to the queue's exponential backoff for up to 5 attempts,
 * i.e. re-hitting a service that just rate-limited us — which deepens the block instead of
 * recovering from it. The run keeps a resume cursor, and a human (or a later scheduled
 * retry) restarts it via the resume endpoint. Genuine bugs still throw.
 */

/** How many domains a single keyword's job will fetch for blog verification. */
const MAX_BLOG_CHECKS_PER_JOB = 60;
/** Parallel blog-verification fetches. These hit many different hosts, so this is polite. */
const BLOG_CHECK_CONCURRENCY = 4;

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

interface RunRow {
  id: number;
  workspace_id: number;
  project_id: number | null;
  keywords: string[];
  keyword_count: number;
  position_from: number;
  position_to: number;
  verify_blogs: boolean;
  blogs_only: boolean;
  location_code: number;
  language_code: string;
  status: string;
  requests_made: number;
  started_at: Date | null;
}

export async function siteFinderRun(ctx: HandlerContext): Promise<void> {
  try {
    await runOneKeyword(ctx);
  } catch (err) {
    // Still throws — the queue owns retry/backoff. But a job that has exhausted its attempts
    // becomes `dead` in the jobs table while the run row is left saying 'running', so the
    // progress bar sits at whatever percent it reached, forever, with no error and no Resume
    // button (which only appears for blocked/failed). Observed live: a DataForSEO 402 killed
    // job 35 after 5 attempts and run 6 still reported "running 0/2".
    await markRunFailedIfExhausted(ctx, err);
    throw err;
  }
}

/**
 * On the final attempt only, record the failure on the run so the UI stops claiming progress.
 * Deliberately swallows its own errors: this runs on the way out of a failure path, and
 * masking the original exception with a bookkeeping error would lose the real cause.
 */
async function markRunFailedIfExhausted(ctx: HandlerContext, err: unknown): Promise<void> {
  // `attempts` is read before the leaser increments it, so this attempt is `attempts + 1`.
  if (ctx.job.attempts + 1 < ctx.job.maxAttempts) return;

  const runId = Number(ctx.job.payload.runId);
  if (!Number.isInteger(runId)) return;

  const detail = err instanceof Error ? err.message : String(err);
  const message = `Stopped after ${ctx.job.maxAttempts} attempts: ${detail}`.slice(0, 500);

  try {
    await ctx.pool.query(
      `UPDATE site_finder_runs
          SET status = 'failed', finished_at = now(), last_error = $2
        WHERE id = $1 AND status IN ('queued', 'running')`,
      [runId, message],
    );
  } catch (bookkeeping) {
    console.error(JSON.stringify({
      evt: 'site_finder_fail_mark_error', runId, err: String(bookkeeping),
    }));
  }
}

async function runOneKeyword(ctx: HandlerContext): Promise<void> {
  const runId = Number(ctx.job.payload.runId);
  const keywordIndex = Number(ctx.job.payload.keywordIndex ?? 0);
  if (!Number.isInteger(runId)) {
    throw new Error(`site_finder.run job ${ctx.job.id} is missing a numeric runId`);
  }

  const run = await loadRun(ctx, runId);

  // A user who cancelled mid-run shouldn't have queued continuations resurrect it.
  if (run.status === 'cancelled') {
    console.log(JSON.stringify({ evt: 'site_finder_cancelled', runId }));
    return;
  }

  const keywords = Array.isArray(run.keywords) ? run.keywords : [];
  if (keywordIndex >= keywords.length) {
    await finishRun(ctx, runId);
    return;
  }

  const keyword = keywords[keywordIndex]!;

  await ctx.pool.query(
    `UPDATE site_finder_runs
        SET status = 'running',
            started_at = COALESCE(started_at, now()),
            last_error = NULL
      WHERE id = $1`,
    [runId],
  );

  const fetcher = buildFetcher(ctx, run);

  // Clamp the requested band to what this source can actually reach. Asking Bing for
  // positions 11-30 returns page 1 again; storing that would mean the same ten domains
  // recorded three times under invented deep positions.
  const reachableTo = fetcher.maxPosition != null
    ? Math.min(run.position_to, fetcher.maxPosition)
    : run.position_to;
  const engineCapped = reachableTo < run.position_to ? fetcher.maxPosition ?? null : null;

  const offsets = reachableTo >= run.position_from
    ? pageOffsetsFor(run.position_from, reachableTo)
    : [];

  // Stamp the engine on the run before collecting anything, so the results can never be
  // displayed under the wrong engine's label even if the job dies mid-keyword.
  await ctx.pool.query(
    `UPDATE site_finder_runs
        SET search_engine = $2, fetcher_label = $3, engine_max_position = $4
      WHERE id = $1`,
    [
      runId,
      ENGINE_FOR_KIND[resolveFetcherKind(process.env).kind],
      fetcher.label,
      engineCapped,
    ],
  );

  const collected: SerpHit[] = [];
  let requests = 0;
  let blockedReason: string | null = null;

  for (const offset of offsets) {
    const page = await fetcher.fetchPage(keyword, offset);
    requests += page.requests;

    if (page.blocked) {
      // Crucial distinction: a page with no parseable results *after* we've already collected
      // some for this keyword usually means Google simply has no more results (a keyword with
      // 60 hits has nothing at start=70) — that's exhaustion, not a block. A CAPTCHA/consent/
      // HTTP failure is a real block at any point, and so is an empty first page.
      const exhausted = page.blocked === 'empty_layout' && collected.length > 0;
      if (exhausted) break;

      blockedReason = page.blocked;
      break;
    }

    for (const hit of page.hits) {
      if (hit.position >= run.position_from && hit.position <= reachableTo) {
        collected.push(hit);
      }
    }
  }

  const inserted = await storeHits(ctx, run, keyword, collected);

  // blogs_only implies verification — a run cannot report "these are blogs" without checking.
  if ((run.verify_blogs || run.blogs_only) && inserted.length > 0) {
    await verifyBlogs(ctx, run, inserted);
  }

  if (blockedReason) {
    // Leave the cursor on this keyword so a resume retries it rather than skipping it.
    await ctx.pool.query(
      `UPDATE site_finder_runs
          SET status = 'blocked',
              next_keyword_index = $2,
              requests_made = requests_made + $3,
              last_error = $4
        WHERE id = $1`,
      [runId, keywordIndex, requests, blockMessage(blockedReason, keyword)],
    );
    console.log(JSON.stringify({ evt: 'site_finder_blocked', runId, keyword, reason: blockedReason }));
    return;
  }

  // Absolute (not incremental) progress values, so a re-run of this job lands the same
  // numbers instead of double-counting.
  await ctx.pool.query(
    `UPDATE site_finder_runs
        SET keywords_done = $2,
            next_keyword_index = $2,
            requests_made = requests_made + $3
      WHERE id = $1`,
    [runId, keywordIndex + 1, requests],
  );

  console.log(JSON.stringify({
    evt: 'site_finder_keyword_done',
    runId, keyword, found: collected.length, stored: inserted.length,
    progress: `${keywordIndex + 1}/${keywords.length}`,
  }));

  if (keywordIndex + 1 >= keywords.length) {
    await finishRun(ctx, runId);
    return;
  }

  await ctx.queue.enqueue(
    'site_finder.run',
    { runId, keywordIndex: keywordIndex + 1 },
    {
      workspaceId: run.workspace_id,
      // Scraping costs no provider credit; the paid fetcher records its own spend via the
      // SERP client, so nothing is estimated here.
      estCostUsd: 0,
      dedupeKey: `site_finder.run:${runId}:${keywordIndex + 1}`,
    },
  );
}

async function loadRun(ctx: HandlerContext, runId: number): Promise<RunRow> {
  const { rows: [run] } = await ctx.pool.query(
    `SELECT id, workspace_id, project_id, keywords, keyword_count, position_from, position_to,
            verify_blogs, blogs_only, location_code, language_code,
            status, requests_made, started_at
       FROM site_finder_runs WHERE id = $1`,
    [runId],
  );
  if (!run) throw new Error(`site finder run ${runId} not found`);
  return { ...run, id: Number(run.id), workspace_id: Number(run.workspace_id) };
}

async function finishRun(ctx: HandlerContext, runId: number): Promise<void> {
  await ctx.pool.query(
    `UPDATE site_finder_runs
        SET status = 'done', finished_at = now(), last_error = NULL
      WHERE id = $1 AND status <> 'cancelled'`,
    [runId],
  );
  console.log(JSON.stringify({ evt: 'site_finder_done', runId }));
}

/**
 * Scrape by default — the whole point of this feature is avoiding provider cost. The paid
 * fetcher is opt-in via SITE_FINDER_USE_SERP_API, for finishing a run that scraping can't.
 */
function buildFetcher(ctx: HandlerContext, run: RunRow): SerpFetcher {
  // The run pins its own market so results stay reproducible if the default ever changes.
  const locale = {
    locationCode: run.location_code,
    languageCode: run.language_code,
    depth: run.position_to,
  };

  // Neither the scraper nor the browser understands location codes — `gl`/`hl` are the
  // equivalent knobs. 2840 is the only location code Site Finder issues today, so mapping it
  // to `gl=us` keeps all three fetchers querying the same market rather than diverging.
  const gl = run.location_code === 2840 ? 'us' : undefined;

  const { kind, warning } = resolveFetcherKind(process.env);
  if (warning) {
    console.error(JSON.stringify({ evt: 'site_finder_fetcher_config', runId: run.id, warning }));
  }

  if (kind === 'serpapi') {
    const paid = DataForSeoSerpFetcher.fromEnv(ctx.pool, {
      workspaceId: run.workspace_id,
      projectId: run.project_id,
      jobId: ctx.job.id,
    }, locale);
    if (paid) return paid;
    console.log(JSON.stringify({ evt: 'site_finder_serp_api_unavailable', runId: run.id }));
  }

  if (kind === 'bing') {
    return new BingSerpFetcher(
      bingOptionsFromEnv({ market: `${run.language_code}-US` }),
      waitForSlot,
    );
  }

  if (kind === 'browser') {
    return new BrowserSerpFetcher(
      browserOptionsFromEnv({ hl: run.language_code, gl: gl ?? 'us' }),
      waitForSlot,
    );
  }

  return new GoogleScrapeFetcher({ gl, hl: run.language_code });
}

function blockMessage(reason: string, keyword: string): string {
  const detail: Record<string, string> = {
    captcha: 'Google served a CAPTCHA / unusual-traffic page. The run stopped to avoid making the block worse.',
    consent: 'Google served a consent wall instead of results.',
    js_required: 'Google served a JavaScript-only shell with no results in the HTML.',
    http_error: 'Google returned a rate-limit or server error (429/503).',
    empty_layout: 'Google returned a page with no parseable results — either a soft block or a layout change.',
  };
  return `Stopped on "${keyword}": ${detail[reason] ?? reason} Resume to continue from this keyword.`.slice(0, 500);
}

interface StoredHit {
  id: number;
  domain: string;
  url: string;
}

/**
 * Insert this keyword's hits, **one row per domain**.
 *
 * Two layers of dedup, and they do different jobs:
 *   - `dedupeByDomain` collapses this keyword's hits before the insert, choosing the most
 *     blog-shaped URL when a domain occupies several positions (very common — a domain can
 *     hold 10 consecutive slots on a long-tail query).
 *   - `ON CONFLICT (run_id, domain) DO NOTHING` handles the cross-keyword case, where a
 *     domain already entered the run under an earlier keyword. That one is first-writer-wins
 *     by design: the domain is already on the list, and re-pointing it at a different URL
 *     would discard a blog verdict we have already paid a fetch for.
 *
 * RETURNING tells us which rows are genuinely new, and only those need a blog check.
 */
async function storeHits(
  ctx: HandlerContext, run: RunRow, keyword: string, hits: SerpHit[],
): Promise<StoredHit[]> {
  const stored: StoredHit[] = [];
  const unique = dedupeByDomain(hits);

  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const values: unknown[] = [];
    const placeholders = chunk.map((hit, j) => {
      const base = j * 7;
      values.push(
        run.workspace_id, run.id, keyword, hit.domain,
        hit.url, md5(hit.url), hit.position,
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7})`;
    });

    const { rows } = await ctx.pool.query(
      `INSERT INTO site_finder_results
         (workspace_id, run_id, keyword, domain, content_url, url_hash, position)
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (run_id, domain) DO NOTHING
       RETURNING id, domain, content_url`,
      values,
    );
    for (const row of rows) {
      stored.push({ id: Number(row.id), domain: row.domain, url: row.content_url });
    }
  }

  return stored;
}

/**
 * Confirm which stored results are real blogs.
 *
 * Fetches **one page per domain**, not per URL: the decisive evidence (RSS feed, publishing
 * CMS, article schema) is site-level, and hitting the same host once per result would be
 * both wasteful and rude. Page signals from that one fetch are reused for the domain's other
 * URLs, while each URL still gets its own URL-shape signals — so a shop's `/blog/` post and
 * its `/product/` page can still land on different verdicts.
 */
async function verifyBlogs(ctx: HandlerContext, run: RunRow, stored: StoredHit[]): Promise<void> {
  const byDomain = new Map<string, StoredHit[]>();
  for (const hit of stored) {
    const list = byDomain.get(hit.domain) ?? [];
    list.push(hit);
    byDomain.set(hit.domain, list);
  }

  const domains = [...byDomain.keys()].slice(0, MAX_BLOG_CHECKS_PER_JOB);
  const pageSignalsByDomain = new Map<string, PageSignals | null>();

  for (let i = 0; i < domains.length; i += BLOG_CHECK_CONCURRENCY) {
    const batch = domains.slice(i, i + BLOG_CHECK_CONCURRENCY);
    await Promise.all(batch.map(async (domain) => {
      const probe = byDomain.get(domain)![0]!;
      const html = await fetchPageHtml(probe.url);
      pageSignalsByDomain.set(domain, html ? extractPageSignals(html) : null);
    }));
  }

  for (const [domain, hits] of byDomain) {
    const page = pageSignalsByDomain.get(domain) ?? null;
    // A domain we tried to probe but couldn't reach (403/Cloudflare/timeout — common for
    // exactly the established blogs worth pitching) is *unknown*, not negative. Asserting
    // is_blog=false there is a lie the UI can't walk back, so a failed probe leaves the
    // verdict NULL unless URL shape alone already clears the bar. Observed live:
    // shoutmeloud.com (a real blog) 403s our fetch and was being reported as "not a blog".
    const probeFailed = domains.includes(domain) && page === null;

    for (const hit of hits) {
      const verdict = classifyBlog(hit.url, page);
      const conclusive = !probeFailed || verdict.isBlog;

      await ctx.pool.query(
        `UPDATE site_finder_results
            SET is_blog = $2, blog_score = $3, blog_signals = $4::jsonb, checked_at = now()
          WHERE id = $1`,
        [
          hit.id,
          conclusive ? verdict.isBlog : null,
          Math.round(verdict.score),
          JSON.stringify({
            urlOnly: verdict.urlOnly,
            pageFetchFailed: probeFailed,
            signals: verdict.signals.map((s) => ({ code: s.code, weight: s.weight, reason: s.reason })),
          }),
        ],
      );
    }
  }
}
