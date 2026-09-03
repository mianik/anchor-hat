<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';

/**
 * Prospecting workflow, project-scoped (?project=<id>):
 *  1. import GSC performance data → pick keyword targets (top 3 suggested, client can override)
 *  2. run the worker chain (competitors → backlink gap → guest-post footprints)
 *  3. triage the ranked prospect list (≤300 by design)
 */

const route = useRoute();
const router = useRouter();

const { data: projects } = await useFetch('/api/v1/projects', { default: () => [] });

const projectId = computed<number | null>(() => {
  const q = Number(route.query.project);
  if (Number.isInteger(q) && q > 0) return q;
  return projects.value.length > 0 ? Number(projects.value[0].id) : null;
});

function selectProject(e: Event) {
  const id = (e.target as HTMLSelectElement).value;
  router.replace({ query: { ...route.query, project: id } });
}

// --- step 1: keyword targets -------------------------------------------------------------

const { data: kw, refresh: refreshKeywords } = await useFetch(
  () => `/api/v1/projects/${projectId.value}/keyword-targets`,
  { immediate: !!projectId.value, watch: [projectId], default: () => null },
);

const selectedTargets = computed(() => kw.value?.selected ?? []);
const suggestions = computed(() => kw.value?.suggestions ?? { queries: [], pages: [] });
const hasGscData = computed(
  () => suggestions.value.queries.length > 0 || suggestions.value.pages.length > 0,
);

const editingKeywords = ref(false);
const checked = ref<Set<string>>(new Set());
const manualKeyword = ref('');
const keywordError = ref('');
const savingKeywords = ref(false);

watch([kw, editingKeywords], () => {
  if (!editingKeywords.value) return;
  const pre = new Set<string>(selectedTargets.value.map((t: { keyword: string }) => t.keyword));
  if (pre.size === 0) {
    // Workflow default: top 3 queries by clicks.
    for (const q of suggestions.value.queries.slice(0, 3)) pre.add(q.query);
  }
  checked.value = pre;
}, { immediate: true });

function toggleKeyword(keyword: string) {
  const next = new Set(checked.value);
  if (next.has(keyword)) next.delete(keyword);
  else next.add(keyword);
  checked.value = next;
}

function addManualKeyword() {
  const keyword = manualKeyword.value.trim().toLowerCase();
  if (!keyword) return;
  const next = new Set(checked.value);
  next.add(keyword);
  checked.value = next;
  manualKeyword.value = '';
}

async function saveKeywords() {
  keywordError.value = '';
  if (checked.value.size === 0) {
    keywordError.value = 'Pick at least one keyword.';
    return;
  }
  savingKeywords.value = true;
  try {
    await $fetch(`/api/v1/projects/${projectId.value}/keyword-targets`, {
      method: 'POST',
      body: { keywords: [...checked.value].map((keyword) => ({ keyword })) },
    });
    editingKeywords.value = false;
    await refreshKeywords();
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    keywordError.value = e?.data?.statusMessage || 'Could not save keyword targets.';
  } finally {
    savingKeywords.value = false;
  }
}

// GSC performance CSV import (inline, not the Links-report modal)
const importError = ref('');
const importing = ref(false);
const importResult = ref('');

async function onCsvChange(e: Event) {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !projectId.value) return;
  importError.value = '';
  importResult.value = '';
  importing.value = true;
  try {
    const csv = await file.text();
    const result = await $fetch(`/api/v1/projects/${projectId.value}/gsc-queries-import`, {
      method: 'POST',
      body: { csv },
    });
    importResult.value = `${result.rowsParsed} rows parsed — ${result.queries} queries, ${result.pages} pages on file.`;
    editingKeywords.value = true;
    await refreshKeywords();
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    importError.value = e?.data?.statusMessage || 'Could not import that file.';
  } finally {
    importing.value = false;
    input.value = '';
  }
}

// --- steps 2+3: run chain, competitors, prospects ----------------------------------------

const { data: prospectData, refresh: refreshProspects } = await useFetch(
  () => `/api/v1/projects/${projectId.value}/prospects`,
  { immediate: !!projectId.value, watch: [projectId], default: () => null },
);
const { data: competitors, refresh: refreshCompetitors } = await useFetch(
  () => `/api/v1/projects/${projectId.value}/competitors`,
  { immediate: !!projectId.value, watch: [projectId], default: () => [] },
);

const prospectStatus = computed(() => prospectData.value?.prospectStatus ?? 'idle');
const prospects = computed(() => prospectData.value?.prospects ?? []);
const running = computed(() => prospectStatus.value === 'queued' || prospectStatus.value === 'running');

const runError = ref('');
async function runProspecting() {
  runError.value = '';
  try {
    await $fetch(`/api/v1/projects/${projectId.value}/prospect`, { method: 'POST' });
    await refreshProspects();
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    runError.value = e?.data?.statusMessage || 'Could not start prospecting.';
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null;
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
watch(running, (isRunning) => {
  if (isRunning && !pollTimer) {
    pollTimer = setInterval(async () => {
      await refreshProspects();
      await refreshCompetitors();
    }, 2500);
  } else if (!isRunning) {
    stopPolling();
  }
}, { immediate: true });
onUnmounted(stopPolling);

async function setProspectTriage(id: number, status: 'qualified' | 'rejected' | 'new') {
  await $fetch(`/api/v1/prospects/${id}`, { method: 'PATCH', body: { status } });
  await refreshProspects();
}

const sourceLabel: Record<string, string> = {
  competitor_intersection: 'Backlink gap',
  serp: 'Guest post',
  manual: 'Manual',
  import: 'Import',
};

const statusTone: Record<string, string> = {
  idle: 'badge-neutral',
  queued: 'badge-neutral',
  running: 'badge-neutral',
  done: 'badge-good',
  failed: 'badge-toxic',
};
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Prospecting</h1>
        <p class="text-muted">
          Keyword targets → SERP competitors → backlink gap (≥2 shared links) + guest-post
          footprints → a ranked outreach list capped at {{ prospectData?.listCap ?? 300 }} sites.
        </p>
      </div>
      <select v-if="projects.length > 0" class="project-select" :value="projectId ?? ''" @change="selectProject">
        <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select>
    </div>

    <div v-if="!projectId" class="card empty-card">
      <p class="text-faint">No projects yet — <NuxtLink to="/projects">add a website</NuxtLink> first.</p>
    </div>

    <template v-else>
      <!-- Step 1: keyword targets -->
      <div class="card step-card">
        <div class="step-header">
          <div>
            <h2><span class="step-num">1</span> Keyword targets</h2>
            <p class="text-muted">
              Import your Search Console performance export (Queries.csv) — the top 3 queries by
              clicks are pre-picked, override freely.
            </p>
          </div>
          <div class="step-actions">
            <label class="btn btn-secondary btn-sm file-btn">
              {{ importing ? 'Importing…' : 'Import GSC CSV' }}
              <input type="file" accept=".csv,text/csv" :disabled="importing" @change="onCsvChange" />
            </label>
            <button
              v-if="selectedTargets.length > 0 && !editingKeywords"
              class="btn btn-secondary btn-sm" @click="editingKeywords = true"
            >Edit</button>
          </div>
        </div>
        <p v-if="importError" class="auth-error">{{ importError }}</p>
        <p v-if="importResult" class="text-faint import-note">{{ importResult }}</p>

        <div v-if="selectedTargets.length > 0 && !editingKeywords" class="chips">
          <span v-for="t in selectedTargets" :key="t.id" class="chip">
            {{ t.keyword }}
            <span v-if="t.clicks != null" class="chip-meta mono">{{ t.clicks }} clicks</span>
          </span>
        </div>

        <div v-else-if="editingKeywords || hasGscData" class="picker">
          <div v-if="suggestions.queries.length > 0" class="table-scroll">
            <table class="data-table">
              <thead>
                <tr><th></th><th>Query</th><th>Clicks</th><th>Impressions</th><th>Avg. position</th></tr>
              </thead>
              <tbody>
                <tr v-for="q in suggestions.queries" :key="q.query">
                  <td><input type="checkbox" :checked="checked.has(q.query)" @change="toggleKeyword(q.query)" /></td>
                  <td>{{ q.query }}</td>
                  <td class="mono">{{ q.clicks }}</td>
                  <td class="mono">{{ q.impressions }}</td>
                  <td class="mono">{{ q.position ?? '—' }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="manual-row">
            <input
              v-model="manualKeyword" type="text" placeholder="Add a keyword manually…"
              @keydown.enter.prevent="addManualKeyword"
            />
            <button class="btn btn-secondary btn-sm" @click="addManualKeyword">Add</button>
          </div>
          <div v-if="checked.size > 0" class="chips">
            <span v-for="keyword in checked" :key="keyword" class="chip chip-active" @click="toggleKeyword(keyword)">
              {{ keyword }} ✕
            </span>
          </div>
          <p v-if="keywordError" class="auth-error">{{ keywordError }}</p>
          <div class="picker-actions">
            <button class="btn btn-primary btn-sm" :disabled="savingKeywords" @click="saveKeywords">
              {{ savingKeywords ? 'Saving…' : `Save ${checked.size} keyword${checked.size === 1 ? '' : 's'}` }}
            </button>
          </div>
        </div>

        <p v-else class="text-faint">
          No GSC data yet. Export <strong>Performance → Queries</strong> from Search Console and
          import it, or add keywords manually after importing.
        </p>
      </div>

      <!-- Step 2: competitors -->
      <div class="card step-card">
        <div class="step-header">
          <div>
            <h2><span class="step-num">2</span> Competitors &amp; discovery run</h2>
            <p class="text-muted">
              Top-10 SERP domains per keyword; the 5 broadest become the backlink-gap set.
            </p>
          </div>
          <div class="step-actions">
            <span class="badge" :class="statusTone[prospectStatus]">{{ prospectStatus }}</span>
            <button
              class="btn btn-primary btn-sm"
              :disabled="running || selectedTargets.length === 0"
              @click="runProspecting"
            >{{ running ? 'Running…' : 'Find competitors & prospects' }}</button>
          </div>
        </div>
        <p v-if="runError" class="auth-error">{{ runError }}</p>
        <p v-if="prospectStatus === 'failed' && prospectData?.lastProspectError" class="auth-error">
          {{ prospectData.lastProspectError }}
        </p>

        <div v-if="competitors.length > 0" class="table-scroll">
          <table class="data-table">
            <thead>
              <tr><th>Competitor domain</th><th>Keywords ranked</th><th>Best position</th><th>In gap set</th></tr>
            </thead>
            <tbody>
              <tr v-for="c in competitors.slice(0, 15)" :key="c.id">
                <td class="link-strong">{{ c.domain }}</td>
                <td class="mono">{{ c.queryCount }}</td>
                <td class="mono">{{ c.bestPosition ?? '—' }}</td>
                <td><span v-if="c.isSelected" class="badge badge-good">top 5</span></td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="text-faint">No competitors yet — save keyword targets and run discovery.</p>
      </div>

      <!-- Step 3: prospects -->
      <div class="card step-card">
        <div class="step-header">
          <div>
            <h2><span class="step-num">3</span> Prospect list</h2>
            <p class="text-muted">
              Ranked by opportunity — authority × competitor consensus × attainability
              (ARCHITECTURE §6). Qualify the ones worth an email.
            </p>
          </div>
          <span v-if="prospectData?.counts" class="text-faint mono">
            {{ prospectData.counts.qualified }} qualified / {{ prospectData.counts.total }} found
          </span>
        </div>

        <div v-if="prospects.length > 0" class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Prospect domain</th>
                <th>Source</th>
                <th>Competitor links</th>
                <th>Domain rank</th>
                <th>Opportunity</th>
                <th>Attainability</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="p in prospects" :key="p.id">
                <td class="link-strong">{{ p.domain }}</td>
                <td><span class="badge badge-neutral">{{ sourceLabel[p.source] ?? p.source }}</span></td>
                <td class="mono">{{ p.competitorLinks || '—' }}</td>
                <td class="mono">{{ p.domainRank ?? '—' }}</td>
                <td class="mono">{{ p.opportunity?.toFixed(0) ?? '—' }}</td>
                <td class="mono">{{ p.attainability?.toFixed(0) ?? '—' }}</td>
                <td>
                  <span class="badge" :class="p.status === 'qualified' ? 'badge-good' : 'badge-neutral'">
                    {{ p.status }}
                  </span>
                </td>
                <td class="row-action">
                  <button
                    v-if="p.status !== 'qualified'"
                    class="btn btn-sm btn-secondary" @click="setProspectTriage(p.id, 'qualified')"
                  >Qualify</button>
                  <button
                    v-else class="btn btn-sm btn-ghost" @click="setProspectTriage(p.id, 'new')"
                  >Unqualify</button>
                  <button class="btn btn-sm btn-ghost" @click="setProspectTriage(p.id, 'rejected')">✕</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else-if="running" class="text-faint">Discovery is running — prospects appear here as each stage lands.</p>
        <p v-else class="text-faint">No prospects yet.</p>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page-header p {
  max-width: 620px;
}
.project-select {
  padding: 8px 12px;
  border: 1px solid var(--border, #d5dbe3);
  border-radius: 8px;
  background: var(--surface, #fff);
  font-size: 13.5px;
}
.empty-card {
  padding: 28px;
}
.step-card {
  padding: 20px 22px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.step-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.step-header h2 {
  font-size: 15.5px;
  font-weight: 700;
  display: flex;
  align-items: center;
  gap: 8px;
}
.step-header p {
  margin-top: 3px;
  font-size: 13px;
  max-width: 560px;
}
.step-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--accent-soft, #e0edff);
  color: var(--accent, #1c66d6);
  font-size: 12.5px;
  font-weight: 700;
}
.step-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.file-btn {
  position: relative;
  overflow: hidden;
  cursor: pointer;
}
.file-btn input[type='file'] {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
.import-note {
  font-size: 12.5px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--surface-2, #f1f4f8);
  border: 1px solid var(--border, #d5dbe3);
  font-size: 13px;
  font-weight: 600;
}
.chip-active {
  cursor: pointer;
  background: var(--accent-soft, #e0edff);
  border-color: transparent;
  color: var(--accent, #1c66d6);
}
.chip-meta {
  font-weight: 400;
  font-size: 11.5px;
  opacity: 0.7;
}
.picker {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.manual-row {
  display: flex;
  gap: 10px;
}
.manual-row input {
  flex: 1;
  max-width: 340px;
  padding: 8px 12px;
  border: 1px solid var(--border, #d5dbe3);
  border-radius: 8px;
  font-size: 13.5px;
}
.picker-actions {
  display: flex;
  justify-content: flex-end;
}
.link-strong {
  font-weight: 600;
}
.row-action {
  text-align: right;
  white-space: nowrap;
  display: flex;
  gap: 6px;
  justify-content: flex-end;
}

@media (max-width: 720px) {
  /* Each step is a heading + explanation on the left and its run/import controls on the right;
     below this width the explanation is down to two words per line, so the controls move under
     it and stretch to the card's width. */
  .step-header {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .step-actions {
    flex-wrap: wrap;
  }

  .step-card,
  .empty-card {
    padding: 16px 15px;
  }

  .project-select {
    width: 100%;
  }
}

@media (max-width: 560px) {
  .manual-row {
    flex-direction: column;
    align-items: stretch;
  }

  .manual-row input {
    max-width: none;
    /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
    font-size: 16px;
  }
}
</style>
