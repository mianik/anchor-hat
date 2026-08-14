import type { Pool } from 'pg';

/**
 * DataForSEO SERP API client (Google organic, Live mode).
 *
 * Used for two prospecting inputs:
 *  - competitor discovery: who ranks top-10 for the project's keyword targets
 *  - guest-post footprints: `<keyword> "write for us"` style queries
 *
 * Same money rules as the backlinks client (dataforseo.ts): every call writes `api_usage`
 * and increments the workspace credit counter in one transaction, in a `finally` block,
 * because failed calls are frequently still billed. SERP Live is priced per request (depth
 * ≤ 100 organic results is one unit), not per row.
 */

const BASE_URL = 'https://api.dataforseo.com/v3';

/** Live regular endpoint, one unit per request at depth ≤ 100. */
const COST_PER_SERP_REQUEST = 0.002;

export interface SerpConfig {
  login: string;
  password: string;
  timeoutMs?: number;
}

export interface SerpUsageContext {
  workspaceId?: number | null;
  projectId?: number | null;
  jobId?: number | null;
}

/** One organic result. `position` is rank_absolute — ads and SERP features excluded. */
export interface SerpItem {
  domain: string;
  url: string;
  title: string | null;
  position: number;
}

export class SerpError extends Error {
  constructor(message: string, readonly statusCode: number, readonly taskStatus?: number) {
    super(message);
    this.name = 'SerpError';
  }
}

export class DataForSeoSerpClient {
  private auth: string;

  constructor(private cfg: SerpConfig, private pool: Pool) {
    this.auth = 'Basic ' + Buffer.from(`${cfg.login}:${cfg.password}`).toString('base64');
  }

  /**
   * Top organic results for a query. `depth` is capped at 100 (that's still one billing
   * unit); location/language default to US English until projects carry their own.
   */
  async organic(
    keyword: string,
    ctx: SerpUsageContext,
    opts: { depth?: number; locationCode?: number; languageCode?: string } = {},
  ): Promise<SerpItem[]> {
    const endpoint = '/serp/google/organic/live/regular';
    const startedAt = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs ?? 60_000);

    let status = 0;

    try {
      const res = await fetch(BASE_URL + endpoint, {
        method: 'POST',
        headers: { Authorization: this.auth, 'Content-Type': 'application/json' },
        body: JSON.stringify([{
          keyword,
          location_code: opts.locationCode ?? 2840, // United States
          language_code: opts.languageCode ?? 'en',
          depth: Math.min(opts.depth ?? 20, 100),
        }]),
        signal: controller.signal,
      });
      status = res.status;

      if (!res.ok) {
        throw new SerpError(`HTTP ${res.status} from ${endpoint}`, res.status);
      }

      const json: any = await res.json();
      const task = json?.tasks?.[0];
      if (!task || task.status_code !== 20000) {
        throw new SerpError(
          `task error ${task?.status_code}: ${task?.status_message ?? 'unknown'}`,
          200,
          task?.status_code,
        );
      }

      const items: Array<Record<string, any>> = task.result?.[0]?.items ?? [];
      return items
        .filter((i) => i.type === 'organic' && typeof i.domain === 'string')
        .map((i) => ({
          domain: String(i.domain).toLowerCase().replace(/^www\./, ''),
          url: String(i.url ?? ''),
          title: i.title ?? null,
          position: Number(i.rank_absolute ?? i.rank_group ?? 0),
        }));
    } finally {
      clearTimeout(timer);
      await this.recordUsage(endpoint, status, Date.now() - startedAt, ctx)
        .catch((e) => console.error('api_usage write failed', e));
    }
  }

  private async recordUsage(
    endpoint: string, statusCode: number, durationMs: number, ctx: SerpUsageContext,
  ): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO api_usage
           (workspace_id, project_id, job_id, provider, endpoint,
            request_count, row_count, cost_usd, status_code, duration_ms)
         VALUES ($1, $2, $3, 'dataforseo', $4, 1, 0, $5, $6, $7)`,
        [ctx.workspaceId ?? null, ctx.projectId ?? null, ctx.jobId ?? null,
         endpoint, COST_PER_SERP_REQUEST.toFixed(6), statusCode, durationMs],
      );
      if (ctx.workspaceId) {
        await client.query(
          `UPDATE workspaces SET credit_used_usd = credit_used_usd + $1 WHERE id = $2`,
          [COST_PER_SERP_REQUEST.toFixed(6), ctx.workspaceId],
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

export { COST_PER_SERP_REQUEST };
