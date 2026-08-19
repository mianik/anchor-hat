/** Used by the frontend on every app load to hydrate auth state — see app/stores/auth.ts.
 * Silently rotates an expired access token via the refresh cookie (see session.ts), so the
 * client never has to implement its own retry-after-401 dance. */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event);

  // Read from the row rather than the JWT: platform-admin is granted by hand (see
  // 010_marketplace.sql) and a token minted before the grant would otherwise carry a stale
  // `false` for up to its 15-minute lifetime. One PK lookup per app load, not per request.
  const { rows: [row] } = await usePg().query(
    `SELECT is_platform_admin FROM users WHERE id = $1`,
    [user.userId],
  );

  return {
    id: user.userId,
    email: user.email,
    name: user.name,
    workspaceId: user.workspaceId,
    workspaceName: user.workspaceName,
    isPlatformAdmin: Boolean(row?.is_platform_admin),
  };
});
