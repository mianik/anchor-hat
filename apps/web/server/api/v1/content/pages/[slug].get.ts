/** Public read of one static page. Unauthenticated — see OPEN_PREFIXES in require-super-admin.ts. */
export default defineEventHandler(async (event) => {
  const slug = String(getRouterParam(event, 'slug') ?? '').toLowerCase();

  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT * FROM cms_pages WHERE type = 'page' AND slug = $1 AND ${PUBLISHED_PUBLIC}`,
    [slug],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Page not found.' });
  return mapCmsPage(row);
});
