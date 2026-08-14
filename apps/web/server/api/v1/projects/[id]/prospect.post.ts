/**
 * Kicks off the prospecting chain: enqueues `prospect.competitors`, which chains into
 * `prospect.gap` and then `prospect.guest_posts` on the worker (each handler enqueues the
 * next — see workers/prospect-*.ts). Same enqueue-and-return shape as scan.post.ts; the UI
 * polls projects.prospect_status.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();
  const { rows: [project] } = await pool.query(
    `SELECT id, prospect_status,
            (SELECT count(*) FROM keyword_targets kt
              WHERE kt.workspace_id = $2 AND kt.project_id = projects.id) AS keyword_count
       FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }
  if (Number(project.keyword_count) === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Pick keyword targets first — competitor discovery runs off them.',
    });
  }
  if (project.prospect_status === 'queued' || project.prospect_status === 'running') {
    throw createError({ statusCode: 409, statusMessage: 'A prospecting run is already in progress.' });
  }

  await pool.query(
    `UPDATE projects SET prospect_status = 'queued', last_prospect_error = NULL WHERE id = $1`,
    [id],
  );

  // ~5 SERP requests at $0.002 (workers/prospect-competitors.ts); the follow-up jobs in the
  // chain carry their own estimates when they're enqueued.
  await enqueueJob('prospect.competitors', { projectId: id }, { workspaceId: session.workspaceId, estCostUsd: 0.01 });

  return { ok: true, prospectStatus: 'queued' };
});
