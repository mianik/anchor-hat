import type { SerpItem } from './serp.js';

/**
 * Stand-ins for real SERP and referring-domain calls — used by the prospect.* handlers
 * (workers/prospect-*.ts) whenever DATAFORSEO_LOGIN/PASSWORD aren't set, same convention as
 * mock-backlinks.ts. Deterministic (seeded by the input string) so re-runs are idempotent
 * and tests can assert on output, and deliberately overlapping: different keywords surface
 * many of the same competitor domains, and different competitors share referring domains —
 * without that overlap the gap analysis ("linked from ≥2 competitors") would never fire in dev.
 */

/** djb2 — stable tiny string hash, good enough to seed a PRNG. */
function hash(value: string): number {
  let h = 5381;
  for (let i = 0; i < value.length; i++) h = ((h << 5) + h + value.charCodeAt(i)) >>> 0;
  return h;
}

/** mulberry32 — deterministic PRNG. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Shared pool of plausible SERP competitors — subsets overlap across keywords. */
const COMPETITOR_POOL = [
  'semrush.com', 'ahrefs.com', 'moz.com', 'backlinko.com', 'searchenginejournal.com',
  'neilpatel.com', 'searchengineland.com', 'wordstream.com', 'hubspot.com', 'seobility.net',
  'majestic.com', 'seranking.com', 'mangools.com', 'linkody.com', 'monitorbacklinks.com',
];

export function generateMockSerpTop(keyword: string, depth = 10): SerpItem[] {
  const rand = rng(hash(keyword.toLowerCase().trim()));
  const pool = [...COMPETITOR_POOL].sort(() => rand() - 0.5);
  return pool.slice(0, Math.min(depth, pool.length)).map((domain, i) => ({
    domain,
    url: `https://${domain}/blog/${keyword.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-')}`,
    title: `${keyword} — guide`,
    position: i + 1,
  }));
}

/** Blog-ish domains for guest-post footprint queries; a few repeat across footprints. */
const GUEST_POST_POOL = [
  'bloggingwizard.com', 'smartblogger.com', 'copyblogger.com', 'problogger.com',
  'contentmarketinginstitute.com', 'convinceandconvert.com', 'marketingprofs.com',
  'growthbadger.com', 'bloggerspassion.com', 'masterblogging.com', 'writersincharge.com',
  'guestposttracker.com',
];

export function generateMockGuestPostResults(query: string, depth = 10): SerpItem[] {
  const rand = rng(hash(query.toLowerCase().trim()));
  const pool = [...GUEST_POST_POOL].sort(() => rand() - 0.5);
  return pool.slice(0, Math.min(depth, pool.length)).map((domain, i) => ({
    domain,
    url: `https://${domain}/write-for-us`,
    title: `Write for us — ${domain}`,
    position: i + 1,
  }));
}

export interface MockReferringDomain {
  domain: string;
  rank: number; // 0..1000, DataForSEO-style
  backlinks: number;
}

/**
 * Shared pool of "who links to SEO tools" domains. Each competitor deterministically links
 * from ~60% of the pool, so most pool domains end up linking to ≥2 of any 5 competitors.
 */
const REFERRER_POOL = [
  'techcrunch.com', 'thenextweb.com', 'venturebeat.com', 'entrepreneur.com', 'forbes.com',
  'inc.com', 'fastcompany.com', 'mashable.com', 'readwrite.com', 'business2community.com',
  'socialmediaexaminer.com', 'digitalmarketer.com', 'crazyegg.com', 'kissmetrics.io',
  'unbounce.com', 'wpbeginner.com', 'elegantthemes.com', 'kinsta.com', 'wpmudev.com',
  'shoutmeloud.com', 'madlemmings.com', 'bloggingtips.com', 'seoroundtable.com',
  'searchmetrics.com', 'onely.com', 'sitechecker.pro', 'websiteplanet.com', 'g2.com',
  'capterra.com', 'producthunt.com', 'saashub.com', 'alternativeto.net', 'slant.co',
  'stackshare.io', 'medium.com', 'dev.to', 'hashnode.com', 'indiehackers.com',
  'growthhackers.com', 'zapier.com',
];

export function generateMockReferringDomains(competitorDomain: string): MockReferringDomain[] {
  const rand = rng(hash(competitorDomain.toLowerCase().trim()));
  return REFERRER_POOL
    .filter(() => rand() < 0.6)
    .map((domain) => ({
      domain,
      rank: 100 + Math.floor(rand() * 800),
      backlinks: 1 + Math.floor(rand() * 12),
    }));
}
