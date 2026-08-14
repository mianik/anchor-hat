<script setup lang="ts">
import { verdictLabel, type Verdict } from '~/utils/mock-data';

defineProps<{ verdict: Verdict }>();
</script>

<template>
  <span class="badge" :class="`badge-${verdict}`">{{ verdictLabel(verdict) }}</span>
</template>
