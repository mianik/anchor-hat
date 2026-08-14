/**
 * One-shot live check of the DataForSEO integration — run this once after putting real
 * DATAFORSEO_LOGIN/PASSWORD into .env, before trusting real scans:
 *
 *   npm run verify:dataforseo -- yourdomain.com
 *
 * Makes a single `backlinks/backlinks/live` call with limit=10 (≈ $0.024 + 10 rows ≈ $0.025),
 * then prints the raw first item alongside what dataforseo-mapper.ts made of it, and lists
 * every documented field name the mapper expected but the live response didn't contain.
 * The mapper's header carries an UNVERIFIED caveat until this has been run clean once —
 * remove the caveat when it has.
 *
 * Usage is recorded to api_usage like any other call (workspace_id NULL — this is an
 * operator action, not tenant spend), so the DB from .env must be reachable.
 */

import { Pool } from 'pg';
import { DataForSeoClient } from '../packages/core/src/providers/dataforseo.js';
import { mapDataForSeoBacklinkItem } from '../packages/core/src/providers/dataforseo-mapper.js';

// Top-level raw fields the mapper reads (ranked_keywords_info.* checked separately).
const EXPECTED_FIELDS = [
  'url_from', 'url_to', 'domain_from', 'anchor', 'item_type', 'dofollow',
  'is_indirect_link', 'semantic_location', 'attributes', 'domain_from_rank',
  'page_from_rank', 'backlink_spam_score', 'page_from_external_links',
  'page_from_internal_links', 'page_from_status_code', 'page_from_language',
  'page_from_title', 'domain_from_country', 'ranked_keywords_info',
  'url_to_status_code', 'is_broken', 'links_count', 'group_count',
  'first_seen', 'prev_seen', 'last_seen', 'is_lost',
];

async function main(): Promise<void> {
  const target = process.argv[2];
  if (!target) {
    console.error('usage: npm run verify:dataforseo -- <domain>');
    process.exit(1);
  }

  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) {
    console.error('DATAFORSEO_LOGIN / DATAFORSEO_PASSWORD are not set — fill them in .env first.');
    process.exit(1);
  }

  const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    max: 2,
  });

  const client = new DataForSeoClient(
    { login, password, timeoutMs: Number(process.env.DATAFORSEO_TIMEOUT_MS ?? 60_000) },
    pool,
  );

  try {
    console.log(`Fetching 10 live backlinks for ${target} (≈ $0.025)…\n`);
    const result = await client.backlinks(target, {}, { limit: 10 });
    const items: Array<Record<string, any>> = result?.[0]?.items ?? [];

    if (items.length === 0) {
      console.log('Call succeeded but returned zero backlinks — try a domain with a known profile.');
      return;
    }

    const raw = items[0]!;
    console.log('=== raw first item ===');
    console.log(JSON.stringify(raw, null, 2));
    console.log('\n=== mapped LinkInput ===');
    console.log(JSON.stringify(mapDataForSeoBacklinkItem(raw), null, 2));

    const missing = EXPECTED_FIELDS.filter((f) => !(f in raw));
    const unexpected = Object.keys(raw).filter((f) => !EXPECTED_FIELDS.includes(f));
    console.log('\n=== field check (against the first item) ===');
    console.log(missing.length === 0
      ? 'All fields the mapper reads are present.'
      : `Mapper expects these fields but the response lacks them: ${missing.join(', ')}`);
    if (unexpected.length > 0) {
      console.log(`Response fields the mapper ignores (informational): ${unexpected.join(', ')}`);
    }

    console.log(`\n${items.length} items returned. If the mapped output above looks right, `
      + 'remove the UNVERIFIED caveat from packages/core/src/providers/dataforseo-mapper.ts.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
