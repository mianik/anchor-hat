<script setup lang="ts">
import { computed } from 'vue';

const { data: workspace } = await useFetch('/api/v1/workspace');
const { data: projects } = await useFetch('/api/v1/projects', { default: () => [] });
const { data: reviewQueue } = await useFetch('/api/v1/review-queue', { default: () => [] });
const { data: verdictSummary } = await useFetch('/api/v1/referring-domains/verdict-summary');
// Counts only — the boards themselves are their own pages (and stay out of any index).
const { data: marketStats } = await useFetch('/api/v1/marketplace/stats', {
  default: () => ({ listings: 0, requests: 0, freeListings: 0, medianPriceUsd: null as number | null, categories: [] }),
});

const totalReferringDomains = computed(() => projects.value.reduce((s, p) => s + p.referringDomains, 0));
const totalToxic = computed(() => projects.value.reduce((s, p) => s + p.toxicCount, 0));
const totalSuspect = computed(() => projects.value.reduce((s, p) => s + p.suspectCount, 0));
const avgQuality = computed(() => {
  if (totalReferringDomains.value === 0) return '0.0';
  const sum = projects.value.reduce((s, p) => s + p.avgQuality * p.referringDomains, 0);
  return (sum / totalReferringDomains.value).toFixed(1);
});

const verdictCounts = computed(() => verdictSummary.value ?? { good: 0, neutral: 0, suspect: 0, toxic: 0, total: 0 });

const donutData = computed(() => [
  { name: 'Good', value: verdictCounts.value.good, color: 'var(--good)' },
  { name: 'Neutral', value: verdictCounts.value.neutral, color: 'var(--neutral)' },
  { name: 'Suspect', value: verdictCounts.value.suspect, color: 'var(--suspect)' },
  { name: 'Toxic', value: verdictCounts.value.toxic, color: 'var(--toxic)' },
].map((d) => ({ ...d, color: resolveColor(d.color) })));

// echarts needs resolved hex/rgb, not CSS var() strings
function resolveColor(varExpr: string): string {
  if (typeof window === 'undefined') return '#999';
  const name = varExpr.slice(4, -1);
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#999';
}

const recentFlags = computed(() => reviewQueue.value.slice(0, 4));

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Dashboard</h1>
        <p class="text-muted">Overview across all projects in {{ workspace?.name }}.</p>
      </div>
      <NuxtLink to="/projects" class="btn btn-primary">View projects</NuxtLink>
    </div>

    <div class="stat-grid">
      <StatCard label="Active projects" :value="String(projects.length)" />
      <StatCard label="Referring domains tracked" :value="totalReferringDomains.toLocaleString('en-US')" />
      <StatCard label="Avg. quality score" :value="avgQuality" hint="0–100, weighted by domain count" />
      <StatCard label="Flagged toxic" :value="String(totalToxic)" tone="toxic" :hint="`${totalSuspect} more suspect`" />
    </div>

    <div class="card card-pad marketplace-strip">
      <div>
        <h2>Marketplace</h2>
        <p class="text-muted">
          {{ marketStats.listings }} site{{ marketStats.listings === 1 ? '' : 's' }} accepting guest
          posts · {{ marketStats.requests }} open backlink request{{ marketStats.requests === 1 ? '' : 's' }}.
          Members only — these boards are never indexed.
        </p>
      </div>
      <div class="marketplace-actions">
        <NuxtLink to="/marketplace" class="btn btn-primary">Open marketplace</NuxtLink>
        <NuxtLink to="/marketplace?tab=requests" class="btn btn-secondary">Backlink requests</NuxtLink>
        <NuxtLink to="/marketplace/mine" class="btn btn-secondary">List your site</NuxtLink>
      </div>
    </div>

    <div class="content-grid">
      <div class="card card-pad">
        <div class="section-header">
          <h2>Referring domain verdicts</h2>
          <span class="text-faint">{{ verdictCounts.total }} scored domains</span>
        </div>
        <div class="donut-row">
          <ClientOnly>
            <VerdictDonutChart :data="donutData" class="donut-chart" />
          </ClientOnly>
          <ul class="legend">
            <li><span class="dot dot-good" /> Good <b class="mono">{{ verdictCounts.good }}</b></li>
            <li><span class="dot dot-neutral" /> Neutral <b class="mono">{{ verdictCounts.neutral }}</b></li>
            <li><span class="dot dot-suspect" /> Suspect <b class="mono">{{ verdictCounts.suspect }}</b></li>
            <li><span class="dot dot-toxic" /> Toxic <b class="mono">{{ verdictCounts.toxic }}</b></li>
          </ul>
        </div>
      </div>

      <div class="card card-pad">
        <div class="section-header">
          <h2>Awaiting review</h2>
          <NuxtLink to="/review-queue" class="text-muted">See all →</NuxtLink>
        </div>
        <ul class="flag-list">
          <li v-for="f in recentFlags" :key="f.id" class="flag-row">
            <div class="flag-main">
              <SeverityBadge :severity="f.severity" />
              <div>
                <div class="flag-domain">{{ f.domain }}</div>
                <div class="text-faint flag-reason">{{ f.reason }}</div>
              </div>
            </div>
            <div class="flag-meta text-faint">{{ formatDate(f.flaggedAt) }}</div>
          </li>
        </ul>
      </div>
    </div>

    <DashboardFeedback />

    <div class="card">
      <div class="section-header card-pad" style="padding-bottom: 0">
        <h2>Projects</h2>
        <NuxtLink to="/projects" class="text-muted">Manage →</NuxtLink>
      </div>
      <div class="table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Project</th>
              <th>Referring domains</th>
              <th>Avg. quality</th>
              <th>Toxic</th>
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
              <td class="mono">{{ p.avgQuality.toFixed(1) }}</td>
              <td class="mono" :class="p.toxicCount > 0 ? 'tone-toxic' : ''">{{ p.toxicCount }}</td>
              <td class="text-faint">{{ p.lastSyncedAt ? formatDate(p.lastSyncedAt) : '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  gap: 22px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 16px;
}

.content-grid {
  display: grid;
  grid-template-columns: 1.1fr 1fr;
  gap: 16px;
  align-items: stretch;
}

.marketplace-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  flex-wrap: wrap;
}

.marketplace-strip h2 {
  font-size: 14.5px;
  font-weight: 700;
}

.marketplace-strip p {
  margin-top: 4px;
  font-size: 13px;
  line-height: 1.5;
  max-width: 60ch;
}

.marketplace-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 16px;
}

.section-header h2 {
  font-size: 14.5px;
  font-weight: 700;
}

.section-header a {
  font-size: 12.5px;
  font-weight: 600;
}

.donut-row {
  display: flex;
  align-items: center;
  gap: 24px;
}

.donut-chart {
  width: 150px;
  height: 150px;
  flex-shrink: 0;
}

.legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  font-size: 13px;
}

.legend li {
  display: flex;
  align-items: center;
  gap: 8px;
}

.legend b {
  margin-left: auto;
}

.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  flex-shrink: 0;
}
.dot-good { background: var(--good); }
.dot-neutral { background: var(--neutral); }
.dot-suspect { background: var(--suspect); }
.dot-toxic { background: var(--toxic); }

.flag-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.flag-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.flag-main {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.flag-domain {
  font-weight: 600;
  font-size: 13.5px;
}

.flag-reason {
  font-size: 12px;
  margin-top: 2px;
}

.flag-meta {
  font-size: 12px;
  white-space: nowrap;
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

@media (max-width: 1024px) {
  .stat-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .content-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 560px) {
  /* Two 28px stat numbers side by side on a phone leaves each of them ~140px, which is not
     enough for "1,284,502" plus its label — one per row instead. */
  .stat-grid {
    grid-template-columns: 1fr;
  }

  /* The donut is a fixed 150px square; below this width the legend beside it has no room left
     for the "1,284 · 62%" figures it exists to show. */
  .donut-row {
    flex-direction: column;
    align-items: stretch;
    gap: 18px;
  }

  .donut-chart {
    align-self: center;
  }

  .flag-row {
    flex-direction: column;
    gap: 4px;
  }

  .flag-meta {
    padding-left: 28px;
  }
}
</style>
