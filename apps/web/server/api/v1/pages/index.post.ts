/**
 * Creates a page or post. Always starts unpublished/private — an admin explicitly flips
 * status/is_public/is_indexable once the content is ready, mirroring the marketplace's
 * "nothing goes live unreviewed" default (there the reviewer is a moderator; here it's whoever
 * is creating it, but the same "opt in to visible" direction applies).
 */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Record<string, unknown>>(event);

  const type = body?.type === 'post' ? 'post' : 'page';
  const slug = validateSlug(body?.slug);
  const title = requiredText(body?.title, 200, 'Title');

  const pool = usePg();
  try {
    const { rows: [row] } = await pool.query(
      `INSERT INTO cms_pages (type, slug, title, content, excerpt, meta_description, featured_image_url, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        type,
        slug,
        title,
        sanitizeContent(body?.content),
        cleanText(body?.excerpt, 500),
        cleanText(body?.metaDescription, 300),
        cleanText(body?.featuredImageUrl, 2000),
        session.userId,
      ],
    );
    return mapCmsPage(row);
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') {
      throw createError({ statusCode: 409, statusMessage: `A ${type} with that slug already exists.` });
    }
    throw err;
  }
});
