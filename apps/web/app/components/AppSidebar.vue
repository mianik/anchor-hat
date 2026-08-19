<script setup lang="ts">
import { computed } from 'vue';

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
</script>

<template>
  <aside v-if="isSuperAdmin" class="sidebar">
    <NuxtLink to="/dashboard" class="brand">
      <div class="brand-mark">AH</div>
      <div>
        <div class="brand-name">Anchor Hat</div>
        <div class="brand-sub">LinkOps</div>
      </div>
    </NuxtLink>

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

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 8px 22px;
}

.brand-mark {
  width: 34px;
  height: 34px;
  border-radius: 9px;
  background: linear-gradient(135deg, var(--brand), var(--brand-glow));
  color: var(--on-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.02em;
}

.brand-name {
  color: var(--sidebar-text-active);
  font-weight: 700;
  font-size: 14.5px;
  line-height: 1.2;
}

.brand-sub {
  font-size: 11.5px;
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
</style>
