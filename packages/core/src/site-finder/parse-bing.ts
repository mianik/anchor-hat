/**
 * Bing result-page HTML → organic result URLs. Pure and dependency-free, same discipline as
 * `parse-google.ts`.
 *
 * ## Why Bing has its own parser rather than reusing the Google one
 *
 * The Google parser takes *every* href and subtracts what isn't a result, because Google's
 * no-JS layout is almost entirely results and its markup is too unstable to select on. Bing
 * is the opposite: it server-renders a clean, stable structure — each organic result is an
 * `<li class="b_algo">` — so selection here is precise rather than subtractive. That matters,
 * because Bing pages carry a lot of non-result chrome (ads, "related searches", the sidebar)
 * that a subtractive parser would happily swallow.
 *
 * ## The redirect wrapper
 *
 * Result links point at `bing.com/ck/a?...&u=a1<base64url>`, not the destination. The `u`
 * parameter is the real URL: strip the `a1` prefix, then base64url-decode. `<cite>` holds a
 * display URL as a fallback, but it is truncated with ellipses on long paths, so it is only
 * used to recover a domain when the `u` decode fails — never as the content URL.
 *
 * ## Why Bing at all
 *
 * Verified 2026-08-15: a plain HTTP GET of a Bing results page returns 200 with ten parseable
 * organic results, at `first=1`, `11` and `21` alike — i.e. the whole 1–30 band for three
 * cheap requests and no browser. Google returns nothing at all to the same treatment. Bing is
 * therefore the only *reliable* zero-cost local source; see `fetcher-config.ts`.
 */

import { normalizeHost } from './parse-google.js';
import type { BlockReason, SerpHit } from './parse-google.js';

export interface BingParseResult {
  hits: SerpHit[];
  blocked: BlockReason | null;
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Unwrap `https://www.bing.com/ck/a?...&u=a1<base64url>` to its destination.
 * Returns null for anything that isn't a decodable off-site http(s) URL.
 */
export function decodeBingUrl(rawHref: string): string | null {
  const href = decodeEntities(rawHref.trim());
  if (!href) return null;

  let candidate = href;

  if (href.includes('/ck/a')) {
    let query: string;
    try {
      query = new URL(href, 'https://www.bing.com').search.slice(1);
    } catch {
      return null;
    }
    const u = new URLSearchParams(query).get('u');
    if (!u) return null;

    // Bing prefixes the base64 payload with a type marker; "a1" is the plain-URL one.
    const payload = u.startsWith('a1') ? u.slice(2) : u;
    try {
      const padded = payload + '='.repeat((4 - (payload.length % 4)) % 4);
      candidate = Buffer.from(padded, 'base64url').toString('utf8');
    } catch {
      return null;
    }
  }

  if (!/^https?:\/\//i.test(candidate)) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = normalizeHost(parsed.hostname);
  if (!host || !host.includes('.')) return null;
  // Bing's own hosts are navigation, not results.
  if (host === 'bing.com' || host.endsWith('.bing.com') || host === 'microsofttranslator.com') {
    return null;
  }
  if (host === 'go.microsoft.com') return null;

  parsed.hash = '';
  return parsed.toString();
}

/** Bing's ways of declining, separated from "this query genuinely has no results". */
export function detectBingBlock(html: string, statusCode: number): BlockReason | null {
  // 202 is Bing's soft challenge — it returns a shell instead of results.
  if (statusCode === 202 || statusCode === 429 || statusCode === 503) return 'http_error';
  if (statusCode !== 200) return 'http_error';

  const head = html.slice(0, 60_000).toLowerCase();
  if (head.includes('/challenge') || head.includes('captcha')) return 'captcha';
  return null;
}

/**
 * Parse one Bing result page.
 *
 * @param html        raw response body
 * @param statusCode  HTTP status of that response
 * @param startOffset absolute offset of this page (0 for results 1-10, 10 for 11-20 …)
 */
export function parseBingResults(
  html: string, statusCode: number, startOffset: number,
): BingParseResult {
  const blocked = detectBingBlock(html, statusCode);
  if (blocked) return { hits: [], blocked };

  const seen = new Set<string>();
  const hits: SerpHit[] = [];

  // Each organic result is one <li class="b_algo">. Non-greedy up to the next <li class= or
  // the end of the results list keeps one malformed block from swallowing the rest.
  const blocks = html.match(/<li class="b_algo[\s\S]*?(?=<li class="|<\/ol>|$)/g) ?? [];

  for (const block of blocks) {
    // The title anchor is the result link; later anchors in a block are sitelinks/related.
    const anchor = block.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"/i)
      ?? block.match(/<a[^>]+href="(https?:\/\/[^"]+)"/i);
    if (!anchor) continue;

    const url = decodeBingUrl(anchor[1]!);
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

  // A 200 with the expected shape but nothing parseable means the layout changed — that must
  // not be recorded as "this keyword ranks nothing".
  if (hits.length === 0) return { hits: [], blocked: 'empty_layout' };

  return { hits, blocked: null };
}

/**
 * Bing paginates with `first=<1-based index of the first result>`, so a 0-based page offset
 * maps to `first = offset + 1`.
 */
export function bingFirstFor(startOffset: number): number {
  return Math.max(0, startOffset) + 1;
}
