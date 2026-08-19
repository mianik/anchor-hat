/** Recent Site Finder runs for the workspace, newest first — powers the run picker. */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const { rows } = await pool.query(
    `SELECT r.id, r.status, r.keyword_count, r.keywords_done, r.position_from, r.position_to,
            r.requests_made, r.created_at, r.finished_at, r.project_id,
            (SELECT count(*) FROM site_finder_results s WHERE s.run_id = r.id)::int AS result_count
       FROM site_finder_runs r
      WHERE r.workspace_id = $1
      ORDER BY r.created_at DESC
      LIMIT 25`,
    [session.workspaceId],
  );

  return rows.map((r) => ({
    id: Number(r.id),
    status: r.status,
    keywordCount: r.keyword_count,
    keywordsDone: r.keywords_done,
    positionFrom: r.position_from,
    positionTo: r.position_to,
    requestsMade: r.requests_made,
    resultCount: r.result_count,
    projectId: r.project_id != null ? Number(r.project_id) : null,
    createdAt: r.created_at,
    finishedAt: r.finished_at,
  }));
});
