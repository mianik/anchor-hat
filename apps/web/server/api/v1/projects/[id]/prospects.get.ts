/**
 * The project's prospect list, ranked by opportunity. Hard-capped at 300 rows — the
 * workflow's final outreach list is "300 or below", so the API never returns more than a
 * client should be contacting.
 */
const LIST_CAP = 300;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();
  const { rows: [project] } = await pool.query(
    `SELECT id, prospect_status, last_prospect_error FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }

  const { rows } = await pool.query(
    `SELECT id, domain, source, source_detail, domain_rank, competitor_links,
            attainability_score, opportunity_score, status
       FROM prospects
      WHERE workspace_id = $1 AND project_id = $2 AND status <> 'rejected'
      ORDER BY opportunity_score DESC NULLS LAST, competitor_links DESC, id ASC
      LIMIT $3`,
    [session.workspaceId, id, LIST_CAP],
  );

  const { rows: [counts] } = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'qualified')::int AS qualified,
            count(*) FILTER (WHERE status = 'rejected')::int AS rejected
       FROM prospects WHERE workspace_id = $1 AND project_id = $2`,
    [session.workspaceId, id],
  );

  return {
    prospectStatus: project.prospect_status,
    lastProspectError: project.last_prospect_error,
    counts,
    listCap: LIST_CAP,
    prospects: rows.map((r) => ({
      id: Number(r.id),
      domain: r.domain,
      source: r.source,
      sourceDetail: r.source_detail ?? {},
      domainRank: r.domain_rank,
      competitorLinks: r.competitor_links,
      attainability: r.attainability_score != null ? Number(r.attainability_score) : null,
      opportunity: r.opportunity_score != null ? Number(r.opportunity_score) : null,
      status: r.status,
    })),
  };
});
