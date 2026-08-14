/**
 * Prospect triage: qualify (shortlist for outreach), reject, or reset to new. Contacted/
 * replied/won transitions belong to the outreach stage and are set by its handlers, not
 * this route.
 */

interface Body {
  status?: string;
  rejectedReason?: string;
}

const ALLOWED = new Set(['new', 'qualified', 'rejected']);

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid prospect id' });
  }

  const body = await readBody<Body>(event);
  if (!body?.status || !ALLOWED.has(body.status)) {
    throw createError({ statusCode: 400, statusMessage: `status must be one of: ${[...ALLOWED].join(', ')}` });
  }

  const pool = usePg();
  const { rows: [updated] } = await pool.query(
    `UPDATE prospects
        SET status = $3,
            rejected_reason = CASE WHEN $3 = 'rejected' THEN $4 ELSE NULL END
      WHERE id = $1 AND workspace_id = $2
      RETURNING id, status`,
    [id, session.workspaceId, body.status, body.rejectedReason?.slice(0, 255) ?? null],
  );
  if (!updated) {
    throw createError({ statusCode: 404, statusMessage: 'prospect not found' });
  }

  return { ok: true, id: Number(updated.id), status: updated.status };
});
