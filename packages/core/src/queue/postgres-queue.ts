import type { Pool, PoolClient } from 'pg';

/**
 * Postgres-backed job queue.
 *
 * Why this exists: the API runs on Cloudflare Pages (request/response, no long-running
 * processes) and the worker runs as a persistent Node.js process on a VPS. Postgres is the
 * handoff between them — the API enqueues, the worker leases. No separate queue infra
 * (Redis/BullMQ/Cloudflare Queues) needed for v1; see ARCHITECTURE.md §9 for the swap path.
 *
 * Correctness rests on three things:
 *   1. `FOR UPDATE SKIP LOCKED` so two worker processes (or two ticks of the same one) never
 *      hand the same job to two leases.
 *   2. `lease_until` so a job whose worker crashed or was redeployed mid-flight is reclaimed,
 *      not lost.
 *   3. `dedupe_key` so re-enqueueing the same logical work is a no-op.
 */

export interface Job {
  id: number;
  workspaceId: number | null;
  queue: string;
  type: string;
  payload: Record<string, unknown>;
  attempts: number;
  maxAttempts: number;
  estCostUsd: number;
}

export interface EnqueueOptions {
  workspaceId?: number | null;
  queue?: string;
  priority?: number;
  runAfter?: Date;
  maxAttempts?: number;
  /** Estimated spend; the leaser refuses this job if the workspace is over cap. */
  estCostUsd?: number;
  /** Idempotency key — re-enqueueing with the same key is a no-op. */
  dedupeKey?: string;
}

export interface Queue {
  enqueue(type: string, payload: Record<string, unknown>, opts?: EnqueueOptions): Promise<number | null>;
  lease(queue: string, limit: number, leaseSeconds: number, workerId: string): Promise<Job[]>;
  complete(jobId: number): Promise<void>;
  fail(jobId: number, error: string): Promise<void>;
  reclaimExpired(): Promise<number>;
}

/** Exponential backoff with jitter, capped at 1h. Jitter avoids retry stampedes. */
function backoffSeconds(attempts: number): number {
  const base = Math.min(3600, 30 * Math.pow(2, attempts));
  return Math.round(base * (0.75 + Math.random() * 0.5));
}

export class PostgresQueue implements Queue {
  constructor(private pool: Pool) {}

  async enqueue(
    type: string,
    payload: Record<string, unknown>,
    opts: EnqueueOptions = {},
  ): Promise<number | null> {
    const sql = `
      INSERT INTO jobs
        (workspace_id, queue, type, payload, priority, run_after, max_attempts, est_cost_usd, dedupe_key)
      VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
      ON CONFLICT (dedupe_key) DO NOTHING
      RETURNING id`;
    const { rows } = await this.pool.query<{ id: number }>(sql, [
      opts.workspaceId ?? null,
      opts.queue ?? 'default',
      type,
      JSON.stringify(payload),
      opts.priority ?? 0,
      opts.runAfter ?? new Date(),
      opts.maxAttempts ?? 5,
      opts.estCostUsd ?? 0,
      opts.dedupeKey ?? null,
    ]);
    // no returned row means the dedupe key already existed
    return rows[0]?.id ?? null;
  }

  /**
   * Atomically lease up to `limit` runnable jobs.
   *
   * The credit check is inlined into the SELECT rather than done per-job in application
   * code — otherwise a burst of parallel leases can each pass a check that's stale by the
   * time they spend.
   */
  async lease(queue: string, limit: number, leaseSeconds: number, workerId: string): Promise<Job[]> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const { rows } = await client.query(
        `SELECT j.id, j.workspace_id, j.queue, j.type, j.payload,
                j.attempts, j.max_attempts, j.est_cost_usd
           FROM jobs j
           LEFT JOIN workspaces w ON w.id = j.workspace_id
          WHERE j.queue = $1
            AND j.status = 'queued'
            AND j.run_after <= now()
            AND (
                  j.workspace_id IS NULL
               OR j.est_cost_usd = 0
               OR w.credit_used_usd + j.est_cost_usd <= w.credit_cap_usd
            )
            AND (w.id IS NULL OR w.status = 'active')
          ORDER BY j.priority DESC, j.run_after ASC
          LIMIT $2
          FOR UPDATE OF j SKIP LOCKED`,
        [queue, limit],
      );

      if (rows.length === 0) {
        await client.query('COMMIT');
        return [];
      }

      const ids = rows.map((r) => r.id as number);
      await client.query(
        `UPDATE jobs
            SET status = 'leased',
                lease_until = now() + ($1 || ' seconds')::interval,
                leased_by = $2,
                attempts = attempts + 1
          WHERE id = ANY($3::bigint[])`,
        [leaseSeconds, workerId, ids],
      );

      await client.query('COMMIT');

      return rows.map((r) => ({
        id: r.id,
        workspaceId: r.workspace_id,
        queue: r.queue,
        type: r.type,
        payload: r.payload, // pg parses jsonb columns into JS objects already
        attempts: r.attempts,
        maxAttempts: r.max_attempts,
        estCostUsd: Number(r.est_cost_usd),
      }));
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async complete(jobId: number): Promise<void> {
    await this.pool.query(
      `UPDATE jobs SET status = 'done', lease_until = NULL, leased_by = NULL WHERE id = $1`,
      [jobId],
    );
  }

  /** Retries with backoff until max_attempts, then parks the job as `dead`. */
  async fail(jobId: number, error: string): Promise<void> {
    await this.pool.query(
      `UPDATE jobs
          SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'queued' END,
              run_after = CASE WHEN attempts >= max_attempts THEN run_after
                               ELSE now() + ($1 || ' seconds')::interval END,
              lease_until = NULL,
              leased_by = NULL,
              last_error = $2
        WHERE id = $3`,
      [backoffSeconds(1), error.slice(0, 1000), jobId],
    );
  }

  /**
   * Re-queue jobs whose worker crashed or was redeployed mid-flight. Run this at worker
   * startup and periodically while it's running.
   */
  async reclaimExpired(): Promise<number> {
    const { rowCount } = await this.pool.query(
      `UPDATE jobs
          SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'queued' END,
              lease_until = NULL,
              leased_by = NULL,
              last_error = COALESCE(last_error, 'lease expired: worker did not check in')
        WHERE status = 'leased' AND lease_until < now()`,
    );
    return rowCount ?? 0;
  }
}

export { backoffSeconds };
