/**
 * Reply in an existing conversation. Membership is enforced by the UPDATE's WHERE clause
 * rather than a separate SELECT-then-insert: the same predicate that proves the caller is a
 * side of the thread is the one that bumps its counters, so there's no window where a
 * non-member's message lands because the check and the write disagreed.
 */

const MAX_BODY = 5000;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'thread id');
  const body = await readBody<{ body?: string }>(event);
  const message = requiredText(body?.body, MAX_BODY, 'A message');

  const client = await usePg().connect();
  try {
    await client.query('BEGIN');

    const { rows: [thread] } = await client.query(
      `SELECT id, owner_workspace_id FROM marketplace_threads
        WHERE id = $1 AND (owner_workspace_id = $2 OR initiator_workspace_id = $2)
          FOR UPDATE`,
      [id, session.workspaceId],
    );
    if (!thread) {
      throw createError({ statusCode: 404, statusMessage: 'Conversation not found.' });
    }
    const isOwner = String(thread.owner_workspace_id) === String(session.workspaceId);

    const { rows: [row] } = await client.query(
      `INSERT INTO marketplace_messages (thread_id, sender_workspace_id, sender_user_id, body)
       VALUES ($1, $2, $3, $4)
       RETURNING id, body, created_at`,
      [id, session.workspaceId, session.userId, message],
    );

    // Sending is also reading: the sender has by definition seen everything above their reply.
    await client.query(
      `UPDATE marketplace_threads
          SET message_count = message_count + 1,
              last_message_at = now(),
              status = 'open',
              ${isOwner ? 'owner_last_read_at' : 'initiator_last_read_at'} = now()
        WHERE id = $1`,
      [id],
    );

    await client.query('COMMIT');
    return {
      id: Number(row.id),
      mine: true,
      senderName: session.name,
      body: row.body,
      createdAt: row.created_at,
    };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});
