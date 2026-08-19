<script setup lang="ts">
const auth = useAuthStore();
const router = useRouter();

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
    <div class="workspace-pill">
      <span class="dot" />
      {{ workspace?.name }}
      <span class="text-faint">· {{ workspace?.plan }}</span>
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
  padding: 0 24px;
  background: var(--surface);
  border-bottom: 1px solid var(--border);
}

.workspace-pill {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 13.5px;
  font-weight: 600;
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
}
</style>
