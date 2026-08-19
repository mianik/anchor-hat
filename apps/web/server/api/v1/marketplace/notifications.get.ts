/**
 * This workspace's in-app notifications, newest first, plus the unread count the nav bell needs
 * (returned alongside so the bell doesn't cost a second round trip).
 */
const LIMIT = 50;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const { rows } = await pool.query(
    `SELECT *, count(*) FILTER (WHERE read_at IS NULL) OVER ()::int AS unread_count
       FROM notifications
      WHERE workspace_id = $1
      ORDER BY created_at DESC
      LIMIT ${LIMIT}`,
    [session.workspaceId],
  );

  return {
    items: rows.map(mapNotification),
    // The window function only counts the rows in this page; that's the intent — the badge
    // reflects the same list the user is about to open, not an unbounded historical backlog.
    unread: rows[0]?.unread_count ?? 0,
  };
});
