/**
 * A member's public profile: who they are, and what they currently have on the board.
 *
 * Cross-tenant by design, like the boards themselves — you're looking at a workspace that
 * isn't yours, which is the whole point. So the same rule applies and it's the only thing
 * standing in for a tenant filter: **only BROWSE_STATUS rows are listed**, so a pending or
 * rejected post can't be discovered by walking to its author's profile. The one exception is
 * viewing your own profile, where every status is already visible at /marketplace/mine anyway.
 *
 * What's deliberately absent: email, user ids, member count, anything about the workspace as a
 * tenant (plan, credit). The marketplace publishes a workspace's *presentation*, and contact
 * still happens through a thread — see 010_marketplace.sql on why this isn't an email
 * -harvesting surface.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const slug = String(getRouterParam(event, 'slug') ?? '').toLowerCase();
  const pool = usePg();

  const { rows: [profile] } = await pool.query(
    `SELECT w.id, w.slug, w.name, p.display_name, p.bio, p.website_url,
            p.is_link_buyer, p.is_site_owner,
            (w.id = $2) AS is_mine
       FROM workspaces w
       LEFT JOIN marketplace_profiles p ON p.workspace_id = w.id
      WHERE w.slug = $1 AND w.status = 'active'`,
    [slug, session.workspaceId],
  );
  if (!profile) throw createError({ statusCode: 404, statusMessage: 'Member not found.' });

  // $3 is the status gate, passed as a value rather than spliced into the SQL: BROWSE_STATUS
  // for anyone else's profile, NULL ("any status") when it's your own — your own pending and
  // rejected rows are already visible to you at /marketplace/mine.
  const statusGate = profile.is_mine ? null : BROWSE_STATUS;
  const params = [profile.id, session.workspaceId, statusGate];

  const [listings, requests] = await Promise.all([
    pool.query(
      `SELECT l.*, ${PROFILE_COLUMNS}, (l.workspace_id = $2) AS is_mine
         FROM marketplace_listings l
         ${profileJoin('l')}
        WHERE l.workspace_id = $1 AND ($3::text IS NULL OR l.status = $3)
        ORDER BY l.approved_at DESC NULLS LAST, l.id DESC
        LIMIT 100`,
      params,
    ),
    pool.query(
      `SELECT r.*, ${PROFILE_COLUMNS}, (r.workspace_id = $2) AS is_mine
         FROM marketplace_requests r
         ${profileJoin('r')}
        WHERE r.workspace_id = $1 AND ($3::text IS NULL OR r.status = $3)
        ORDER BY r.approved_at DESC NULLS LAST, r.id DESC
        LIMIT 100`,
      params,
    ),
  ]);

  return {
    profile: mapProfile(profile),
    listings: listings.rows.map(mapListing),
    requests: requests.rows.map(mapRequest),
  };
});
