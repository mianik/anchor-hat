/** Admin list — every page and post regardless of status, newest-edited first. */
export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const query = getQuery(event);
  const type = query.type === 'page' || query.type === 'post' ? query.type : null;

  const pool = usePg();
  const { rows } = await pool.query(
    `SELECT * FROM cms_pages ${type ? 'WHERE type = $1' : ''} ORDER BY updated_at DESC`,
    type ? [type] : [],
  );
  return rows.map(mapCmsPage);
});
