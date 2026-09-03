<script setup lang="ts">
const route = useRoute();
const router = useRouter();
const id = route.params.id as string;

const { data: page } = await useFetch(`/api/v1/pages/${id}`);

async function save(payload: Record<string, unknown>) {
  page.value = await $fetch(`/api/v1/pages/${id}`, { method: 'PATCH', body: payload });
}

async function remove() {
  await $fetch(`/api/v1/pages/${id}`, { method: 'DELETE' });
  await router.replace('/content');
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <h1>Edit {{ page?.type === 'post' ? 'post' : 'page' }}</h1>
      <NuxtLink to="/content" class="text-muted">← Back to Pages & blog</NuxtLink>
    </div>
    <CmsPageForm v-if="page" :page="page" :submit-fn="save" :delete-fn="remove" />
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
