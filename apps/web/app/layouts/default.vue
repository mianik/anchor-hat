<script setup lang="ts">
/**
 * The internal automation tool's shell (super-admin only — see auth.global.ts). Shares the
 * site's one palette with the marketing pages and the marketplace; see
 * composables/useHarborTheme.ts.
 */
useHarborTheme();
</script>

<template>
  <div class="shell">
    <AppSidebar />
    <div class="shell-main">
      <AppTopbar />
      <main class="shell-content">
        <slot />
      </main>
    </div>
    <FeedbackButton />
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  min-height: 100vh;
}

.shell-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.shell-content {
  flex: 1;
  padding: 28px 32px 48px;
  max-width: 1280px;
  width: 100%;
  margin: 0 auto;
}
</style>
