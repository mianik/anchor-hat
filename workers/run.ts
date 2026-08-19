/**
 * Worker entry point — a persistent Node.js process, meant to run under pm2 or a systemd
 * unit on a VPS (see docs/ARCHITECTURE.md §1). There is no host reaping this process, so
 * unlike the old cPanel-cron design this is a plain infinite loop, not a single leased tick
 * that has to finish and exit inside a wall-clock budget.
 *
 * What it still needs to get right, now for different reasons:
 *   - graceful shutdown on SIGTERM/SIGINT, so a deploy/restart doesn't kill a job mid-write
 *     (handlers are idempotent regardless — see workers/handlers.ts — but finishing cleanly
 *     when possible is still better than relying on reclaim every time)
 *   - a per-queue advisory lock, so an overlapping deploy (old process still draining) can't
 *     end up leasing the same queue as the new one
 *   - periodic reclaim of jobs whose worker crashed or was killed without a clean shutdown
 */

import { Pool, Client } from 'pg';
import { PostgresQueue, type Job } from '../packages/core/src/queue/postgres-queue.js';
import { handlers } from './handlers.js';
import { closeBrowserFetcher } from './site-finder/fetch-serp-browser.js';

interface Args { queue: string; batch: number; pollIntervalMs: number; leaseSeconds: number }

function parseArgs(argv: string[]): Args {
  const get = (k: string, d: string) =>
    argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1] ?? d;
  return {
    queue: get('queue', 'default'),
    batch: Number(get('batch', '25')),
    pollIntervalMs: Number(get('poll-interval-ms', '5000')),
    leaseSeconds: Number(get('lease-seconds', '120')),
  };
}

/** Postgres advisory locks take a bigint key — derive one from the queue name. */
function lockKeyFor(queue: string): number {
  let hash = 0;
  for (let i = 0; i < queue.length; i++) {
    hash = (hash * 31 + queue.charCodeAt(i)) | 0;
  }
  return hash;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const workerId = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;

  const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    max: Number(process.env.DB_POOL_SIZE ?? 10),
  });

  // Advisory locks are session-scoped, so this needs its own dedicated connection held for
  // the life of the process — it can't come from the pool.
  const lockClient = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  await lockClient.connect();

  const lockKey = lockKeyFor(args.queue);
  const { rows: lockRows } = await lockClient.query<{ ok: boolean }>(
    'SELECT pg_try_advisory_lock($1) AS ok', [lockKey],
  );
  if (!lockRows[0]?.ok) {
    console.error(JSON.stringify({ evt: 'exit', reason: 'queue_already_locked', queue: args.queue }));
    await lockClient.end();
    await pool.end();
    process.exit(1);
  }

  const queue = new PostgresQueue(pool);
  let shuttingDown = false;
  let processed = 0;
  let failed = 0;

  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ evt: 'shutdown_requested', signal, queue: args.queue }));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  console.log(JSON.stringify({ evt: 'worker_started', queue: args.queue, worker: workerId }));

  // Jobs orphaned by a worker that died without a clean shutdown are the normal failure
  // mode here, not an edge case. Reclaim at startup and then periodically.
  const reclaimed = await queue.reclaimExpired();
  if (reclaimed > 0) console.log(JSON.stringify({ evt: 'reclaimed', count: reclaimed }));
  const reclaimInterval = setInterval(() => {
    queue.reclaimExpired().then((n) => {
      if (n > 0) console.log(JSON.stringify({ evt: 'reclaimed', count: n }));
    }).catch((err) => console.error(JSON.stringify({ evt: 'reclaim_error', err: String(err) })));
  }, 60_000);

  try {
    while (!shuttingDown) {
      const jobs = await queue.lease(args.queue, args.batch, args.leaseSeconds, workerId);

      if (jobs.length === 0) {
        await sleep(args.pollIntervalMs);
        continue;
      }

      for (const job of jobs) {
        if (shuttingDown) {
          // Leave it leased — it'll be reclaimed once lease_until passes, and re-run from
          // scratch by the next worker (handlers are idempotent by contract).
          break;
        }
        try {
          await runJob(job, pool, queue);
          await queue.complete(job.id);
          processed++;
        } catch (err) {
          failed++;
          const msg = err instanceof Error ? err.message : String(err);
          console.error(JSON.stringify({ evt: 'job_failed', id: job.id, type: job.type, err: msg }));
          await queue.fail(job.id, msg);
        }
      }
    }
  } finally {
    clearInterval(reclaimInterval);
    console.log(JSON.stringify({ evt: 'worker_stopped', queue: args.queue, processed, failed }));
    // The browser SERP fetcher keeps a Chromium process alive across jobs for speed, so the
    // worker owns closing it. Without this the browser outlives the worker and the next
    // start leaks another one.
    await closeBrowserFetcher().catch(() => { /* nothing was ever launched */ });
    await lockClient.query('SELECT pg_advisory_unlock($1)', [lockKey]).catch(() => {});
    await lockClient.end();
    await pool.end();
  }
}

async function runJob(job: Job, pool: Pool, queue: PostgresQueue): Promise<void> {
  const handler = handlers[job.type];
  if (!handler) throw new Error(`no handler registered for job type "${job.type}"`);
  await handler({ job, pool, queue });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
