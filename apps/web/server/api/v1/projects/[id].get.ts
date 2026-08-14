export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();

  const { rows: projectRows } = await pool.query(
    `SELECT id, name, target, last_synced_at, scan_status, last_scan_error,
            backlink_summary, summary_synced_at
       FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  const project = projectRows[0];
  if (!project) {
    // Same 404 whether the project doesn't exist or just isn't in this workspace — don't
    // confirm the id belongs to someone else.
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }

  // seen_in_gsc: the domain appears in the project's imported Search Console links export —
  // Google-confirmed ground truth layered over the provider index (gsc-import.post.ts).
  // gsc_links stores domains lowercased with leading www. stripped; match accordingly.
  const { rows: domainRows } = await pool.query(
    `SELECT rd.id, rd.domain, rd.domain_rank, rd.quality_score, rd.toxicity_score,
            rd.backlinks_count, rd.dofollow_count, rd.first_seen,
            EXISTS (
              SELECT 1 FROM gsc_links g
               WHERE g.workspace_id = $2 AND g.project_id = $1
                 AND g.domain = regexp_replace(lower(rd.domain), '^www\\.', '')
            ) AS seen_in_gsc
       FROM referring_domains rd
      WHERE rd.project_id = $1
      ORDER BY rd.quality_score ASC NULLS LAST`,
    [id, session.workspaceId],
  );

  const { rows: [gscAgg] } = await pool.query(
    `SELECT count(DISTINCT domain) AS domains, max(imported_at) AS last_import
       FROM gsc_links WHERE workspace_id = $2 AND project_id = $1`,
    [id, session.workspaceId],
  );

  // Domains Google reports that the provider index doesn't have — coverage the import adds.
  const { rows: gscOnlyRows } = await pool.query(
    `SELECT g.domain, count(*) FILTER (WHERE g.linking_page IS NOT NULL) AS linking_pages,
            max(g.last_crawled) AS last_crawled
       FROM gsc_links g
      WHERE g.workspace_id = $2 AND g.project_id = $1
        AND NOT EXISTS (
          SELECT 1 FROM referring_domains rd
           WHERE rd.project_id = $1
             AND regexp_replace(lower(rd.domain), '^www\\.', '') = g.domain
        )
      GROUP BY g.domain
      ORDER BY 2 DESC, g.domain
      LIMIT 100`,
    [id, session.workspaceId],
  );

  const { rows: flagRows } = await pool.query(
    `SELECT lf.id, lf.rule_code, lf.severity, lf.reason, lf.created_at,
            rd.domain, rd.quality_score, rd.toxicity_score
       FROM link_flags lf
       JOIN referring_domains rd ON rd.id = lf.subject_id AND lf.subject_type = 'referring_domain'
      WHERE lf.project_id = $1
      ORDER BY lf.created_at DESC`,
    [id],
  );

  return {
    project: {
      id: project.id,
      name: project.name,
      target: project.target,
      lastSyncedAt: project.last_synced_at,
      scanStatus: project.scan_status,
      lastScanError: project.last_scan_error,
      // Index-wide totals from the provider's summary endpoint — the number to compare
      // against Semrush/Ahrefs. referringDomains below is the analyzed working set.
      summary: project.backlink_summary ?? null,
      summarySyncedAt: project.summary_synced_at,
    },
    referringDomains: domainRows.map((d) => ({
      id: d.id,
      domain: d.domain,
      domainRank: d.domain_rank,
      qualityScore: Number(d.quality_score ?? 0),
      toxicityScore: Number(d.toxicity_score ?? 0),
      verdict: deriveVerdict(Number(d.quality_score ?? 0), Number(d.toxicity_score ?? 0)),
      backlinksCount: d.backlinks_count,
      dofollowCount: d.dofollow_count,
      firstSeen: d.first_seen,
      seenInGsc: d.seen_in_gsc,
    })),
    gsc: Number(gscAgg.domains) > 0
      ? {
          domains: Number(gscAgg.domains),
          lastImportAt: gscAgg.last_import,
          onlyInGsc: gscOnlyRows.map((g) => ({
            domain: g.domain,
            linkingPages: Number(g.linking_pages),
            lastCrawled: g.last_crawled,
          })),
        }
      : null,
    flags: flagRows.map((f) => ({
      id: f.id,
      ruleCode: f.rule_code,
      severity: f.severity,
      reason: f.reason,
      domain: f.domain,
      qualityScore: Number(f.quality_score ?? 0),
      toxicityScore: Number(f.toxicity_score ?? 0),
      flaggedAt: f.created_at,
    })),
  };
});
