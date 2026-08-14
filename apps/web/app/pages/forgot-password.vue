<script setup lang="ts">
definePageMeta({ layout: 'blank' });

const auth = useAuthStore();

const email = ref('');
const submitting = ref(false);
const sent = ref(false);
const devResetUrl = ref('');

async function submit() {
  if (!email.value) return;
  submitting.value = true;
  try {
    const res = await auth.forgotPassword(email.value);
    sent.value = true;
    devResetUrl.value = res.devResetUrl ?? '';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-card card card-pad">
    <AuthBrandHeader subtitle="Reset your password" />

    <form v-if="!sent" class="auth-form" @submit.prevent="submit">
      <div class="field">
        <label for="email">Email</label>
        <input id="email" v-model="email" type="email" autocomplete="username" placeholder="you@company.com" />
      </div>
      <button class="btn btn-primary auth-submit" type="submit" :disabled="submitting">
        {{ submitting ? 'Sending…' : 'Send reset link' }}
      </button>
    </form>

    <div v-else>
      <p class="auth-success">If that email has an account, a reset link has been sent.</p>
      <div v-if="devResetUrl" class="auth-dev-note">
        <strong>Dev mode</strong> — no email transport is wired up yet (see ARCHITECTURE.md §7),
        so here's the link directly:<br />
        <NuxtLink :to="devResetUrl.replace(/^https?:\/\/[^/]+/, '')">{{ devResetUrl }}</NuxtLink>
      </div>
    </div>

    <p class="auth-note text-faint">
      <NuxtLink to="/login">Back to sign in</NuxtLink>
    </p>
  </div>
</template>
