/**
 * Everything this workspace has posted, in every status — the one place pending and rejected
 * rows are readable, since browse only ever returns approved ones. Both sides come back in a
 * single response because the "My marketplace" page shows them together and neither list is
 * big enough to be worth paginating separately.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const [listings, requests] = await Promise.all([
    pool.query(
      `SELECT l.*,
              (SELECT count(*) FROM marketplace_threads t
                WHERE t.subject_type = 'listing' AND t.subject_id = l.id)::int AS thread_count,
              (SELECT count(*) FROM marketplace_review_messages m
                WHERE m.subject_type = 'listing' AND m.subject_id = l.id)::int AS message_count
         FROM marketplace_listings l
        WHERE l.workspace_id = $1
        ORDER BY l.created_at DESC`,
      [session.workspaceId],
    ),
    pool.query(
      `SELECT r.*,
              (SELECT count(*) FROM marketplace_threads t
                WHERE t.subject_type = 'request' AND t.subject_id = r.id)::int AS thread_count,
              (SELECT count(*) FROM marketplace_review_messages m
                WHERE m.subject_type = 'request' AND m.subject_id = r.id)::int AS message_count
         FROM marketplace_requests r
        WHERE r.workspace_id = $1
        ORDER BY r.created_at DESC`,
      [session.workspaceId],
    ),
  ]);

  return {
    listings: listings.rows.map((row) => ({
      ...mapListing({ ...row, seller_name: session.workspaceName, is_mine: true }),
      threadCount: row.thread_count,
    })),
    requests: requests.rows.map((row) => ({
      ...mapRequest({ ...row, buyer_name: session.workspaceName, is_mine: true }),
      threadCount: row.thread_count,
    })),
  };
});
