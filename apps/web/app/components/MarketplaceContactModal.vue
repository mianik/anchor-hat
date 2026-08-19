<script setup lang="ts">
/**
 * First message to the other side of a listing/request. Only ever opened for posts the viewer
 * doesn't own and hasn't contacted — an existing thread is a link straight to the inbox, since
 * the API would just fold a second "contact" back into the same thread anyway.
 */
const props = defineProps<{
  subjectType: 'listing' | 'request';
  subjectId: number;
  subjectTitle: string;
}>();

const emit = defineEmits<{ close: []; sent: [threadId: number] }>();

const body = ref('');
const error = ref('');
const submitting = ref(false);

async function submit() {
  if (!body.value.trim()) {
    error.value = 'Write a message first.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    const { threadId } = await $fetch('/api/v1/marketplace/threads', {
      method: 'POST',
      body: { subjectType: props.subjectType, subjectId: props.subjectId, body: body.value },
    });
    emit('sent', threadId);
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    error.value = e?.data?.statusMessage || 'Could not send that message.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal card">
      <div class="modal-header">
        <div>
          <h2>Start a conversation</h2>
          <p class="subject text-muted">{{ subjectTitle }}</p>
        </div>
        <button class="btn btn-ghost btn-sm" type="button" @click="emit('close')">✕</button>
      </div>

      <form class="modal-form" @submit.prevent="submit">
        <div class="field">
          <label for="contact-body">Message</label>
          <textarea
            id="contact-body"
            v-model="body"
            rows="6"
            :placeholder="subjectType === 'listing'
              ? 'What you would like to publish, the target page, and your budget.'
              : 'Which of your sites fits this, and what you would charge.'"
          />
        </div>
        <p class="text-faint hint">
          The other side sees your workspace name and this message. Your email address is not shared.
        </p>
        <p v-if="error" class="auth-error">{{ error }}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" @click="emit('close')">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="submitting">
            {{ submitting ? 'Sending…' : 'Send message' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.modal-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 23, 42, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 20px;
}

.modal {
  width: 520px;
  max-width: 100%;
  padding: 22px 24px;
}

.modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
}

.modal-header h2 {
  font-size: 16px;
  font-weight: 700;
}

.subject {
  margin-top: 3px;
  font-size: 13px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hint {
  margin: -6px 0 0;
  font-size: 12px;
  line-height: 1.5;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>
