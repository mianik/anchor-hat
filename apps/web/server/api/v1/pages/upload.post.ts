/** Image upload for the CMS editor (featured image, in-content images). multipart/form-data, one field. */
export default defineEventHandler(async (event) => {
  await requireAuth(event);

  const parts = await readMultipartFormData(event);
  const file = parts?.find((p) => p.name === 'file' && p.filename);
  if (!file) throw createError({ statusCode: 400, statusMessage: 'No file uploaded.' });

  const { url } = await putUpload(event, file.data, file.type ?? '');
  return { url };
});
