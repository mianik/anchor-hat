/**
 * Mark notifications read. `{ ids: [...] }` for specific ones, or an empty body for "all" —
 * opening the panel is itself the acknowledgement, so the UI uses the latter.
 *
 * The workspace_id predicate is what stops one workspace clearing another's badge by guessing
 * ids; it isn't optional even though ids are opaque.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<{ ids?: unknown }>(event).catch(() => ({ ids: undefined }));

  const ids = Array.isArray(body?.ids)
    ? body.ids.map(Number).filter((n) => Number.isInteger(n) && n > 0)
    : null;

  const pool = usePg();
  const { rowCount } = await pool.query(
    `UPDATE notifications
        SET read_at = now()
      WHERE workspace_id = $1
        AND read_at IS NULL
        AND ($2::bigint[] IS NULL OR id = ANY($2))`,
    [session.workspaceId, ids && ids.length ? ids : null],
  );

  return { marked: rowCount ?? 0 };
});
