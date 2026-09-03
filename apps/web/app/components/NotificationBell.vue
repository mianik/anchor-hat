<script setup lang="ts">
/**
 * In-app notifications for the signed-in workspace — moderation verdicts and review messages
 * today (see server/utils/review.ts `notify`), whatever gets added later without changing this.
 *
 * Opening the panel marks everything read: the badge answers "is there something I haven't
 * seen", and having looked at the list is the honest answer to that. Per-item read tracking
 * would be more precise and would leave a badge sitting there after the user has plainly read
 * it, which is the failure mode people actually complain about.
 */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

interface Notification {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

const { data, refresh } = useFetch<{ items: Notification[]; unread: number }>(
  '/api/v1/marketplace/notifications',
  { lazy: true, default: () => ({ items: [] as Notification[], unread: 0 }) },
);

const open = ref(false);
const root = ref<HTMLElement | null>(null);

const items = computed(() => data.value?.items ?? []);
const unread = computed(() => data.value?.unread ?? 0);

async function toggle() {
  open.value = !open.value;
  if (!open.value) return;
  await refresh();
  if (unread.value > 0) {
    await $fetch('/api/v1/marketplace/notifications/read', { method: 'POST', body: {} });
    await refresh();
  }
}

function onDocumentClick(e: MouseEvent) {
  if (!open.value) return;
  if (root.value && !root.value.contains(e.target as Node)) open.value = false;
}

onMounted(() => document.addEventListener('click', onDocumentClick));
onBeforeUnmount(() => document.removeEventListener('click', onDocumentClick));

const ICON: Record<string, string> = {
  moderation_approved: '✓',
  moderation_changes_requested: '!',
  moderation_rejected: '✕',
  review_message: '💬',
};

function when(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}
</script>

<template>
  <div ref="root" class="bell-wrap">
    <button class="bell" :aria-label="`Notifications${unread ? ` (${unread} unread)` : ''}`" @click="toggle">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M18 8a6 6 0 1 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 21a2 2 0 0 1-3.4 0" />
      </svg>
      <span v-if="unread > 0" class="bell-badge">{{ unread > 9 ? '9+' : unread }}</span>
    </button>

    <div v-if="open" class="panel card">
      <div class="panel-head">
        <strong>Notifications</strong>
      </div>

      <p v-if="!items.length" class="panel-empty text-faint">Nothing yet.</p>

      <ul v-else class="panel-list">
        <li v-for="n in items" :key="n.id" class="item" :class="{ unread: !n.readAt }">
          <component
            :is="n.link ? 'NuxtLink' : 'div'"
            :to="n.link ?? undefined"
            class="item-inner"
            @click="open = false"
          >
            <span class="item-icon">{{ ICON[n.type] ?? '•' }}</span>
            <span class="item-body">
              <span class="item-title">{{ n.title }}</span>
              <span v-if="n.body" class="item-text text-muted">{{ n.body }}</span>
              <span class="item-when text-faint">{{ when(n.createdAt) }}</span>
            </span>
          </component>
        </li>
      </ul>
    </div>
  </div>
</template>

<style scoped>
.bell-wrap {
  position: relative;
}

.bell {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: 999px;
  color: var(--text-muted);
}

.bell:hover {
  background: var(--surface-muted);
  color: var(--text);
}

.bell-badge {
  position: absolute;
  top: 1px;
  right: 0;
  min-width: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--on-brand);
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
}

.panel {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 340px;
  max-height: 420px;
  overflow-y: auto;
  z-index: 60;
  box-shadow: var(--shadow-md);
}

@media (max-width: 560px) {
  /* The bell sits in the marketplace nav, which is inset from the screen edge — a 340px panel
     anchored to it hangs off the right of a 360px phone. `min()` against the viewport, plus a
     right offset that lets it reach back across the nav's own padding. */
  .panel {
    width: min(340px, calc(100vw - 24px));
    right: -8px;
    max-height: 60vh;
  }
}

.panel-head {
  padding: 12px 14px;
  border-bottom: 1px solid var(--border);
  font-size: 13px;
}

.panel-empty {
  padding: 20px 14px;
  font-size: 13px;
  text-align: center;
  margin: 0;
}

.panel-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.item {
  border-bottom: 1px solid var(--border);
}

.item:last-child {
  border-bottom: none;
}

.item.unread {
  background: var(--brand-tint);
}

.item-inner {
  display: flex;
  gap: 10px;
  padding: 11px 14px;
}

.item-inner:hover {
  background: var(--surface-muted);
}

.item-icon {
  flex-shrink: 0;
  width: 20px;
  text-align: center;
  font-size: 12.5px;
  color: var(--brand);
}

.item-body {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.item-title {
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
}

.item-text {
  font-size: 12px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.item-when {
  font-size: 11px;
  margin-top: 2px;
}
</style>
