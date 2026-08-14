<script setup lang="ts">
const { data: projects, refresh } = await useFetch('/api/v1/projects', { default: () => [] });
const router = useRouter();
const showAddModal = ref(false);

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

async function onCreated(project: { id: number }) {
  // Creation already enqueued the first scan server-side (projects/index.post.ts) —
  // just land on the project page, which polls while scan_status is queued/scanning.
  showAddModal.value = false;
  await refresh();
  router.push(`/projects/${project.id}`);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Projects</h1>
        <p class="text-muted">One target domain per project — this is the unit backlinks, scoring, and prospecting are scoped to.</p>
      </div>
      <button class="btn btn-primary" @click="showAddModal = true">New project</button>
    </div>

    <div class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Referring domains</th>
              <th>Backlinks tracked</th>
              <th>Avg. quality</th>
              <th>Toxic</th>
              <th>Suspect</th>
              <th>Status</th>
              <th>Last pulled</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in projects" :key="p.id">
              <td>
                <NuxtLink :to="`/projects/${p.id}`" class="link-strong">{{ p.name }}</NuxtLink>
                <div class="text-faint">{{ p.target }}</div>
              </td>
              <td class="mono">{{ p.referringDomains.toLocaleString('en-US') }}</td>
              <td class="mono">{{ p.backlinks.toLocaleString('en-US') }}</td>
              <td class="mono">{{ p.avgQuality.toFixed(1) }}</td>
              <td class="mono" :class="p.toxicCount > 0 ? 'tone-toxic' : ''">{{ p.toxicCount }}</td>
              <td class="mono">{{ p.suspectCount }}</td>
              <td><ScanStatusBadge :status="p.scanStatus" /></td>
              <td class="text-faint">{{ p.lastSyncedAt ? formatDate(p.lastSyncedAt) : '—' }}</td>
            </tr>
            <tr v-if="projects.length === 0">
              <td colspan="8" class="text-faint">No projects yet — add a website to run your first scan.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <AddProjectModal v-if="showAddModal" @close="showAddModal = false" @created="onCreated" />
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
}
.page-header h1 {
  font-size: 22px;
  font-weight: 700;
}
.page-header p {
  margin-top: 4px;
  font-size: 13.5px;
  max-width: 560px;
}
.link-strong {
  font-weight: 600;
  color: var(--text);
}
.link-strong:hover {
  color: var(--brand);
}
.tone-toxic {
  color: var(--toxic);
  font-weight: 700;
}
</style>
