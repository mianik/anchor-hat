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
/* .page / .page-header come from main.css. This header is the one variant that is a heading
   beside a back-link rather than a title block beside actions, so it keeps its own alignment
   and stays left-packed instead of pushing the link to the far edge. */
.page-header {
  align-items: baseline;
  justify-content: flex-start;
  gap: 16px;
}
</style>
