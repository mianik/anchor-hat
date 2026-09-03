<script setup lang="ts">
/**
 * The Feedback section of /dashboard — everything the site-wide widget
 * (components/FeedbackButton.vue) has collected, from signed-out visitors and members alike.
 *
 * Super-admin only, like the rest of the page it sits on; `/api/v1/feedback/list` is admin-gated
 * server-side by server/middleware/require-super-admin.ts, so this component being on an
 * admin-only page is convenience, not the boundary.
 *
 * Lazy-fetched rather than awaited: the dashboard's numbers shouldn't wait on a feedback query,
 * and an empty list for a moment is a fine first frame for a section that is a backlog, not a
 * headline.
 */
import { computed, ref } from 'vue';

type Status = 'new' | 'reviewed' | 'resolved';

interface FeedbackItem {
  id: number;
  message: string;
  pagePath: string | null;
  status: Status;
  createdAt: string;
  reviewedAt: string | null;
  submitter: { name: string | null; email: string | null; workspaceName: string | null; signedIn: boolean };
}

interface FeedbackList {
  items: FeedbackItem[];
  counts: { new: number; reviewed: number; resolved: number; total: number };
}

const EMPTY: FeedbackList = { items: [], counts: { new: 0, reviewed: 0, resolved: 0, total: 0 } };

const filter = ref<Status | 'all'>('all');
const busyId = ref<number | null>(null);

const { data, refresh, status } = useFetch<FeedbackList>('/api/v1/feedback/list', {
  lazy: true,
  default: () => EMPTY,
  // The status filter is a server-side query param so the LIMIT applies to the filtered set —
  // filtering client-side would silently hide old 'new' rows behind 100 newer resolved ones.
  query: computed(() => (filter.value === 'all' ? {} : { status: filter.value })),
});

// 'idle' as well as 'pending': a lazy fetch hasn't started yet on the very first render, and
// treating that as "loaded and empty" is what produces a false "nobody has sent feedback".
const loading = computed(() => status.value === 'idle' || status.value === 'pending');
const failed = computed(() => status.value === 'error');

const items = computed(() => data.value?.items ?? []);
const counts = computed(() => data.value?.counts ?? EMPTY.counts);

const TABS: Array<{ key: Status | 'all'; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'new', label: 'New' },
  { key: 'reviewed', label: 'Reviewed' },
  { key: 'resolved', label: 'Resolved' },
];

function tabCount(key: Status | 'all') {
  return key === 'all' ? counts.value.total : counts.value[key];
}

async function setStatus(item: FeedbackItem, status: Status) {
  busyId.value = item.id;
  try {
    await $fetch('/api/v1/feedback/status', { method: 'POST', body: { id: item.id, status } });
    // Refresh rather than patching in place: the counts in the tabs move too, and under a
    // status filter the row itself belongs somewhere else now.
    await refresh();
  } finally {
    busyId.value = null;
  }
}

function who(item: FeedbackItem): string {
  const { name, email, workspaceName, signedIn } = item.submitter;
  const person = name || email || (signedIn ? 'Member' : 'Anonymous visitor');
  return workspaceName ? `${person} · ${workspaceName}` : person;
}

function when(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
</script>

<template>
  <div class="card card-pad">
    <div class="section-header">
      <div>
        <h2>Feedback</h2>
        <p class="text-faint sub">
          {{ counts.new }} new of {{ counts.total }} total, from the feedback button on every page.
        </p>
      </div>
      <div class="tabs">
        <button
          v-for="tab in TABS"
          :key="tab.key"
          class="tab"
          :class="{ active: filter === tab.key }"
          type="button"
          @click="filter = tab.key"
        >
          {{ tab.label }} <span class="tab-count">{{ tabCount(tab.key) }}</span>
        </button>
      </div>
    </div>

    <!-- Loading is called out rather than folded into the empty state: being lazy, the first
         render happens before the list arrives, and "nobody has sent feedback yet" is a claim,
         not a placeholder. -->
    <p v-if="loading" class="empty text-faint">Loading…</p>

    <p v-else-if="failed" class="empty text-faint">Could not load feedback just now.</p>

    <p v-else-if="!items.length" class="empty text-faint">
      {{ filter === 'all' ? 'Nobody has sent feedback yet.' : `Nothing ${filter}.` }}
    </p>

    <ul v-else class="feedback-list">
      <li v-for="item in items" :key="item.id" class="feedback-row" :class="{ unread: item.status === 'new' }">
        <div class="row-main">
          <p class="message">{{ item.message }}</p>
          <div class="meta text-faint">
            <span>{{ who(item) }}</span>
            <span v-if="item.pagePath" class="mono page-path">{{ item.pagePath }}</span>
            <span>{{ when(item.createdAt) }}</span>
          </div>
        </div>

        <div class="row-actions">
          <span class="badge" :class="`badge-${item.status}`">{{ item.status }}</span>
          <button
            v-if="item.status !== 'reviewed'"
            class="btn btn-secondary btn-sm"
            type="button"
            :disabled="busyId === item.id"
            @click="setStatus(item, 'reviewed')"
          >
            Mark reviewed
          </button>
          <button
            v-if="item.status !== 'resolved'"
            class="btn btn-primary btn-sm"
            type="button"
            :disabled="busyId === item.id"
            @click="setStatus(item, 'resolved')"
          >
            Resolve
          </button>
          <button
            v-if="item.status !== 'new'"
            class="btn btn-ghost btn-sm"
            type="button"
            :disabled="busyId === item.id"
            @click="setStatus(item, 'new')"
          >
            Reopen
          </button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.section-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  margin-bottom: 16px;
}

.section-header h2 {
  font-size: 14.5px;
  font-weight: 700;
}

.sub {
  margin-top: 4px;
  font-size: 12.5px;
}

.tabs {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
}

.tab {
  padding: 6px 11px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-muted);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
}

.tab:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.tab.active {
  background: var(--surface-muted);
  border-color: var(--border);
  color: var(--text);
}

.tab-count {
  color: var(--text-faint);
  font-weight: 500;
}

.empty {
  margin: 0;
  padding: 22px 0;
  font-size: 13px;
  text-align: center;
}

.feedback-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 460px;
  overflow-y: auto;
}

.feedback-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 13px 0;
  border-top: 1px solid var(--border);
}

.feedback-row:first-child {
  border-top: none;
}

.feedback-row.unread .message {
  font-weight: 600;
}

.row-main {
  min-width: 0;
}

.message {
  font-size: 13.5px;
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-top: 6px;
  font-size: 11.5px;
}

/* Named for what it is rather than `.page`, which is now the shared page-scaffold class in
   main.css — a bare `.page` here would inherit that rule's flex column and 20px gap. */
.page-path {
  overflow-wrap: anywhere;
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.badge-new {
  background: var(--brand-tint);
  color: var(--brand);
}

.badge-reviewed {
  background: var(--neutral-tint);
  color: var(--neutral);
}

.badge-resolved {
  background: var(--good-tint);
  color: var(--good);
}

@media (max-width: 720px) {
  .feedback-row {
    flex-direction: column;
    gap: 10px;
  }
  .row-actions {
    justify-content: flex-start;
  }
}
</style>
