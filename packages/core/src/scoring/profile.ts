import type { ScoringProfile } from './types.js';

/**
 * Default scoring profile, v1.
 *
 * Weights sum to 1.0. They are a starting point informed by which signals
 * correlate with links people actually keep — not received wisdom. Tune them
 * against your own reviewed corpus once `link_flags` + review decisions have
 * accumulated; that feedback loop is the point of storing flags at all.
 *
 * IMPORTANT: bump `version` on every change. Stored scores keep the version
 * they were computed under so historical data stays interpretable, and a
 * background job recomputes them rather than silently mutating.
 */
export const DEFAULT_PROFILE: ScoringProfile = {
  version: 1,

  weights: {
    domainAuthority: 0.26,  // domain_from_rank — strongest single predictor
    pageAuthority: 0.14,    // page_from_rank
    relevance: 0.18,        // topical + language/country match
    placement: 0.12,        // editorial body vs footer boilerplate
    equity: 0.10,           // dofollow, no redirect chain, no sponsored/ugc
    dilution: 0.08,         // outbound-link density on the referring page
    traffic: 0.08,          // does the referring page actually rank for anything
    stability: 0.04,        // how long the link has survived
  },

  toxicThreshold: 60,
  suspectThreshold: 30,

  // Penalized only in combination with low authority — plenty of legitimate
  // sites use these, so a TLD alone is never sufficient evidence.
  spamTlds: [
    'xyz', 'top', 'click', 'loan', 'work', 'bid', 'win', 'stream', 'download',
    'racing', 'date', 'faith', 'review', 'science', 'party', 'gq', 'cf', 'ml',
    'ga', 'tk', 'buzz', 'rest', 'monster', 'cyou', 'sbs',
  ],
};
