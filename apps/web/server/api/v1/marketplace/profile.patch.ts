/**
 * Update the caller's own marketplace profile. Upsert rather than UPDATE: a workspace created
 * after 013's backfill has no row until its first save, and the read paths treat that as
 * "nothing set yet" — so the first save is what creates it.
 *
 * Only the profile's own fields are writable here. The workspace's `name` and `slug` are
 * tenancy, not marketplace presentation — renaming the display name is what members actually
 * want, and it leaves the profile URL (and every link to it) stable.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Record<string, unknown>>(event);
  const pool = usePg();

  // The CTE joins workspaces back on so the response carries slug + the name fallback, i.e. the
  // identical shape profile.get.ts returns — the settings form re-renders from this directly.
  const { rows: [row] } = await pool.query(
    `WITH saved AS (
       INSERT INTO marketplace_profiles
         (workspace_id, display_name, bio, website_url, is_link_buyer, is_site_owner)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (workspace_id) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         bio = EXCLUDED.bio,
         website_url = EXCLUDED.website_url,
         is_link_buyer = EXCLUDED.is_link_buyer,
         is_site_owner = EXCLUDED.is_site_owner
       RETURNING *
     )
     SELECT w.slug, w.name, s.display_name, s.bio, s.website_url, s.is_link_buyer, s.is_site_owner
       FROM saved s
       JOIN workspaces w ON w.id = s.workspace_id`,
    [
      session.workspaceId,
      cleanText(body?.displayName, 120),
      cleanText(body?.bio, 1000),
      cleanText(body?.websiteUrl, 500),
      Boolean(body?.isLinkBuyer),
      Boolean(body?.isSiteOwner),
    ],
  );

  return mapProfile({ ...row, is_mine: true });
});
