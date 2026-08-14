<script setup lang="ts">
definePageMeta({ layout: 'blank' });

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

const token = computed(() => String(route.query.token ?? ''));
const password = ref('');
const confirmPassword = ref('');
const error = ref('');
const submitting = ref(false);
const done = ref(false);

async function submit() {
  if (!token.value) {
    error.value = 'This reset link is missing its token.';
    return;
  }
  if (password.value.length < 8) {
    error.value = 'Password must be at least 8 characters.';
    return;
  }
  if (password.value !== confirmPassword.value) {
    error.value = 'Passwords do not match.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    await auth.resetPassword(token.value, password.value);
    done.value = true;
    setTimeout(() => router.push('/login'), 2000);
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Password reset failed.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-card card card-pad">
    <AuthBrandHeader subtitle="Choose a new password" />

    <div v-if="!token" class="auth-error">
      This reset link is missing its token — request a new one from the
      <NuxtLink to="/forgot-password">forgot password</NuxtLink> page.
    </div>

    <div v-else-if="done">
      <p class="auth-success">Password updated. Redirecting to sign in…</p>
    </div>

    <form v-else class="auth-form" @submit.prevent="submit">
      <div class="field">
        <label for="password">New password</label>
        <input id="password" v-model="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" />
      </div>
      <div class="field">
        <label for="confirm-password">Confirm password</label>
        <input id="confirm-password" v-model="confirmPassword" type="password" autocomplete="new-password" />
      </div>
      <p v-if="error" class="auth-error">{{ error }}</p>
      <button class="btn btn-primary auth-submit" type="submit" :disabled="submitting">
        {{ submitting ? 'Updating…' : 'Update password' }}
      </button>
    </form>
  </div>
</template>
