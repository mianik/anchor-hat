import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attainabilityScore, computeGapProspects, opportunityScore } from '../src/prospecting/gap.js';
import {
  generateMockGuestPostResults, generateMockReferringDomains, generateMockSerpTop,
} from '../src/providers/mock-serp.js';

function referrers(...domains: Array<[string, number | null]>) {
  return domains.map(([domain, rank]) => ({ domain, rank }));
}

test('gap: keeps only domains linking to at least minCompetitorLinks competitors', () => {
  const result = computeGapProspects({
    referrersByCompetitor: new Map([
      ['comp-a.com', referrers(['shared.com', 500], ['only-a.com', 700])],
      ['comp-b.com', referrers(['shared.com', 500], ['only-b.com', 650])],
      ['comp-c.com', referrers(['only-c.com', 600])],
    ]),
    exclude: new Set(),
    minCompetitorLinks: 2,
  });

  assert.equal(result.length, 1);
  assert.equal(result[0]!.domain, 'shared.com');
  assert.equal(result[0]!.competitorLinks, 2);
  assert.deepEqual(result[0]!.competitors, ['comp-a.com', 'comp-b.com']);
});

test('gap: excluded domains (already linking to the client) never become prospects', () => {
  const result = computeGapProspects({
    referrersByCompetitor: new Map([
      ['comp-a.com', referrers(['shared.com', 500], ['existing.com', 800])],
      ['comp-b.com', referrers(['shared.com', 500], ['existing.com', 800])],
    ]),
    exclude: new Set(['existing.com']),
  });

  assert.deepEqual(result.map((p) => p.domain), ['shared.com']);
});

test('gap: www prefix normalizes so the same referrer counts once per competitor', () => {
  const result = computeGapProspects({
    referrersByCompetitor: new Map([
      ['comp-a.com', referrers(['www.shared.com', 500])],
      ['comp-b.com', referrers(['shared.com', 500])],
    ]),
    exclude: new Set(),
  });

  assert.equal(result.length, 1);
  assert.equal(result[0]!.domain, 'shared.com');
  assert.equal(result[0]!.competitorLinks, 2);
});

test('gap: results are sorted by opportunity, more competitor links outranks fewer at equal rank', () => {
  const result = computeGapProspects({
    referrersByCompetitor: new Map([
      ['comp-a.com', referrers(['three.com', 400], ['two.com', 400])],
      ['comp-b.com', referrers(['three.com', 400], ['two.com', 400])],
      ['comp-c.com', referrers(['three.com', 400])],
    ]),
    exclude: new Set(),
  });

  assert.deepEqual(result.map((p) => p.domain), ['three.com', 'two.com']);
  assert.ok(result[0]!.opportunityScore > result[1]!.opportunityScore);
});

test('opportunity: log-normalized authority — low-rank gains matter more than high-rank gains', () => {
  const low = opportunityScore(150, 2) - opportunityScore(50, 2);
  const high = opportunityScore(900, 2) - opportunityScore(800, 2);
  assert.ok(low > high);
});

test('attainability: mid-authority beats both junk and untouchable domains', () => {
  assert.ok(attainabilityScore(400) > attainabilityScore(50));
  assert.ok(attainabilityScore(400) > attainabilityScore(950));
  assert.equal(attainabilityScore(null), 50);
});

test('mock serp: deterministic for the same keyword, top-10 by position', () => {
  const a = generateMockSerpTop('backlink analysis', 10);
  const b = generateMockSerpTop('backlink analysis', 10);
  assert.deepEqual(a, b);
  assert.equal(a.length, 10);
  assert.deepEqual(a.map((i) => i.position), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('mock serp: different keywords still share domains (competitor overlap exists)', () => {
  const a = new Set(generateMockSerpTop('backlink analysis', 10).map((i) => i.domain));
  const b = generateMockSerpTop('link building tools', 10).map((i) => i.domain);
  assert.ok(b.some((d) => a.has(d)), 'expected overlapping competitor domains across keywords');
});

test('mock referrers: enough overlap across competitors that the ≥2 gap rule fires', () => {
  const competitors = ['semrush.com', 'ahrefs.com', 'moz.com', 'backlinko.com', 'neilpatel.com'];
  const referrersByCompetitor = new Map(
    competitors.map((c) => [
      c,
      generateMockReferringDomains(c).map((r) => ({ domain: r.domain, rank: r.rank as number | null })),
    ]),
  );

  const result = computeGapProspects({ referrersByCompetitor, exclude: new Set() });
  assert.ok(result.length >= 5, `expected at least 5 gap prospects from mocks, got ${result.length}`);
  assert.ok(result.every((p) => p.competitorLinks >= 2));
});

test('mock guest posts: deterministic and plausible', () => {
  const a = generateMockGuestPostResults('seo tools "write for us"');
  const b = generateMockGuestPostResults('seo tools "write for us"');
  assert.deepEqual(a, b);
  assert.ok(a.length > 0);
});
