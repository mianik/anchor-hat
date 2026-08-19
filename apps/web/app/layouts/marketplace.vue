<script setup lang="ts">
import { computed } from 'vue';

/**
 * Shell for the logged-in marketplace app (browse board, my listings & posts, messages,
 * moderation). Distinct from layouts/default.vue (AppSidebar + AppTopbar), which is the
 * internal automation tool, reachable only by a super admin (see auth.global.ts) — a super
 * admin visiting the marketplace gets a "Dashboard" link here to jump back. Both share the
 * site's one palette; see composables/useHarborTheme.ts.
 */
const auth = useAuthStore();
const router = useRouter();

useHarborTheme();

const { data: workspace } = await useFetch('/api/v1/workspace');
// Not awaited: this shell shouldn't block on it, same reasoning AppSidebar used.
const { data: inbox } = useFetch('/api/v1/marketplace/unread', { lazy: true, default: () => ({ unread: 0 }) });
const unread = computed(() => inbox.value?.unread ?? 0);

const route = useRoute();
const isActive = (to: string) => route.path === to || route.path.startsWith(`${to}/`);

async function logout() {
  await auth.logout();
  // Home, not /login — see AppTopbar.vue's logout for the reasoning.
  router.push('/');
}
</script>

<template>
  <div class="marketplace-shell">
    <header class="nav">
      <div class="nav-inner">
        <NuxtLink to="/marketplace" class="brand"><span class="brand-mark">AH</span> Anchor Hat</NuxtLink>

        <nav class="nav-links">
          <NuxtLink to="/marketplace" class="nav-link" :class="{ active: isActive('/marketplace') && route.path === '/marketplace' }">Browse</NuxtLink>
          <NuxtLink to="/marketplace/mine" class="nav-link" :class="{ active: isActive('/marketplace/mine') }">My listings &amp; posts</NuxtLink>
          <NuxtLink to="/marketplace/inbox" class="nav-link" :class="{ active: isActive('/marketplace/inbox') }">
            Messages
            <span v-if="unread > 0" class="nav-badge">{{ unread }}</span>
          </NuxtLink>
          <NuxtLink to="/marketplace/settings" class="nav-link" :class="{ active: isActive('/marketplace/settings') || isActive('/marketplace/members') }">My profile</NuxtLink>
          <NuxtLink v-if="auth.isSuperAdmin" to="/marketplace/moderation" class="nav-link" :class="{ active: isActive('/marketplace/moderation') }">Moderation</NuxtLink>
        </nav>

        <div class="nav-right">
          <NotificationBell />
          <span class="workspace-pill">{{ workspace?.name }}</span>
          <NuxtLink v-if="auth.isSuperAdmin" to="/dashboard" class="btn btn-ghost btn-sm">Dashboard</NuxtLink>
          <button class="btn btn-ghost btn-sm" @click="logout">Log out</button>
        </div>
      </div>
    </header>

    <main class="shell-content">
      <slot />
    </main>

    <FeedbackButton />
  </div>
</template>

<style scoped>
.marketplace-shell {
  min-height: 100vh;
}

.nav {
  position: sticky;
  top: 0;
  z-index: 40;
  background: rgba(11, 18, 32, 0.86);
  backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--border);
}

.nav-inner {
  display: flex;
  align-items: center;
  gap: 28px;
  padding: 14px 28px;
  max-width: 1280px;
  margin: 0 auto;
}

.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  font-family: 'Fraunces', serif;
  font-weight: 700;
  font-size: 17px;
  color: var(--text);
  flex-shrink: 0;
}

.brand-mark {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  background: linear-gradient(135deg, var(--brand), var(--brand-glow));
  color: var(--on-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 11.5px;
  flex-shrink: 0;
}

.nav-links {
  display: flex;
  align-items: center;
  gap: 6px;
  flex: 1;
}

.nav-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 999px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-muted);
}

.nav-link:hover {
  color: var(--text);
  background: var(--surface-muted);
}

.nav-link.active {
  color: var(--text);
  background: var(--surface);
}

.nav-badge {
  min-width: 17px;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--on-brand);
  font-size: 10.5px;
  font-weight: 700;
  text-align: center;
}

.nav-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.workspace-pill {
  font-size: 12.5px;
  color: var(--text-faint);
  padding-right: 4px;
}

.shell-content {
  padding: 28px 28px 56px;
  max-width: 1280px;
  width: 100%;
  margin: 0 auto;
}

@media (max-width: 900px) {
  .nav-inner {
    flex-wrap: wrap;
    gap: 12px;
  }
  .nav-links {
    order: 3;
    width: 100%;
    overflow-x: auto;
  }
}
</style>
