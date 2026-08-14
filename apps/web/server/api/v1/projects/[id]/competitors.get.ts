/**
 * SERP competitors found for the project's keyword targets (workers/prospect-competitors.ts).
 * `isSelected` marks the top 5 the backlink gap run used.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();
  const { rows: [project] } = await pool.query(
    `SELECT id FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }

  const { rows } = await pool.query(
    `SELECT id, domain, source, serp_queries, query_count, best_position, domain_rank, is_selected
       FROM competitors
      WHERE workspace_id = $1 AND project_id = $2
      ORDER BY is_selected DESC, query_count DESC, best_position ASC NULLS LAST
      LIMIT 100`,
    [session.workspaceId, id],
  );

  return rows.map((r) => ({
    id: Number(r.id),
    domain: r.domain,
    source: r.source,
    serpQueries: r.serp_queries ?? {},
    queryCount: r.query_count,
    bestPosition: r.best_position,
    domainRank: r.domain_rank,
    isSelected: r.is_selected,
  }));
});
