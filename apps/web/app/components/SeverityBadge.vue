<script setup lang="ts">
import type { Severity } from '~/utils/mock-data';

defineProps<{ severity: Severity }>();
</script>

<template>
  <span class="badge" :class="`badge-severity-${severity}`">{{ severity }}</span>
</template>
