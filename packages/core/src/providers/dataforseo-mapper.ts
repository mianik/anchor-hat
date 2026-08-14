import type { LinkInput } from '../scoring/types.js';

/**
 * Maps one item from DataForSEO's `backlinks/backlinks/live` response into the scoring
 * engine's `LinkInput` shape.
 *
 * Verified against a live response on 2026-08-11 (scripts/verify-dataforseo.ts) — every
 * field read here was present and landed where expected. Re-run that script if DataForSEO
 * bumps their API version. `ingest.backlinks` (workers/handlers.ts) still falls back to
 * mock-backlinks.ts whenever DATAFORSEO_LOGIN/PASSWORD are unset.
 */
export function mapDataForSeoBacklinkItem(raw: Record<string, any>): LinkInput {
  const domainFrom: string = raw.domain_from ?? '';
  const tldFrom = raw.tld_from
    ?? (domainFrom.includes('.') ? domainFrom.slice(domainFrom.lastIndexOf('.') + 1) : null);
  const rki = raw.ranked_keywords_info ?? {};

  return {
    urlFrom: raw.url_from ?? '',
    urlTo: raw.url_to ?? '',
    domainFrom,
    tldFrom,

    anchor: raw.anchor ?? null,
    itemType: raw.item_type ?? null,
    dofollow: raw.dofollow !== false,
    isIndirectLink: Boolean(raw.is_indirect_link),
    semanticLocation: raw.semantic_location ?? null,
    attributes: Array.isArray(raw.attributes) ? raw.attributes : null,

    domainFromRank: raw.domain_from_rank ?? null,
    pageFromRank: raw.page_from_rank ?? null,
    backlinkSpamScore: raw.backlink_spam_score ?? null,
    pageFromExternalLinks: raw.page_from_external_links ?? null,
    pageFromInternalLinks: raw.page_from_internal_links ?? null,
    pageFromStatusCode: raw.page_from_status_code ?? null,
    pageFromLanguage: raw.page_from_language ?? null,
    pageFromTitle: raw.page_from_title ?? null,
    domainFromCountry: raw.domain_from_country ?? null,

    kwTop3: rki.page_from_keywords_count_top_3 ?? null,
    kwTop10: rki.page_from_keywords_count_top_10 ?? null,
    kwTop100: rki.page_from_keywords_count_top_100 ?? null,

    urlToStatusCode: raw.url_to_status_code ?? null,
    isBroken: Boolean(raw.is_broken),

    linksCount: raw.links_count ?? null,
    groupCount: raw.group_count ?? null,

    firstSeen: raw.first_seen ? new Date(raw.first_seen) : null,
    prevSeen: raw.prev_seen ? new Date(raw.prev_seen) : null,
    lastSeen: raw.last_seen ? new Date(raw.last_seen) : null,
    isLost: Boolean(raw.is_lost),
  };
}
