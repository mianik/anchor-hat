/**
 * Full replace of a settings key's value. No partial-merge semantics — the admin form always
 * sends the complete shape it rendered, same as CmsPageForm does for a page/post.
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const key = requireSettingsKey(event);
  const body = await readBody(event);

  if (body === null || typeof body !== 'object') {
    throw createError({ statusCode: 400, statusMessage: 'Settings value must be a JSON object.' });
  }

  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `INSERT INTO site_settings (key, value, updated_by)
     VALUES ($1, $2::jsonb, $3)
     ON CONFLICT (key) DO UPDATE SET value = $2::jsonb, updated_by = $3
     RETURNING key, value`,
    [key, JSON.stringify(body), session.userId],
  );
  return row;
});
