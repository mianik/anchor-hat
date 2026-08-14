import { createHash } from 'node:crypto';
import { scoreLink } from '../packages/core/src/scoring/score.js';
import type { Flag, LinkInput, ProjectContext, ScoreResult } from '../packages/core/src/scoring/types.js';
import { DataForSeoClient, estimateCost } from '../packages/core/src/providers/dataforseo.js';
import { mapDataForSeoBacklinkItem } from '../packages/core/src/providers/dataforseo-mapper.js';
import { generateMockBacklinks } from '../packages/core/src/providers/mock-backlinks.js';
import type { HandlerContext } from './handlers.js';

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

function normalizeTitle(title: string | null | undefined): string {
  return (title ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

interface DomainAggregate {
  domain: string;
  domainRank: number | null;
  spamScore: number | null;
  scoredLinks: Array<{ link: LinkInput; score: ScoreResult }>;
  backlinksCount: number;
  dofollowCount: number;
  firstSeen: Date | null;
  quality: number;
  toxicity: number;
  flags: Flag[];
}

/**
 * `ingest.backlinks` — fetches a project's backlinks (real DataForSEO if credentials are
 * set, otherwise packages/core/src/providers/mock-backlinks.ts), scores every link, rolls
 * scores up to the referring-domain level (ARCHITECTURE.md §4 — referring_domains is the
 * primary analysis unit), and replaces that project's referring_domains/backlinks/link_flags
 * with the fresh results.
 *
 * A domain's quality/toxicity is its *worst* link's scores — one toxic backlink is enough to
 * put the domain in front of a human reviewer, even if its other links look fine. Flags are
 * the union across all of that domain's links, deduped by rule code.
 */
export async function ingestBacklinks(ctx: HandlerContext): Promise<void> {
  const projectId = ctx.job.payload.projectId;
  if (typeof projectId !== 'number') {
    throw new Error(`ingest.backlinks job ${ctx.job.id} is missing a numeric projectId in its payload`);
  }

  const { rows: [project] } = await ctx.pool.query(
    `SELECT id, workspace_id, target, name, country, language, topic_keywords
       FROM projects WHERE id = $1`,
    [projectId],
  );
  if (!project) throw new Error(`project ${projectId} not found`);

  await ctx.pool.query(`UPDATE projects SET scan_status = 'scanning' WHERE id = $1`, [projectId]);

  try {
    const { links, summary } = await fetchProfile(ctx, project);

    const projectContext: ProjectContext = {
      target: project.target,
      language: project.language,
      country: project.country,
      topicKeywords: Array.isArray(project.topic_keywords) ? project.topic_keywords : [],
      // No UI/column for this yet — money-anchor detection stays quiet until it exists.
      moneyTerms: [],
    };

    const network = computeNetworkAggregates(links);
    const byDomain = scoreAndGroupByDomain(links, projectContext, network);

    await ctx.pool.query(`DELETE FROM link_flags WHERE project_id = $1`, [projectId]);

    for (const agg of byDomain.values()) {
      const { rows: [rd] } = await ctx.pool.query(
        `INSERT INTO referring_domains
           (workspace_id, project_id, domain, domain_hash, domain_rank, spam_score,
            backlinks_count, dofollow_count, first_seen, quality_score, toxicity_score,
            scoring_profile_version, scored_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1, now())
         ON CONFLICT (workspace_id, project_id, domain_hash) DO UPDATE SET
           domain_rank = EXCLUDED.domain_rank,
           spam_score = EXCLUDED.spam_score,
           backlinks_count = EXCLUDED.backlinks_count,
           dofollow_count = EXCLUDED.dofollow_count,
           quality_score = EXCLUDED.quality_score,
           toxicity_score = EXCLUDED.toxicity_score,
           scoring_profile_version = 1,
           scored_at = now(),
           updated_at = now()
         RETURNING id`,
        [project.workspace_id, projectId, agg.domain, md5(agg.domain), agg.domainRank, agg.spamScore,
          agg.backlinksCount, agg.dofollowCount, agg.firstSeen, agg.quality, agg.toxicity],
      );

      for (const flag of agg.flags) {
        await ctx.pool.query(
          `INSERT INTO link_flags
             (workspace_id, project_id, subject_type, subject_id, rule_code, severity, weight,
              reason, evidence, profile_version)
           VALUES ($1, $2, 'referring_domain', $3, $4, $5, $6, $7, $8, 1)`,
          [project.workspace_id, projectId, rd.id, flag.ruleCode, flag.severity, flag.weight,
            flag.reason, JSON.stringify(flag.evidence)],
        );
      }

      for (const { link, score: linkScore } of agg.scoredLinks) {
        await ctx.pool.query(
          `INSERT INTO backlinks
             (workspace_id, project_id, referring_domain_id, link_hash, url_from, url_to,
              domain_from, anchor, item_type, dofollow, is_indirect_link, semantic_location,
              attributes, page_from_rank, domain_from_rank, backlink_spam_score,
              page_from_external_links, page_from_internal_links, page_from_status_code,
              page_from_language, page_from_title, kw_top3, kw_top10, kw_top100,
              url_to_status_code, is_broken, links_count, group_count, first_seen, prev_seen,
              last_seen, is_lost, quality_score, toxicity_score, scoring_profile_version, scored_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,
                   $23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,1,now())
           ON CONFLICT (workspace_id, project_id, link_hash) DO UPDATE SET
             page_from_rank = EXCLUDED.page_from_rank,
             domain_from_rank = EXCLUDED.domain_from_rank,
             backlink_spam_score = EXCLUDED.backlink_spam_score,
             quality_score = EXCLUDED.quality_score,
             toxicity_score = EXCLUDED.toxicity_score,
             scoring_profile_version = 1,
             scored_at = now(),
             updated_at = now()`,
          [project.workspace_id, projectId, rd.id, md5(`${link.urlFrom}|${link.urlTo}`),
            link.urlFrom, link.urlTo, link.domainFrom, link.anchor, link.itemType, link.dofollow,
            link.isIndirectLink ?? false, link.semanticLocation,
            link.attributes ? JSON.stringify(link.attributes) : null,
            link.pageFromRank, link.domainFromRank, link.backlinkSpamScore,
            link.pageFromExternalLinks, link.pageFromInternalLinks, link.pageFromStatusCode,
            link.pageFromLanguage, link.pageFromTitle, link.kwTop3, link.kwTop10, link.kwTop100,
            link.urlToStatusCode, link.isBroken ?? false, link.linksCount, link.groupCount,
            link.firstSeen, link.prevSeen, link.lastSeen, link.isLost ?? false,
            linkScore.qualityScore, linkScore.toxicityScore],
        );
      }
    }

    await ctx.pool.query(
      `UPDATE projects SET scan_status = 'done', last_synced_at = now(), last_scan_error = NULL,
              backlink_summary = $2::jsonb, summary_synced_at = now()
        WHERE id = $1`,
      [projectId, JSON.stringify(summary)],
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await ctx.pool.query(
      `UPDATE projects SET scan_status = 'failed', last_scan_error = $1 WHERE id = $2`,
      [message.slice(0, 500), projectId],
    );
    throw err;
  }
}

/**
 * Index-wide totals from the provider's summary endpoint — the honest headline numbers.
 * The detailed rows we store are a bounded working set (ARCHITECTURE §4); presenting a
 * working-set count as "your backlinks" is what makes us look wrong next to Semrush/Ahrefs,
 * whose dashboards lead with their index's totals.
 */
interface ProfileSummary {
  backlinks: number | null;
  referringDomains: number | null;
  referringMainDomains: number | null;
  referringIps: number | null;
  brokenBacklinks: number | null;
  rank: number | null;
  spamScore: number | null;
}

async function fetchProfile(
  ctx: HandlerContext,
  project: { id: number; workspace_id: number; target: string },
): Promise<{ links: LinkInput[]; summary: ProfileSummary }> {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;

  if (!login || !password) {
    console.log(JSON.stringify({ evt: 'ingest_using_mock_provider', projectId: project.id }));
    const links = generateMockBacklinks(project.target);
    return { links, summary: summarizeLinks(links) };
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
  const usageCtx = { workspaceId: project.workspace_id, projectId: project.id, jobId: ctx.job.id };

  // Summary first: 1 request, no per-row billing, and it's the number the user compares
  // against other tools — worth having even if the detailed pull below fails.
  const summaryResult = await client.summary(project.target, usageCtx);
  const s: Record<string, any> = summaryResult?.[0] ?? {};
  const summary: ProfileSummary = {
    backlinks: s.backlinks ?? null,
    referringDomains: s.referring_domains ?? null,
    referringMainDomains: s.referring_main_domains ?? null,
    referringIps: s.referring_ips ?? null,
    brokenBacklinks: s.broken_backlinks ?? null,
    rank: s.rank ?? null,
    spamScore: s.backlinks_spam_score ?? s.target_spam_score ?? null,
  };

  // First 200 referring domains free tier (product decision, not yet enforced here — billing
  // limiter is a later step) — capping the initial pull at 200 rows keeps early usage cheap
  // regardless: 200 rows = 200 * $0.000036 ≈ $0.007 on top of the $0.024 request fee.
  const result = await client.backlinks(project.target, usageCtx, { limit: 200 });
  const items: Array<Record<string, any>> = result?.[0]?.items ?? [];
  return { links: items.map(mapDataForSeoBacklinkItem), summary };
}

/** Mock-provider stand-in for the summary call, so the UI shape is identical either way. */
function summarizeLinks(links: LinkInput[]): ProfileSummary {
  const domains = new Set(links.map((l) => l.domainFrom));
  return {
    backlinks: links.length,
    referringDomains: domains.size,
    referringMainDomains: domains.size,
    referringIps: null,
    brokenBacklinks: links.filter((l) => l.isBroken).length,
    rank: null,
    spamScore: null,
  };
}

interface NetworkAggregates {
  totalReferringDomains: number;
  anchorDomainCounts: Map<string, number>;
  titleDomainCounts: Map<string, number>;
}

function computeNetworkAggregates(links: LinkInput[]): NetworkAggregates {
  const domainsByAnchor = new Map<string, Set<string>>();
  const domainsByTitle = new Map<string, Set<string>>();
  const allDomains = new Set<string>();

  for (const link of links) {
    allDomains.add(link.domainFrom);

    const anchor = (link.anchor ?? '').trim().toLowerCase();
    if (anchor) {
      if (!domainsByAnchor.has(anchor)) domainsByAnchor.set(anchor, new Set());
      domainsByAnchor.get(anchor)!.add(link.domainFrom);
    }

    const title = normalizeTitle(link.pageFromTitle);
    if (title) {
      if (!domainsByTitle.has(title)) domainsByTitle.set(title, new Set());
      domainsByTitle.get(title)!.add(link.domainFrom);
    }
  }

  const anchorDomainCounts = new Map<string, number>();
  for (const [anchor, domains] of domainsByAnchor) anchorDomainCounts.set(anchor, domains.size);

  const titleDomainCounts = new Map<string, number>();
  for (const [title, domains] of domainsByTitle) titleDomainCounts.set(title, domains.size);

  return { totalReferringDomains: allDomains.size, anchorDomainCounts, titleDomainCounts };
}

function networkFor(link: LinkInput, agg: NetworkAggregates) {
  const anchor = (link.anchor ?? '').trim().toLowerCase();
  const title = normalizeTitle(link.pageFromTitle);
  return {
    totalReferringDomains: agg.totalReferringDomains,
    anchorDomainCount: anchor ? agg.anchorDomainCounts.get(anchor) : undefined,
    titleSharedDomainCount: title ? agg.titleDomainCounts.get(title) : undefined,
    // subnetDomainCount needs IP-level data from a referring_networks call this codebase
    // doesn't make yet — PBN_SUBNET_CLUSTER simply won't fire until that's built.
  };
}

function scoreAndGroupByDomain(
  links: LinkInput[],
  project: ProjectContext,
  network: NetworkAggregates,
): Map<string, DomainAggregate> {
  const byDomain = new Map<string, DomainAggregate>();

  for (const link of links) {
    const result = scoreLink(link, project, { network: networkFor(link, network) });

    let agg = byDomain.get(link.domainFrom);
    if (!agg) {
      agg = {
        domain: link.domainFrom,
        domainRank: link.domainFromRank ?? null,
        spamScore: link.backlinkSpamScore ?? null,
        scoredLinks: [],
        backlinksCount: 0,
        dofollowCount: 0,
        firstSeen: link.firstSeen ?? null,
        quality: result.qualityScore,
        toxicity: result.toxicityScore,
        flags: [],
      };
      byDomain.set(link.domainFrom, agg);
    }

    agg.scoredLinks.push({ link, score: result });
    agg.backlinksCount++;
    if (link.dofollow) agg.dofollowCount++;
    if (link.firstSeen && (!agg.firstSeen || link.firstSeen < agg.firstSeen)) agg.firstSeen = link.firstSeen;

    // Worst-link-wins: one toxic backlink is enough to put the whole domain in front of a
    // human reviewer, even if every other link from it looks clean.
    if (result.toxicityScore > agg.toxicity) {
      agg.toxicity = result.toxicityScore;
      agg.quality = result.qualityScore;
    }

    for (const flag of result.flags) {
      if (!agg.flags.some((f) => f.ruleCode === flag.ruleCode)) agg.flags.push(flag);
    }
  }

  return byDomain;
}
