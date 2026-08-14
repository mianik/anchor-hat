/** Cross-project review queue — link_flags joined with the domain and project they're on. */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();
  const { rows } = await pool.query(`
    SELECT lf.id, lf.rule_code, lf.severity, lf.reason, lf.created_at,
           rd.domain, rd.quality_score, rd.toxicity_score,
           p.id AS project_id, p.name AS project_name
      FROM link_flags lf
      JOIN referring_domains rd ON rd.id = lf.subject_id AND lf.subject_type = 'referring_domain'
      JOIN projects p ON p.id = lf.project_id
     WHERE lf.workspace_id = $1
     ORDER BY lf.created_at DESC
  `, [session.workspaceId]);

  return rows.map((f) => ({
    id: f.id,
    projectId: f.project_id,
    projectLabel: f.project_name,
    domain: f.domain,
    ruleCode: f.rule_code,
    severity: f.severity,
    reason: f.reason,
    qualityScore: Number(f.quality_score ?? 0),
    toxicityScore: Number(f.toxicity_score ?? 0),
    flaggedAt: f.created_at,
  }));
});
