/** Project list with live-aggregated referring-domain counts (see ARCHITECTURE.md §4 — this
 * is why referring_domains, not backlinks, is what list views roll up). */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();
  const { rows } = await pool.query(`
    SELECT p.id, p.name, p.target, p.last_synced_at, p.scan_status,
           COUNT(rd.id)                                              AS referring_domain_count,
           COALESCE(SUM(rd.backlinks_count), 0)                      AS backlinks_count,
           COALESCE(ROUND(AVG(rd.quality_score)::numeric, 1), 0)     AS avg_quality,
           COUNT(*) FILTER (WHERE rd.toxicity_score >= 60)           AS toxic_count,
           COUNT(*) FILTER (WHERE rd.toxicity_score >= 30 AND rd.toxicity_score < 60) AS suspect_count
      FROM projects p
      LEFT JOIN referring_domains rd ON rd.project_id = p.id
     WHERE p.workspace_id = $1
     GROUP BY p.id
     ORDER BY p.created_at
  `, [session.workspaceId]);

  return rows.map((p) => ({
    id: p.id,
    name: p.name,
    target: p.target,
    lastSyncedAt: p.last_synced_at,
    scanStatus: p.scan_status,
    referringDomains: Number(p.referring_domain_count),
    backlinks: Number(p.backlinks_count),
    avgQuality: Number(p.avg_quality),
    toxicCount: Number(p.toxic_count),
    suspectCount: Number(p.suspect_count),
  }));
});
