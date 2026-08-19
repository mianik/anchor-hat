<script setup lang="ts">
defineProps<{ subtitle: string }>();
</script>

<template>
  <div class="auth-brand">
    <div class="brand-mark">AH</div>
    <div>
      <h1>Anchor Hat</h1>
      <p class="text-muted">{{ subtitle }}</p>
    </div>
  </div>
</template>

<style scoped>
.auth-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 26px;
}

.brand-mark {
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: linear-gradient(135deg, var(--brand), var(--brand-glow));
  color: var(--on-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 14px;
  flex-shrink: 0;
}

.auth-brand h1 {
  font-size: 17px;
  font-weight: 700;
}

.auth-brand p {
  font-size: 12.5px;
  margin-top: 2px;
}
</style>
