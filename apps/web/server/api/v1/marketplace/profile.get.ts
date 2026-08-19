/**
 * The caller's own marketplace profile, for the settings form. Returns sane defaults rather
 * than 404ing when no row exists yet — a workspace only gets one on first save (or from
 * 013's backfill), and "hasn't set anything up" is a normal state, not a missing resource.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();

  const { rows: [row] } = await pool.query(
    `SELECT w.slug, w.name, p.display_name, p.bio, p.website_url, p.is_link_buyer, p.is_site_owner
       FROM workspaces w
       LEFT JOIN marketplace_profiles p ON p.workspace_id = w.id
      WHERE w.id = $1`,
    [session.workspaceId],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Workspace not found.' });

  return mapProfile({ ...row, is_mine: true });
});
