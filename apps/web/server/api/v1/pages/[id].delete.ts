export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'page id');

  const pool = usePg();
  const { rowCount } = await pool.query(`DELETE FROM cms_pages WHERE id = $1`, [id]);
  if (!rowCount) throw createError({ statusCode: 404, statusMessage: 'Not found.' });
  return { ok: true };
});
