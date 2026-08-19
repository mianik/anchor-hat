/**
 * The moderation queue: everything waiting on a human before it reaches the board, plus what
 * was recently decided (so a mistaken rejection is findable, not lost).
 *
 * Platform-admin only — see requirePlatformAdmin in server/utils/marketplace.ts for why this
 * isn't a workspace role.
 */
export default defineEventHandler(async (event) => {
  await requirePlatformAdmin(event);
  const pool = usePg();

  const [listings, requests] = await Promise.all([
    pool.query(
      `SELECT l.*, ${PROFILE_COLUMNS},
              (SELECT count(*) FROM marketplace_review_messages m
                WHERE m.subject_type = 'listing' AND m.subject_id = l.id)::int AS message_count,
              (SELECT max(m.created_at) FROM marketplace_review_messages m
                WHERE m.subject_type = 'listing' AND m.subject_id = l.id
                  AND m.from_moderator = false) AS last_author_reply_at
         FROM marketplace_listings l
         ${profileJoin('l')}
        WHERE l.status IN ('pending','rejected','changes_requested')
        ORDER BY (l.status = 'pending') DESC, l.updated_at DESC
        LIMIT 200`,
    ),
    pool.query(
      `SELECT r.*, ${PROFILE_COLUMNS},
              (SELECT count(*) FROM marketplace_review_messages m
                WHERE m.subject_type = 'request' AND m.subject_id = r.id)::int AS message_count,
              (SELECT max(m.created_at) FROM marketplace_review_messages m
                WHERE m.subject_type = 'request' AND m.subject_id = r.id
                  AND m.from_moderator = false) AS last_author_reply_at
         FROM marketplace_requests r
         ${profileJoin('r')}
        WHERE r.status IN ('pending','rejected','changes_requested')
        ORDER BY (r.status = 'pending') DESC, r.updated_at DESC
        LIMIT 200`,
    ),
  ]);

  return {
    listings: listings.rows.map(mapListing),
    requests: requests.rows.map(mapRequest),
  };
});
