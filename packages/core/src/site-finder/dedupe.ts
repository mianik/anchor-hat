/**
 * Per-domain deduplication for Site Finder hits.
 *
 * The deliverable is a prospect list, and a prospect is a *site*, not a URL. A single
 * keyword routinely surfaces the same domain at five consecutive positions (observed live:
 * click.co.uk at 80–90 for one query), which turns a 30-position band into a list of three
 * real sites padded out with repeats. So one domain wins one row per run.
 *
 * Which URL wins matters, because the surviving URL is what gets fetched for blog
 * verification and what the user is shown as the outreach target. Ranking:
 *
 *   1. **URL-shape blog score**, descending — `/blog/2024/how-to-x` beats `/products/x`
 *      for the same domain. This is the pure, page-free half of the classifier
 *      (`classifyBlog(url)` with no page signals), so it costs nothing to evaluate here
 *      and it means a shop that also blogs gets represented by its blog.
 *   2. **Position**, ascending — ties go to the better-ranked URL.
 *
 * Vetoed URLs (PDFs, gov/edu, platform giants) score 0 and therefore lose to anything else
 * on the domain, which is what we want: if a domain surfaced one PDF and one article, the
 * article is the prospect.
 *
 * This is intentionally pure and infrastructure-free — the worker's `ON CONFLICT` handles
 * cross-keyword collisions at the database level, but that is first-writer-wins, so doing
 * the ranking here is what makes the common case (one keyword, one domain, many URLs) pick
 * the right row instead of merely picking *a* row.
 */

import { classifyBlog } from './blog-detect.js';
import type { SerpHit } from './parse-google.js';

/**
 * Collapse `hits` to at most one per domain, keeping the most blog-shaped URL.
 * Input order is not mutated; output is ordered by position so the caller still writes
 * rows in roughly SERP order.
 */
export function dedupeByDomain(hits: SerpHit[]): SerpHit[] {
  const best = new Map<string, { hit: SerpHit; score: number }>();

  for (const hit of hits) {
    const score = classifyBlog(hit.url).score;
    const current = best.get(hit.domain);
    if (!current) {
      best.set(hit.domain, { hit, score });
      continue;
    }
    const better = score > current.score
      || (score === current.score && hit.position < current.hit.position);
    if (better) best.set(hit.domain, { hit, score });
  }

  return [...best.values()]
    .map((entry) => entry.hit)
    .sort((a, b) => a.position - b.position);
}
