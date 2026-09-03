<script setup lang="ts">
import { computed, h, onUnmounted, ref, watch } from 'vue';
import {
  FlexRender,
  createColumnHelper,
  getCoreRowModel,
  getSortedRowModel,
  useVueTable,
  type SortingState,
} from '@tanstack/vue-table';

interface ReferringDomainRow {
  id: number;
  domain: string;
  domainRank: number | null;
  qualityScore: number;
  toxicityScore: number;
  verdict: 'good' | 'neutral' | 'suspect' | 'toxic';
  backlinksCount: number;
  dofollowCount: number;
  firstSeen: string | null;
  seenInGsc: boolean;
}

const route = useRoute();
const projectId = computed(() => Number(route.params.id));

const { data, error, refresh } = await useFetch(() => `/api/v1/projects/${projectId.value}`);

const project = computed(() => data.value?.project ?? null);
const domains = computed<ReferringDomainRow[]>(() => data.value?.referringDomains ?? []);
const flags = computed(() => data.value?.flags ?? []);

const toxicCount = computed(() => domains.value.filter((d) => d.verdict === 'toxic').length);
const suspectCount = computed(() => domains.value.filter((d) => d.verdict === 'suspect').length);
const avgQuality = computed(() => {
  if (domains.value.length === 0) return 0;
  return domains.value.reduce((s, d) => s + d.qualityScore, 0) / domains.value.length;
});
const backlinksTotal = computed(() => domains.value.reduce((s, d) => s + (d.backlinksCount ?? 0), 0));

// Index-wide totals from the provider (backlinks/summary) — these are the numbers comparable
// to Semrush/Ahrefs dashboards. What we store and score locally is a bounded working set
// (ARCHITECTURE §4), so the two are shown together: total as the headline, analyzed as the hint.
const summary = computed(() => project.value?.summary ?? null);
const totalDomains = computed(() => summary.value?.referringDomains ?? domains.value.length);
const totalBacklinks = computed(() => summary.value?.backlinks ?? backlinksTotal.value);

// Imported Search Console links (gsc-import.post.ts) — Google's ground truth layered over
// the provider index. Null until the user has imported an export for this project.
const gsc = computed(() => data.value?.gsc ?? null);
const gscConfirmedCount = computed(() => domains.value.filter((d) => d.seenInGsc).length);
const showGscModal = ref(false);

async function onGscImported() {
  showGscModal.value = false;
  await refresh();
}

// Poll while a scan is in flight so "add site → scan → see flagged links" needs no manual
// refresh. The worker (workers/ingest-backlinks.ts) is what actually flips scan_status —
// this just watches for it.
let pollTimer: ReturnType<typeof setInterval> | null = null;
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
watch(
  () => project.value?.scanStatus,
  (status) => {
    if ((status === 'queued' || status === 'scanning') && !pollTimer) {
      pollTimer = setInterval(() => refresh(), 2000);
    } else if (status !== 'queued' && status !== 'scanning') {
      stopPolling();
    }
  },
  { immediate: true },
);
onUnmounted(stopPolling);

const scanning = computed(() => project.value?.scanStatus === 'queued' || project.value?.scanStatus === 'scanning');
const scanError = ref('');

async function runScan() {
  scanError.value = '';
  try {
    await $fetch(`/api/v1/projects/${projectId.value}/scan`, { method: 'POST' });
    await refresh();
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    scanError.value = e?.data?.statusMessage || 'Could not start the scan.';
  }
}

const tab = ref<'overview' | 'domains' | 'review'>('domains');

const sorting = ref<SortingState>([{ id: 'qualityScore', desc: false }]);
const columnHelper = createColumnHelper<ReferringDomainRow>();

const columns = [
  columnHelper.accessor('domain', {
    header: 'Referring domain',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('domainRank', {
    header: 'Domain rank',
    cell: (info) => info.getValue(),
  }),
  columnHelper.accessor('qualityScore', {
    header: 'Quality',
    cell: (info) => info.getValue().toFixed(1),
  }),
  columnHelper.accessor('toxicityScore', {
    header: 'Toxicity',
    cell: (info) => info.getValue().toFixed(0),
  }),
  columnHelper.accessor('verdict', {
    header: 'Verdict',
    cell: (info) => h(resolveComponent('VerdictBadge'), { verdict: info.getValue() }),
  }),
  columnHelper.accessor('dofollowCount', {
    header: 'Dofollow links',
  }),
  columnHelper.accessor('seenInGsc', {
    header: 'Google',
    cell: (info) => (info.getValue() ? '✓' : '—'),
  }),
  columnHelper.accessor('firstSeen', {
    header: 'First seen',
    cell: (info) => {
      const value = info.getValue();
      return value ? new Date(value).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
    },
  }),
];

const table = useVueTable({
  get data() {
    return domains.value;
  },
  columns,
  state: {
    get sorting() {
      return sorting.value;
    },
  },
  onSortingChange: (updater) => {
    sorting.value = typeof updater === 'function' ? updater(sorting.value) : updater;
  },
  getCoreRowModel: getCoreRowModel(),
  getSortedRowModel: getSortedRowModel(),
});
</script>

<template>
  <div v-if="project" class="page">
    <div class="page-header">
      <div>
        <div class="breadcrumb text-faint">
          <NuxtLink to="/projects">Projects</NuxtLink> / {{ project.name }}
        </div>
        <div class="title-row">
          <h1>{{ project.name }}</h1>
          <ScanStatusBadge :status="project.scanStatus" />
        </div>
        <p class="text-muted">{{ project.target }}</p>
      </div>
      <div class="header-actions">
        <button class="btn btn-secondary" @click="showGscModal = true">Import GSC links</button>
        <button class="btn btn-secondary" :disabled="scanning" @click="runScan">
          {{ scanning ? 'Scanning…' : (domains.length === 0 ? 'Run scan' : 'Re-pull backlinks') }}
        </button>
      </div>
    </div>

    <p v-if="scanError" class="auth-error">{{ scanError }}</p>
    <p v-if="project.scanStatus === 'failed' && project.lastScanError" class="auth-error">
      Last scan failed: {{ project.lastScanError }}
    </p>

    <div class="stat-grid">
      <StatCard
        label="Referring domains"
        :value="totalDomains.toLocaleString('en-US')"
        :hint="summary ? `${domains.length.toLocaleString('en-US')} analyzed` : undefined"
      />
      <StatCard
        label="Backlinks"
        :value="totalBacklinks.toLocaleString('en-US')"
        :hint="summary ? `${backlinksTotal.toLocaleString('en-US')} analyzed` : 'bounded working set, see ARCHITECTURE §4'"
      />
      <StatCard label="Avg. quality" :value="avgQuality.toFixed(1)" />
      <StatCard label="Toxic / suspect" :value="`${toxicCount} / ${suspectCount}`" tone="toxic" />
      <StatCard
        v-if="gsc"
        label="Google-confirmed"
        :value="`${gscConfirmedCount} / ${domains.length}`"
        :hint="gsc.onlyInGsc.length > 0 ? `${gsc.onlyInGsc.length} domains only in GSC` : 'all GSC domains in index'"
        tone="good"
      />
    </div>

    <div class="tabs">
      <button class="tab" :class="{ active: tab === 'overview' }" @click="tab = 'overview'">Overview</button>
      <button class="tab" :class="{ active: tab === 'domains' }" @click="tab = 'domains'">
        Referring domains <span class="tab-count">{{ domains.length }}</span>
      </button>
      <button class="tab" :class="{ active: tab === 'review' }" @click="tab = 'review'">
        Review queue <span class="tab-count">{{ flags.length }}</span>
      </button>
    </div>

    <div v-if="tab === 'overview'" class="card card-pad">
      <p class="text-muted">
        This project pulls from DataForSEO Backlinks API (or a mock data set locally without
        credentials — see .env.example). <code>referring_domains</code> is the primary scoring
        unit; <code>backlinks</code> stores a bounded top-N + toxic + new/lost working set
        (default cap 250k). Full profiles stay in the provider and are re-fetched on demand — see
        <code>docs/ARCHITECTURE.md</code> §4.
      </p>
    </div>

    <div v-else-if="tab === 'domains'" class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id">
              <th
                v-for="header in headerGroup.headers"
                :key="header.id"
                :class="{ sortable: header.column.getCanSort() }"
                @click="header.column.getToggleSortingHandler()?.($event)"
              >
                <FlexRender :render="header.column.columnDef.header" :props="header.getContext()" />
                <span v-if="header.column.getIsSorted() === 'asc'"> ↑</span>
                <span v-else-if="header.column.getIsSorted() === 'desc'"> ↓</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in table.getRowModel().rows" :key="row.id">
              <td v-for="cell in row.getVisibleCells()" :key="cell.id">
                <FlexRender :render="cell.column.columnDef.cell" :props="cell.getContext()" />
              </td>
            </tr>
            <tr v-if="domains.length === 0">
              <td colspan="8" class="text-faint">
                {{ scanning ? 'Scan in progress — results will appear here shortly.' : 'No referring domains pulled for this project yet.' }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="gsc && gsc.onlyInGsc.length > 0" class="gsc-only">
        <h3>Seen by Google, missing from the provider index ({{ gsc.onlyInGsc.length }})</h3>
        <p class="text-muted">
          From your Search Console import — Google knows these referring domains but the
          provider index hasn't picked them up. They count toward accuracy, not against it.
        </p>
        <div class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Domain</th>
                <th>Linking pages (GSC)</th>
                <th>Last crawled</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in gsc.onlyInGsc" :key="g.domain">
                <td class="link-strong">{{ g.domain }}</td>
                <td>{{ g.linkingPages || '—' }}</td>
                <td>{{ g.lastCrawled ? new Date(g.lastCrawled).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>

    <div v-else class="card">
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Domain</th>
              <th>Rule</th>
              <th>Severity</th>
              <th>Reason</th>
              <th>Scores</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="f in flags" :key="f.id">
              <td class="link-strong">{{ f.domain }}</td>
              <td class="mono">{{ f.ruleCode }}</td>
              <td><SeverityBadge :severity="f.severity" /></td>
              <td class="text-muted">{{ f.reason }}</td>
              <td class="mono">Q {{ f.qualityScore.toFixed(1) }} · T {{ f.toxicityScore.toFixed(0) }}</td>
            </tr>
            <tr v-if="flags.length === 0">
              <td colspan="5" class="text-faint">No flags for this project — clean profile.</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <GscImportModal
      v-if="showGscModal"
      :project-id="projectId"
      @close="showGscModal = false"
      @imported="onGscImported"
    />
  </div>

  <div v-else-if="error" class="card card-pad">
    <p>Project not found.</p>
    <NuxtLink to="/projects" class="btn btn-secondary" style="margin-top: 12px">Back to projects</NuxtLink>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.breadcrumb {
  font-size: 12.5px;
  margin-bottom: 6px;
}
.breadcrumb a:hover {
  color: var(--brand);
}
.title-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.header-actions {
  display: flex;
  gap: 10px;
}
.gsc-only {
  border-top: 1px solid var(--border, #e2e8f0);
  padding: 16px;
}
.gsc-only h3 {
  font-size: 14px;
  font-weight: 700;
  margin-bottom: 4px;
}
.gsc-only p {
  font-size: 13px;
  margin-bottom: 12px;
}
.page-header h1 {
  font-size: 21px;
}
.page-header p {
  margin-top: 3px;
  font-size: 13px;
}
.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
}
.tab {
  background: none;
  border: none;
  border-bottom: 2px solid transparent;
  padding: 10px 4px;
  margin-right: 20px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-muted);
  cursor: pointer;
}
.tab:hover {
  color: var(--text);
}
.tab.active {
  color: var(--brand);
  border-bottom-color: var(--brand);
}
.tab-count {
  display: inline-block;
  background: var(--neutral-tint);
  color: var(--text-muted);
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 11px;
  margin-left: 4px;
}
.tab.active .tab-count {
  background: var(--brand-tint);
  color: var(--brand-dark);
}
.data-table th.sortable {
  cursor: pointer;
  user-select: none;
}
.link-strong {
  font-weight: 600;
}
code {
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12.5px;
}

@media (max-width: 1024px) {
  .stat-grid {
    grid-template-columns: repeat(2, 1fr);
  }
}

@media (max-width: 720px) {
  /* Three tabs with counts don't fit ~330px, and wrapping them breaks the underline that marks
     the active one — so the strip scrolls instead. */
  .tabs {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    flex-shrink: 0;
    margin-right: 12px;
    white-space: nowrap;
  }

  .header-actions {
    flex-wrap: wrap;
  }
}

@media (max-width: 560px) {
  .stat-grid {
    grid-template-columns: 1fr;
  }

  .title-row {
    flex-wrap: wrap;
    gap: 8px;
  }
}
</style>
