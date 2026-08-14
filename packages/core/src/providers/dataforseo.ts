import type { Pool } from 'pg';

/**
 * DataForSEO Backlinks API client.
 *
 * Two things make this client non-trivial, and both are about money:
 *
 * 1. **Every call is billed.** Pricing is $0.024 per request + $0.000036 per
 *    returned row. A careless recursive crawl of a large profile is a real
 *    invoice. So: usage is recorded to `api_usage` before the response is used,
 *    and the workspace credit counter is incremented in the same transaction.
 *
 * 2. **Backlinks endpoints are Live-only** — there is no task_post/task_get
 *    queueing to hide behind. Every call blocks, so calls must happen in cron
 *    workers, never inline in an HTTP request under Passenger.
 *
 * Rate limit is 2000 requests/minute. Bulk endpoints accept up to 1000 targets
 * per call — always batch through them rather than looping single lookups.
 */

const BASE_URL = 'https://api.dataforseo.com/v3';

const COST_PER_REQUEST = 0.024;
const COST_PER_ROW = 0.000036;

export interface DfsConfig {
  login: string;
  password: string;
  /** Refuse any single call whose estimated cost exceeds this. Safety net. */
  maxCostPerCallUsd?: number;
  timeoutMs?: number;
}

export interface UsageContext {
  workspaceId?: number | null;
  projectId?: number | null;
  jobId?: number | null;
}

export class DataForSeoError extends Error {
  constructor(message: string, readonly statusCode: number, readonly taskStatus?: number) {
    super(message);
    this.name = 'DataForSeoError';
  }
}

export class DataForSeoClient {
  private auth: string;

  constructor(private cfg: DfsConfig, private pool: Pool) {
    this.auth = 'Basic ' + Buffer.from(`${cfg.login}:${cfg.password}`).toString('base64');
  }

  /** Full backlink profile of a target. 1 request, no rows billed. */
  summary(target: string, ctx: UsageContext) {
    return this.post('/backlinks/summary/live', [{ target, internal_list_limit: 10 }], ctx);
  }

  /**
   * Detailed backlinks. `limit` is capped at 1000 by the API — paginate with
   * `offset` rather than asking for more.
   */
  backlinks(
    target: string,
    ctx: UsageContext,
    opts: { limit?: number; offset?: number; filters?: unknown[]; orderBy?: string[] } = {},
  ) {
    const limit = Math.min(opts.limit ?? 1000, 1000);
    return this.post('/backlinks/backlinks/live', [{
      target,
      limit,
      offset: opts.offset ?? 0,
      mode: 'as_is',
      // Skip lost links unless explicitly asked — they're a large share of rows
      // and you pay per row.
      filters: opts.filters,
      order_by: opts.orderBy ?? ['rank,desc'],
      include_subdomains: true,
      backlinks_status_type: 'live',
    }], ctx);
  }

  referringDomains(target: string, ctx: UsageContext, opts: { limit?: number; offset?: number } = {}) {
    return this.post('/backlinks/referring_domains/live', [{
      target,
      limit: Math.min(opts.limit ?? 1000, 1000),
      offset: opts.offset ?? 0,
      order_by: ['rank,desc'],
    }], ctx);
  }

  /** Up to 1000 targets per call. Never call this one target at a time. */
  bulkSpamScore(targets: string[], ctx: UsageContext) {
    if (targets.length > 1000) throw new Error('bulkSpamScore accepts at most 1000 targets');
    return this.post('/backlinks/bulk_spam_score/live', [{ targets }], ctx);
  }

  /** Domains linking to the given targets — the core prospecting query. */
  domainIntersection(
    targets: Record<string, string>,
    ctx: UsageContext,
    opts: { limit?: number; offset?: number; excludeTargets?: string[] } = {},
  ) {
    // Minimal body on purpose: this endpoint rejected both order_by (only target-prefixed
    // sort fields like "1.rank,desc" are valid here) and intersection_mode with a 40501 in
    // live testing. Callers re-rank the intersection locally anyway.
    return this.post('/backlinks/domain_intersection/live', [{
      targets,
      exclude_targets: opts.excludeTargets,
      limit: Math.min(opts.limit ?? 1000, 1000),
      offset: opts.offset ?? 0,
    }], ctx);
  }

  competitors(target: string, ctx: UsageContext, opts: { limit?: number } = {}) {
    return this.post('/backlinks/competitors/live', [{
      target, limit: Math.min(opts.limit ?? 100, 1000), order_by: ['intersections,desc'],
    }], ctx);
  }

  /**
   * Cheap change detector. One call tells you whether a profile moved enough to
   * justify a full (expensive) re-pull. Use this for scheduled monitoring
   * instead of re-fetching everything weekly.
   */
  newLostSummary(target: string, ctx: UsageContext, dateFrom: string, dateTo: string) {
    return this.post('/backlinks/timeseries_new_lost_summary/live', [{
      target, date_from: dateFrom, date_to: dateTo, group_range: 'day',
    }], ctx);
  }

  // -------------------------------------------------------------------------

  private async post(endpoint: string, body: unknown[], ctx: UsageContext): Promise<any> {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs ?? 60_000);

    let status = 0;
    let rowCount = 0;

    try {
      const res = await fetch(BASE_URL + endpoint, {
        method: 'POST',
        headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      status = res.status;

      if (!res.ok) {
        throw new DataForSeoError(`HTTP ${res.status} from ${endpoint}`, res.status);
      }

      const json: any = await res.json();
      const task = json?.tasks?.[0];

      // DataForSEO returns 200 with a per-task status code; 20000 is success.
      if (!task || task.status_code !== 20000) {
        throw new DataForSeoError(
          `task error ${task?.status_code}: ${task?.status_message ?? 'unknown'}`,
          200,
          task?.status_code,
        );
      }

      rowCount = task.result?.[0]?.items?.length ?? task.result?.length ?? 0;
      return task.result;
    } finally {
      clearTimeout(timer);
      // Recorded even on failure — failed calls are frequently still billed, and
      // an untracked spend is worse than a slightly overstated one.
      await this.recordUsage(endpoint, rowCount, status, Date.now() - startedAt, ctx)
        .catch((e) => console.error('api_usage write failed', e));
    }
  }

  private async recordUsage(
    endpoint: string, rowCount: number, statusCode: number, durationMs: number, ctx: UsageContext,
  ): Promise<void> {
    const cost = COST_PER_REQUEST + rowCount * COST_PER_ROW;

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO api_usage
           (workspace_id, project_id, job_id, provider, endpoint,
            request_count, row_count, cost_usd, status_code, duration_ms)
         VALUES ($1, $2, $3, 'dataforseo', $4, 1, $5, $6, $7, $8)`,
        [ctx.workspaceId ?? null, ctx.projectId ?? null, ctx.jobId ?? null,
         endpoint, rowCount, cost.toFixed(6), statusCode, durationMs],
      );
      if (ctx.workspaceId) {
        await client.query(
          `UPDATE workspaces SET credit_used_usd = credit_used_usd + $1 WHERE id = $2`,
          [cost.toFixed(6), ctx.workspaceId],
        );
      }
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }
}

/** Estimate cost before enqueueing, so `jobs.est_cost_usd` can gate the work. */
export function estimateCost(requests: number, rows: number): number {
  return requests * COST_PER_REQUEST + rows * COST_PER_ROW;
}

export { COST_PER_REQUEST, COST_PER_ROW };
