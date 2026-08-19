<script setup lang="ts">
import { computed, ref } from 'vue';

interface CmsPage {
  id: number;
  type: 'page' | 'post';
  slug: string;
  title: string;
  status: 'draft' | 'published';
  isPublic: boolean;
  isIndexable: boolean;
  url: string;
  updatedAt: string;
}

const { data: rows, refresh } = await useFetch<CmsPage[]>('/api/v1/pages', { default: () => [] });

const typeFilter = ref<'all' | 'page' | 'post'>('all');
const visible = computed(() => rows.value.filter((r) => typeFilter.value === 'all' || r.type === typeFilter.value));

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function remove(id: number) {
  if (!window.confirm('Delete this permanently? This cannot be undone.')) return;
  await $fetch(`/api/v1/pages/${id}`, { method: 'DELETE' });
  await refresh();
}
</script>

<template>
  <div class="page">
    <ContentTabs active="pages" />
    <div class="page-header">
      <div>
        <h1>Pages & blog</h1>
        <p class="text-muted">
          Static pages (About, Contact, ...) and blog posts. Each row controls its own
          visibility — public reach and search-engine indexing are separate switches.
        </p>
      </div>
      <div class="header-actions">
        <NuxtLink to="/content/new?type=page" class="btn btn-secondary">New page</NuxtLink>
        <NuxtLink to="/content/new?type=post" class="btn btn-primary">New post</NuxtLink>
      </div>
    </div>

    <div class="filter-row">
      <select v-model="typeFilter" class="filter-select">
        <option value="all">All content</option>
        <option value="page">Pages</option>
        <option value="post">Posts</option>
      </select>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Type</th>
              <th>URL</th>
              <th>Status</th>
              <th>Public</th>
              <th>Indexable</th>
              <th>Updated</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in visible" :key="r.id">
              <td class="link-strong">{{ r.title }}</td>
              <td class="text-muted">{{ r.type === 'post' ? 'Post' : 'Page' }}</td>
              <td class="mono text-faint">{{ r.url }}</td>
              <td>
                <span class="badge" :class="r.status === 'published' ? 'badge-good' : 'badge-neutral'">
                  {{ r.status === 'published' ? 'Published' : 'Draft' }}
                </span>
              </td>
              <td class="text-muted">{{ r.isPublic ? 'Yes' : 'No' }}</td>
              <td class="text-muted">{{ r.isIndexable ? 'Yes' : 'No' }}</td>
              <td class="text-faint">{{ formatDate(r.updatedAt) }}</td>
              <td>
                <div class="row-actions">
                  <NuxtLink :to="`/content/${r.id}`" class="btn btn-sm btn-secondary">Edit</NuxtLink>
                  <button class="btn btn-sm btn-ghost btn-danger" @click="remove(r.id)">Delete</button>
                </div>
              </td>
            </tr>
            <tr v-if="!visible.length">
              <td colspan="8" class="text-faint empty-row">Nothing here yet.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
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
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.page-header h1 {
  font-size: 22px;
  font-weight: 700;
}
.page-header p {
  margin-top: 4px;
  font-size: 13.5px;
  max-width: 640px;
}
.header-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}
.filter-row {
  display: flex;
}
.row-actions {
  display: flex;
  gap: 8px;
}
.btn-danger {
  color: var(--toxic);
}
.empty-row {
  text-align: center;
  padding: 24px 0;
}
</style>
