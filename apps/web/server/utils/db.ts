import { Pool, types } from 'pg';
import { useRuntimeConfig } from '#imports';

/**
 * Hand back `DATE` columns as the 'YYYY-MM-DD' string Postgres stored, not a Date.
 *
 * pg's default parser builds a Date at *local* midnight, which JSON-serializes to the previous
 * day for any server east of UTC — a marketplace deadline of 2026-10-01 reaching the browser as
 * "2026-09-30T18:00:00Z". These columns are calendar days with no time and no zone
 * (marketplace_requests.deadline, workspaces.credit_period_start); a string is what they are.
 * TIMESTAMPTZ columns are unaffected — they keep their instant-in-time parsing.
 */
types.setTypeParser(types.builtins.DATE, (value) => value);

/**
 * One pool per server process. On Cloudflare Pages this needs to become a
 * Hyperdrive-backed connection instead of a raw TCP pool (Workers don't keep a
 * process alive between requests the way this singleton assumes) — see
 * docs/ARCHITECTURE.md §1. Fine as-is for local dev and for the VPS worker,
 * which really is a persistent process.
 */
let pool: Pool | null = null;

export function usePg(): Pool {
  if (pool) return pool;
  const config = useRuntimeConfig();
  pool = new Pool({
    host: config.dbHost,
    port: Number(config.dbPort),
    user: config.dbUser,
    password: config.dbPassword,
    database: config.dbName,
    max: 10,
  });
  return pool;
}
