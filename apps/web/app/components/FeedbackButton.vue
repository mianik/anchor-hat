<script setup lang="ts">
/**
 * The site-wide feedback widget: a pill in the bottom-right corner of every page, on all four
 * layouts (public marketing, auth, marketplace, internal tool). What it collects lands in the
 * Feedback section of /dashboard — see server/api/v1/feedback/index.post.ts, the one open path
 * under /api/v1/feedback, precisely because this renders for signed-out visitors too.
 *
 * It styles itself from the harbor tokens (--surface, --brand, --on-brand …) rather than the
 * shared `.btn`/`.card` classes. Those classes are redefined inside `.harbor-shell`
 * (layouts/public.vue) with a different scale and radius, so a widget built from them would
 * render as two different components depending on which shell it woke up in. Tokens live on
 * `<html>` and resolve identically everywhere.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';

const MESSAGE_MAX = 2000;

const auth = useAuthStore();
const route = useRoute();

const open = ref(false);
const message = ref('');
const email = ref('');
const error = ref('');
const submitting = ref(false);
const sent = ref(false);
const textarea = ref<HTMLTextAreaElement | null>(null);

const remaining = computed(() => MESSAGE_MAX - message.value.length);

// Signed-in senders are already identified by their session; only a visitor needs to leave a
// way to reply, and even then it stays optional.
const askForEmail = computed(() => !auth.isAuthenticated);

function toggle() {
  open.value = !open.value;
  if (open.value) {
    sent.value = false;
    error.value = '';
    nextTick(() => textarea.value?.focus());
  }
}

async function submit() {
  if (!message.value.trim()) {
    error.value = 'Tell us what went wrong first.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    await $fetch('/api/v1/feedback', {
      method: 'POST',
      body: {
        message: message.value,
        email: askForEmail.value ? email.value : undefined,
        // Where they were when they hit the button — half of "this is broken" is "where".
        pagePath: route.fullPath,
      },
    });
    sent.value = true;
    message.value = '';
    email.value = '';
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    error.value = e?.data?.statusMessage || 'Could not send that just now. Please try again.';
  } finally {
    submitting.value = false;
  }
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && open.value) open.value = false;
}

onMounted(() => document.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown));

// A route change means whatever they were reporting is off-screen; keeping the panel open would
// also mean submitting the new page's path for the old page's complaint.
watch(() => route.fullPath, () => { open.value = false; });
</script>

<template>
  <div class="fb-root">
    <div v-if="open" class="fb-panel">
      <div class="fb-head">
        <div>
          <h2 class="fb-title">Help us fix</h2>
          <p class="fb-sub">We did a lot of mistakes.</p>
        </div>
        <button class="fb-close" type="button" aria-label="Close feedback" @click="open = false">✕</button>
      </div>

      <div v-if="sent" class="fb-done">
        <p class="fb-done-title">Thank you — that helps.</p>
        <p class="fb-done-text">It went straight to the team's dashboard.</p>
        <button class="fb-send fb-block" type="button" @click="sent = false">Send another</button>
      </div>

      <form v-else class="fb-form" @submit.prevent="submit">
        <label class="fb-label" for="fb-message">What's broken, confusing, or missing?</label>
        <textarea
          id="fb-message"
          ref="textarea"
          v-model="message"
          class="fb-input fb-textarea"
          rows="5"
          :maxlength="MESSAGE_MAX"
          placeholder="The more specific, the faster we can fix it."
        />
        <p class="fb-count" :class="{ low: remaining < 100 }">{{ remaining }} characters left</p>

        <template v-if="askForEmail">
          <label class="fb-label" for="fb-email">Email <span class="fb-optional">(optional, if you want a reply)</span></label>
          <input id="fb-email" v-model="email" class="fb-input" type="email" placeholder="you@example.com" >
        </template>

        <p v-if="error" class="fb-error">{{ error }}</p>

        <div class="fb-actions">
          <span class="fb-page">{{ route.path }}</span>
          <button class="fb-send" type="submit" :disabled="submitting">
            {{ submitting ? 'Sending…' : 'Send feedback' }}
          </button>
        </div>
      </form>
    </div>

    <button class="fb-launcher" type="button" :aria-expanded="open" @click="toggle">
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 11.5a8.4 8.4 0 0 1-9 8.4 9.9 9.9 0 0 1-3.8-.8L3 21l1.9-4.9A8.3 8.3 0 0 1 4 11.5a8.4 8.4 0 0 1 9-8.4 8.4 8.4 0 0 1 8 8.4z" />
      </svg>
      Feedback
    </button>
  </div>
</template>

<style scoped>
/* z-index sits under the 100 that modal backdrops use (MarketplaceContactModal and friends), so
   an open dialog covers the widget rather than the pill floating over it. */
.fb-root {
  position: fixed;
  right: 20px;
  bottom: 20px;
  z-index: 70;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 10px;
}

.fb-launcher {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--brand);
  color: var(--on-brand);
  font-family: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: var(--shadow-md);
  transition: background 0.12s ease, transform 0.12s ease;
}

.fb-launcher:hover {
  background: var(--brand-dark);
  transform: translateY(-1px);
}

.fb-panel {
  width: 340px;
  max-width: calc(100vw - 40px);
  padding: 16px 18px 18px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  color: var(--text);
  box-shadow: var(--shadow-md);
}

.fb-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 14px;
}

.fb-title {
  font-size: 16px;
  font-weight: 700;
}

.fb-sub {
  margin-top: 3px;
  font-size: 13px;
  color: var(--text-muted);
}

.fb-close {
  background: none;
  border: none;
  color: var(--text-faint);
  font-size: 13px;
  line-height: 1;
  padding: 4px;
  cursor: pointer;
}

.fb-close:hover {
  color: var(--text);
}

.fb-form {
  display: flex;
  flex-direction: column;
}

.fb-label {
  font-size: 12.5px;
  font-weight: 600;
  margin-bottom: 6px;
}

.fb-optional {
  font-weight: 400;
  color: var(--text-faint);
}

.fb-input {
  width: 100%;
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--bg);
  color: var(--text);
  /* Form controls don't inherit the body font — without this the widget reads in the UA's
     default typeface while its own labels don't. */
  font-family: inherit;
  font-size: 13.5px;
}

.fb-input:focus {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-tint);
}

.fb-textarea {
  resize: vertical;
  line-height: 1.5;
}

.fb-count {
  margin: 5px 0 12px;
  font-size: 11.5px;
  color: var(--text-faint);
  text-align: right;
}

.fb-count.low {
  color: var(--suspect);
}

.fb-error {
  margin-top: 10px;
  font-size: 12.5px;
  color: var(--toxic);
}

.fb-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 14px;
}

/* Shown, not hidden: people should know which page they're reporting about. */
.fb-page {
  font-size: 11.5px;
  color: var(--text-faint);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fb-send {
  padding: 8px 14px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: var(--brand);
  color: var(--on-brand);
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.fb-send:hover:not(:disabled) {
  background: var(--brand-dark);
}

.fb-send:disabled {
  opacity: 0.6;
  cursor: default;
}

.fb-block {
  width: 100%;
  margin-top: 14px;
}

.fb-done-title {
  font-size: 13.5px;
  font-weight: 600;
}

.fb-done-text {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--text-muted);
}

@media (max-width: 600px) {
  .fb-root {
    right: 12px;
    bottom: 12px;
    /* The panel opens above the launcher and can be taller than the gap between the launcher and
       the top of the screen; without a left edge to grow to it would be clipped instead. */
    left: 12px;
    align-items: flex-end;
  }

  .fb-panel {
    width: 100%;
    max-width: none;
    max-height: calc(100dvh - 120px);
    overflow-y: auto;
  }

  /* Below 16px iOS zooms in on focus, and this widget is on every page including the public
     ones — see main.css's note on the same rule for .field. */
  .fb-input {
    font-size: 16px;
  }

  .fb-actions {
    flex-wrap: wrap;
  }

  .fb-page {
    /* Grows to whatever is left rather than pushing the send button off the row. */
    flex: 1;
    min-width: 0;
  }
}
</style>
