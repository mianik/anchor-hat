/**
 * Backlink gap analysis — pure functions, same discipline as scoring/ (no I/O, no clock).
 * The worker handler (workers/prospect-gap.ts) feeds it referring-domain lists and writes
 * the results; this module only decides *which* domains are gap prospects and how to rank
 * them.
 */

export interface GapInput {
  /** competitor domain → domains that link to it (with provider rank when known) */
  referrersByCompetitor: Map<string, Array<{ domain: string; rank: number | null }>>;
  /** domains that already link to the client — never prospects */
  exclude: Set<string>;
  /** a domain must link to at least this many competitors (workflow says 2) */
  minCompetitorLinks?: number;
}

export interface GapProspect {
  domain: string;
  /** how many of the competitors it links to */
  competitorLinks: number;
  /** which competitors — stored as source_detail for explainability */
  competitors: string[];
  rank: number | null;
  opportunityScore: number;
  attainabilityScore: number;
}

/**
 * Domains linking to ≥ minCompetitorLinks competitors but not to the client, ranked by
 * opportunity. This is the in-memory equivalent of DataForSEO's domain_intersection query;
 * it exists so the mock path and tests share the exact selection rule the workflow defines.
 */
export function computeGapProspects(input: GapInput): GapProspect[] {
  const min = input.minCompetitorLinks ?? 2;
  const byDomain = new Map<string, { competitors: Set<string>; rank: number | null }>();

  for (const [competitor, referrers] of input.referrersByCompetitor) {
    for (const ref of referrers) {
      const domain = ref.domain.toLowerCase().replace(/^www\./, '');
      if (input.exclude.has(domain)) continue;
      let entry = byDomain.get(domain);
      if (!entry) {
        entry = { competitors: new Set(), rank: ref.rank };
        byDomain.set(domain, entry);
      }
      entry.competitors.add(competitor);
      // keep the best rank we've seen for the domain
      if (ref.rank != null && (entry.rank == null || ref.rank > entry.rank)) entry.rank = ref.rank;
    }
  }

  const prospects: GapProspect[] = [];
  for (const [domain, entry] of byDomain) {
    if (entry.competitors.size < min) continue;
    prospects.push({
      domain,
      competitorLinks: entry.competitors.size,
      competitors: [...entry.competitors].sort(),
      rank: entry.rank,
      opportunityScore: opportunityScore(entry.rank, entry.competitors.size),
      attainabilityScore: attainabilityScore(entry.rank),
    });
  }

  return prospects.sort((a, b) => b.opportunityScore - a.opportunityScore);
}

/**
 * Placeholder heuristic until reply/win-rate data exists to learn from (ARCHITECTURE §6):
 * mid-authority domains answer outreach; very low ones aren't worth a link and very high
 * ones rarely reply.
 */
export function attainabilityScore(rank: number | null): number {
  if (rank == null) return 50;
  if (rank < 100) return 30;
  if (rank <= 600) return 80;
  if (rank <= 800) return 55;
  return 35;
}

/**
 * Ranked composite for the prospect table. Authority uses the same log normalization idea
 * as scoring/score.ts (rank 50→150 matters far more than 800→900); linking to more of the
 * client's competitors is the strongest "will link to sites like mine" signal we have.
 */
export function opportunityScore(rank: number | null, competitorLinks: number): number {
  const authority = rank == null ? 40 : (Math.log1p(rank) / Math.log1p(1000)) * 100;
  const consensus = Math.min(competitorLinks / 5, 1) * 100;
  const attainability = attainabilityScore(rank);
  const score = authority * 0.4 + consensus * 0.35 + attainability * 0.25;
  return Math.round(score * 100) / 100;
}
