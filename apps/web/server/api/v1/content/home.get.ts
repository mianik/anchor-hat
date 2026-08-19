/** Public home page content (every section of apps/web/app/pages/index.vue). */
export default defineEventHandler(async () => {
  const home = await getSetting('home');
  if (!home) throw createError({ statusCode: 500, statusMessage: 'Home page content is not configured.' });
  return home;
});
