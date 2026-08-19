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
