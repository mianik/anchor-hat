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
  /* Not just cosmetic: below 1024px AppSidebar leaves the flex row and becomes a fixed drawer,
     so `.shell-main` is the only child and must not itself be able to overflow sideways. */
  min-height: 100dvh;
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

/* The extra bottom padding is for the feedback widget, which floats over the bottom-right
   corner — on a narrow page it otherwise covers the last row of whatever is on screen. */
@media (max-width: 1024px) {
  .shell-content {
    padding: 22px 20px 64px;
  }
}

@media (max-width: 560px) {
  .shell-content {
    padding: 18px 14px 72px;
  }
}
</style>
