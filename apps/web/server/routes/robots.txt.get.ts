/**
 * Generated, not static — this used to be a fixed file (`public/robots.txt`) allowing exactly
 * `/marketplace`, back when that was the only public page. Now the home page (`/`) is the
 * public entry point and a super admin can additionally publish pages/posts from the CMS
 * dashboard, so the Allow list has to come from the same table that decides indexability
 * (`cms_pages`), via the same query `server/middleware/robots-tag.ts` uses — see that file for
 * why these two layers must agree.
 *
 * Crawling is still denied everywhere else: the marketplace boards (/marketplace/listings,
 * /marketplace/requests, /marketplace/inbox), the whole automation tool, and any CMS row that
 * isn't both published+public+indexable. `/marketplace` itself is a retired redirect stub —
 * nothing there to crawl, so it gets no Allow line and falls through to Disallow like any other
 * unlisted path.
 */
export default defineEventHandler(async (event) => {
  setHeader(event, 'Content-Type', 'text/plain; charset=utf-8');

  const pool = usePg();
  const { rows } = await pool.query(
    `SELECT type, slug FROM cms_pages WHERE ${PUBLISHED_PUBLIC} AND is_indexable = true`,
  );

  const lines = [
    'User-agent: *',
    'Allow: /$',
    'Allow: /blog$',
    ...rows.map((r) => `Allow: ${r.type === 'post' ? `/blog/${r.slug}` : `/${r.slug}`}`),
    'Allow: /_nuxt/',
    'Allow: /brand/',
    'Allow: /favicon.svg',
    'Allow: /api/v1/uploads/',
    'Disallow: /',
  ];
  return lines.join('\n') + '\n';
});
