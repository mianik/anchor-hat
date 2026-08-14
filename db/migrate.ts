/**
 * Minimal migration runner: applies db/migrations/*.sql in filename order, tracking what's
 * already applied in the `schema_migrations` table (created by 001_init.sql itself, so a
 * fresh database bootstraps in one pass).
 *
 * Usage: node dist/db/migrate.js up
 */

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

async function up(): Promise<void> {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  await client.connect();

  try {
    const hasTable = await client.query(
      `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS exists`,
    );
    const applied = new Set<string>();
    if (hasTable.rows[0]?.exists) {
      const { rows } = await client.query<{ version: string }>('SELECT version FROM schema_migrations');
      for (const row of rows) applied.add(row.version);
    }

    const files = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      if (applied.has(file)) {
        console.log(`skip  ${file} (already applied)`);
        continue;
      }
      const sql = readFileSync(join(migrationsDir, file), 'utf8');
      console.log(`apply ${file}`);
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING`,
          [file],
        );
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    console.log('done');
  } finally {
    await client.end();
  }
}

const command = process.argv[2];
if (command !== 'up') {
  console.error('usage: node dist/db/migrate.js up');
  process.exit(1);
}

up().catch((err) => {
  console.error(err);
  process.exit(1);
});
