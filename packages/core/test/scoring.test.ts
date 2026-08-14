import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreLink } from '../src/scoring/score.js';
import type { LinkInput, ProjectContext } from '../src/scoring/types.js';

const NOW = new Date('2026-08-11T00:00:00Z');

const project: ProjectContext = {
  target: 'anchorhat.com',
  language: 'en',
  country: 'US',
  topicKeywords: ['seo', 'backlink', 'link building', 'marketing'],
  moneyTerms: ['buy backlinks', 'cheap seo services', 'best seo agency'],
};

/** A strong editorial link from an authoritative, relevant publisher. */
const goodLink: LinkInput = {
  urlFrom: 'https://searchengineland.com/guide-to-link-building',
  urlTo: 'https://anchorhat.com/services',
  domainFrom: 'searchengineland.com',
  tldFrom: 'com',
  anchor: 'a detailed link building guide',
  itemType: 'anchor',
  dofollow: true,
  isIndirectLink: false,
  semanticLocation: 'article',
  attributes: [],
  domainFromRank: 720,
  pageFromRank: 480,
  backlinkSpamScore: 0,
  pageFromExternalLinks: 14,
  pageFromStatusCode: 200,
  pageFromLanguage: 'en',
  pageFromTitle: 'The Complete Guide to Link Building and SEO',
  domainFromCountry: 'US',
  kwTop3: 12, kwTop10: 45, kwTop100: 900,
  urlToStatusCode: 200,
  isBroken: false,
  linksCount: 1, groupCount: 0,
  firstSeen: new Date('2022-01-01T00:00:00Z'),
  lastSeen: NOW,
  isLost: false,
};

/** Textbook PBN / link-farm placement. */
const toxicLink: LinkInput = {
  urlFrom: 'https://cheap-links-directory.xyz/page/447',
  urlTo: 'https://anchorhat.com/',
  domainFrom: 'cheap-links-directory.xyz',
  tldFrom: 'xyz',
  anchor: 'buy backlinks',
  itemType: 'anchor',
  dofollow: true,
  isIndirectLink: false,
  semanticLocation: 'footer',
  attributes: [],
  domainFromRank: 40,
  pageFromRank: 12,
  backlinkSpamScore: 78,
  pageFromExternalLinks: 430,
  pageFromStatusCode: 200,
  pageFromLanguage: 'en',
  pageFromTitle: 'Links Directory Page 447',
  domainFromCountry: 'US',
  kwTop3: 0, kwTop10: 0, kwTop100: 0,
  urlToStatusCode: 200,
  isBroken: false,
  linksCount: 1, groupCount: 900,
  firstSeen: new Date('2026-06-01T00:00:00Z'),
  lastSeen: NOW,
  isLost: false,
};

test('good editorial link scores high and stays clean', () => {
  const r = scoreLink(goodLink, project, { now: NOW });
  assert.equal(r.verdict, 'good', `expected good, got ${r.verdict} (q=${r.qualityScore})`);
  assert.ok(r.qualityScore > 55, `quality ${r.qualityScore} should exceed 55`);
  assert.ok(r.toxicityScore < 15, `toxicity ${r.toxicityScore} should be low`);
  assert.equal(r.flags.filter((f) => f.severity === 'high' || f.severity === 'critical').length, 0);
});

test('PBN link is flagged toxic with explainable reasons', () => {
  const r = scoreLink(toxicLink, project, { now: NOW, network: { subnetDomainCount: 22 } });
  assert.equal(r.verdict, 'toxic');
  assert.ok(r.toxicityScore >= 60, `toxicity ${r.toxicityScore} should be >= 60`);
  assert.ok(r.qualityScore < 15, `quality ${r.qualityScore} should be crushed by toxicity`);

  const codes = r.flags.map((f) => f.ruleCode);
  for (const expected of [
    'PROVIDER_SPAM_SCORE', 'LINK_FARM_OBL', 'SITEWIDE_BOILERPLATE',
    'DEINDEXED_OR_PBN', 'PBN_SUBNET_CLUSTER', 'EXACT_MATCH_MONEY_ANCHOR',
    'SPAM_TLD_LOW_AUTHORITY',
  ]) {
    assert.ok(codes.includes(expected), `expected flag ${expected}, got ${codes.join(', ')}`);
  }
  // every flag must carry a usable justification
  for (const f of r.flags) {
    assert.ok(f.reason.length > 30, `flag ${f.ruleCode} reason too thin`);
    assert.ok(Object.keys(f.evidence).length > 0, `flag ${f.ruleCode} has no evidence`);
  }
});

test('nofollow link loses equity but is not toxic', () => {
  const r = scoreLink({ ...goodLink, dofollow: false }, project, { now: NOW });
  assert.ok(r.toxicityScore < 15, 'nofollow alone is not toxic');
  assert.ok(r.qualityScore < scoreLink(goodLink, project, { now: NOW }).qualityScore);
});

test('disclosed sponsored link is info-only, not a penalty flag', () => {
  const r = scoreLink({ ...goodLink, attributes: ['sponsored'] }, project, { now: NOW });
  const f = r.flags.find((x) => x.ruleCode === 'PAID_LINK_ATTRIBUTE');
  assert.ok(f, 'expected PAID_LINK_ATTRIBUTE flag');
  assert.equal(f!.severity, 'info');
  assert.ok(r.verdict !== 'toxic');
});

test('missing optional data degrades gracefully instead of failing', () => {
  const sparse: LinkInput = {
    urlFrom: 'https://example.com/a',
    urlTo: 'https://anchorhat.com/',
    domainFrom: 'example.com',
    dofollow: true,
  };
  const r = scoreLink(sparse, project, { now: NOW });
  assert.ok(Number.isFinite(r.qualityScore));
  assert.ok(r.qualityScore >= 0 && r.qualityScore <= 100);
  assert.ok(Number.isFinite(r.toxicityScore));
});

test('scoring is deterministic', () => {
  const a = scoreLink(goodLink, project, { now: NOW });
  const b = scoreLink(goodLink, project, { now: NOW });
  assert.deepEqual(a, b);
});

test('toxicity has diminishing returns — never exceeds 100', () => {
  const r = scoreLink(toxicLink, project, {
    now: NOW,
    network: { subnetDomainCount: 200, anchorDomainCount: 500, totalReferringDomains: 600 },
  });
  assert.ok(r.toxicityScore <= 100);
  assert.ok(r.qualityScore >= 0);
});

test('anchor over-optimization needs a meaningful denominator', () => {
  // only 5 referring domains — ratio is not yet meaningful, rule must stay quiet
  const r = scoreLink(goodLink, project, {
    now: NOW,
    network: { anchorDomainCount: 5, totalReferringDomains: 5 },
  });
  assert.ok(!r.flags.some((f) => f.ruleCode === 'ANCHOR_OVER_OPTIMIZATION'));
});

test('numeric-label domain trips SPAM_DOMAIN_PATTERN', () => {
  const r = scoreLink({ ...goodLink, domainFrom: '222example.com' }, project, { now: NOW });
  const f = r.flags.find((x) => x.ruleCode === 'SPAM_DOMAIN_PATTERN');
  assert.ok(f, 'expected SPAM_DOMAIN_PATTERN');
  assert.equal(f!.evidence.pattern, 'numeric_label');
});

test('hyphen-stuffed domain trips SPAM_DOMAIN_PATTERN', () => {
  const r = scoreLink({ ...goodLink, domainFrom: 'example-app-roofing-something.app' }, project, { now: NOW });
  const f = r.flags.find((x) => x.ruleCode === 'SPAM_DOMAIN_PATTERN');
  assert.ok(f, 'expected SPAM_DOMAIN_PATTERN');
  assert.equal(f!.evidence.pattern, 'hyphen_stuffed');
});

test('a normal hyphenated brand domain does not trip SPAM_DOMAIN_PATTERN', () => {
  const r = scoreLink({ ...goodLink, domainFrom: 'search-engine-land.com' }, project, { now: NOW });
  assert.ok(!r.flags.some((f) => f.ruleCode === 'SPAM_DOMAIN_PATTERN'));
});

test('free hosting platform is flagged but stays medium, not toxic on its own', () => {
  const r = scoreLink({ ...goodLink, domainFrom: 'randomblog.blogspot.com' }, project, { now: NOW });
  const f = r.flags.find((x) => x.ruleCode === 'FREE_HOSTING_PLATFORM');
  assert.ok(f, 'expected FREE_HOSTING_PLATFORM');
  assert.equal(f!.severity, 'medium');
  assert.notEqual(r.verdict, 'toxic');
});

test('suspicious page title is flagged high', () => {
  const r = scoreLink({ ...goodLink, pageFromTitle: 'Buy Cheap Viagra Online Without Prescription' }, project, { now: NOW });
  const f = r.flags.find((x) => x.ruleCode === 'SUSPICIOUS_PAGE_TITLE');
  assert.ok(f, 'expected SUSPICIOUS_PAGE_TITLE');
  assert.equal(f!.severity, 'high');
});

test('templated title network needs the worker-computed cross-domain count', () => {
  const quiet = scoreLink(goodLink, project, { now: NOW });
  assert.ok(!quiet.flags.some((f) => f.ruleCode === 'TEMPLATED_TITLE_NETWORK'));

  const flagged = scoreLink(goodLink, project, { now: NOW, network: { titleSharedDomainCount: 5 } });
  const f = flagged.flags.find((x) => x.ruleCode === 'TEMPLATED_TITLE_NETWORK');
  assert.ok(f, 'expected TEMPLATED_TITLE_NETWORK');
  assert.equal(f!.evidence.domainsWithSameTitle, 5);
});
