<script setup lang="ts">
type ScanStatus = 'idle' | 'queued' | 'scanning' | 'done' | 'failed';

const props = defineProps<{ status: ScanStatus }>();

const labels: Record<ScanStatus, string> = {
  idle: 'Not scanned',
  queued: 'Queued',
  scanning: 'Scanning…',
  done: 'Scanned',
  failed: 'Scan failed',
};

const classes: Record<ScanStatus, string> = {
  idle: 'badge-neutral',
  queued: 'badge-neutral',
  scanning: 'badge-suspect',
  done: 'badge-good',
  failed: 'badge-toxic',
};

const label = computed(() => labels[props.status] ?? props.status);
const badgeClass = computed(() => classes[props.status] ?? 'badge-neutral');
</script>

<template>
  <span class="badge" :class="badgeClass">
    <span v-if="status === 'scanning' || status === 'queued'" class="pulse-dot" />
    {{ label }}
  </span>
</template>

<style scoped>
.pulse-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
  animation: pulse 1.2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 0.3; }
  50% { opacity: 1; }
}
</style>
