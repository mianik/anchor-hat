<script setup lang="ts">
/**
 * The 4 auth pages (login, signup, forgot-password, reset-password). Harbor-themed like the
 * rest of the site — see composables/useHarborTheme.ts.
 */
useHarborTheme();
</script>

<template>
  <div class="blank-layout">
    <NuxtLink to="/" class="back-home">← Back to Anchor Hat</NuxtLink>
    <slot />
    <FeedbackButton />
  </div>
</template>

<style scoped>
.blank-layout {
  min-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
}

.back-home {
  position: absolute;
  top: 24px;
  left: 28px;
  font-size: 13.5px;
  color: var(--text-muted);
}

.back-home:hover {
  color: var(--text);
}
</style>
