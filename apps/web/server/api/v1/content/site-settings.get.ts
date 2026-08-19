/**
 * Site-wide chrome for every public page (home, blog, CMS pages) — nav links + footer. Public
 * and unauthenticated, same as the rest of /api/v1/content/**. Falls back to an empty shell
 * rather than 500ing if a super admin hasn't saved anything yet (shouldn't happen once
 * migrated — 012_site_settings.sql seeds both keys — but the layout shouldn't hard-fail either way).
 */
export default defineEventHandler(async () => {
  const [navigation, footer] = await Promise.all([getSetting('navigation'), getSetting('footer')]);
  return {
    navigation: navigation ?? { links: [], ctaLabel: 'Sign in', ctaHref: '/login' },
    footer: footer ?? { brandBlurb: '', columns: [], copyright: '', note: '' },
  };
});
