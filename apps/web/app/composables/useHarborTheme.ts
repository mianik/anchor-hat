/**
 * Applies the site-wide "harbor" palette (see `.theme-harbor` in assets/css/main.css) plus the
 * brand typefaces. Every layout calls this — the whole site shares one color pattern, so the
 * theme is applied in one place per layout rather than re-declared per page.
 *
 * The class goes on `<html>`, not on the layout's own wrapper element. That placement is
 * load-bearing for two things that silently break when the theme is scoped to a div: `body`'s
 * `background`/`color` (which resolve against html and would otherwise keep the light values,
 * leaving bare headings near-invisible), and `pages/dashboard.vue`'s chart-color lookup via
 * `getComputedStyle(document.documentElement)`. main.css's `.theme-harbor` comment has the
 * full reasoning.
 */
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,400;0,9..144,600;0,9..144,700;0,9..144,900;1,9..144,500&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap';

export function useHarborTheme() {
  useHead({
    htmlAttrs: { class: 'theme-harbor' },
    link: [
      { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
      { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
      { rel: 'stylesheet', href: FONT_HREF },
    ],
  });
}
