/**
 * Keyword targets for a project: the current selection plus suggestions computed from
 * imported GSC performance data (top queries and top pages by clicks — the workflow's
 * "pick top 3 pages and keywords under those, or let the client pick").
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

  const { rows: selected } = await pool.query(
    `SELECT id, keyword, page, source, clicks, impressions, position
       FROM keyword_targets
      WHERE workspace_id = $1 AND project_id = $2
      ORDER BY clicks DESC NULLS LAST, id ASC`,
    [session.workspaceId, id],
  );

  // Rows can be query-only, page-only, or combined (see gsc-queries-import.post.ts), so
  // each suggestion list aggregates over the rows that carry its dimension.
  const { rows: topQueries } = await pool.query(
    `SELECT query,
            sum(clicks)::int AS clicks,
            sum(impressions)::int AS impressions,
            round(avg(position), 1) AS position
       FROM gsc_queries
      WHERE workspace_id = $1 AND project_id = $2 AND query IS NOT NULL
      GROUP BY query
      ORDER BY sum(clicks) DESC, sum(impressions) DESC
      LIMIT 15`,
    [session.workspaceId, id],
  );

  const { rows: topPages } = await pool.query(
    `SELECT page,
            sum(clicks)::int AS clicks,
            sum(impressions)::int AS impressions
       FROM gsc_queries
      WHERE workspace_id = $1 AND project_id = $2 AND page IS NOT NULL
      GROUP BY page
      ORDER BY sum(clicks) DESC, sum(impressions) DESC
      LIMIT 10`,
    [session.workspaceId, id],
  );

  return {
    selected: selected.map((r) => ({
      id: Number(r.id),
      keyword: r.keyword,
      page: r.page,
      source: r.source,
      clicks: r.clicks,
      impressions: r.impressions,
      position: r.position != null ? Number(r.position) : null,
    })),
    suggestions: {
      queries: topQueries.map((r) => ({
        query: r.query,
        clicks: r.clicks,
        impressions: r.impressions,
        position: r.position != null ? Number(r.position) : null,
      })),
      pages: topPages.map((r) => ({ page: r.page, clicks: r.clicks, impressions: r.impressions })),
    },
  };
});
