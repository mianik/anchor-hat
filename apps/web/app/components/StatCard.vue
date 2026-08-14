<script setup lang="ts">
defineProps<{
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'good' | 'toxic';
}>();
</script>

<template>
  <div class="stat-card card card-pad">
    <div class="stat-label">{{ label }}</div>
    <div class="stat-value" :class="tone && tone !== 'default' ? `tone-${tone}` : ''">{{ value }}</div>
    <div v-if="hint" class="stat-hint text-faint">{{ hint }}</div>
  </div>
</template>

<style scoped>
.stat-card {
  min-width: 0;
}
.stat-label {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-muted);
  margin-bottom: 10px;
}
.stat-value {
  font-size: 28px;
  font-weight: 700;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
}
.stat-value.tone-good {
  color: var(--good);
}
.stat-value.tone-toxic {
  color: var(--toxic);
}
.stat-hint {
  margin-top: 6px;
  font-size: 12px;
}
</style>
