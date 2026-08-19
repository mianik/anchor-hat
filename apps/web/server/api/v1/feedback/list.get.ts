/**
 * Everything people have sent, newest first, for the Feedback section of /dashboard.
 *
 * Super-admin only, and deliberately without a `requirePlatformAdmin` call of its own: this path
 * isn't on the allowlist in server/middleware/require-super-admin.ts, so the gate already ran
 * and a second `is_platform_admin` lookup would just be a duplicate round trip. (The marketplace
 * moderation routes do call it, because they sit under an *open* prefix and have no gate above
 * them.)
 *
 * `counts` covers the whole table, not the returned page — the section header reports the size
 * of the backlog, which a LIMIT-ed page can't answer.
 */
const LIMIT = 100;

export default defineEventHandler(async (event) => {
  const { status } = getQuery(event);
  const filter = isFeedbackStatus(status) ? status : null;
  const pool = usePg();

  const [items, counts] = await Promise.all([
    pool.query(
      `SELECT f.*, u.email AS user_email, u.name AS user_name, w.name AS workspace_name
         FROM feedback f
         LEFT JOIN users u      ON u.id = f.user_id
         LEFT JOIN workspaces w ON w.id = f.workspace_id
        WHERE $1::text IS NULL OR f.status = $1
        ORDER BY f.created_at DESC
        LIMIT ${LIMIT}`,
      [filter],
    ),
    pool.query(`SELECT status, count(*)::int AS n FROM feedback GROUP BY status`),
  ]);

  const byStatus = Object.fromEntries(counts.rows.map((r) => [r.status, r.n])) as Record<string, number>;

  return {
    items: items.rows.map(mapFeedback),
    counts: {
      new: byStatus.new ?? 0,
      reviewed: byStatus.reviewed ?? 0,
      resolved: byStatus.resolved ?? 0,
      total: Object.values(byStatus).reduce((sum, n) => sum + n, 0),
    },
  };
});
