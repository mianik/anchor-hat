/**
 * Search-engine visibility, decided in one place.
 *
 * The base rule: everything defaults to `X-Robots-Tag: noindex, nofollow` — the whole LinkOps
 * app, every marketplace board (available-backlinks list, buyer requests, inboxes) — except
 * `/` itself, the public marketing home page (content editable from /content —
 * server/utils/settings.ts), and whatever the CMS has explicitly published as public *and*
 * indexable (`server/utils/cms.ts`: static pages at `/<slug>`, blog posts at `/blog/<slug>`,
 * the `/blog` index itself). A CMS row's `is_indexable` flag is what an admin is actually
 * setting from the dashboard — this middleware is the layer that makes that flag real instead
 * of decorative. `/marketplace` is a retired redirect stub, not a real page — nothing to index.
 *
 * Why a header and not just the `<meta name="robots">` in nuxt.config: the meta tag only
 * exists in rendered HTML, so it says nothing about `/api/v1/marketplace/listings` or
 * `/api/v1/content/posts/my-post` — a JSON response Google will happily index if it ever finds
 * the URL. The header covers every response type, and it's the layer that can't be lost by a
 * page forgetting to call useHead().
 *
 * Three layers protect the gated pages, in order of what an engine hits first:
 *   1. robots.txt (server/routes/robots.txt.get.ts) disallows them (never fetched at all)
 *   2. private ones 302 to /login for anyone signed out (nothing to index if fetched anyway)
 *   3. this header + the page-level meta (noindex if somehow reached with a session)
 * robots.txt and this file both call resolveCmsIndexability so they can't disagree about a
 * given URL — change the query in cms.ts, not the Allow/Disallow lines by hand.
 */

/** Always indexable, regardless of the CMS. */
const INDEXABLE = new Set(['/', '/api/v1/content/home', '/api/v1/content/site-settings']);

/** Static assets and CMS-uploaded images: an engine needs these to render an indexable page,
 *  and a noindex on a stylesheet or picture means nothing anyway. */
function isAsset(path: string): boolean {
  return path.startsWith('/_nuxt/') || path.startsWith('/api/v1/uploads/')
    || path.startsWith('/brand/') || path === '/favicon.svg' || path === '/robots.txt';
}

export default defineEventHandler(async (event) => {
  const path = event.path.split('?')[0] ?? '';
  if (isAsset(path) || INDEXABLE.has(path)) return;

  const cmsIndexable = await resolveCmsIndexability(event, path);
  if (cmsIndexable === true) return;

  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow');
});
