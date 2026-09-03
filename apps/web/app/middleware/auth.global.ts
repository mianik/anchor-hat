/**
 * Who can see what.
 *
 * The marketplace is the product regular users signed up for. The automation tool — dashboard,
 * projects, review queue, prospecting, Site Finder, outreach, settings, the CMS at /content —
 * is internal, and only a super admin (`users.is_platform_admin`) can reach it. A regular user
 * who types /projects lands on the board instead, and never sees a link to it in the first
 * place (AppSidebar).
 *
 * This is the *navigation* half. It hides pages; it does not protect data — the client decides
 * it, so the client could lie. `server/middleware/require-super-admin.ts` is the half that
 * matters: it refuses the underlying /api/v1 routes regardless of what the browser does.
 */

/** Auth-only pages: signed-in users get bounced off them (you don't log in twice). */
const AUTH_PATHS = new Set(['/login', '/signup', '/forgot-password', '/reset-password']);

/**
 * Reachable signed out. `/` is the public marketing home page (content editable from /content —
 * server/utils/cms.ts, server/utils/settings.ts); `/blog` is the CMS-generated post index.
 *
 * `/` is *only* for signed-out visitors: a signed-in user hitting it is forwarded into the app
 * (see the redirect below), since the pitch has already done its job. `/blog` and CMS pages
 * stay readable either way — a link from an email or a search result shouldn't dead-end in a
 * redirect just because the reader happens to have a session.
 *
 * `/marketplace` (the merged listings+requests board) is deliberately *not* here — login-only,
 * same as the rest of the marketplace app. It also has to be excluded from
 * `isCandidateCmsPage` below explicitly: a bare single-segment path like `/marketplace` would
 * otherwise match that function's catch-all and be treated as open.
 */
const PUBLIC_PATHS = new Set(['/']);
const PUBLIC_PREFIXES = ['/blog'];
// '/verify-email' would otherwise match isCandidateCmsPage's single-segment regex (same trap
// '/marketplace' avoids below) — it requires an authenticated-but-unverified session, so it must
// not be treated as reachable signed out.
const CLOSED_TOP_LEVEL_PATHS = new Set(['/marketplace', '/verify-email']);

/** Where a signed-in-but-unverified user is sent, and the only page they're allowed to stay on. */
const VERIFY_EMAIL_PATH = '/verify-email';

/** Super-admin only. '/dashboard' is the automation dashboard, so it's an exact match, not a prefix. */
const ADMIN_EXACT = new Set(['/dashboard']);
const ADMIN_PREFIXES = [
  '/projects',
  '/review-queue',
  '/prospecting',
  '/site-finder',
  '/outreach',
  '/settings',
  '/content', // CMS: pages, posts, navigation, footer, home page content
  // Lives under /marketplace but is an admin surface: a regular user should bounce off it
  // rather than land on a page that renders "you don't have access".
  '/marketplace/moderation',
];

/** Where a regular user belongs: the board itself, not the automation dashboard. */
export const MARKETPLACE_HOME = '/marketplace';
/** Where a super admin belongs after login — the automation dashboard, not the marketing page. */
export const ADMIN_HOME = '/dashboard';

function isAdminPath(path: string): boolean {
  return ADMIN_EXACT.has(path) || ADMIN_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * A candidate CMS static page (/about, /contact, ...): exactly one path segment, and not
 * something already claimed above. Not every such path is a real published page — this only
 * decides whether to let the navigation through rather than bounce it to /login; the page
 * component's own server-validated fetch (published + public) is what 404s an unpublished or
 * nonexistent slug. That split mirrors the file's own rule that this middleware is UX, not the
 * boundary — same as /blog below, which is unconditionally open but still 404s per-post.
 */
function isCandidateCmsPage(path: string): boolean {
  return /^\/[a-z0-9-]+$/i.test(path)
    && !AUTH_PATHS.has(path)
    && !isAdminPath(path)
    && !CLOSED_TOP_LEVEL_PATHS.has(path);
}

function isOpenPath(path: string): boolean {
  return AUTH_PATHS.has(path)
    || PUBLIC_PATHS.has(path)
    || PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))
    || isCandidateCmsPage(path);
}

export default defineNuxtRouteMiddleware(async (to) => {
  const auth = useAuthStore();
  await auth.fetchMe();

  const path = to.path.replace(/\/$/, '') || '/';
  const home = auth.isSuperAdmin ? ADMIN_HOME : MARKETPLACE_HOME;

  if (!auth.isAuthenticated && !isOpenPath(path)) {
    return navigateTo('/login');
  }
  // Checked before AUTH_PATHS/home routing below: an unverified user can't do anything else in
  // the site (server/middleware/require-verified-email.ts is the real boundary; this is just
  // getting them to the one page that unblocks it) — even bouncing off /login should land here,
  // not on the marketplace/dashboard home the other rules would otherwise pick.
  if (auth.isAuthenticated && !auth.isEmailVerified && path !== VERIFY_EMAIL_PATH) {
    return navigateTo(VERIFY_EMAIL_PATH);
  }
  if (auth.isAuthenticated && auth.isEmailVerified && path === VERIFY_EMAIL_PATH) {
    return navigateTo(home);
  }
  if (auth.isAuthenticated && AUTH_PATHS.has(path)) {
    return navigateTo(home);
  }
  // Signed in, the marketing pitch has done its job — send them to the app instead. `?preview`
  // is the deliberate exception: /content/home-page's "Preview it live" link is how an admin
  // checks the copy they just edited, and that has to render the real page.
  if (auth.isAuthenticated && path === '/' && to.query.preview === undefined) {
    return navigateTo(home);
  }
  if (auth.isAuthenticated && !auth.isSuperAdmin && isAdminPath(path)) {
    return navigateTo(MARKETPLACE_HOME);
  }
});
