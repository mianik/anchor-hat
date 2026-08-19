/**
 * Headless-browser SERP fetching — the local, zero-provider-cost path.
 *
 * ## Why this exists
 *
 * A plain HTTP GET of a Google results page returns a JavaScript shell with no organic
 * results in the payload (see `GoogleScrapeFetcher` and CLAUDE.md). That is not a rate limit
 * and no amount of proxy/User-Agent rotation fixes it — the results genuinely are not there.
 * The two ways out are paying a SERP API or running a real browser that executes the page's
 * JavaScript. This is the second one: no per-request cost, at the price of a browser
 * dependency and a lot more wall clock per request.
 *
 * ## Selection is DOM-based here, unlike the HTML scraper
 *
 * `parseGoogleResults` takes *every* href and subtracts what isn't a result. That works on
 * the no-JS layout, which is almost entirely results. It does **not** work on a rendered
 * page, where the DOM also carries the nav, "People also ask", "Related searches", footer
 * and consent chrome — feeding rendered HTML to that regex would mix all of it into the
 * result list and corrupt every position number.
 *
 * With a real DOM we can select properly instead. The stable shape of a Google organic
 * result is *an anchor inside the results container that contains an `<h3>`* — Google's
 * class names churn constantly, but that structure has held for years, and it naturally
 * excludes PAA/related/footer links because none of those are `h3`-titled anchors inside
 * `#search`.
 *
 * URL *sanitizing* still goes through the shared pure helpers (`extractTargetUrl`,
 * `normalizeHost`), so redirect unwrapping, Google-host rejection and ad filtering behave
 * identically across all three fetchers and stay unit-tested in one place.
 *
 * ## The dependency is optional on purpose
 *
 * `playwright` is imported dynamically and declared as an optionalDependency. The API side
 * (Cloudflare Pages) must never pull it, and a worker that only uses the SERP API shouldn't
 * need a ~300MB browser on disk. Missing the package is reported as a clear setup error
 * rather than a crash.
 */

import {
  extractTargetUrl, normalizeHost, type BlockReason, type SerpHit,
} from '../../packages/core/src/site-finder/parse-google.js';
import type { FetchedPage, SerpFetcher } from './fetch-serp.js';

/** Minimal structural types — we never import playwright's types, only its runtime. */
interface PwPage {
  goto(url: string, opts?: Record<string, unknown>): Promise<unknown>;
  url(): string;
  content(): Promise<string>;
  waitForTimeout(ms: number): Promise<void>;
  evaluate<T>(fn: string): Promise<T>;
  close(): Promise<void>;
}
interface PwContext {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}
interface PwBrowser {
  newContext(opts?: Record<string, unknown>): Promise<PwContext>;
  close(): Promise<void>;
  isConnected?(): boolean;
}

export interface BrowserFetcherOptions {
  headless: boolean;
  /** Playwright browser channel ("chrome", "msedge") — uses an *installed* browser. */
  channel?: string;
  /** Explicit browser binary, for machines where the channel lookup won't find one. */
  executablePath?: string;
  /** Attach to an already-running browser over CDP instead of launching one. */
  cdpUrl?: string;
  /** Persistent profile directory — a warmed profile gets challenged far less often. */
  userDataDir?: string;
  /** Google domain to query. */
  googleDomain: string;
  hl: string;
  gl: string;
  /** How long to wait for results to render before calling it a failure. */
  timeoutMs: number;
}

export function browserOptionsFromEnv(
  overrides: Partial<BrowserFetcherOptions> = {},
): BrowserFetcherOptions {
  return {
    // Headful is markedly less likely to be challenged, so it's the default when a display
    // is available. Set SITE_FINDER_BROWSER_HEADLESS=true on a headless VPS.
    headless: process.env.SITE_FINDER_BROWSER_HEADLESS === 'true',
    channel: process.env.SITE_FINDER_BROWSER_CHANNEL || undefined,
    executablePath: process.env.SITE_FINDER_BROWSER_PATH || undefined,
    cdpUrl: process.env.SITE_FINDER_BROWSER_CDP_URL || undefined,
    userDataDir: process.env.SITE_FINDER_BROWSER_PROFILE_DIR || undefined,
    googleDomain: process.env.SITE_FINDER_GOOGLE_DOMAIN ?? 'www.google.com',
    hl: process.env.SITE_FINDER_HL ?? 'en',
    gl: process.env.SITE_FINDER_GL ?? 'us',
    timeoutMs: Number(process.env.SITE_FINDER_BROWSER_TIMEOUT_MS ?? 45_000),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------------------
// Browser lifecycle — one per process, not one per request
// ---------------------------------------------------------------------------------------

/**
 * Launching Chromium costs several seconds and a few hundred MB. A run is many requests, so
 * the browser is a process-level singleton reused across keywords *and* across jobs, and the
 * worker closes it on shutdown (workers/run.ts).
 */
let browserPromise: Promise<PwBrowser> | null = null;
let sharedContext: PwContext | null = null;

async function loadPlaywright(): Promise<any> {
  try {
    return await import('playwright');
  } catch (err) {
    throw new Error(
      'SITE_FINDER_FETCHER=browser needs the optional `playwright` package. '
      + 'Install it with `npm install playwright && npx playwright install chromium`, '
      + 'or point SITE_FINDER_BROWSER_CHANNEL=chrome at an installed Chrome. '
      + `(import failed: ${err instanceof Error ? err.message : String(err)})`,
    );
  }
}

const LAUNCH_ARGS = [
  // Chromium advertises itself as automated unless this is stripped; it is the single
  // most-checked automation tell.
  '--disable-blink-features=AutomationControlled',
  '--no-default-browser-check',
  '--no-first-run',
];

const CONTEXT_OPTIONS = {
  timezoneId: 'America/New_York',
  viewport: { width: 1366, height: 900 },
  userAgent:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) '
    + 'Chrome/131.0.0.0 Safari/537.36',
};

async function getContext(opts: BrowserFetcherOptions): Promise<PwContext> {
  if (sharedContext) return sharedContext;

  const pw = await loadPlaywright();

  // A persistent profile is the single biggest lever on whether Google serves results or a
  // CAPTCHA. A fresh context has no cookies, no history and no consent decision, which is
  // exactly what a bot looks like; a profile that has been used before carries all three.
  // launchPersistentContext returns a context directly — there is no separate browser object.
  if (opts.userDataDir && !opts.cdpUrl) {
    sharedContext = await pw.chromium.launchPersistentContext(opts.userDataDir, {
      headless: opts.headless,
      channel: opts.channel,
      executablePath: opts.executablePath,
      args: LAUNCH_ARGS,
      locale: `${opts.hl}-US`,
      ...CONTEXT_OPTIONS,
    }) as PwContext;
    return sharedContext;
  }

  if (!browserPromise) {
    browserPromise = (async () => {
      if (opts.cdpUrl) {
        // Attaching to a browser the user already has open is the most block-resistant
        // option available: real profile, real history, already past any consent wall.
        return pw.chromium.connectOverCDP(opts.cdpUrl) as Promise<PwBrowser>;
      }

      return pw.chromium.launch({
        headless: opts.headless,
        channel: opts.channel,
        executablePath: opts.executablePath,
        args: LAUNCH_ARGS,
      }) as Promise<PwBrowser>;
    })();
  }

  const browser = await browserPromise;

  // Attaching over CDP: reuse the browser's existing context so we inherit its real profile,
  // rather than opening an incognito-equivalent one that throws that advantage away.
  const existing = (browser as unknown as { contexts?: () => PwContext[] }).contexts?.();
  if (opts.cdpUrl && existing && existing.length > 0) {
    sharedContext = existing[0]!;
    return sharedContext;
  }

  sharedContext = await browser.newContext({ locale: `${opts.hl}-US`, ...CONTEXT_OPTIONS });
  return sharedContext;
}

/** Release the browser. Called on worker shutdown; safe to call when nothing is open. */
export async function closeBrowserFetcher(): Promise<void> {
  const ctx = sharedContext;
  const browser = browserPromise;
  sharedContext = null;
  browserPromise = null;

  try { await ctx?.close(); } catch { /* already gone */ }
  try { await (await browser)?.close(); } catch { /* already gone */ }
}

// ---------------------------------------------------------------------------------------
// In-page extraction
// ---------------------------------------------------------------------------------------

/**
 * Runs inside the page. Returns the hrefs of organic result anchors, in document order.
 *
 * Scoped to the results container and to anchors carrying an `<h3>`, which is what separates
 * an organic result from "People also ask", "Related searches", sitelinks and the footer.
 * Kept as a string because it is evaluated in the browser, not in Node.
 */
const EXTRACT_RESULT_HREFS = `(() => {
  const roots = ['#rso', '#search', '#main'];
  let container = null;
  for (const sel of roots) {
    const el = document.querySelector(sel);
    if (el) { container = el; break; }
  }
  if (!container) return { hrefs: [], containerFound: false };

  const hrefs = [];
  for (const h3 of container.querySelectorAll('h3')) {
    const anchor = h3.closest('a[href]');
    if (!anchor) continue;
    const href = anchor.getAttribute('href');
    if (href) hrefs.push(href);
  }
  return { hrefs, containerFound: true };
})()`;

/** Consent dialogs sit in front of results in several regions; accept and move on. */
const DISMISS_CONSENT = `(() => {
  const labels = ['accept all', 'i agree', 'agree to all', 'alle akzeptieren', 'tout accepter'];
  const buttons = [...document.querySelectorAll('button, div[role="button"], input[type="submit"]')];
  for (const b of buttons) {
    const text = (b.innerText || b.value || '').trim().toLowerCase();
    if (labels.some((l) => text === l || text.startsWith(l))) { b.click(); return true; }
  }
  return false;
})()`;

// ---------------------------------------------------------------------------------------
// Fetcher
// ---------------------------------------------------------------------------------------

export class BrowserSerpFetcher implements SerpFetcher {
  readonly label = 'headless-browser';

  constructor(
    private opts: BrowserFetcherOptions,
    /** Injected so the shared throttle applies here too — see fetch-serp.ts. */
    private waitForSlot: () => Promise<void>,
  ) {}

  async fetchPage(keyword: string, startOffset: number): Promise<FetchedPage> {
    await this.waitForSlot();

    const params = new URLSearchParams({
      q: keyword,
      start: String(startOffset),
      num: '10',
      hl: this.opts.hl,
      gl: this.opts.gl,
      pws: '0',
      filter: '0',
    });
    const url = `https://${this.opts.googleDomain}/search?${params.toString()}`;

    const context = await getContext(this.opts);
    const page = await context.newPage();

    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: this.opts.timeoutMs });

      const landed = page.url();
      if (landed.includes('/sorry/')) return { hits: [], blocked: 'captcha', requests: 1 };

      if (landed.includes('consent.google.')) {
        const dismissed = await page.evaluate<boolean>(DISMISS_CONSENT);
        if (!dismissed) return { hits: [], blocked: 'consent', requests: 1 };
        await page.waitForTimeout(1_500);
      }

      // Results are rendered client-side; give the DOM a beat to settle. Polling for the
      // container beats a fixed sleep — a fast page proceeds immediately, a slow one gets
      // the full budget.
      const extracted = await this.waitForResults(page);

      if (!extracted.containerFound) {
        // No results container at all: either a block page or a layout we don't recognize.
        // Fall back to the shared HTML block detector for a specific reason.
        const html = await page.content();
        return { hits: [], blocked: this.classifyEmpty(html), requests: 1 };
      }

      const hits = toHits(extracted.hrefs, startOffset);
      if (hits.length === 0) {
        return { hits: [], blocked: 'empty_layout', requests: 1 };
      }

      return { hits, blocked: null, requests: 1 };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`browser fetch failed (${keyword} @${startOffset}): ${message}`);
    } finally {
      await page.close().catch(() => { /* page already gone */ });
    }
  }

  /** Poll for the results container until it appears or the budget runs out. */
  private async waitForResults(
    page: PwPage,
  ): Promise<{ hrefs: string[]; containerFound: boolean }> {
    const deadline = Date.now() + this.opts.timeoutMs;
    let last: { hrefs: string[]; containerFound: boolean } = { hrefs: [], containerFound: false };

    while (Date.now() < deadline) {
      last = await page.evaluate<{ hrefs: string[]; containerFound: boolean }>(
        EXTRACT_RESULT_HREFS,
      );
      if (last.hrefs.length > 0) return last;
      await page.waitForTimeout(500);
    }
    return last;
  }

  private classifyEmpty(html: string): BlockReason {
    const head = html.slice(0, 60_000).toLowerCase();
    if (head.includes('unusual traffic') || head.includes('recaptcha')) return 'captcha';
    if (head.includes('before you continue')) return 'consent';
    return 'empty_layout';
  }
}

/**
 * Href list → positioned hits, reusing the shared pure sanitizers so this fetcher agrees with
 * the other two about what counts as a result URL.
 *
 * Exported for testing: it is the one piece of this module that has no browser in it.
 */
export function toHits(hrefs: string[], startOffset: number): SerpHit[] {
  const seen = new Set<string>();
  const hits: SerpHit[] = [];

  for (const href of hrefs) {
    const url = extractTargetUrl(href);
    if (!url) continue;
    if (seen.has(url)) continue;
    seen.add(url);

    let domain: string;
    try {
      domain = normalizeHost(new URL(url).hostname);
    } catch {
      continue;
    }

    hits.push({ domain, url, position: startOffset + hits.length + 1 });
  }

  return hits;
}
