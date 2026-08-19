/**
 * SERP fetching for Site Finder.
 *
 * ## The honest situation
 *
 * Scraping Google is *free of provider fees* and *not free of cost*. Google rate-limits
 * aggressively per source IP, and a datacenter/VPS IP is treated far more harshly than a
 * residential one. Nine requests per keyword (positions 11–100 is nine pages) means a
 * 50-keyword run is ~450 Google requests, which a single IP will not survive at speed. So:
 *
 *   - requests are **serialized and throttled** through one module-level gate, with jitter.
 *     No amount of handler-level parallelism can bypass it.
 *   - a block is **reported, never swallowed**. `parseGoogleResults` distinguishes CAPTCHA /
 *     consent / JS-shell / reshaped-layout from a genuinely empty page, and the run stops
 *     with status='blocked' at a resume cursor rather than writing empty results and
 *     claiming success.
 *
 * This module deliberately contains no proxy rotation and no CAPTCHA solving. If a run needs
 * volume that throttling can't deliver, the answer is `SerpFetcher`'s other implementation —
 * `DataForSeoSerpFetcher` below wraps the existing paid SERP client (depth 100 = one request
 * ≈ $0.002/keyword, i.e. ~$0.10 for the 50-keyword run above) and returns the identical
 * shape. Swapping is a one-line change in workers/site-finder.ts; see ARCHITECTURE §9 on
 * keeping host-specific dependencies behind interfaces.
 */

import type { Pool } from 'pg';
import { DataForSeoSerpClient } from '../../packages/core/src/providers/serp.js';
import type { SerpHit } from '../../packages/core/src/site-finder/parse-google.js';
import { parseGoogleResults, type BlockReason } from '../../packages/core/src/site-finder/parse-google.js';

export interface FetchedPage {
  hits: SerpHit[];
  blocked: BlockReason | null;
  /** Google requests this call actually issued — recorded on the run for visibility. */
  requests: number;
}

export interface SerpFetcher {
  /** One SERP page for `keyword` at absolute offset `startOffset` (0, 10, 20 …). */
  fetchPage(keyword: string, startOffset: number): Promise<FetchedPage>;
  /** Human-readable name, logged with the run. */
  readonly label: string;
  /**
   * Deepest absolute position this source can actually reach, when it is less than the
   * requested band. Bing serves only the top 10 and ignores `first=`, so without this the
   * worker would ask for positions 11–20, get page 1 back again, and store the same ten
   * domains three times under fabricated deep positions. Undefined means "no known limit".
   */
  readonly maxPosition?: number;
}

// ---------------------------------------------------------------------------------------
// Throttle
// ---------------------------------------------------------------------------------------

const MIN_DELAY_MS = Number(process.env.SITE_FINDER_MIN_DELAY_MS ?? 8_000);
const MAX_DELAY_MS = Number(process.env.SITE_FINDER_MAX_DELAY_MS ?? 20_000);
const TIMEOUT_MS = Number(process.env.SITE_FINDER_TIMEOUT_MS ?? 20_000);
/**
 * The paid fetcher needs a much longer budget than the scraper: a depth-100 SERP *Live*
 * request routinely takes 20–40s server-side (DataForSEO is running the search for you),
 * and reusing the 20s scraper timeout aborted real requests mid-flight — observed as
 * "This operation was aborted" job failures that only succeeded on retry.
 */
const SERP_API_TIMEOUT_MS = Number(process.env.SITE_FINDER_SERP_API_TIMEOUT_MS ?? 90_000);

/**
 * Module-level, so every fetch in this process queues behind the same gate even if two jobs
 * run concurrently. A per-instance timestamp would let a second job double the request rate.
 */
let nextAllowedAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Exported so the browser fetcher queues behind the same gate. Every fetcher that talks to
 * Google shares one throttle; a second one would double the request rate against the same IP.
 */
export async function waitForSlot(): Promise<void> {
  const now = Date.now();
  if (now < nextAllowedAt) await sleep(nextAllowedAt - now);
  // Jitter matters: a fixed cadence is itself a bot fingerprint.
  const delay = MIN_DELAY_MS + Math.random() * Math.max(0, MAX_DELAY_MS - MIN_DELAY_MS);
  nextAllowedAt = Date.now() + delay;
}

/**
 * Real, current desktop UA strings. Rotated per request only so a run doesn't look like one
 * pinned client — this is basic hygiene, not an attempt to defeat bot detection (which
 * throttling, not spoofing, is the actual answer to).
 */
const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
];

function pickUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]!;
}

// ---------------------------------------------------------------------------------------
// Google scrape fetcher (the default — no provider cost)
// ---------------------------------------------------------------------------------------

export class GoogleScrapeFetcher implements SerpFetcher {
  readonly label = 'google-scrape';

  constructor(
    private opts: { domain?: string; hl?: string; gl?: string } = {},
  ) {}

  async fetchPage(keyword: string, startOffset: number): Promise<FetchedPage> {
    await waitForSlot();

    const domain = this.opts.domain ?? process.env.SITE_FINDER_GOOGLE_DOMAIN ?? 'www.google.com';
    const params = new URLSearchParams({
      q: keyword,
      start: String(startOffset),
      num: '10',
      hl: this.opts.hl ?? process.env.SITE_FINDER_HL ?? 'en',
      gl: this.opts.gl ?? process.env.SITE_FINDER_GL ?? 'us',
      // Ask for the plain result list: no personalization, no interstitials we can't parse.
      pws: '0',
      filter: '0',
    });
    const url = `https://${domain}/search?${params.toString()}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': pickUserAgent(),
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Accept-Encoding': 'gzip, deflate, br',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
        },
        redirect: 'follow',
        signal: controller.signal,
      });

      // A redirect to /sorry/ or consent.google.com is the usual block shape; the body text
      // check in detectBlock() catches it, but the final URL is a cheaper tell.
      const finalUrl = res.url ?? '';
      if (finalUrl.includes('/sorry/') || finalUrl.includes('consent.google.')) {
        return {
          hits: [],
          blocked: finalUrl.includes('consent.google.') ? 'consent' : 'captcha',
          requests: 1,
        };
      }

      const html = await res.text();
      const parsed = parseGoogleResults(html, res.status, startOffset);
      return { hits: parsed.hits, blocked: parsed.blocked, requests: 1 };
    } catch (err) {
      // A timeout/abort is not a block — surface it as an http_error so the run records a
      // resumable stop rather than a false "no results".
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`google fetch failed (${keyword} @${startOffset}): ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

// ---------------------------------------------------------------------------------------
// Paid fallback — same interface, no scraping, no blocking
// ---------------------------------------------------------------------------------------

/**
 * Wraps the existing cost-tracked SERP client (packages/core/src/providers/serp.ts) so a run
 * that keeps getting blocked can be finished for a fraction of a cent per keyword. One
 * depth-100 request covers the whole 11–100 band, so `startOffset` only slices the response
 * — this issues at most one billed request per keyword regardless of how many pages the
 * caller asks for.
 */
export interface SerpLocale {
  /** DataForSEO location code. 2840 = United States. */
  locationCode: number;
  /** ISO language code sent alongside it. */
  languageCode: string;
  /** Deepest position the run needs; caps the request depth. */
  depth: number;
}

/** US English — Site Finder's fixed default market. */
export const US_LOCALE: SerpLocale = { locationCode: 2840, languageCode: 'en', depth: 30 };

export class DataForSeoSerpFetcher implements SerpFetcher {
  readonly label = 'dataforseo-serp';
  private cache = new Map<string, SerpHit[]>();

  constructor(
    private client: DataForSeoSerpClient,
    private ctx: { workspaceId: number; projectId?: number | null; jobId?: number | null },
    private locale: SerpLocale = US_LOCALE,
  ) {}

  static fromEnv(
    pool: Pool,
    ctx: { workspaceId: number; projectId?: number | null; jobId?: number | null },
    locale: SerpLocale = US_LOCALE,
  ): DataForSeoSerpFetcher | null {
    const login = process.env.DATAFORSEO_LOGIN;
    const password = process.env.DATAFORSEO_PASSWORD;
    if (!login || !password) return null;
    return new DataForSeoSerpFetcher(
      new DataForSeoSerpClient({ login, password, timeoutMs: SERP_API_TIMEOUT_MS }, pool),
      ctx,
      locale,
    );
  }

  async fetchPage(keyword: string, startOffset: number): Promise<FetchedPage> {
    let all = this.cache.get(keyword);
    let requests = 0;

    if (!all) {
      // Depth is the run's deepest position, not a flat 100. Anything ≤ 100 is the same
      // single billing unit, but asking for 30 instead of 100 is markedly faster —
      // DataForSEO runs the search live, and the deep pages are wall clock we then discard.
      const items = await this.client.organic(keyword, this.ctx, {
        depth: this.locale.depth,
        locationCode: this.locale.locationCode,
        languageCode: this.locale.languageCode,
      });
      all = items.map((i) => ({ domain: i.domain, url: i.url, position: i.position }));
      this.cache.set(keyword, all);
      requests = 1;
    }

    const hits = all.filter((h) => h.position > startOffset && h.position <= startOffset + 10);
    return { hits, blocked: null, requests };
  }
}

// ---------------------------------------------------------------------------------------
// Blog verification fetch (target sites, not Google)
// ---------------------------------------------------------------------------------------

/** Enough to cover <head> plus the top of <body>, where blog evidence lives. */
const BLOG_HTML_SLICE = 250_000;
const BLOG_FETCH_TIMEOUT_MS = Number(process.env.SITE_FINDER_PAGE_TIMEOUT_MS ?? 12_000);

/**
 * GET a candidate content URL to confirm it's a real blog. This hits the prospect's own
 * server — no Google throttle applies and there's no provider cost — but it still gets a
 * short timeout and a byte cap, and returns null rather than throwing so one dead host
 * can't fail an entire keyword's job.
 */
export async function fetchPageHtml(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BLOG_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': pickUserAgent(),
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!res.ok) return null;

    const type = res.headers.get('content-type') ?? '';
    if (type && !type.includes('html') && !type.includes('xml')) return null;

    const html = await res.text();
    return html.slice(0, BLOG_HTML_SLICE);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export { MIN_DELAY_MS, MAX_DELAY_MS };
