/**
 * Submit feedback. The one open path in `/api/v1/feedback/**` — the button sits on every page,
 * including the public marketing home and the four auth pages, so a signed-out visitor has to
 * be able to post here. It is on `OPEN_EXACT` in server/middleware/require-super-admin.ts by
 * exact path, which is what keeps its siblings (`list`, `status`) admin-only by default: a new
 * route under this directory is protected the moment it exists.
 *
 * A session is used when there is one, never required. `getSessionUser` rather than
 * `requireAuth` is the whole difference, and it's why the provenance columns are nullable.
 */
export default defineEventHandler(async (event) => {
  const body = await readBody<{ message?: string; email?: string; pagePath?: string }>(event);
  const message = requiredText(body?.message, MESSAGE_MAX, 'Feedback');

  const session = await getSessionUser(event);
  const pool = usePg();

  // Being open to anonymous callers, this endpoint is the one place in the API where a burst
  // costs nothing to send. A per-sender cap is cheap and keeps the admin's queue readable; it
  // is not a defence against a determined flood (that belongs at the edge).
  const ipHash = hashIp(getRequestIP(event, { xForwardedFor: true }));
  if (ipHash) {
    const { rows: [recent] } = await pool.query(
      `SELECT count(*)::int AS n
         FROM feedback
        WHERE ip_hash = $1
          AND created_at > now() - ($2 || ' minutes')::interval`,
      [ipHash, String(RATE_WINDOW_MINUTES)],
    );
    if ((recent?.n ?? 0) >= RATE_LIMIT) {
      throw createError({
        statusCode: 429,
        statusMessage: 'Thanks — that is a lot of feedback at once. Try again in a few minutes.',
      });
    }
  }

  await pool.query(
    `INSERT INTO feedback (workspace_id, user_id, email, message, page_path, user_agent, ip_hash)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      session?.workspaceId ?? null,
      session?.userId ?? null,
      // Only from signed-out senders: a signed-in one is reachable through user_id, and a
      // second copy of their address here would only go stale.
      session ? null : cleanText(body?.email, 255),
      message,
      cleanText(body?.pagePath, 500),
      getHeader(event, 'user-agent')?.slice(0, 255) ?? null,
      ipHash,
    ],
  );

  return { ok: true };
});
