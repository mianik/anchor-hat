/**
 * Google result-page HTML → organic result URLs. Pure and dependency-free, same discipline
 * as scoring/ — no fetch in here, so it can be tested against saved fixtures (including
 * block pages) without touching the network.
 *
 * Why regex over a DOM parse: Google's markup is minified, obfuscated, and reshuffled
 * regularly, and its class/attribute names are not stable enough to select on. What *is*
 * stable is the shape of a result link — either a `/url?q=<encoded target>` redirect (the
 * no-JS/basic layout) or a direct off-site href. So the strategy is: take every anchor,
 * then aggressively subtract everything that isn't an organic result.
 *
 * This is inherently best-effort. `detectBlock()` exists so a blocked or reshaped page is
 * reported as such instead of silently looking like "this keyword had no results" —
 * a scraper that can't tell those apart writes garbage into the database.
 */

export interface SerpHit {
  /** Registrable-ish host, lowercased, leading www. stripped. */
  domain: string;
  /** The result's landing URL, fragment stripped. */
  url: string;
  /**
   * Approximate absolute SERP position (`start` offset + index within the page). Google
   * injects snippets/PAA blocks that shift ordinals, so treat this as "roughly where on
   * page N it sat", not a guarantee. The 11–100 *band* is exact, since page 1 is never fetched.
   */
  position: number;
}

/** Why a fetch produced no usable results — the distinction that keeps bad data out. */
export type BlockReason =
  | 'captcha'          // /sorry/ interstitial or explicit unusual-traffic text
  | 'consent'          // EU consent wall before results
  | 'js_required'      // Google served a shell that needs JS to render results
  | 'http_error'       // non-200 (429/503 are the usual rate-limit signals)
  | 'empty_layout';    // 200 with plausible size but nothing parseable — likely reshaped or soft-blocked

export interface ParseResult {
  hits: SerpHit[];
  /** Set when the page couldn't be trusted to represent real results. */
  blocked: BlockReason | null;
}

/**
 * Hosts Google links to from its own chrome (nav, tools, legal, cached copies, its own
 * verticals). None of these are organic results.
 */
const GOOGLE_HOSTS = [
  'google.com', 'google.co', 'googleusercontent.com', 'googleadservices.com',
  'gstatic.com', 'googleapis.com', 'youtube.com', 'youtu.be', 'blogger.com',
  'chrome.google.com', 'policies.google.com', 'support.google.com', 'accounts.google.com',
  'maps.google.com', 'books.google.com', 'news.google.com', 'translate.google.com',
];

/** Paths that are Google UI rather than results, even on a non-google host. */
const NOISE_PATH_HINTS = ['/sorry/', '/setprefs', '/preferences', '/advanced_search', '/intl/'];

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/gi, "'");
}

function isGoogleHost(host: string): boolean {
  return GOOGLE_HOSTS.some((g) => host === g || host.endsWith(`.${g}`));
}

/** Normalize a host for output: lowercase, no trailing dot, no leading www. */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
}

/**
 * Pull the real target out of a Google anchor. Handles the `/url?q=` and `/url?url=`
 * redirect wrappers as well as direct hrefs, and rejects anything that isn't an off-site
 * http(s) result.
 */
export function extractTargetUrl(rawHref: string): string | null {
  const href = decodeEntities(rawHref.trim());
  if (!href || href.startsWith('#') || href.startsWith('javascript:')) return null;

  let candidate = href;

  // Redirect wrapper: /url?q=<encoded>&sa=... (also seen as ?url=<encoded>)
  if (href.startsWith('/url?') || href.startsWith('/url;') || href.includes('google.com/url?')) {
    const query = href.slice(href.indexOf('?') + 1);
    const params = new URLSearchParams(query);
    const target = params.get('q') ?? params.get('url');
    if (!target) return null;
    candidate = target;
  }

  // Protocol-relative
  if (candidate.startsWith('//')) candidate = `https:${candidate}`;
  if (!/^https?:\/\//i.test(candidate)) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = normalizeHost(parsed.hostname);
  if (!host || !host.includes('.')) return null;
  if (isGoogleHost(host)) return null;
  if (NOISE_PATH_HINTS.some((p) => parsed.pathname.startsWith(p))) return null;

  // Ads and click-trackers are not organic results.
  if (/(^|\.)(doubleclick\.net|googlesyndication\.com)$/.test(host)) return null;
  if (parsed.pathname.startsWith('/aclk') || parsed.pathname.startsWith('/pagead')) return null;

  parsed.hash = '';
  return parsed.toString();
}

/**
 * Detect the ways Google says "no" without saying it in the status line. Checked before
 * parsing, because a CAPTCHA page parses to zero results and would otherwise be
 * indistinguishable from a keyword that genuinely ranks nothing.
 */
export function detectBlock(html: string, statusCode: number): BlockReason | null {
  if (statusCode === 429 || statusCode === 503) return 'http_error';
  if (statusCode !== 200) return 'http_error';

  const head = html.slice(0, 60_000).toLowerCase();

  if (
    head.includes('/sorry/index')
    || head.includes('unusual traffic from your computer')
    || head.includes('our systems have detected unusual traffic')
    || head.includes('recaptcha')
    || head.includes('id="captcha"')
  ) {
    return 'captcha';
  }

  if (
    head.includes('consent.google.com')
    || head.includes('before you continue to google')
  ) {
    return 'consent';
  }

  // Google's "turn on JavaScript" shell — no results in the payload at all.
  if (head.includes('enablejs') || head.includes('please click here if you are not redirected')) {
    return 'js_required';
  }

  return null;
}

/**
 * Parse one Google result page.
 *
 * @param html        raw response body
 * @param statusCode  HTTP status of that response
 * @param startOffset the `start=` value used for the request (0 for page 1, 10 for page 2 …)
 */
export function parseGoogleResults(html: string, statusCode: number, startOffset: number): ParseResult {
  const blocked = detectBlock(html, statusCode);
  if (blocked) return { hits: [], blocked };

  const seen = new Set<string>();
  const hits: SerpHit[] = [];

  for (const match of html.matchAll(/href\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
    const raw = match[1] ?? match[2] ?? '';
    const url = extractTargetUrl(raw);
    if (!url) continue;

    // Dedupe within the page: Google renders the same result URL in several places
    // (title link, sitelinks, cached/related affordances).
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

  // A real result page always yields several off-site links. Zero from a 200 that isn't a
  // recognized block page means the layout changed or we got a soft block — either way the
  // caller must not record it as "no results".
  if (hits.length === 0) {
    return { hits: [], blocked: 'empty_layout' };
  }

  return { hits, blocked: null };
}

/**
 * `start` offsets needed to cover an absolute position band, given Google's 10-per-page
 * pagination. Positions 11–100 → start=10,20,…,90 (page 1 is never requested, which is both
 * what the feature wants and one fewer request per keyword).
 */
export function pageOffsetsFor(positionFrom: number, positionTo: number): number[] {
  const first = Math.max(0, Math.floor((positionFrom - 1) / 10) * 10);
  const last = Math.max(first, Math.floor((positionTo - 1) / 10) * 10);
  const offsets: number[] = [];
  for (let start = first; start <= last; start += 10) offsets.push(start);
  return offsets;
}
