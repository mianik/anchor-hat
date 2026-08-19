/**
 * One conversation, with its messages. Only the two sides of the thread can read it — a
 * moderator can't, either: approving a listing is a public-content decision, not a licence to
 * read private negotiations.
 *
 * Opening the thread advances the caller's read cursor, so this GET does write. That's
 * deliberate: "I opened it" is exactly the event that clears the unread badge, and a separate
 * mark-read call would just be a second round trip that the UI could forget to make.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'thread id');
  const pool = usePg();

  const { rows: [thread] } = await pool.query(
    `SELECT t.*, ow.name AS owner_name, iw.name AS initiator_name
       FROM marketplace_threads t
       JOIN workspaces ow ON ow.id = t.owner_workspace_id
       JOIN workspaces iw ON iw.id = t.initiator_workspace_id
      WHERE t.id = $1 AND (t.owner_workspace_id = $2 OR t.initiator_workspace_id = $2)`,
    [id, session.workspaceId],
  );
  if (!thread) throw createError({ statusCode: 404, statusMessage: 'Conversation not found.' });

  const isOwner = String(thread.owner_workspace_id) === String(session.workspaceId);

  const { rows: messages } = await pool.query(
    `SELECT m.id, m.sender_workspace_id, m.body, m.created_at, u.name AS sender_name
       FROM marketplace_messages m
       LEFT JOIN users u ON u.id = m.sender_user_id
      WHERE m.thread_id = $1
      ORDER BY m.created_at ASC
      LIMIT 500`,
    [id],
  );

  await pool.query(
    `UPDATE marketplace_threads
        SET ${isOwner ? 'owner_last_read_at' : 'initiator_last_read_at'} = now()
      WHERE id = $1`,
    [id],
  );

  return {
    id: Number(thread.id),
    subjectType: thread.subject_type as 'listing' | 'request',
    subjectId: Number(thread.subject_id),
    subjectTitle: thread.subject_title,
    status: thread.status,
    isOwner,
    counterparty: isOwner ? thread.initiator_name : thread.owner_name,
    messages: messages.map((m) => ({
      id: Number(m.id),
      mine: String(m.sender_workspace_id) === String(session.workspaceId),
      senderName: m.sender_name,
      body: m.body,
      createdAt: m.created_at,
    })),
  };
});
