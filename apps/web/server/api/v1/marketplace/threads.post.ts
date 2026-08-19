/**
 * Open a conversation about a listing or a request (or reopen the existing one — a second
 * "Contact" click must not fork the negotiation into two threads).
 *
 * Thread creation and the first message are one transaction: a thread with zero messages is a
 * ghost row in both inboxes, and the ON CONFLICT below would then hand it back as if the
 * conversation had already started.
 */

const MAX_BODY = 5000;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<{ subjectType?: string; subjectId?: number; body?: string }>(event);

  const subjectType = body?.subjectType === 'request' ? 'request' : 'listing';
  const subjectId = parseId(String(body?.subjectId ?? ''), 'post id');
  const message = requiredText(body?.body, MAX_BODY, 'A message');

  // Throws 404 unless the subject exists *and* is approved.
  const subject = await loadSubject(subjectType, subjectId);
  if (subject.ownerWorkspaceId === String(session.workspaceId)) {
    throw createError({ statusCode: 400, statusMessage: 'That is your own post.' });
  }

  const client = await usePg().connect();
  try {
    await client.query('BEGIN');

    const { rows: [thread] } = await client.query(
      `INSERT INTO marketplace_threads
         (subject_type, subject_id, subject_title, owner_workspace_id,
          initiator_workspace_id, initiator_user_id, last_message_at, message_count)
       VALUES ($1, $2, $3, $4, $5, $6, now(), 0)
       ON CONFLICT (subject_type, subject_id, initiator_workspace_id) DO UPDATE
         SET status = 'open', subject_title = EXCLUDED.subject_title
       RETURNING id`,
      [
        subjectType, subjectId, subject.title, subject.ownerWorkspaceId,
        session.workspaceId, session.userId,
      ],
    );
    const threadId = Number(thread.id);

    await client.query(
      `INSERT INTO marketplace_messages (thread_id, sender_workspace_id, sender_user_id, body)
       VALUES ($1, $2, $3, $4)`,
      [threadId, session.workspaceId, session.userId, message],
    );
    await client.query(
      `UPDATE marketplace_threads
          SET message_count = message_count + 1,
              last_message_at = now(),
              initiator_last_read_at = now()
        WHERE id = $1`,
      [threadId],
    );

    await client.query('COMMIT');
    return { threadId, subjectType, subjectId };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
});
