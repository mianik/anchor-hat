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
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  /* The top inset clears the absolutely-positioned "back" link, which on a phone would otherwise
     sit on top of the card's own heading; the side inset is what stops the card going edge to
     edge now that .auth-card is fluid rather than a fixed 380px. */
  padding: 76px 16px 40px;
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

@media (max-width: 560px) {
  .blank-layout {
    /* Centering a tall form vertically on a short screen pushes its submit button off the
       bottom — above the fold from the top is the useful anchor here. */
    align-items: flex-start;
    padding: 64px 14px 40px;
  }

  .back-home {
    top: 18px;
    left: 16px;
  }
}
</style>
