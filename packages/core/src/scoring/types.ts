/**
 * Scoring input/output contracts.
 *
 * The scoring engine is deliberately I/O-free: it takes a plain object in and
 * returns a plain object out. That makes it (a) unit-testable without a DB or
 * network, (b) re-runnable over stored rows for free when weights change, and
 * (c) portable if the backend ever moves off cPanel.
 */

/** Normalized backlink — mapped from the DataForSEO `backlinks/live` item. */
export interface LinkInput {
  urlFrom: string;
  urlTo: string;
  domainFrom: string;
  tldFrom?: string | null;

  anchor?: string | null;
  itemType?: string | null;          // anchor | image | redirect | canonical | meta
  dofollow: boolean;
  isIndirectLink?: boolean;
  semanticLocation?: string | null;  // article | section | footer | nav | aside | ...
  attributes?: string[] | null;      // rel values: sponsored, ugc, nofollow, ...

  domainFromRank?: number | null;    // 0..1000
  pageFromRank?: number | null;      // 0..1000
  backlinkSpamScore?: number | null; // 0..100
  pageFromExternalLinks?: number | null;
  pageFromInternalLinks?: number | null;
  pageFromStatusCode?: number | null;
  pageFromLanguage?: string | null;
  pageFromTitle?: string | null;
  domainFromCountry?: string | null;

  kwTop3?: number | null;
  kwTop10?: number | null;
  kwTop100?: number | null;

  urlToStatusCode?: number | null;
  isBroken?: boolean;

  linksCount?: number | null;
  groupCount?: number | null;

  firstSeen?: Date | null;
  prevSeen?: Date | null;
  lastSeen?: Date | null;
  isLost?: boolean;
}

/** Project-level context needed for relevance and anchor-risk rules. */
export interface ProjectContext {
  target: string;
  language?: string | null;
  country?: string | null;
  /** Lowercased topic terms; drives relevance + exact-match anchor detection. */
  topicKeywords: string[];
  /** Commercial/money terms whose exact-match anchors are risky. */
  moneyTerms: string[];
}

/** Cross-link aggregates that a single link can't know about itself. */
export interface NetworkContext {
  /** referring domains sharing this link's class-C subnet, within the project */
  subnetDomainCount?: number;
  /** how many distinct referring domains use this exact anchor */
  anchorDomainCount?: number;
  /** total referring domains in the project — anchor ratios need a denominator */
  totalReferringDomains?: number;
  /** distinct referring domains that share this link's exact (normalized) page title —
   * the templated-network signal: independent sites don't ship identical page titles */
  titleSharedDomainCount?: number;
}

export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export interface Flag {
  ruleCode: string;
  severity: Severity;
  /** toxicity points contributed, 0..100 */
  weight: number;
  /** human-readable justification shown in the review UI */
  reason: string;
  evidence: Record<string, unknown>;
}

export interface SignalBreakdown {
  signal: string;
  raw: number | null;
  normalized: number;  // 0..1
  weight: number;
  contribution: number;
}

export interface ScoreResult {
  qualityScore: number;      // 0..100, higher is better
  toxicityScore: number;     // 0..100, higher is worse
  relevanceScore: number;    // 0..100
  verdict: 'good' | 'neutral' | 'suspect' | 'toxic';
  flags: Flag[];
  breakdown: SignalBreakdown[];
  profileVersion: number;
}

export interface ScoringProfile {
  version: number;
  weights: Record<string, number>;
  /** toxicity points at/above which a link is `toxic` */
  toxicThreshold: number;
  /** toxicity points at/above which a link is `suspect` */
  suspectThreshold: number;
  /** TLDs with disproportionate spam rates, penalized when paired with low rank */
  spamTlds: string[];
}
