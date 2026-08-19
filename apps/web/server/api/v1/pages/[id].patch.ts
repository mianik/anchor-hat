/**
 * Full-row edit, including the three visibility switches (status, is_public, is_indexable).
 * `is_indexable` implies `is_public` — enforced here with a clear 400 rather than letting the
 * DB's CHECK constraint surface as a raw 500, and re-checked by the DB regardless.
 *
 * published_at is set once, on the transition into 'published', and never touched again —
 * republishing an edited page shouldn't reorder the blog index (same rationale as marketplace
 * listings leaving approved_at alone on a content edit).
 */
export default defineEventHandler(async (event) => {
  await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'page id');
  const body = await readBody<Record<string, unknown>>(event);

  const pool = usePg();
  const { rows: [existing] } = await pool.query(`SELECT * FROM cms_pages WHERE id = $1`, [id]);
  if (!existing) throw createError({ statusCode: 404, statusMessage: 'Not found.' });

  const slug = body?.slug != null ? validateSlug(body.slug) : existing.slug;
  const title = body?.title != null ? requiredText(body.title, 200, 'Title') : existing.title;
  const content = body?.content != null ? sanitizeContent(body.content) : existing.content;
  const excerpt = body?.excerpt !== undefined ? cleanText(body.excerpt, 500) : existing.excerpt;
  const metaDescription = body?.metaDescription !== undefined
    ? cleanText(body.metaDescription, 300) : existing.meta_description;
  const featuredImageUrl = body?.featuredImageUrl !== undefined
    ? cleanText(body.featuredImageUrl, 2000) : existing.featured_image_url;

  const status = body?.status === 'published' ? 'published' : body?.status === 'draft' ? 'draft' : existing.status;
  const isPublic = body?.isPublic !== undefined ? Boolean(body.isPublic) : existing.is_public;
  const isIndexable = body?.isIndexable !== undefined ? Boolean(body.isIndexable) : existing.is_indexable;

  if (isIndexable && !isPublic) {
    throw createError({ statusCode: 400, statusMessage: 'A page must be public before it can be indexable.' });
  }

  const publishedAt = status === 'published' && !existing.published_at ? new Date() : existing.published_at;

  try {
    const { rows: [row] } = await pool.query(
      `UPDATE cms_pages SET
         slug = $2, title = $3, content = $4, excerpt = $5, meta_description = $6,
         featured_image_url = $7, status = $8, is_public = $9, is_indexable = $10, published_at = $11
       WHERE id = $1
       RETURNING *`,
      [id, slug, title, content, excerpt, metaDescription, featuredImageUrl, status, isPublic, isIndexable, publishedAt],
    );
    return mapCmsPage(row);
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') {
      throw createError({ statusCode: 409, statusMessage: `A ${existing.type} with that slug already exists.` });
    }
    throw err;
  }
});
