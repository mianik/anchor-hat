<script setup lang="ts">
import { computed, ref, watch } from 'vue';

/**
 * Chrome for every public-facing page (home "/", "/blog", "/blog/:slug", CMS pages at
 * "/:slug"). Nav + footer content comes from /api/v1/content/site-settings — a super admin
 * edits both from /content/navigation and /content/footer without touching this file, per the
 * "full control, no hardcoding" ask (see server/utils/settings.ts).
 *
 * The dark "harbor" visual design (colors, Fraunces/Inter/JetBrains Mono fonts) is ported from
 * anchorhat-home.html and scoped to `.harbor-shell` below — CSS custom properties inherit
 * through slotted content regardless of Vue's scoped-style attribute, so pages rendered inside
 * this layout (including ones with their own scoped <style>) still see --ink, --brass, etc.
 * Blog/CMS page bodies intentionally keep the app's lighter theme (var(--surface) etc. from
 * main.css) rather than adopting the dark theme wholesale — dark chrome, light reading content.
 */
const auth = useAuthStore();
const route = useRoute();

useHarborTheme();

interface NavLink { label: string; href: string }
interface FooterColumn { heading: string; links: NavLink[] }
interface SiteSettings {
  navigation: { links: NavLink[]; ctaLabel: string; ctaHref: string };
  footer: { brandBlurb: string; columns: FooterColumn[]; copyright: string; note: string };
}

const { data: settings } = await useFetch<SiteSettings>('/api/v1/content/site-settings');
const nav = computed(() => settings.value?.navigation ?? { links: [], ctaLabel: 'Sign in', ctaHref: '/login' });
const footer = computed(() => settings.value?.footer ?? { brandBlurb: '', columns: [], copyright: '', note: '' });

const menuOpen = ref(false);
watch(() => route.fullPath, () => { menuOpen.value = false; });
</script>

<template>
  <div class="harbor-shell">
    <svg width="0" height="0" style="position:absolute">
      <symbol id="icon-anchor" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="5" r="1.6" stroke-width="1.4" /><path d="M12 8v12M9.2 5a2.8 2.8 0 0 0 5.6 0M6.5 11h11M5 15c0 4 3 7.5 7 7.5s7-3.5 7-7.5" />
      </symbol>
      <symbol id="icon-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 6L9 17l-5-5" />
      </symbol>
      <symbol id="icon-eye-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3 3l18 18M10.6 10.6a3 3 0 0 0 4.2 4.2M9.9 5.1A10.9 10.9 0 0 1 12 5c6 0 9.5 6 9.5 6a15.7 15.7 0 0 1-3 3.6M6.4 6.5C3.7 8.2 2.5 11 2.5 11s3.5 6 9.5 6a9.9 9.9 0 0 0 2.4-.3" />
      </symbol>
      <symbol id="icon-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="4" y="10.5" width="16" height="10" rx="2" /><path d="M7.5 10.5V7a4.5 4.5 0 0 1 9 0v3.5" />
      </symbol>
      <symbol id="icon-mail" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="5" width="18" height="14" rx="2" /><path d="M4 7l8 6 8-6" />
      </symbol>
      <symbol id="icon-shield" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 3l7 3v6c0 5-3.5 7.5-7 9-3.5-1.5-7-4-7-9V6l7-3z" />
      </symbol>
    </svg>

    <header class="nav">
      <div class="nav-inner">
        <NuxtLink to="/" class="brand"><BrandLogo :height="30" /></NuxtLink>
        <nav class="nav-links" :class="{ open: menuOpen }">
          <a v-for="link in nav.links" :key="link.label" :href="link.href">{{ link.label }}</a>
          <!-- Sign in is a header button on a wide screen, but there is no room for two buttons
               beside a hamburger, so below 860px it moves into the menu rather than vanishing. -->
          <NuxtLink v-if="!auth.isAuthenticated" to="/login" class="nav-signin">Sign in</NuxtLink>
        </nav>
        <div class="nav-cta">
          <template v-if="auth.isAuthenticated">
            <NuxtLink :to="auth.isSuperAdmin ? '/dashboard' : '/marketplace'" class="btn btn-primary">
              {{ auth.isSuperAdmin ? 'Dashboard' : 'Open marketplace' }}
            </NuxtLink>
          </template>
          <template v-else>
            <NuxtLink to="/login" class="btn btn-ghost">Sign in</NuxtLink>
            <NuxtLink :to="nav.ctaHref" class="btn btn-primary">{{ nav.ctaLabel }}</NuxtLink>
          </template>
          <button class="menu-toggle" aria-label="Toggle menu" :aria-expanded="menuOpen" @click="menuOpen = !menuOpen">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
        </div>
      </div>
    </header>

    <main>
      <slot />
    </main>

    <footer class="site-footer">
      <div class="wrap">
        <div class="footer-top">
          <div class="footer-brand">
            <NuxtLink to="/" class="brand"><BrandLogo :height="26" /></NuxtLink>
            <p>{{ footer.brandBlurb }}</p>
          </div>
          <div class="footer-cols">
            <div v-for="col in footer.columns" :key="col.heading" class="footer-col">
              <h5>{{ col.heading }}</h5>
              <a v-for="link in col.links" :key="link.label" :href="link.href">{{ link.label }}</a>
            </div>
          </div>
        </div>
        <div class="footer-bottom">
          <span>{{ footer.copyright }}</span>
          <span class="mono">{{ footer.note }}</span>
        </div>
      </div>
    </footer>

    <FeedbackButton />
  </div>
</template>

<style>
/* Unscoped on purpose: these custom properties and utility classes are the shared design
   system every harbor-themed page (this layout, index.vue, blog pages if they opt in) draws
   from. Vue's scoped-style attribute only reaches elements this component itself renders, not
   slotted page content, so a scoped block here would leave index.vue unable to use .wrap/.btn. */
.harbor-shell {
  --ink: #0B1220;
  --ink-2: #0F1A2E;
  --ink-3: #152238;
  --line: rgba(237, 234, 224, .10);
  --line-strong: rgba(237, 234, 224, .20);
  --brass: #C9A227;
  --brass-light: #E4C568;
  --port: #C1584A;
  --port-soft: rgba(193, 88, 74, .14);
  --starboard: #4F8F72;
  --starboard-soft: rgba(79, 143, 114, .16);
  --parchment: #EDEAE0;
  --slate: #9BA4B8;
  --slate-dim: #6C768C;
  --harbor-radius: 14px;
  --wrap: 1160px;

  background: var(--ink);
  color: var(--parchment);
  font-family: 'Inter', system-ui, sans-serif;
  -webkit-font-smoothing: antialiased;
  line-height: 1.5;
  min-height: 100vh;
}

.harbor-shell h1, .harbor-shell h2, .harbor-shell h3 {
  font-family: 'Fraunces', serif;
  font-weight: 700;
  letter-spacing: -0.01em;
  margin: 0;
}

.harbor-shell .mono { font-family: 'JetBrains Mono', monospace; }
.harbor-shell a { color: inherit; text-decoration: none; }
.harbor-shell ul { margin: 0; padding: 0; list-style: none; }

.harbor-shell .wrap {
  max-width: var(--wrap);
  margin: 0 auto;
  padding: 0 28px;
}

.harbor-shell .eyebrow {
  font-family: 'JetBrains Mono', monospace;
  font-size: 12.5px;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--brass);
  display: flex;
  align-items: center;
  gap: 10px;
}
.harbor-shell .eyebrow::before {
  content: "";
  width: 16px;
  height: 1px;
  background: var(--brass);
  display: inline-block;
}

.harbor-shell .btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px 20px;
  border-radius: 999px;
  font-size: 14.5px;
  font-weight: 600;
  cursor: pointer;
  border: 1px solid transparent;
  transition: transform .15s ease, background .15s ease, border-color .15s ease;
}
.harbor-shell .btn:hover { transform: translateY(-1px); }
.harbor-shell .btn-primary { background: var(--brass); color: #1A1305; }
.harbor-shell .btn-primary:hover { background: var(--brass-light); }
.harbor-shell .btn-ghost { background: transparent; border-color: var(--line-strong); color: var(--parchment); }
.harbor-shell .btn-ghost:hover { border-color: var(--brass); }

/* ---- nav ---- */
.harbor-shell header.nav {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(11, 18, 32, .86);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--line);
}
.harbor-shell .nav-inner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 28px;
  max-width: var(--wrap);
  margin: 0 auto;
}
/* The brand is the wordmark image now (BrandLogo), so this is just the hit area around it —
   no type styling, and the old .mark anchor glyph is gone from both header and footer. */
.harbor-shell .brand { display: inline-flex; align-items: center; }
.harbor-shell .nav-links { display: flex; gap: 34px; }
.harbor-shell .nav-links a { font-size: 14.5px; color: var(--slate); transition: color .15s ease; }
.harbor-shell .nav-links a:hover { color: var(--parchment); }
.harbor-shell .nav-cta { display: flex; align-items: center; gap: 18px; }
.harbor-shell .menu-toggle { display: none; background: none; border: none; color: var(--parchment); cursor: pointer; padding: 6px; margin-right: -6px; }
/* Only ever shown inside the collapsed menu — see the 860px block. */
.harbor-shell .nav-signin { display: none; }

@media (max-width: 860px) {
  .harbor-shell .nav-inner { padding: 14px 20px; }
  .harbor-shell .nav-links {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    background: var(--ink-2);
    border-bottom: 1px solid var(--line);
    flex-direction: column;
    gap: 0;
    padding: 6px 20px 14px;
    display: none;
    /* A long nav on a short phone in landscape would otherwise run off the bottom with no way
       to reach the last item. */
    max-height: calc(100dvh - 64px);
    overflow-y: auto;
  }
  .harbor-shell .nav-links.open { display: flex; }
  .harbor-shell .nav-links a { padding: 13px 0; border-bottom: 1px solid var(--line); }
  .harbor-shell .nav-links a:last-child { border-bottom: none; }
  .harbor-shell .nav-signin { display: block; color: var(--brass); font-weight: 600; }
  .harbor-shell .menu-toggle { display: inline-flex; }
  .harbor-shell .nav-cta { gap: 12px; }
  .harbor-shell .nav-cta .btn-ghost { display: none; }
}

/* The marketing sections are laid out on a 96px vertical rhythm and a 28px gutter, both of which
   are most of a phone screen on their own. */
@media (max-width: 720px) {
  .harbor-shell .wrap { padding: 0 20px; }
  .harbor-shell .site-footer { padding: 40px 0 28px; }
  .harbor-shell .footer-cols { gap: 32px; }
  .harbor-shell .footer-brand { max-width: none; }
}

@media (max-width: 560px) {
  .harbor-shell .wrap { padding: 0 16px; }
  .harbor-shell .nav-inner { padding: 12px 16px; }
  .harbor-shell .nav-cta .btn { padding: 9px 16px; font-size: 13.5px; }
  /* `max-height` rather than `height` — BrandLogo sizes itself with an inline style, which no
     selector can outrank. */
  .harbor-shell .nav-inner .brand-logo { max-height: 24px; }
  .harbor-shell .footer-cols { gap: 24px 32px; }
  .harbor-shell .footer-bottom { flex-direction: column; align-items: flex-start; gap: 8px; }
}

/* ---- footer ---- */
.harbor-shell .site-footer { border-top: 1px solid var(--line); padding: 56px 0 32px; }
.harbor-shell .footer-top { display: flex; justify-content: space-between; gap: 40px; flex-wrap: wrap; margin-bottom: 44px; }
.harbor-shell .footer-brand { max-width: 280px; }
.harbor-shell .footer-brand .brand { margin-bottom: 12px; }
.harbor-shell .footer-brand p { font-size: 13.5px; color: var(--slate-dim); }
.harbor-shell .footer-cols { display: flex; gap: 64px; flex-wrap: wrap; }
.harbor-shell .footer-col h5 { font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--slate-dim); margin-bottom: 16px; }
.harbor-shell .footer-col a { display: block; font-size: 14px; color: var(--slate); padding: 6px 0; }
.harbor-shell .footer-col a:hover { color: var(--parchment); }
.harbor-shell .footer-bottom { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; border-top: 1px solid var(--line); padding-top: 24px; font-size: 12.5px; color: var(--slate-dim); }
</style>
