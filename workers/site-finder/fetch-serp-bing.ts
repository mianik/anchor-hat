/**
 * Bing SERP fetching — the reliable zero-cost local path.
 *
 * Bing server-renders its organic results, so this is a plain HTTP GET: no browser, no
 * ~300MB dependency, no provider account, no per-request cost. That makes it the practical
 * default when DataForSEO credit isn't available. Verified 2026-08-15: 200 OK with ten
 * parseable results at `first=1`, `11` and `21`.
 *
 * It still queues behind the shared throttle. Bing is far more tolerant than Google, but
 * "more tolerant" is not "unlimited", and a run is hundreds of requests.
 *
 * The trade-off to be explicit about: these are **Bing rankings, not Google rankings**. For
 * finding blogs that accept guest posts the overlap is high and the downstream pipeline
 * (per-domain dedup, blog classification) is engine-agnostic — but a position here is not a
 * position there, which is why the run records which engine produced it.
 */

import { bingFirstFor, parseBingResults } from '../../packages/core/src/site-finder/parse-bing.js';
import type { FetchedPage, SerpFetcher } from './fetch-serp.js';

const TIMEOUT_MS = Number(process.env.SITE_FINDER_BING_TIMEOUT_MS ?? 20_000);

/** Real desktop UA strings, rotated per request — basic hygiene, not evasion. */
const USER_AGENTS = [
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
];

export interface BingFetcherOptions {
  /** Bing market code — `en-US` is the United States. */
  market: string;
  host: string;
}

export function bingOptionsFromEnv(
  overrides: Partial<BingFetcherOptions> = {},
): BingFetcherOptions {
  return {
    market: process.env.SITE_FINDER_BING_MARKET ?? 'en-US',
    host: process.env.SITE_FINDER_BING_HOST ?? 'www.bing.com',
    ...overrides,
  };
}

/**
 * Verified 2026-08-15: Bing returns ten organic results and **ignores `first=`** for this
 * client — `first=1`, `11` and `21` all return the identical ten, and `count=50` still
 * returns ten. A cookie-warmed session does not change it.
 *
 * This is the dangerous kind of limitation, because the deep pages come back looking like
 * valid results rather than like an error. Declaring the ceiling is what stops the worker
 * requesting positions it cannot really reach.
 */
const BING_MAX_POSITION = 10;

export class BingSerpFetcher implements SerpFetcher {
  readonly label = 'bing-scrape';
  readonly maxPosition = BING_MAX_POSITION;

  constructor(
    private opts: BingFetcherOptions,
    /** Shared with every other Google/Bing fetcher in the process — see fetch-serp.ts. */
    private waitForSlot: () => Promise<void>,
  ) {}

  async fetchPage(keyword: string, startOffset: number): Promise<FetchedPage> {
    // Defence in depth: the worker clamps the band to maxPosition, but if anything ever asks
    // past it, refuse rather than issue a request whose response would be page 1 wearing a
    // deep position number. `requests: 0` because none was made.
    if (startOffset >= BING_MAX_POSITION) {
      return { hits: [], blocked: 'empty_layout', requests: 0 };
    }

    await this.waitForSlot();

    const params = new URLSearchParams({
      q: keyword,
      count: '10',
      first: String(bingFirstFor(startOffset)),
      setmkt: this.opts.market,
      // Suppress the "did you mean" rewrite so results match the keyword we asked for.
      setlang: this.opts.market.split('-')[0] ?? 'en',
      form: 'QBRE',
    });
    const url = `https://${this.opts.host}/search?${params.toString()}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)]!,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'none',
        },
        redirect: 'follow',
        signal: controller.signal,
      });

      const html = await res.text();
      const parsed = parseBingResults(html, res.status, startOffset);
      return { hits: parsed.hits, blocked: parsed.blocked, requests: 1 };
    } catch (err) {
      // A timeout is not a block — surface it so the run records a resumable stop rather
      // than a false "no results".
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`bing fetch failed (${keyword} @${startOffset}): ${message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}
