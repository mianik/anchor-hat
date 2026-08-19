/**
 * Serves a CMS-uploaded image. Public and unauthenticated — an <img src> embedded in a public
 * page can't carry a session cookie, and these are exactly the images a public page is allowed
 * to show. See OPEN_PREFIXES in require-super-admin.ts and isAsset() in robots-tag.ts (image
 * search shouldn't get a blanket noindex on every uploaded picture).
 */
export default defineEventHandler(async (event) => {
  const key = getRouterParam(event, 'path');
  if (!key) throw createError({ statusCode: 400, statusMessage: 'Missing file path.' });

  const file = await getUpload(event, key);
  if (!file) throw createError({ statusCode: 404, statusMessage: 'File not found.' });

  setHeader(event, 'Content-Type', file.contentType);
  setHeader(event, 'Cache-Control', 'public, max-age=31536000, immutable');
  return file.data;
});
