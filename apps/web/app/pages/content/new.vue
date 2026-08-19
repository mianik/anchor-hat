<script setup lang="ts">
const route = useRoute();
const router = useRouter();

const initialType = route.query.type === 'post' ? 'post' : 'page';

async function create(payload: Record<string, unknown>) {
  const created = await $fetch<{ id: number }>('/api/v1/pages', { method: 'POST', body: payload });
  await router.replace(`/content/${created.id}`);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>New {{ initialType === 'post' ? 'post' : 'page' }}</h1>
      <NuxtLink to="/content" class="text-muted">← Back to Pages & blog</NuxtLink>
    </div>
    <CmsPageForm :initial-type="initialType" :submit-fn="create" />
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.page-header {
  display: flex;
  align-items: baseline;
  gap: 16px;
}
.page-header h1 {
  font-size: 22px;
  font-weight: 700;
}
</style>
