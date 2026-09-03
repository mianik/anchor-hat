/**
 * A signed-in user with an unverified email can't do anything else in the product — marketplace
 * or the internal automation tool alike — until they confirm the code sent at signup
 * (server/utils/email-verification.ts). Mirrors require-super-admin.ts's deny-by-default prefix
 * shape for the same reason: a new route is covered the moment it exists, nothing to opt into.
 *
 * Same open list as the admin gate and for the same reasons — these have to keep working for a
 * signed-in-but-unverified caller, since verifying *is* one of the auth flows, and
 * content/uploads/workspace/feedback are meant to work regardless of auth state at all.
 * Marketplace is deliberately NOT open here (unlike require-super-admin.ts) — verification is
 * required to reach it, that's the whole point.
 */

const OPEN_PREFIXES = [
  '/api/v1/auth/',
  '/api/v1/content/',
  '/api/v1/uploads/',
];
const OPEN_EXACT = new Set(['/api/v1/workspace', '/api/v1/feedback']);

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0] ?? '';
  if (!path.startsWith('/api/v1/')) return;
  if (OPEN_EXACT.has(path)) return;
  if (OPEN_PREFIXES.some((prefix) => path.startsWith(prefix))) return;

  // Not requireAuth: an unauthenticated caller should get the normal 401 from the route's own
  // auth check, not a verification error that implies a session exists.
  const session = await getSessionUser(event);
  if (session && !session.emailVerified) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Verify your email to continue.',
      data: { code: 'EMAIL_NOT_VERIFIED' },
    });
  }
});
