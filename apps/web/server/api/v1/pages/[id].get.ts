export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'page id');

  const pool = usePg();
  const { rows: [row] } = await pool.query(`SELECT * FROM cms_pages WHERE id = $1`, [id]);
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found.' });
  return mapCmsPage(row);
});
