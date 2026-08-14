import { generateMockGuestPostResults } from '../packages/core/src/providers/mock-serp.js';
import { opportunityScore, attainabilityScore } from '../packages/core/src/prospecting/gap.js';
import type { HandlerContext } from './handlers.js';
import {
  loadExistingReferrers, loadKeywordTargets, loadProject, md5, normalizeTargetDomain,
  serpClientOrNull, setProspectStatus, usableSerpDomains,
} from './prospect-common.js';

/**
 * The classic guest-post search footprints. Quoted so the SERP matches the exact phrase —
 * unquoted, "write for us" matches every page containing those three words somewhere.
 */
const FOOTPRINTS = ['"write for us"', '"guest post by"', '"submit a guest post"', '"contribute to"'];
const MAX_KEYWORDS = 3;
const TOP_N_PER_QUERY = 10;

/**
 * `prospect.guest_posts` — last link of the prospecting chain. Searches
 * `<keyword> <footprint>` for each keyword target, collects the ranking domains as
 * prospects with source='serp' (these accept guest posts by definition of the query, so
 * attainability is decent even without rank data). Being the chain's final handler, it —
 * and only it — flips prospect_status to 'done'.
 */
export async function prospectGuestPosts(ctx: HandlerContext): Promise<void> {
  const project = await loadProject(ctx);
  // Reassert 'running' — same reasoning as prospect-gap.ts: retries must un-stick a
  // transient 'failed' the moment the chain resumes.
  await setProspectStatus(ctx, project.id, 'running');

  try {
    const keywords = await loadKeywordTargets(ctx, project, MAX_KEYWORDS);
    if (keywords.length === 0) {
      throw new Error('no keyword targets selected — import GSC data and pick keywords first');
    }

    const targetDomain = normalizeTargetDomain(project.target);
    const exclude = await loadExistingReferrers(ctx, project);
    const client = serpClientOrNull(ctx);
    const usageCtx = { workspaceId: project.workspace_id, projectId: project.id, jobId: ctx.job.id };

    // domain → the footprint queries it surfaced for
    const byDomain = new Map<string, string[]>();
    for (const keyword of keywords) {
      for (const footprint of FOOTPRINTS) {
        const query = `${keyword} ${footprint}`;
        const items = client
          ? await client.organic(query, usageCtx, { depth: 10 })
          : generateMockGuestPostResults(query, 10);
        for (const item of usableSerpDomains(items, targetDomain).slice(0, TOP_N_PER_QUERY)) {
          if (exclude.has(item.domain)) continue;
          const queries = byDomain.get(item.domain) ?? [];
          if (!queries.includes(query)) queries.push(query);
          byDomain.set(item.domain, queries);
        }
      }
    }

    for (const [domain, queries] of byDomain) {
      // Explicitly-solicited guest posting is the most attainable channel there is; rank is
      // unknown from a SERP hit alone (a later enrichment pass can backfill it).
      const attainability = Math.min(90, attainabilityScore(null) + 15 * queries.length);
      const opportunity = Math.min(100, opportunityScore(null, 1) + 5 * queries.length);
      await ctx.pool.query(
        `INSERT INTO prospects
           (workspace_id, project_id, domain, domain_hash, source, source_detail,
            attainability_score, opportunity_score)
         VALUES ($1, $2, $3, $4, 'serp', $5::jsonb, $6, $7)
         ON CONFLICT (workspace_id, project_id, domain_hash) DO UPDATE SET
           source_detail = prospects.source_detail || EXCLUDED.source_detail,
           attainability_score = GREATEST(prospects.attainability_score, EXCLUDED.attainability_score),
           updated_at = now()`,
        [project.workspace_id, project.id, domain, md5(domain),
          JSON.stringify({ guestPostQueries: queries }), attainability, opportunity],
      );
    }

    await setProspectStatus(ctx, project.id, 'done');
  } catch (err) {
    await setProspectStatus(ctx, project.id, 'failed', err instanceof Error ? err.message : String(err));
    throw err;
  }
}
