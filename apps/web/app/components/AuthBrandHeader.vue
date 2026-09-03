<script setup lang="ts">
defineProps<{ subtitle: string }>();
</script>

<template>
  <div class="auth-brand">
    <!-- The wordmark *is* the h1 here: this is the page's own heading, not a nav lockup, so the
         name stays in the heading level rather than becoming decoration next to one. -->
    <h1><BrandLogo :height="30" /></h1>
    <p class="text-muted">{{ subtitle }}</p>
  </div>
</template>

<style scoped>
.auth-brand {
  margin-bottom: 26px;
}

.auth-brand h1 {
  margin-bottom: 8px;
}

.auth-brand p {
  font-size: 12.5px;
  margin-top: 2px;
}
</style>
