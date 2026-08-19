/**
 * The automation tool is internal. The marketplace is the product.
 *
 * `app/middleware/auth.global.ts` hides the automation pages from regular users, but that runs
 * in the browser and decides from a store the browser owns — it's navigation, not access
 * control. This is the enforcement: every `/api/v1/**` route that isn't auth or marketplace
 * requires `users.is_platform_admin`, so a regular user with curl and a session cookie gets a
 * 403 from `/api/v1/projects` exactly as they would from the UI.
 *
 * Written as a deny-by-default prefix gate rather than a `requireSuperAdmin()` call added to
 * ~20 handlers: with an allowlist, a new automation route is protected the moment it exists,
 * and forgetting to opt in fails closed. New *marketplace* routes need no thought either —
 * they're under the allowed prefix and keep doing their own `requireAuth`.
 */

/** Open to any caller (each handler still applies its own auth). */
const OPEN_PREFIXES = [
  '/api/v1/auth/',        // login, signup, me, logout, password reset
  '/api/v1/marketplace/', // the product; `stats` is deliberately public, the rest requireAuth
  '/api/v1/content/',     // public CMS reads (published+public pages/posts) — see server/utils/cms.ts
  '/api/v1/uploads/',     // CMS-uploaded images, embedded in public pages; read-only, no row data
];

/**
 * Open by exact path, not by prefix.
 *
 * - `/api/v1/workspace` — the caller's own workspace identity, name and plan for the top bar,
 *   which renders on marketplace pages too. Not automation data, so it stays open rather than
 *   breaking the shell for every regular user.
 * - `/api/v1/feedback` — submitting feedback. The button is on every page including the public
 *   home page and the auth pages, so signed-out callers must reach it. Exact-path on purpose:
 *   `/api/v1/feedback/list` and `/api/v1/feedback/status` read and triage what everyone sent,
 *   and stay admin-only by falling through to the gate below.
 */
const OPEN_EXACT = new Set(['/api/v1/workspace', '/api/v1/feedback']);

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0] ?? '';
  if (!path.startsWith('/api/v1/')) return;              // page renders: route middleware's job
  if (OPEN_EXACT.has(path)) return;
  if (OPEN_PREFIXES.some((prefix) => path.startsWith(prefix))) return;

  const session = await requireAuth(event);
  if (!(await isPlatformAdmin(session.userId))) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This area is limited to administrators.',
    });
  }
});
