/**
 * Kicks off a backlink scan: enqueues `ingest.backlinks` (workers/ingest-backlinks.ts) and
 * marks the project `queued`. The actual fetch/score/store work happens in the VPS worker —
 * this route just enqueues and returns, matching the "API never calls a paid provider
 * inline" rule (ARCHITECTURE.md §3).
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();
  const { rows: [project] } = await pool.query(
    `SELECT id, scan_status FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }
  if (project.scan_status === 'queued' || project.scan_status === 'scanning') {
    throw createError({ statusCode: 409, statusMessage: 'A scan is already in progress for this project.' });
  }

  await pool.query(`UPDATE projects SET scan_status = 'queued', last_scan_error = NULL WHERE id = $1`, [id]);

  // First 200 rows: $0.024/request + 200 * $0.000036/row (see packages/core/src/providers/
  // dataforseo.ts) — a nominal estimate for the credit-cap check the worker's leasing query
  // does, not a bill (the mock provider workers/ingest-backlinks.ts falls back to without
  // real DataForSEO credentials spends nothing).
  await enqueueJob('ingest.backlinks', { projectId: id }, { workspaceId: session.workspaceId, estCostUsd: 0.031 });

  return { ok: true, scanStatus: 'queued' };
});
