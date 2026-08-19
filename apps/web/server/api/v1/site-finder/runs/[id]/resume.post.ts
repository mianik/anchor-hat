/**
 * Resumes a blocked (or failed) run from its cursor. Google blocks are the expected way a
 * scrape run ends early — workers/site-finder.ts stops at `next_keyword_index` rather than
 * retrying into the rate limit, so resuming is a deliberate user action once the block has
 * had time to clear.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid run id' });
  }

  const pool = usePg();
  const { rows: [run] } = await pool.query(
    `SELECT id, status, next_keyword_index, keyword_count
       FROM site_finder_runs WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!run) {
    throw createError({ statusCode: 404, statusMessage: 'run not found' });
  }
  if (run.status === 'queued' || run.status === 'running') {
    throw createError({ statusCode: 409, statusMessage: 'This run is already in progress.' });
  }
  if (run.status === 'done') {
    throw createError({ statusCode: 409, statusMessage: 'This run already finished.' });
  }

  const keywordIndex = Number(run.next_keyword_index);
  if (keywordIndex >= Number(run.keyword_count)) {
    throw createError({ statusCode: 409, statusMessage: 'Nothing left to resume — every keyword is done.' });
  }

  await pool.query(
    `UPDATE site_finder_runs SET status = 'queued', last_error = NULL WHERE id = $1`,
    [id],
  );
  await enqueueJob('site_finder.run', { runId: id, keywordIndex }, { workspaceId: session.workspaceId });

  return { ok: true, status: 'queued', resumedAtKeywordIndex: keywordIndex };
});
