/**
 * Inbox: every conversation this workspace is a side of, newest activity first.
 *
 * The workspace appears as either side of a thread, so the WHERE clause is an OR over both
 * columns rather than a single tenant filter — and which side it is decides which read cursor
 * the unread count is measured against.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const { rows } = await pool.query(
    `SELECT t.id, t.subject_type, t.subject_id, t.subject_title, t.status,
            t.message_count, t.last_message_at, t.created_at,
            (t.owner_workspace_id = $1) AS is_owner,
            CASE WHEN t.owner_workspace_id = $1 THEN iw.name ELSE ow.name END AS counterparty,
            (SELECT m.body FROM marketplace_messages m
              WHERE m.thread_id = t.id ORDER BY m.created_at DESC LIMIT 1) AS last_body,
            (SELECT count(*) FROM marketplace_messages m
              WHERE m.thread_id = t.id
                AND m.sender_workspace_id <> $1
                AND m.created_at > COALESCE(
                      CASE WHEN t.owner_workspace_id = $1
                           THEN t.owner_last_read_at ELSE t.initiator_last_read_at END,
                      'epoch'::timestamptz))::int AS unread_count
       FROM marketplace_threads t
       JOIN workspaces ow ON ow.id = t.owner_workspace_id
       JOIN workspaces iw ON iw.id = t.initiator_workspace_id
      WHERE t.owner_workspace_id = $1 OR t.initiator_workspace_id = $1
      ORDER BY t.last_message_at DESC
      LIMIT 100`,
    [session.workspaceId],
  );

  return rows.map((r) => ({
    id: Number(r.id),
    subjectType: r.subject_type as 'listing' | 'request',
    subjectId: Number(r.subject_id),
    subjectTitle: r.subject_title,
    status: r.status,
    isOwner: r.is_owner,
    counterparty: r.counterparty,
    messageCount: r.message_count,
    unreadCount: r.unread_count,
    lastBody: r.last_body ? String(r.last_body).slice(0, 160) : null,
    lastMessageAt: r.last_message_at,
    createdAt: r.created_at,
  }));
});
