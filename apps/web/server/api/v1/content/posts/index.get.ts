/** Public blog index. Newest published first; content omitted since the list only needs the teaser. */
export default defineEventHandler(async (event) => {
  const pool = usePg();
  const { rows } = await pool.query(
    `SELECT id, type, slug, title, excerpt, meta_description, featured_image_url,
            status, is_public, is_indexable, published_at, created_at, updated_at
       FROM cms_pages
      WHERE type = 'post' AND ${PUBLISHED_PUBLIC}
      ORDER BY published_at DESC`,
  );
  // content wasn't selected above (list view only needs the teaser); mapCmsPage tolerates the
  // missing field and JSON.stringify drops the resulting `content: undefined` key.
  return rows.map((row) => mapCmsPage(row));
});
