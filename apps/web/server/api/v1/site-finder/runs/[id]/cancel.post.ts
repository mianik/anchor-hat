/**
 * Stops a run. Results collected so far are kept.
 *
 * Two things happen, and both are needed:
 *   1. The run is marked `cancelled`. The worker re-checks this at the top of every keyword
 *      job (workers/site-finder.ts), which is what stops a continuation that is already
 *      mid-flight or leased.
 *   2. The *queued* continuation job is deleted. Without this, stopping is only cosmetic
 *      until the worker gets around to leasing a job it will immediately discard — with a
 *      slow poll and a long keyword that is a visible delay between pressing Stop and the
 *      run actually being idle. Deleting the row makes it immediate.
 *
 * Only `queued` jobs are deleted. A leased job is being executed right now and its row is
 * how the runner reports completion; the status check is what stops that one.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid run id' });
  }

  const pool = usePg();
  const { rows: [updated] } = await pool.query(
    `UPDATE site_finder_runs
        SET status = 'cancelled', finished_at = now()
      WHERE id = $1 AND workspace_id = $2 AND status IN ('queued','running','blocked')
      RETURNING id, status`,
    [id, session.workspaceId],
  );
  if (!updated) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Run not found, or it already finished.',
    });
  }

  const { rowCount } = await pool.query(
    `DELETE FROM jobs
      WHERE workspace_id = $1
        AND type = 'site_finder.run'
        AND status = 'queued'
        AND (payload->>'runId')::bigint = $2`,
    [session.workspaceId, id],
  );

  return { ok: true, status: updated.status, cancelledJobs: rowCount ?? 0 };
});
