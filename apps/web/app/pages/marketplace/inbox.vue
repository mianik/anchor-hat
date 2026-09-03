<script setup lang="ts">
/**
 * Marketplace messages: every conversation this workspace is a side of, and the open one.
 *
 * Deliberately in-platform rather than "here's their email" — the board publishes workspace
 * names only, so the thread is the contact channel, and a negotiation stays attached to the
 * listing or request it is about.
 */
import { computed, ref, watch } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

const route = useRoute();
const router = useRouter();

const { data: threads, refresh: refreshThreads } = await useFetch('/api/v1/marketplace/threads', {
  default: () => [] as ThreadSummary[],
});

interface ThreadSummary {
  id: number;
  subjectType: 'listing' | 'request';
  subjectTitle: string;
  status: string;
  isOwner: boolean;
  counterparty: string;
  messageCount: number;
  unreadCount: number;
  lastBody: string | null;
  lastMessageAt: string;
}

const selectedId = ref<number | null>(route.query.thread ? Number(route.query.thread) : null);
// Default to the top of the inbox so the page never opens on an empty right-hand pane.
if (selectedId.value == null && threads.value.length > 0) {
  selectedId.value = threads.value[0]!.id;
}

const { data: thread, refresh: refreshThread } = await useFetch(
  () => `/api/v1/marketplace/threads/${selectedId.value ?? 0}`,
  {
    immediate: selectedId.value != null,
    watch: [selectedId],
    default: () => null as ThreadDetail | null,
  },
);

interface ThreadDetail {
  id: number;
  subjectType: 'listing' | 'request';
  subjectId: number;
  subjectTitle: string;
  isOwner: boolean;
  counterparty: string;
  messages: { id: number; mine: boolean; senderName: string | null; body: string; createdAt: string }[];
}

// Keep the URL in step so a conversation can be linked to — the boards send you here with
// ?thread=<id> after a first message.
watch(selectedId, (id) => {
  if (id != null) router.replace({ query: { thread: String(id) } });
});

const reply = ref('');
const sending = ref(false);
const sendError = ref('');

async function send() {
  if (!reply.value.trim() || selectedId.value == null) return;
  sending.value = true;
  sendError.value = '';
  try {
    await $fetch(`/api/v1/marketplace/threads/${selectedId.value}/messages`, {
      method: 'POST',
      body: { body: reply.value },
    });
    reply.value = '';
    // Both panes move: the thread gains a message, the list's ordering and unread counts change.
    await Promise.all([refreshThread(), refreshThreads()]);
  } catch (err) {
    sendError.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || 'Could not send that message.';
  } finally {
    sending.value = false;
  }
}

async function select(id: number) {
  selectedId.value = id;
  await refreshThreads();
}

const totalUnread = computed(() => threads.value.reduce((sum, t) => sum + t.unreadCount, 0));

function when(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Messages</h1>
        <p class="text-muted">
          Conversations about your listings and requests, and about posts you contacted.
        </p>
      </div>
      <span v-if="totalUnread" class="badge badge-suspect">{{ totalUnread }} unread</span>
    </div>

    <div class="inbox">
      <aside class="card thread-list">
        <button
          v-for="t in threads"
          :key="t.id"
          type="button"
          class="thread-item"
          :class="{ active: t.id === selectedId }"
          @click="select(t.id)"
        >
          <div class="thread-top">
            <span class="thread-party">{{ t.counterparty }}</span>
            <span v-if="t.unreadCount" class="unread-dot">{{ t.unreadCount }}</span>
          </div>
          <div class="thread-subject">
            <span class="badge badge-neutral role-tag">{{ t.subjectType === 'listing' ? 'Site' : 'Request' }}</span>
            {{ t.subjectTitle }}
          </div>
          <div v-if="t.lastBody" class="thread-preview text-faint">{{ t.lastBody }}</div>
          <div class="thread-time text-faint">{{ when(t.lastMessageAt) }}</div>
        </button>
        <p v-if="threads.length === 0" class="empty text-faint">
          No conversations yet. Contact a listing or reply to a request to start one.
        </p>
      </aside>

      <section v-if="thread" class="card conversation">
        <header class="conv-head">
          <div>
            <h2>{{ thread.counterparty }}</h2>
            <p class="text-muted">
              {{ thread.isOwner ? 'They contacted you about' : 'You contacted them about' }}
              <strong>{{ thread.subjectTitle }}</strong>
            </p>
          </div>
          <NuxtLink
            :to="thread.subjectType === 'listing' ? '/marketplace' : '/marketplace?tab=requests'"
            class="btn btn-sm btn-secondary"
          >
            Back to board
          </NuxtLink>
        </header>

        <div class="messages">
          <div v-for="m in thread.messages" :key="m.id" class="msg" :class="{ mine: m.mine }">
            <div class="bubble">{{ m.body }}</div>
            <div class="msg-meta text-faint">
              {{ m.mine ? 'You' : (m.senderName || thread.counterparty) }} · {{ when(m.createdAt) }}
            </div>
          </div>
        </div>

        <form class="composer" @submit.prevent="send">
          <textarea v-model="reply" rows="3" placeholder="Write a reply…" />
          <div class="composer-actions">
            <span v-if="sendError" class="auth-error">{{ sendError }}</span>
            <button class="btn btn-primary" type="submit" :disabled="sending || !reply.trim()">
              {{ sending ? 'Sending…' : 'Send' }}
            </button>
          </div>
        </form>
      </section>

      <section v-else class="card card-pad conversation empty-conv text-faint">
        Pick a conversation on the left.
      </section>
    </div>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  gap: 18px;
}

.inbox {
  display: grid;
  grid-template-columns: 320px 1fr;
  gap: 14px;
  align-items: start;
}

.thread-list {
  overflow: hidden;
  max-height: 72vh;
  overflow-y: auto;
}

.thread-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 12px 14px;
  border: none;
  border-bottom: 1px solid var(--border);
  background: transparent;
  cursor: pointer;
}

.thread-item:hover {
  background: var(--surface-muted);
}

.thread-item.active {
  background: var(--brand-tint);
}

.thread-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.thread-party {
  font-size: 13.5px;
  font-weight: 700;
}

.unread-dot {
  min-width: 18px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--brand);
  color: var(--on-brand);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}

.thread-subject {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.45;
}

.role-tag {
  font-size: 10.5px;
  padding: 1px 7px;
}

.thread-preview {
  margin-top: 4px;
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.thread-time {
  margin-top: 4px;
  font-size: 11px;
}

.conversation {
  display: flex;
  flex-direction: column;
  min-height: 420px;
  max-height: 72vh;
}

.conv-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
  border-bottom: 1px solid var(--border);
}

.conv-head h2 {
  font-size: 15px;
  font-weight: 700;
}

.conv-head p {
  margin-top: 3px;
  font-size: 12.5px;
}

.messages {
  flex: 1;
  overflow-y: auto;
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.msg {
  max-width: 76%;
}

.msg.mine {
  align-self: flex-end;
}

.bubble {
  padding: 10px 13px;
  border-radius: var(--radius-md);
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 13.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

.msg.mine .bubble {
  background: var(--brand);
  border-color: var(--brand);
  color: var(--on-brand);
}

.msg-meta {
  margin-top: 4px;
  font-size: 11px;
}

.msg.mine .msg-meta {
  text-align: right;
}

.composer {
  border-top: 1px solid var(--border);
  padding: 12px 16px 14px;
}

.composer textarea {
  width: 100%;
  padding: 9px 12px;
  font-size: 13.5px;
  font-family: inherit;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  resize: vertical;
}

.composer textarea:focus {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-tint);
}

.composer-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 8px;
}

.composer-actions .auth-error {
  margin: 0;
}

.empty {
  padding: 24px 16px;
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
}

.empty-conv {
  align-items: center;
  justify-content: center;
  font-size: 13.5px;
}

/**
 * The two panes stack once there's no room for 320px of thread list beside a conversation. That
 * alone isn't enough, though: at 72vh each, the list fills the screen and the conversation it
 * selects is a full scroll below the fold, so choosing a thread looks like it did nothing. The
 * list is capped at a few rows here and the conversation gets the remaining height.
 */
@media (max-width: 900px) {
  .inbox {
    grid-template-columns: 1fr;
  }

  .thread-list {
    max-height: 38vh;
  }

  .conversation {
    max-height: none;
    min-height: 340px;
  }
}

@media (max-width: 560px) {
  /* A 76%-width bubble on a 330px column is ~250px — wide enough to read, and the inset on the
     other side is what still distinguishes your messages from theirs. */
  .msg {
    max-width: 88%;
  }

  .conv-head {
    flex-direction: column;
    gap: 10px;
    padding: 14px;
  }

  .messages {
    padding: 14px;
  }

  .composer {
    padding: 10px 12px 12px;
  }

  /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
  .composer textarea {
    font-size: 16px;
  }

  .composer-actions {
    flex-wrap: wrap;
  }
}
</style>
