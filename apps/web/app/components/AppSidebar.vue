<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, watch } from 'vue';

const auth = useAuthStore();

/**
 * The internal automation tool's nav. Every page behind layouts/default.vue is admin-gated
 * now (see auth.global.ts) — the marketplace moved to its own shell (layouts/marketplace.vue,
 * harbor-themed) with its own nav, so this sidebar no longer needs to double as the
 * marketplace's navigation the way it used to. `marketplace` below is just a shortcut so an
 * admin can jump over to the product; everything else here is internal tooling.
 *
 * Hiding is cosmetic on its own; `server/middleware/require-super-admin.ts` is what actually
 * refuses the data.
 */
const navItems = [
  { to: '/marketplace', label: 'Marketplace ↗', icon: 'M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5' },
  { to: '/dashboard', label: 'Dashboard', icon: 'M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z' },
  { to: '/projects', label: 'Projects', icon: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z' },
  { to: '/review-queue', label: 'Review Queue', icon: 'M12 2 3 6v6c0 5 4 8.5 9 10 5-1.5 9-5 9-10V6l-9-4Zm-1.2 13.6L7 11.8l1.4-1.4 2.4 2.4L15.6 8l1.4 1.4-6.2 6.2Z' },
  { to: '/prospecting', label: 'Prospecting', icon: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 4a6 6 0 1 1 0 12 6 6 0 0 1 0-12Zm0 4a2 2 0 1 1 0 4 2 2 0 0 1 0-4Z' },
  { to: '/site-finder', label: 'Site Finder', icon: 'M10.5 3a7.5 7.5 0 1 0 4.55 13.45l4.25 4.25 1.4-1.4-4.25-4.25A7.5 7.5 0 0 0 10.5 3Zm0 2a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11Z' },
  { to: '/outreach', label: 'Outreach', icon: 'M3 6h18v12H3V6Zm0 0 9 7 9-7' },
  { to: '/content', label: 'Pages & Blog', icon: 'M6 2h9l5 5v15H6V2Zm9 0v5h5M9 12h7M9 16h5' },
  { to: '/settings', label: 'Settings', icon: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm8.4 4a7.6 7.6 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2-1.2L15.5 3h-4l-.4 2.6a7.6 7.6 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 2 1.2L11.5 21h4l.4-2.6a7.6 7.6 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6a7.6 7.6 0 0 0 .1-1.2Z' },
];

const isSuperAdmin = computed(() => auth.isSuperAdmin);

const route = useRoute();
const isActive = (to: string) => to !== '/marketplace' && route.path.startsWith(to);

/**
 * Below 1024px this column is an off-canvas drawer over the content instead of a permanent
 * gutter — 232px of nav out of a 390px phone leaves no page. The open flag is shared with the
 * topbar's hamburger; see composables/useAppNav.ts.
 */
const { open, close } = useAppNav();

// Escape and a scroll lock, only while the drawer is actually covering the page. The lock is on
// <body> rather than the drawer's own overscroll because the drawer is short: scrolling past its
// last item otherwise scrolls the page underneath it, which looks like the drawer sliding away.
watch(open, (isOpen) => {
  if (!import.meta.client) return;
  document.body.style.overflow = isOpen ? 'hidden' : '';
});

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') close();
}

onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  if (import.meta.client) document.body.style.overflow = '';
});
</script>

<template>
  <template v-if="isSuperAdmin">
    <!-- Only ever visible in drawer mode: the media query below is what gives it a size. -->
    <div class="nav-scrim" :class="{ visible: open }" @click="close" />

    <aside class="sidebar" :class="{ open }">
      <div class="brand-row">
        <NuxtLink to="/dashboard" class="brand">
          <BrandLogo :height="22" />
          <div class="brand-sub">LinkOps</div>
        </NuxtLink>
        <button class="drawer-close" type="button" aria-label="Close menu" @click="close">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      <nav class="nav">
        <NuxtLink
          v-for="item in navItems"
          :key="item.to"
          :to="item.to"
          class="nav-item"
          :class="{ active: isActive(item.to) }"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path :d="item.icon" />
          </svg>
          <span>{{ item.label }}</span>
        </NuxtLink>
      </nav>

      <div class="sidebar-footer">
        <div class="ceiling-note">Cloudflare Pages beta · build order §1–3</div>
      </div>
    </aside>
  </template>
</template>

<style scoped>
.sidebar {
  width: 232px;
  flex-shrink: 0;
  background: var(--sidebar-bg);
  color: var(--sidebar-text);
  display: flex;
  flex-direction: column;
  padding: 18px 14px;
  min-height: 100vh;
}

.brand-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

/* The wordmark carries the name, so "LinkOps" sits under it as the product qualifier rather
   than beside a lettermark. 232px of sidebar minus padding leaves ~200px — the logo at 22px
   tall is ~99px wide, so it never crowds. */
.brand {
  display: block;
  padding: 6px 8px 22px;
}

/* Drawer-only: the scrim is the other way out, but a visible control has to exist for anyone
   who can't tap "somewhere else". */
.drawer-close {
  display: none;
  padding: 6px;
  border-radius: var(--radius-sm);
  color: var(--sidebar-text);
}

.drawer-close:hover {
  background: var(--sidebar-active-bg);
  color: var(--sidebar-text-active);
}

.brand-sub {
  margin-top: 5px;
  font-size: 11.5px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #8b95a5;
}

.nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 9px 12px;
  border-radius: var(--radius-sm);
  font-size: 13.5px;
  font-weight: 500;
  color: var(--sidebar-text);
}

.nav-item svg {
  opacity: 0.75;
  flex-shrink: 0;
}

.nav-item:hover {
  background: var(--sidebar-active-bg);
  color: var(--sidebar-text-active);
}

.nav-item.active {
  background: var(--sidebar-active-bg);
  color: var(--sidebar-text-active);
}

.nav-item.active svg {
  opacity: 1;
  color: var(--brand);
}

.sidebar-footer {
  margin-top: auto;
  padding: 12px 8px 4px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}

.ceiling-note {
  font-size: 11px;
  color: #6b7688;
  line-height: 1.4;
}

/* The scrim only exists in drawer mode; above the breakpoint it has no size and no paint. */
.nav-scrim {
  display: none;
}

/**
 * Drawer mode. 1024px rather than a phone width because the shell is sidebar + topbar + a
 * 1280px content column: on a tablet the sidebar is still the thing squeezing the tables, and
 * the topbar's hamburger appears at the same breakpoint (AppTopbar.vue) — change one, change
 * both or the drawer becomes unreachable.
 */
@media (max-width: 1024px) {
  .sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 90;
    width: 268px;
    max-width: 84vw;
    padding-top: 16px;
    box-shadow: var(--shadow-md);
    overflow-y: auto;
    transform: translateX(-100%);
    transition: transform 0.22s ease;
  }

  .sidebar.open {
    transform: none;
  }

  .drawer-close {
    display: inline-flex;
  }

  .nav-scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 89;
    background: rgba(2, 6, 16, 0.55);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease;
  }

  .nav-scrim.visible {
    opacity: 1;
    pointer-events: auto;
  }

  /* Nav rows are the primary touch target in this shell, so they get a full 44px here rather
     than the 34px that reads fine under a mouse. */
  .nav-item {
    padding: 12px;
    font-size: 14.5px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sidebar,
  .nav-scrim {
    transition: none;
  }
}
</style>
