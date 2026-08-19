/**
 * Triage one piece of feedback: new → reviewed → resolved, and back again.
 *
 * Super-admin only by way of the deny-by-default gate in
 * server/middleware/require-super-admin.ts — see list.get.ts for why there's no second check
 * here. `requireAuth` is still called, for the reviewer's identity rather than for access.
 *
 * Moving a row back to 'new' clears the review stamp instead of leaving a reviewer's name on
 * something nobody has reviewed since.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<{ id?: number; status?: string }>(event);

  const id = parseId(String(body?.id ?? ''), 'feedback id');
  if (!isFeedbackStatus(body?.status)) {
    throw createError({
      statusCode: 400,
      statusMessage: `status must be one of ${FEEDBACK_STATUSES.join(', ')}.`,
    });
  }
  const status = body.status;
  const handled = status !== 'new';

  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `UPDATE feedback
        SET status      = $2,
            reviewed_by = CASE WHEN $3 THEN $4::bigint ELSE NULL END,
            reviewed_at = CASE WHEN $3 THEN now() ELSE NULL END
      WHERE id = $1
      RETURNING *`,
    [id, status, handled, session.userId],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Feedback not found.' });

  return mapFeedback(row);
});
