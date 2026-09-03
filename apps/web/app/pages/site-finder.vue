<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';

/**
 * Site Finder: paste keywords, the worker searches Google US for each one across positions
 * 3–30 and returns one row per *domain* — the most blog-shaped URL that domain ranked with —
 * confirmed as a real blog.
 *
 * Progress is per keyword because that's the worker's job granularity
 * (workers/site-finder.ts). A run that hits a Google block stops at its cursor and shows a
 * Resume button rather than silently reporting fewer results.
 */

/** Matches the server's hard ceiling in server/api/v1/site-finder/runs.post.ts. */
const DEEPEST_POSITION = 30;

const keywordText = ref('');
const positionFrom = ref(3);
const positionTo = ref(30);
/** The setting for the *next* run. */
const blogsOnly = ref(true);
/** The filter on the *displayed* run — separate, so inspecting what a finished run filtered
 *  out doesn't quietly change how the next one is configured. */
const viewBlogsOnly = ref(true);
const startError = ref('');
const starting = ref(false);
const stopping = ref(false);

const activeRunId = ref<number | null>(null);

const { data: runs, refresh: refreshRuns } = await useFetch('/api/v1/site-finder/runs', {
  default: () => [],
});

// Land on the most recent run so a reload doesn't lose sight of one in flight.
if (runs.value.length > 0) activeRunId.value = Number(runs.value[0].id);

const { data: detail, refresh: refreshDetail } = await useFetch(
  () => `/api/v1/site-finder/runs/${activeRunId.value}?blogsOnly=${viewBlogsOnly.value}`,
  { immediate: !!activeRunId.value, watch: [activeRunId, viewBlogsOnly], default: () => null },
);

const run = computed(() => detail.value?.run ?? null);
const report = computed(() => detail.value?.report ?? null);
const results = computed(() => detail.value?.results ?? []);

const keywordCount = computed(
  () => keywordText.value.split(/[\n,]+/).map((k) => k.trim()).filter(Boolean).length,
);
// Positions 3–30 is three SERP pages, one throttled request each on the scraping path.
// (The paid SERP API covers the whole band in a single request per keyword.)
const estimatedRequests = computed(() => {
  const pages = Math.max(1, Math.floor((positionTo.value - 1) / 10) - Math.floor((positionFrom.value - 1) / 10) + 1);
  return keywordCount.value * pages;
});
const estimatedMinutes = computed(() => Math.round((estimatedRequests.value * 14) / 60));

/** Queued *or* running — i.e. worth polling, and stoppable. */
const inFlight = computed(() => run.value?.status === 'queued' || run.value?.status === 'running');
/**
 * Actually being executed by a worker right now. Distinct from `inFlight` on purpose: a
 * queued run has been leased by nobody, so showing "working on <keyword>" with a live pulse
 * for it claims activity that isn't happening — and when no worker is running at all, that
 * claim never becomes true. `started_at` is what the worker sets when it picks the run up.
 */
const isRunning = computed(() => run.value?.status === 'running');
/** The worker stamps the engine when it starts; before that we don't know which it'll be. */
const sourceKnown = computed(() => !!run.value?.fetcherLabel);

/** "4m 20s" / "45s" — short enough to sit inline in the progress line. */
function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const mins = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  if (mins < 60) return rest > 0 ? `${mins}m ${rest}s` : `${mins}m`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

async function startRun() {
  startError.value = '';
  if (keywordCount.value === 0) {
    startError.value = 'Enter at least one keyword.';
    return;
  }
  starting.value = true;
  try {
    const created = await $fetch('/api/v1/site-finder/runs', {
      method: 'POST',
      body: {
        keywords: keywordText.value,
        positionFrom: positionFrom.value,
        positionTo: positionTo.value,
        blogsOnly: blogsOnly.value,
      },
    });
    activeRunId.value = Number(created.id);
    keywordText.value = '';
    await Promise.all([refreshRuns(), refreshDetail()]);
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    startError.value = e?.data?.statusMessage || 'Could not start the run.';
  } finally {
    starting.value = false;
  }
}

async function resumeRun() {
  startError.value = '';
  try {
    await $fetch(`/api/v1/site-finder/runs/${activeRunId.value}/resume`, { method: 'POST' });
    await refreshDetail();
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    startError.value = e?.data?.statusMessage || 'Could not resume the run.';
  }
}

async function stopRun() {
  stopping.value = true;
  try {
    await $fetch(`/api/v1/site-finder/runs/${activeRunId.value}/cancel`, { method: 'POST' });
    await Promise.all([refreshRuns(), refreshDetail()]);
  } catch { /* the 409 path just means it already finished */ } finally {
    stopping.value = false;
  }
}

function exportUrl(full: boolean) {
  return `/api/v1/site-finder/runs/${activeRunId.value}/export?blogsOnly=${viewBlogsOnly.value}${full ? '&columns=full' : ''}`;
}

// Poll while a run is moving. Keyword jobs take minutes, so 5s is plenty.
//
// Registered inside onMounted, not at setup top level: with `immediate: true` the watcher
// fires during SSR, and Nuxt hard-errors on a server-side setInterval. That made the page
// 500 in exactly one situation — when a run was actually in flight — which is the one time
// the progress display matters. onMounted only ever runs in the browser.
let pollTimer: ReturnType<typeof setInterval> | null = null;
function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}
onMounted(() => {
  watch(inFlight, (moving) => {
    if (moving && !pollTimer) {
      pollTimer = setInterval(async () => {
        await refreshDetail();
        await refreshRuns();
      }, 5000);
    } else if (!moving) {
      stopPolling();
    }
  }, { immediate: true });
});
onUnmounted(stopPolling);

const statusTone: Record<string, string> = {
  queued: 'badge-neutral',
  running: 'badge-neutral',
  done: 'badge-good',
  blocked: 'badge-suspect',
  failed: 'badge-toxic',
  cancelled: 'badge-neutral',
};

function topSignals(signals: unknown): string {
  const parsed = signals as { signals?: Array<{ code: string; weight: number; reason: string }> } | null;
  if (!parsed?.signals) return '';
  return parsed.signals
    .filter((s) => s.weight !== 0)
    .sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))
    .slice(0, 3)
    .map((s) => s.reason)
    .join(' · ');
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Site Finder</h1>
        <p class="text-muted">
          Give it keywords; it searches the <strong>US</strong> results across positions
          {{ positionFrom }}–{{ positionTo }} for each one and returns
          <strong>one row per domain</strong> — the most blog-shaped URL that site ranked
          with — filtered down to confirmed real blogs. Each run records which search engine
          produced its positions.
        </p>
      </div>
      <select v-if="runs.length > 0" class="run-select" :value="activeRunId ?? ''" @change="activeRunId = Number(($event.target as HTMLSelectElement).value)">
        <option v-for="r in runs" :key="r.id" :value="r.id">
          Run #{{ r.id }} — {{ r.keywordCount }} kw, {{ r.resultCount }} URLs ({{ r.status }})
        </option>
      </select>
    </div>

    <!-- New run -->
    <div class="card step-card">
      <div class="step-header">
        <div>
          <h2>New run</h2>
          <p class="text-muted">One keyword per line (or comma-separated).</p>
        </div>
      </div>

      <textarea
        v-model="keywordText"
        class="keyword-input"
        rows="5"
        placeholder="backlink checker&#10;link building tools&#10;toxic backlink audit"
      />

      <div class="controls">
        <label class="ctl">
          Positions
          <span class="range">
            <input v-model.number="positionFrom" type="number" min="1" :max="DEEPEST_POSITION" />
            <span>to</span>
            <input v-model.number="positionTo" type="number" min="1" :max="DEEPEST_POSITION" />
          </span>
        </label>
        <label class="ctl checkbox">
          <input v-model="blogsOnly" type="checkbox" />
          Real blogs only (verifies every domain)
        </label>
        <span class="ctl region">🇺🇸 United States · English</span>
      </div>

      <p v-if="keywordCount > 0" class="text-faint estimate">
        {{ keywordCount }} keyword{{ keywordCount === 1 ? '' : 's' }} ≈
        <strong>{{ estimatedRequests }} SERP requests</strong> (one per keyword when the SERP
        API is enabled), roughly {{ estimatedMinutes }} min at the throttled scrape rate.
        Each domain is then fetched once to confirm it's a real blog.
      </p>

      <p v-if="startError" class="auth-error">{{ startError }}</p>

      <div class="step-actions-row">
        <button class="btn btn-primary" :disabled="starting || keywordCount === 0" @click="startRun">
          {{ starting ? 'Starting…' : 'Start run' }}
        </button>
      </div>
    </div>

    <!-- Active run -->
    <template v-if="run">
      <div class="card step-card">
        <div class="step-header">
          <div>
            <h2>
              Run #{{ run.id }}
              <span class="badge" :class="statusTone[run.status]">{{ run.status }}</span>
            </h2>
            <p v-if="sourceKnown" class="text-muted">
              <strong>{{ run.searchEngine === 'bing' ? 'Bing' : 'Google' }}</strong>
              positions {{ run.positionFrom }}–{{ run.effectivePositionTo ?? run.positionTo }} ·
              {{ run.blogsOnly ? 'real blogs only' : 'all results' }} ·
              {{ run.requestsMade }} SERP requests made
              <span class="text-faint">· via {{ run.fetcherLabel }}</span>
            </p>
            <!-- Which engine runs a keyword is a worker-side setting, so it isn't known until
                 a worker picks the run up. Naming one here would be a guess presented as fact. -->
            <p v-else class="text-muted">
              Requested positions {{ run.positionFrom }}–{{ run.positionTo }} ·
              {{ run.blogsOnly ? 'real blogs only' : 'all results' }} ·
              search engine is chosen by the worker when the run starts
            </p>
          </div>
          <div class="step-actions">
            <button v-if="run.status === 'blocked' || run.status === 'failed'" class="btn btn-primary btn-sm" @click="resumeRun">
              Resume
            </button>
            <button
              v-if="inFlight || run.status === 'blocked'"
              class="btn btn-danger btn-sm"
              :disabled="stopping"
              @click="stopRun"
            >
              {{ stopping ? 'Stopping…' : 'Stop run' }}
            </button>
          </div>
        </div>

        <!-- Progress: done, remaining, and what it's on right now. -->
        <div class="progress-block">
          <div class="progress-line">
            <span class="progress-count">
              <strong>{{ run.keywordsDone }}</strong> of {{ run.keywordCount }} keywords
            </span>
            <span v-if="run.keywordsRemaining > 0" class="text-faint">
              {{ run.keywordsRemaining }} to go
            </span>
            <span v-else-if="run.status === 'done'" class="text-faint">all keywords done</span>
            <span class="progress-pct">{{ run.percentDone }}%</span>
          </div>

          <div class="progress-track" :class="{ 'is-live': isRunning }">
            <div class="progress-fill" :style="{ width: `${run.percentDone}%` }" />
          </div>

          <div class="progress-meta text-faint">
            <span v-if="isRunning && run.currentKeyword">
              <span class="pulse" /> working on <span class="mono">{{ run.currentKeyword }}</span>
            </span>
            <!-- Queued means no worker has leased it. Saying so is the difference between
                 "this is slow" and "nothing is running the worker" — which is the actual
                 cause every time a run sits at 0%. -->
            <span v-else-if="run.status === 'queued'">
              waiting for a worker to pick this up — nothing has started it yet
            </span>
            <span v-if="run.elapsedSeconds != null">elapsed {{ formatDuration(run.elapsedSeconds) }}</span>
            <span v-if="inFlight && run.etaSeconds != null">≈ {{ formatDuration(run.etaSeconds) }} left</span>
            <span v-if="report">{{ report.blogDomains }} blog domains found so far</span>
          </div>
        </div>

        <p v-if="run.engineMaxPosition != null && run.engineMaxPosition < run.positionTo" class="blocked-note">
          {{ run.searchEngine === 'bing' ? 'Bing' : 'This source' }} only returns the top
          {{ run.engineMaxPosition }} results, so this run searched positions
          {{ run.positionFrom }}–{{ run.effectivePositionTo }}, not
          {{ run.positionFrom }}–{{ run.positionTo }}. The deeper positions were not searched
          rather than searched and found empty.
        </p>
        <p v-if="run.lastError" class="blocked-note">{{ run.lastError }}</p>
        <p v-if="run.status === 'cancelled'" class="text-faint">
          Stopped by you — the {{ report?.domains ?? 0 }} domains found before that are kept
          below, and Resume picks up from
          <span class="mono">{{ run.currentKeyword ?? 'the next keyword' }}</span>.
        </p>

        <!-- Final report -->
        <div v-if="report" class="report-grid">
          <div class="report-cell tone-good">
            <span class="report-num">{{ report.blogDomains }}</span>
            <span class="report-label">real blog domains</span>
          </div>
          <div class="report-cell">
            <span class="report-num">{{ report.domains }}</span>
            <span class="report-label">domains seen</span>
          </div>
          <div class="report-cell">
            <span class="report-num">{{ report.nonBlogUrls }}</span>
            <span class="report-label">filtered out</span>
          </div>
          <div class="report-cell">
            <span class="report-num">{{ report.uncheckedUrls }}</span>
            <span class="report-label">unverified</span>
          </div>
        </div>
      </div>

      <!-- Results -->
      <div class="card step-card">
        <div class="step-header">
          <div>
            <h2>Results</h2>
            <p class="text-muted">
              One row per domain — duplicates collapsed to the most blog-shaped URL that site
              ranked with. Hover a badge to see the signals behind a verdict.
            </p>
          </div>
          <div class="step-actions">
            <label class="ctl checkbox">
              <input v-model="viewBlogsOnly" type="checkbox" />
              Real blogs only
            </label>
            <a class="btn btn-secondary btn-sm" :href="exportUrl(false)">CSV</a>
            <a class="btn btn-ghost btn-sm" :href="exportUrl(true)">CSV (full)</a>
          </div>
        </div>

        <div v-if="results.length > 0" class="table-scroll">
          <table class="data-table">
            <thead>
              <tr>
                <th>Domain</th>
                <th>Content URL</th>
                <th>Pos.</th>
                <th>Keyword</th>
                <th>Blog</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in results" :key="r.id">
                <td class="link-strong">{{ r.domain }}</td>
                <td class="url-cell">
                  <a :href="r.contentUrl" target="_blank" rel="noopener noreferrer nofollow">{{ r.contentUrl }}</a>
                </td>
                <td class="mono">{{ r.position }}</td>
                <td class="text-faint">{{ r.keyword }}</td>
                <td>
                  <span
                    v-if="r.isBlog === true" class="badge badge-good" :title="topSignals(r.blogSignals)"
                  >blog {{ r.blogScore }}</span>
                  <span
                    v-else-if="r.isBlog === false" class="badge badge-neutral" :title="topSignals(r.blogSignals)"
                  >no</span>
                  <span
                    v-else-if="r.blogSignals?.pageFetchFailed" class="text-faint"
                    title="Couldn't fetch this page to verify (403/timeout) — unknown, not a 'no'"
                  >unverified</span>
                  <span v-else class="text-faint">—</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else-if="isRunning" class="text-faint">
          Searching — domains appear here as each keyword finishes.
        </p>
        <p v-else-if="run.status === 'queued'" class="text-faint">
          Queued. Results appear once a worker picks this up.
        </p>
        <p v-else class="text-faint">
          No results{{ viewBlogsOnly ? ' — untick “Real blogs only” to see the domains that were filtered out' : '' }}.
        </p>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page-header p {
  max-width: 660px;
}
.run-select,
.keyword-input {
  border: 1px solid var(--border, #d5dbe3);
  border-radius: 8px;
  background: var(--surface, #fff);
  font-size: 13.5px;
  padding: 8px 12px;
  font-family: inherit;
}
.run-select {
  flex-shrink: 0;
  max-width: 320px;
}
.keyword-input {
  width: 100%;
  resize: vertical;
  line-height: 1.6;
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
  gap: 10px;
}
.step-header p {
  margin-top: 3px;
  font-size: 13px;
  max-width: 620px;
}
.step-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.step-actions-row {
  display: flex;
  justify-content: flex-end;
}
.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  align-items: center;
}
.ctl {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
}
.ctl.checkbox {
  font-weight: 400;
}
.range {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 400;
}
.range input {
  width: 62px;
  padding: 6px 8px;
  border: 1px solid var(--border, #d5dbe3);
  border-radius: 6px;
  font-size: 13px;
}
.estimate {
  font-size: 12.5px;
  line-height: 1.55;
  max-width: 680px;
}
.region {
  font-weight: 400;
  font-size: 12.5px;
  opacity: 0.75;
}
.progress-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.progress-line {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13px;
}
.progress-count strong {
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.progress-pct {
  margin-left: auto;
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.progress-track {
  height: 8px;
  border-radius: 999px;
  background: var(--surface-2, #eef1f5);
  overflow: hidden;
}
.progress-fill {
  height: 100%;
  background: var(--brand, #2563eb);
  transition: width 0.4s ease;
}
/* A run can sit on one keyword for a minute; the stripe is what says "still working"
   when the number hasn't moved yet. */
.progress-track.is-live .progress-fill {
  background-image: linear-gradient(
    115deg,
    rgba(255, 255, 255, 0.28) 25%, transparent 25%,
    transparent 50%, rgba(255, 255, 255, 0.28) 50%,
    rgba(255, 255, 255, 0.28) 75%, transparent 75%
  );
  background-size: 18px 18px;
  animation: progress-stripes 0.9s linear infinite;
}
@keyframes progress-stripes {
  from { background-position: 0 0; }
  to   { background-position: 18px 0; }
}
.progress-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 12.5px;
  align-items: center;
}
.pulse {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 5px;
  border-radius: 50%;
  background: var(--brand, #2563eb);
  animation: pulse-fade 1.2s ease-in-out infinite;
}
@keyframes pulse-fade {
  0%, 100% { opacity: 0.25; }
  50%      { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .progress-track.is-live .progress-fill { animation: none; }
  .pulse { animation: none; opacity: 1; }
}
.blocked-note {
  font-size: 12.5px;
  line-height: 1.55;
  padding: 10px 12px;
  border-radius: 8px;
  background: rgba(234, 179, 8, 0.1);
  border: 1px solid rgba(234, 179, 8, 0.35);
}
.report-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.report-cell {
  flex: 1;
  min-width: 110px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--surface-2, #f5f7fa);
}
.report-num {
  font-size: 20px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.report-label {
  font-size: 11.5px;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.65;
}
.link-strong {
  font-weight: 600;
}
.url-cell {
  max-width: 460px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.url-cell a {
  font-size: 12.5px;
}

@media (max-width: 720px) {
  .step-header {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }
  .step-actions {
    flex-wrap: wrap;
  }
  .step-card {
    padding: 16px 15px;
  }
  .run-select {
    max-width: none;
    width: 100%;
  }
  /* The controls row is a set of labelled inline inputs (engine, band, blogs-only). At 20px of
     gap they wrap into an ambiguous block where a label can end up over the wrong control. */
  .controls {
    gap: 12px 18px;
  }
  /* Four report figures across is ~80px each, which truncates the numbers they exist to show. */
  .report-cell {
    flex-basis: calc(50% - 5px);
  }
  .url-cell {
    max-width: 260px;
  }
}

@media (max-width: 560px) {
  /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
  .run-select,
  .keyword-input {
    font-size: 16px;
  }
  .range input {
    width: 68px;
    font-size: 16px;
  }
  .progress-line {
    flex-wrap: wrap;
  }
}
</style>
