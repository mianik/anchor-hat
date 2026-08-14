import { DataForSeoClient } from '../packages/core/src/providers/dataforseo.js';
import { generateMockReferringDomains } from '../packages/core/src/providers/mock-serp.js';
import { computeGapProspects } from '../packages/core/src/prospecting/gap.js';
import type { HandlerContext } from './handlers.js';
import {
  loadExistingReferrers, loadProject, md5, normalizeTargetDomain, setProspectStatus,
} from './prospect-common.js';

/** ≥2 common competitor links is the workflow's bar for "this site links to sites like mine". */
const MIN_COMPETITOR_LINKS = 2;
/** Bound the stored gap list — the final combined outreach list is capped at 300 anyway. */
const MAX_GAP_PROSPECTS = 200;

/**
 * `prospect.gap` — second link of the prospecting chain. Takes the top-5 selected
 * competitors, finds domains linking to at least two of them but not to the client
 * (ARCHITECTURE §6's "money query" — backlinks/domain_intersection when credentials exist,
 * the same selection rule over mock referrer lists otherwise), scores each with
 * packages/core/src/prospecting/gap.ts, and upserts them as prospects. Ends by enqueueing
 * `prospect.guest_posts`, which closes out the chain.
 */
export async function prospectGap(ctx: HandlerContext): Promise<void> {
  const project = await loadProject(ctx);
  // Reassert 'running': a retry after a transient failure would otherwise leave the UI
  // showing 'failed' while the chain is in fact still making progress.
  await setProspectStatus(ctx, project.id, 'running');

  try {
    const { rows: competitors } = await ctx.pool.query(
      `SELECT domain FROM competitors
        WHERE workspace_id = $1 AND project_id = $2 AND is_selected
        ORDER BY query_count DESC, best_position ASC NULLS LAST
        LIMIT 5`,
      [project.workspace_id, project.id],
    );
    if (competitors.length === 0) {
      throw new Error('no selected competitors — run prospect.competitors first');
    }
    const competitorDomains: string[] = competitors.map((c) => c.domain);

    const targetDomain = normalizeTargetDomain(project.target);
    const exclude = await loadExistingReferrers(ctx, project);
    exclude.add(targetDomain);
    for (const c of competitorDomains) exclude.add(c);

    const referrersByCompetitor = await fetchReferrers(ctx, project, competitorDomains, targetDomain);

    const prospects = computeGapProspects({
      referrersByCompetitor,
      exclude,
      minCompetitorLinks: MIN_COMPETITOR_LINKS,
    }).slice(0, MAX_GAP_PROSPECTS);

    for (const p of prospects) {
      await ctx.pool.query(
        `INSERT INTO prospects
           (workspace_id, project_id, domain, domain_hash, source, source_detail,
            domain_rank, competitor_links, attainability_score, opportunity_score)
         VALUES ($1, $2, $3, $4, 'competitor_intersection', $5::jsonb, $6, $7, $8, $9)
         ON CONFLICT (workspace_id, project_id, domain_hash) DO UPDATE SET
           source_detail = EXCLUDED.source_detail,
           domain_rank = EXCLUDED.domain_rank,
           competitor_links = EXCLUDED.competitor_links,
           attainability_score = EXCLUDED.attainability_score,
           opportunity_score = EXCLUDED.opportunity_score,
           updated_at = now()`,
        [project.workspace_id, project.id, p.domain, md5(p.domain),
          JSON.stringify({ competitors: p.competitors }),
          p.rank, p.competitorLinks, p.attainabilityScore, p.opportunityScore],
      );
    }

    await ctx.queue.enqueue(
      'prospect.guest_posts',
      { projectId: project.id },
      {
        workspaceId: project.workspace_id,
        estCostUsd: 0.03, // ~12 SERP requests
        dedupeKey: `prospect.guest_posts:${project.id}:${ctx.job.id}`,
      },
    );
  } catch (err) {
    await setProspectStatus(ctx, project.id, 'failed', err instanceof Error ? err.message : String(err));
    throw err;
  }
}

/**
 * competitor → who links to it. Real mode asks domain_intersection once (cheaper than five
 * referring-domains pulls) and unpacks its per-competitor entries back into lists, so both
 * modes flow through the same computeGapProspects selection rule.
 */
async function fetchReferrers(
  ctx: HandlerContext,
  project: { id: number; workspace_id: number },
  competitorDomains: string[],
  targetDomain: string,
): Promise<Map<string, Array<{ domain: string; rank: number | null }>>> {
  const referrersByCompetitor = new Map<string, Array<{ domain: string; rank: number | null }>>();
  for (const c of competitorDomains) referrersByCompetitor.set(c, []);

  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;

  if (!login || !password) {
    console.log(JSON.stringify({ evt: 'prospect_using_mock_referrers', projectId: project.id }));
    for (const c of competitorDomains) {
      referrersByCompetitor.set(
        c,
        generateMockReferringDomains(c).map((r) => ({ domain: r.domain, rank: r.rank })),
      );
    }
    return referrersByCompetitor;
  }

  const client = new DataForSeoClient(
    {
      login,
      password,
      maxCostPerCallUsd: Number(process.env.DATAFORSEO_MAX_COST_PER_CALL ?? 2),
      timeoutMs: Number(process.env.DATAFORSEO_TIMEOUT_MS ?? 60_000),
    },
    ctx.pool,
  );

  const targets: Record<string, string> = {};
  competitorDomains.forEach((domain, i) => { targets[String(i + 1)] = domain; });

  const result = await client.domainIntersection(
    targets,
    { workspaceId: project.workspace_id, projectId: project.id, jobId: ctx.job.id },
    { excludeTargets: [targetDomain], limit: 1000 },
  );

  // Live response shape: each item is { domain_intersection: { "<competitorKey>":
  // { target: <referring domain>, rank, ... } }, summary } — the referring domain repeats
  // inside every per-competitor entry, and the keys present say which competitors it links to.
  const items: Array<Record<string, any>> = result?.[0]?.items ?? [];
  for (const item of items) {
    const intersection: Record<string, any> = item.domain_intersection ?? {};
    const keys = Object.keys(intersection);
    const domain = String(intersection[keys[0] ?? '']?.target ?? '')
      .toLowerCase().replace(/^www\./, '');
    if (!domain) continue;
    const summaryRank = typeof item.summary?.rank === 'number' ? item.summary.rank : null;
    for (const key of keys) {
      const competitor = targets[key];
      if (!competitor) continue;
      const entryRank = typeof intersection[key]?.rank === 'number' ? intersection[key].rank : summaryRank;
      referrersByCompetitor.get(competitor)?.push({ domain, rank: entryRank });
    }
  }

  return referrersByCompetitor;
}
