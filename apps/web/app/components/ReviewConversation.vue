<script setup lang="ts">
/**
 * The moderator ↔ author conversation about one listing/request. Used from both sides:
 * `/marketplace/mine` (the author) and `/marketplace/moderation` (the moderator), which is why
 * it takes no "who am I" prop — the API answers that (`asModerator`), so the two callers can't
 * disagree about which side a message came from.
 *
 * Distinct from MarketplaceContactModal / the inbox: that's a member-to-member negotiation,
 * this is about a submission that isn't public yet. See 014_review_conversations.sql.
 */
import { computed, ref, watch } from 'vue';

const props = defineProps<{
  subjectType: 'listing' | 'request';
  subjectId: number;
  /** Rendered compactly inside a row rather than as a standalone panel. */
  dense?: boolean;
}>();

const emit = defineEmits<{ sent: [] }>();

interface Message { id: number; fromModerator: boolean; body: string; createdAt: string }

// `lazy`, and no top-level await: this renders inside a v-if in a list of rows, and an async
// setup would suspend the whole page every time someone expands a row.
const { data, refresh, pending } = useFetch<{
  asModerator: boolean;
  messages: Message[];
}>('/api/v1/marketplace/review-messages', {
  query: computed(() => ({ type: props.subjectType, id: props.subjectId })),
  lazy: true,
  default: () => ({ asModerator: false, messages: [] as Message[] }),
});

const reply = ref('');
const sending = ref(false);
const error = ref('');

// The parent may swap which row is expanded without unmounting this component.
watch(() => props.subjectId, () => { reply.value = ''; error.value = ''; });

const messages = computed(() => data.value?.messages ?? []);
const asModerator = computed(() => data.value?.asModerator ?? false);

async function send() {
  if (!reply.value.trim()) return;
  sending.value = true;
  error.value = '';
  try {
    await $fetch('/api/v1/marketplace/review-messages', {
      method: 'POST',
      body: { type: props.subjectType, id: props.subjectId, body: reply.value },
    });
    reply.value = '';
    await refresh();
    emit('sent');
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? 'Could not send that message.';
  } finally {
    sending.value = false;
  }
}

function when(iso: string) {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
</script>

<template>
  <div class="review-convo" :class="{ dense }">
    <p v-if="pending && !messages.length" class="text-faint empty">Loading…</p>
    <p v-else-if="!messages.length" class="text-faint empty">
      No review notes yet.
    </p>

    <ul v-else class="messages">
      <li v-for="m in messages" :key="m.id" class="msg" :class="{ moderator: m.fromModerator }">
        <div class="msg-head">
          <span class="who">{{ m.fromModerator ? 'Review team' : 'You' }}</span>
          <span class="text-faint when">{{ when(m.createdAt) }}</span>
        </div>
        <div class="bubble">{{ m.body }}</div>
      </li>
    </ul>

    <form class="composer" @submit.prevent="send">
      <textarea
        v-model="reply"
        rows="2"
        :placeholder="asModerator ? 'Reply to the author…' : 'Reply to the review team…'"
      />
      <div class="composer-actions">
        <span v-if="error" class="auth-error">{{ error }}</span>
        <button class="btn btn-sm btn-primary" type="submit" :disabled="sending || !reply.trim()">
          {{ sending ? 'Sending…' : 'Send' }}
        </button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.review-convo {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.empty {
  font-size: 12.5px;
  margin: 0;
}

.messages {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 320px;
  overflow-y: auto;
}

.dense .messages {
  max-height: 220px;
}

.msg-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 3px;
}

.who {
  font-size: 12px;
  font-weight: 700;
}

.msg.moderator .who {
  color: var(--brand);
}

.when {
  font-size: 11px;
}

.bubble {
  padding: 9px 12px;
  border-radius: var(--radius-md);
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 13px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}

.msg.moderator .bubble {
  border-color: color-mix(in srgb, var(--brand) 35%, transparent);
  background: var(--brand-tint);
}

.composer textarea {
  width: 100%;
  padding: 8px 11px;
  font-size: 13px;
  font-family: inherit;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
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
  gap: 10px;
  margin-top: 7px;
}

.composer-actions .auth-error {
  margin: 0;
}

@media (max-width: 560px) {
  /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
  .composer textarea {
    font-size: 16px;
  }

  .composer-actions {
    flex-wrap: wrap;
  }
}
</style>
