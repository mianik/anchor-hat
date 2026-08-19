/**
 * Which SERP fetcher a run should use, resolved from environment.
 *
 * Pure and I/O-free so the precedence rules are testable without a browser, a network or a
 * provider account — the same reason `scoring/` is pure. The worker does the actual
 * construction (`workers/site-finder.ts`); this only decides *which*.
 *
 * Three implementations exist, and the choice is a real trade-off rather than a default with
 * two fallbacks:
 *
 *   - `scrape`  — plain HTTP GET of Google. Free and fast, and as of 2026-08 returns
 *                 **nothing**: Google serves a JavaScript shell with no organic results in
 *                 the payload. Retained because it is the cheapest thing that could work if
 *                 that ever changes.
 *   - `bing`    — plain HTTP GET of Bing, which *does* server-render its results. Free, fast,
 *                 no browser, no account. The practical choice when there is no provider
 *                 credit. Caveat: Bing rankings, not Google rankings.
 *   - `browser` — a real browser executes a Google page. Free per request, but needs a
 *                 browser on disk, is an order of magnitude slower, and Google challenges it
 *                 with a CAPTCHA under sustained use (verified 2026-08-15).
 *   - `serpapi` — DataForSEO. Fast and reliable, ~$0.002/keyword, needs a funded account.
 *
 * Precedence: the explicit `SITE_FINDER_FETCHER` wins. `SITE_FINDER_USE_SERP_API=true` is the
 * older boolean and is still honoured, so existing deployments and docs keep working, but it
 * loses to the explicit setting when both are present.
 */

export type FetcherKind = 'scrape' | 'bing' | 'browser' | 'serpapi';

export const FETCHER_KINDS: readonly FetcherKind[] = ['scrape', 'bing', 'browser', 'serpapi'];

/** Which search engine a kind actually queries — recorded on the run so positions aren't
 *  misattributed. Bing rankings are not Google rankings. */
export const ENGINE_FOR_KIND: Record<FetcherKind, 'google' | 'bing'> = {
  scrape: 'google',
  browser: 'google',
  serpapi: 'google',
  bing: 'bing',
};

/** Accepted spellings for each kind, so a plausible guess in .env doesn't silently no-op. */
const ALIASES: Record<string, FetcherKind> = {
  scrape: 'scrape',
  http: 'scrape',
  html: 'scrape',
  google: 'scrape',
  bing: 'bing',
  microsoft: 'bing',
  browser: 'browser',
  headless: 'browser',
  playwright: 'browser',
  chromium: 'browser',
  chrome: 'browser',
  serpapi: 'serpapi',
  dataforseo: 'serpapi',
  api: 'serpapi',
  paid: 'serpapi',
};

export interface FetcherResolution {
  kind: FetcherKind;
  /** Set when a value was supplied but not understood — the caller should log it loudly. */
  warning: string | null;
}

/**
 * @param env  process.env, or any plain string map. Values are trimmed and case-insensitive.
 */
export function resolveFetcherKind(env: Record<string, string | undefined>): FetcherResolution {
  const explicit = (env.SITE_FINDER_FETCHER ?? '').trim().toLowerCase();

  if (explicit) {
    const kind = ALIASES[explicit];
    if (kind) return { kind, warning: null };
    // An unrecognized value must not quietly become the default: that is how a run silently
    // spends money, or silently finds nothing, when someone typoed a setting.
    return {
      kind: 'scrape',
      warning: `SITE_FINDER_FETCHER="${explicit}" is not one of ${FETCHER_KINDS.join(', ')} — falling back to scrape, which currently returns no results.`,
    };
  }

  if ((env.SITE_FINDER_USE_SERP_API ?? '').trim().toLowerCase() === 'true') {
    return { kind: 'serpapi', warning: null };
  }

  return { kind: 'scrape', warning: null };
}
