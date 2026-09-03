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
        <NuxtLink to="/marketplace" class="brand"><BrandLogo :height="24" /></NuxtLink>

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
  min-height: 100dvh;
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
  display: inline-flex;
  align-items: center;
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

/**
 * Five nav links plus a bell, a workspace name and two buttons never fit one phone-width row, so
 * below 900px the links drop to their own full-width row and scroll horizontally. A scrolling
 * strip rather than a hamburger because there are only five destinations and they're the whole
 * app — hiding them behind a second tap costs more than the swipe does.
 */
@media (max-width: 900px) {
  .nav-inner {
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px 20px;
  }

  .nav-links {
    order: 3;
    /* `flex: 0 0 100%`, not `width: 100%`: the base rule is `flex: 1`, whose `flex-basis: 0%`
       overrides `width` on the main axis — so the strip stayed on the brand's line and shrank
       into whatever few pixels were left instead of wrapping to a row of its own. */
    flex: 0 0 100%;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    -webkit-overflow-scrolling: touch;
    scrollbar-width: none;
    /* The strip is one row that scrolls; without this the pills wrap into a taller block and
       the "scrollable" affordance disappears along with the overflow. */
    flex-wrap: nowrap;
  }

  .nav-links::-webkit-scrollbar {
    display: none;
  }

  .nav-link {
    flex-shrink: 0;
  }

  .shell-content {
    padding: 22px 20px 64px;
  }
}

@media (max-width: 560px) {
  .nav-inner {
    padding: 10px 14px;
  }

  /* The workspace name is on /marketplace/settings and in the profile link; at this width it is
     the difference between the log-out button fitting on the row and not. */
  .workspace-pill {
    display: none;
  }

  /* Brand + bell + (admin) Dashboard + Log out still overruns a 360px row, and the brand mark is
     the one thing here that stays legible when it shrinks. `max-height` rather than `height`
     because BrandLogo sets its size as an inline style, which no selector can outrank. */
  .brand :deep(.brand-logo) {
    max-height: 20px;
  }

  .nav-right {
    gap: 6px;
  }

  .shell-content {
    padding: 18px 14px 72px;
  }
}
</style>
