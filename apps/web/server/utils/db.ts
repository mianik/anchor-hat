import { Pool } from 'pg';
import { useRuntimeConfig } from '#imports';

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
