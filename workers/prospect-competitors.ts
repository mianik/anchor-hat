import { generateMockSerpTop } from '../packages/core/src/providers/mock-serp.js';
import { COST_PER_SERP_REQUEST } from '../packages/core/src/providers/serp.js';
import type { HandlerContext } from './handlers.js';
import {
  loadKeywordTargets, loadProject, md5, normalizeTargetDomain, serpClientOrNull,
  setProspectStatus, usableSerpDomains,
} from './prospect-common.js';

/** At 20 results × MAX_KEYWORDS SERP calls this stays under a cent per run. */
const MAX_KEYWORDS = 5;
const TOP_N_PER_KEYWORD = 10;
const SELECTED_COMPETITORS = 5;

/**
 * `prospect.competitors` — first link of the prospecting chain. For each keyword target,
 * pulls the SERP top 10, aggregates the ranking domains into `competitors` (which queries
 * each domain ranks for, and how high), marks the top 5 as selected for the gap run, then
 * enqueues `prospect.gap`. The chain runs strictly sequentially so exactly one handler is
 * responsible for flipping prospect_status to done (the last one, prospect.guest_posts).
 */
export async function prospectCompetitors(ctx: HandlerContext): Promise<void> {
  const project = await loadProject(ctx);
  await setProspectStatus(ctx, project.id, 'running');

  try {
    const keywords = await loadKeywordTargets(ctx, project, MAX_KEYWORDS);
    if (keywords.length === 0) {
      throw new Error('no keyword targets selected — import GSC data and pick keywords first');
    }

    const targetDomain = normalizeTargetDomain(project.target);
    const client = serpClientOrNull(ctx);
    if (!client) {
      console.log(JSON.stringify({ evt: 'prospect_using_mock_serp', projectId: project.id }));
    }
    const usageCtx = { workspaceId: project.workspace_id, projectId: project.id, jobId: ctx.job.id };

    // domain → { keyword → best position }
    const byDomain = new Map<string, Map<string, number>>();
    for (const keyword of keywords) {
      const items = client
        ? await client.organic(keyword, usageCtx, { depth: 20 })
        : generateMockSerpTop(keyword, 20);
      for (const item of usableSerpDomains(items, targetDomain).slice(0, TOP_N_PER_KEYWORD)) {
        let queries = byDomain.get(item.domain);
        if (!queries) {
          queries = new Map();
          byDomain.set(item.domain, queries);
        }
        const prev = queries.get(keyword);
        if (prev == null || item.position < prev) queries.set(keyword, item.position);
      }
    }

    for (const [domain, queries] of byDomain) {
      const serpQueries = Object.fromEntries(queries);
      const bestPosition = Math.min(...queries.values());
      await ctx.pool.query(
        `INSERT INTO competitors
           (workspace_id, project_id, domain, domain_hash, source, serp_queries, query_count, best_position)
         VALUES ($1, $2, $3, $4, 'serp', $5::jsonb, $6, $7)
         ON CONFLICT (workspace_id, project_id, domain_hash) DO UPDATE SET
           serp_queries = EXCLUDED.serp_queries,
           query_count = EXCLUDED.query_count,
           best_position = EXCLUDED.best_position,
           updated_at = now()`,
        [project.workspace_id, project.id, domain, md5(domain),
          JSON.stringify(serpQueries), queries.size, bestPosition],
      );
    }

    // Top 5 by breadth (ranks for the most target keywords), position as tiebreak.
    await ctx.pool.query(
      `UPDATE competitors SET is_selected = false
        WHERE workspace_id = $1 AND project_id = $2 AND is_selected`,
      [project.workspace_id, project.id],
    );
    await ctx.pool.query(
      `UPDATE competitors SET is_selected = true
        WHERE id IN (
          SELECT id FROM competitors
           WHERE workspace_id = $1 AND project_id = $2
           ORDER BY query_count DESC, best_position ASC NULLS LAST, id ASC
           LIMIT $3
        )`,
      [project.workspace_id, project.id, SELECTED_COMPETITORS],
    );

    await ctx.queue.enqueue(
      'prospect.gap',
      { projectId: project.id },
      {
        workspaceId: project.workspace_id,
        // 1 domain_intersection request + up to 1000 rows (dataforseo.ts pricing)
        estCostUsd: 0.06,
        dedupeKey: `prospect.gap:${project.id}:${ctx.job.id}`,
      },
    );
  } catch (err) {
    await setProspectStatus(ctx, project.id, 'failed', err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/** For the enqueueing API route: SERP spend of one competitors run. */
export function estimateCompetitorsCost(): number {
  return MAX_KEYWORDS * COST_PER_SERP_REQUEST;
}
