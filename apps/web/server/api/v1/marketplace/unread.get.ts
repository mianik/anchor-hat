/**
 * Unread marketplace messages for the sidebar badge. Its own endpoint rather than a sum over
 * threads.get.ts: the badge renders on every page, and it has no business pulling 100 threads
 * with their last-message subqueries to display one integer.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const { rows: [row] } = await pool.query(
    `SELECT count(*)::int AS unread
       FROM marketplace_messages m
       JOIN marketplace_threads t ON t.id = m.thread_id
      WHERE m.sender_workspace_id <> $1
        AND (t.owner_workspace_id = $1 OR t.initiator_workspace_id = $1)
        AND m.created_at > COALESCE(
              CASE WHEN t.owner_workspace_id = $1
                   THEN t.owner_last_read_at ELSE t.initiator_last_read_at END,
              'epoch'::timestamptz)`,
    [session.workspaceId],
  );

  return { unread: row?.unread ?? 0 };
});
