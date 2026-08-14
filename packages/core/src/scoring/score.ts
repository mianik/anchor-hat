import { DEFAULT_PROFILE } from './profile.js';
import { evaluateRules } from './rules.js';
import type {
  LinkInput, NetworkContext, ProjectContext, ScoreResult, ScoringProfile, SignalBreakdown,
} from './types.js';

/** Clamp to [0,1]. */
const unit = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

/**
 * Rank signals are log-distributed: the gap between rank 50 and 150 matters far
 * more than the gap between 800 and 900. A linear /1000 normalization would
 * treat every mid-tier site as near-worthless.
 */
function normalizeRank(rank: number | null | undefined): number {
  if (rank === null || rank === undefined || rank <= 0) return 0;
  return unit(Math.log10(rank + 1) / 3); // log10(1001) ≈ 3
}

/** Editorial body placement is worth far more than boilerplate. */
function placementScore(link: LinkInput): number {
  const loc = (link.semanticLocation ?? '').toLowerCase();
  if (loc === 'article' || loc === 'main' || loc === 'section') return 1.0;
  if (loc === 'summary' || loc === 'figure') return 0.7;
  if (loc === 'aside') return 0.35;
  if (loc === 'nav' || loc === 'header') return 0.2;
  if (loc === 'footer') return 0.1;
  // Unknown location: assume average rather than punishing missing data.
  return 0.55;
}

function equityScore(link: LinkInput): number {
  if (!link.dofollow) return 0.05;
  const attrs = (link.attributes ?? []).map((a) => a.toLowerCase());
  if (attrs.includes('sponsored') || attrs.includes('ugc')) return 0.15;
  let s = 1.0;
  if (link.isIndirectLink) s -= 0.3;
  if (link.itemType === 'image') s -= 0.1;     // image links pass less anchor context
  if (link.itemType === 'redirect') s -= 0.25;
  return unit(s);
}

/** Outbound-link density on the referring page. Fewer links = more equity each. */
function dilutionScore(link: LinkInput): number {
  const obl = link.pageFromExternalLinks;
  if (obl === null || obl === undefined) return 0.55;
  if (obl <= 5) return 1.0;
  if (obl >= 200) return 0.0;
  return unit(1 - Math.log10(obl) / Math.log10(200));
}

/** Does the referring page have real organic visibility? */
function trafficScore(link: LinkInput): number {
  const t10 = link.kwTop10 ?? 0;
  const t100 = link.kwTop100 ?? 0;
  if (t100 === 0) return 0;
  // top-10 rankings count triple — they're what actually drive traffic
  const weighted = t10 * 3 + t100;
  return unit(Math.log10(weighted + 1) / 3.5);
}

/**
 * Topical relevance from cheap signals only (title tokens + language + country).
 * Deliberately conservative: without page body text this can't do better than a
 * rough match, so it returns a neutral 0.5 rather than a confident wrong answer
 * when there's nothing to go on. Upgrade path is the Python embeddings service.
 */
function relevanceScore(link: LinkInput, project: ProjectContext): number {
  let score = 0.5;

  const title = (link.pageFromTitle ?? '').toLowerCase();
  const terms = project.topicKeywords.map((t) => t.toLowerCase()).filter(Boolean);
  if (title && terms.length) {
    const hits = terms.filter((t) => title.includes(t)).length;
    score = hits > 0 ? unit(0.6 + Math.min(hits, 3) * 0.13) : 0.35;
  }

  const pageLang = (link.pageFromLanguage ?? '').slice(0, 2).toLowerCase();
  const projLang = (project.language ?? '').slice(0, 2).toLowerCase();
  if (pageLang && projLang) score *= pageLang === projLang ? 1.0 : 0.5;

  const pageCountry = (link.domainFromCountry ?? '').toUpperCase();
  const projCountry = (project.country ?? '').toUpperCase();
  // "WW" means worldwide — not a mismatch.
  if (pageCountry && projCountry && pageCountry !== 'WW' && pageCountry !== projCountry) {
    score *= 0.85;
  }

  return unit(score);
}

/** Links that have survived years are more likely editorial. */
function stabilityScore(link: LinkInput, now: Date): number {
  if (!link.firstSeen) return 0.5;
  const days = (now.getTime() - link.firstSeen.getTime()) / 86_400_000;
  if (days < 0) return 0.5;
  return unit(Math.log10(days + 1) / 3); // ~3 years saturates
}

export interface ScoreOptions {
  profile?: ScoringProfile;
  network?: NetworkContext;
  now?: Date;
}

/**
 * Score a single backlink. Pure — no I/O, no clock reads beyond the injected
 * `now`, so it's fully deterministic and testable.
 */
export function scoreLink(
  link: LinkInput,
  project: ProjectContext,
  opts: ScoreOptions = {},
): ScoreResult {
  const profile = opts.profile ?? DEFAULT_PROFILE;
  const network = opts.network ?? {};
  const now = opts.now ?? new Date();
  const w = profile.weights;

  const relevance = relevanceScore(link, project);

  const signals: Array<[string, number | null, number]> = [
    ['domainAuthority', link.domainFromRank ?? null, normalizeRank(link.domainFromRank)],
    ['pageAuthority',   link.pageFromRank ?? null,   normalizeRank(link.pageFromRank)],
    ['relevance',       null,                        relevance],
    ['placement',       null,                        placementScore(link)],
    ['equity',          null,                        equityScore(link)],
    ['dilution',        link.pageFromExternalLinks ?? null, dilutionScore(link)],
    ['traffic',         link.kwTop100 ?? null,       trafficScore(link)],
    ['stability',       null,                        stabilityScore(link, now)],
  ];

  const breakdown: SignalBreakdown[] = [];
  let quality = 0;
  let weightSum = 0;

  for (const [name, raw, normalized] of signals) {
    const weight = w[name] ?? 0;
    if (weight === 0) continue;
    const contribution = normalized * weight * 100;
    quality += contribution;
    weightSum += weight;
    breakdown.push({ signal: name, raw, normalized: Number(normalized.toFixed(4)), weight, contribution: Number(contribution.toFixed(2)) });
  }

  // Renormalize if a custom profile's weights don't sum to 1.
  if (weightSum > 0 && Math.abs(weightSum - 1) > 1e-6) quality /= weightSum;

  const flags = evaluateRules({ link, project, network, profile });

  // Toxicity accumulates with diminishing returns — five medium flags shouldn't
  // outrank one critical one.
  const rawToxic = flags.reduce((sum, f) => sum + f.weight, 0);
  const toxicity = unit(1 - Math.exp(-rawToxic / 55)) * 100;

  // Toxicity suppresses quality rather than merely offsetting it: a link can be
  // authoritative and still be poison.
  const qualityAfter = quality * (1 - unit(toxicity / 100) * 0.9);

  const hasCritical = flags.some((f) => f.severity === 'critical');
  const highCount = flags.filter((f) => f.severity === 'high').length;

  let verdict: ScoreResult['verdict'];
  if (hasCritical || highCount >= 2 || toxicity >= profile.toxicThreshold) verdict = 'toxic';
  else if (highCount === 1 || toxicity >= profile.suspectThreshold) verdict = 'suspect';
  else if (qualityAfter >= 55) verdict = 'good';
  else verdict = 'neutral';

  return {
    qualityScore: Number(Math.max(0, Math.min(100, qualityAfter)).toFixed(2)),
    toxicityScore: Number(toxicity.toFixed(2)),
    relevanceScore: Number((relevance * 100).toFixed(2)),
    verdict,
    flags,
    breakdown,
    profileVersion: profile.version,
  };
}

export { normalizeRank, placementScore, dilutionScore, trafficScore, stabilityScore, relevanceScore };
