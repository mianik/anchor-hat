/**
 * The review conversation for one listing/request. Readable by the author's workspace and by
 * platform admins only — `loadReviewSubject` is what enforces that, and it 404s rather than
 * 403s for anyone else so the endpoint doesn't confirm the id exists.
 */
export default defineEventHandler(async (event) => {
  const query = getQuery(event);
  const type = parseSubjectType(query.type);
  const id = parseId(String(query.id ?? ''), `${type} id`);

  const subject = await loadReviewSubject(event, type, id);

  const pool = usePg();
  const { rows } = await pool.query(
    `SELECT * FROM marketplace_review_messages
      WHERE subject_type = $1 AND subject_id = $2
      ORDER BY created_at`,
    [type, id],
  );

  return {
    subject: { type: subject.type, id: subject.id, title: subject.title, status: subject.status },
    asModerator: subject.asModerator,
    messages: rows.map(mapReviewMessage),
  };
});
