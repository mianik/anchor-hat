export type Verdict = 'good' | 'neutral' | 'suspect' | 'toxic';

/**
 * Approximates packages/core/src/scoring/score.ts's verdict assignment using just the
 * stored quality/toxicity scores (no flag counts, since those live in `link_flags` and
 * aren't joined here). Good enough for list views; the authoritative verdict is whatever
 * the scoring engine computed at scoring time.
 */
export function deriveVerdict(qualityScore: number, toxicityScore: number): Verdict {
  if (toxicityScore >= 60) return 'toxic';
  if (toxicityScore >= 30) return 'suspect';
  if (qualityScore >= 55) return 'good';
  return 'neutral';
}
