/** Used by the frontend on every app load to hydrate auth state — see app/stores/auth.ts.
 * Silently rotates an expired access token via the refresh cookie (see session.ts), so the
 * client never has to implement its own retry-after-401 dance. */
export default defineEventHandler(async (event) => {
  const user = await requireAuth(event);
  return {
    id: user.userId,
    email: user.email,
    name: user.name,
    workspaceId: user.workspaceId,
    workspaceName: user.workspaceName,
  };
});
