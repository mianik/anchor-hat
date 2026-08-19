/** Public read of one blog post. Unauthenticated — see OPEN_PREFIXES in require-super-admin.ts. */
export default defineEventHandler(async (event) => {
  const slug = String(getRouterParam(event, 'slug') ?? '').toLowerCase();

  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT * FROM cms_pages WHERE type = 'post' AND slug = $1 AND ${PUBLISHED_PUBLIC}`,
    [slug],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Post not found.' });
  return mapCmsPage(row);
});
