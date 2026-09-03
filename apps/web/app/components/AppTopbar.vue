<script setup lang="ts">
const auth = useAuthStore();
const router = useRouter();

// Only rendered below 1024px, where AppSidebar is a drawer rather than a permanent column.
const { open: navOpen, toggle: toggleNav } = useAppNav();

const { data: workspace } = await useFetch('/api/v1/workspace');

/** Provider spend against the credit cap is an automation-tool concern — a marketplace member
 *  has no jobs running and nothing to bill, so the meter would read as a mystery quota. */
const showCredit = computed(() => auth.isSuperAdmin && workspace.value != null);

const creditPct = computed(() => {
  if (!workspace.value) return 0;
  return Math.round((workspace.value.creditUsedUsd / workspace.value.creditCapUsd) * 100);
});

const displayEmail = computed(() => auth.user?.email ?? '');

async function logout() {
  await auth.logout();
  // Home, not /login — signing out drops you back to the public site, and offering the login
  // form again reads as "that didn't work". Signing back in is one click away in the nav.
  router.push('/');
}
</script>

<template>
  <header class="topbar">
    <div class="topbar-left">
      <button
        v-if="auth.isSuperAdmin"
        class="nav-toggle"
        type="button"
        aria-label="Toggle navigation"
        :aria-expanded="navOpen"
        @click="toggleNav"
      >
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
          <path d="M4 6h16M4 12h16M4 18h16" />
        </svg>
      </button>

      <div class="workspace-pill">
        <span class="dot" />
        {{ workspace?.name }}
        <span class="text-faint plan">· {{ workspace?.plan }}</span>
      </div>
    </div>

    <div class="topbar-right">
      <div
        v-if="showCredit && workspace"
        class="credit-meter"
        :title="`$${workspace.creditUsedUsd.toFixed(2)} of $${workspace.creditCapUsd.toFixed(2)} used this period`"
      >
        <div class="credit-label">
          <span>Credit used</span>
          <span class="mono">${{ workspace.creditUsedUsd.toFixed(2) }} / ${{ workspace.creditCapUsd.toFixed(2) }}</span>
        </div>
        <div class="credit-bar">
          <div class="credit-bar-fill" :style="{ width: creditPct + '%' }" />
        </div>
      </div>

      <div class="user-menu">
        <div class="avatar">{{ (displayEmail[0] ?? 'U').toUpperCase() }}</div>
        <span class="user-email text-muted">{{ displayEmail }}</span>
        <button class="btn btn-ghost btn-sm" @click="logout">Log out</button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.topbar {
  height: 64px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 24px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

/* The drawer's only way in — hidden at the width where AppSidebar is a permanent column. */
.nav-toggle {
  display: none;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  margin-left: -8px;
  border-radius: var(--radius-sm);
  color: var(--text-muted);
}

.nav-toggle:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.workspace-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--good);
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 24px;
}

.credit-meter {
  width: 190px;
}

.credit-label {
  display: flex;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-muted);
  margin-bottom: 4px;
}

.credit-bar {
  height: 5px;
  border-radius: 999px;
  background: var(--neutral-tint);
  overflow: hidden;
}

.credit-bar-fill {
  height: 100%;
  background: var(--brand);
  border-radius: 999px;
}

.user-menu {
  display: flex;
  align-items: center;
  gap: 9px;
}

.avatar {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--brand-tint);
  color: var(--brand-dark);
  font-weight: 700;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.user-email {
  font-size: 13px;
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 1024px) {
  .nav-toggle {
    display: inline-flex;
  }
}

/**
 * The bar has to survive down to ~320px, and it holds four things that all want room. They drop
 * in order of how recoverable they are elsewhere: the credit meter is on /settings, the email is
 * on the avatar's own initial, the plan is in the workspace switcher. Log out is the one control
 * with no other home, so it never drops.
 */
@media (max-width: 900px) {
  .topbar {
    padding: 0 16px;
  }

  .credit-meter {
    display: none;
  }

  .topbar-right {
    gap: 12px;
  }
}

@media (max-width: 560px) {
  .user-email,
  .plan {
    display: none;
  }
}
</style>
