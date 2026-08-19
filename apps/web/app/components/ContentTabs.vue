<script setup lang="ts">
defineProps<{ active: 'pages' | 'navigation' | 'footer' | 'home' }>();

const tabs = [
  { key: 'pages', to: '/content', label: 'Pages & posts' },
  { key: 'navigation', to: '/content/navigation', label: 'Navigation' },
  { key: 'footer', to: '/content/footer', label: 'Footer' },
  { key: 'home', to: '/content/home-page', label: 'Home page' },
] as const;
</script>

<template>
  <nav class="content-tabs">
    <NuxtLink v-for="tab in tabs" :key="tab.key" :to="tab.to" class="tab" :class="{ active: tab.key === active }">
      {{ tab.label }}
    </NuxtLink>
  </nav>
</template>

<style scoped>
.content-tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 4px;
}
.tab {
  padding: 9px 14px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-muted);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
}
.tab:hover {
  color: var(--text);
}
.tab.active {
  color: var(--brand);
  border-bottom-color: var(--brand);
}
</style>
