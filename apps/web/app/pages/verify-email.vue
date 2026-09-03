<script setup lang="ts">
definePageMeta({ layout: 'blank' });

const auth = useAuthStore();

const code = ref('');
const error = ref('');
const submitting = ref(false);
const resending = ref(false);
const resendCooldown = ref(0);
let cooldownTimer: ReturnType<typeof setInterval> | undefined;

function startCooldown() {
  resendCooldown.value = 60;
  clearInterval(cooldownTimer);
  cooldownTimer = setInterval(() => {
    resendCooldown.value -= 1;
    if (resendCooldown.value <= 0) clearInterval(cooldownTimer);
  }, 1000);
}

onUnmounted(() => clearInterval(cooldownTimer));

async function submit() {
  if (!/^\d{6}$/.test(code.value)) {
    error.value = 'Enter the 6-digit code from your email.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    await auth.verifyEmail(code.value);
    // auth.global.ts sends a verified user away from this page on the next navigation.
    await navigateTo(auth.isSuperAdmin ? '/dashboard' : '/marketplace');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Verification failed.';
  } finally {
    submitting.value = false;
  }
}

async function resend() {
  if (resendCooldown.value > 0) return;
  error.value = '';
  resending.value = true;
  try {
    await auth.resendVerification();
    startCooldown();
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Could not resend the code.';
  } finally {
    resending.value = false;
  }
}

async function logout() {
  await auth.logout();
  await navigateTo('/login');
}
</script>

<template>
  <div class="auth-card card card-pad">
    <AuthBrandHeader subtitle="Verify your email" />

    <p class="text-muted verify-copy">
      We sent a 6-digit code to <strong>{{ auth.user?.email }}</strong>. Enter it below to activate
      your account.
    </p>

    <form class="auth-form" @submit.prevent="submit">
      <div class="field">
        <label for="code">Verification code</label>
        <input
          id="code"
          v-model="code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="6"
          placeholder="123456"
        />
      </div>
      <p v-if="error" class="auth-error">{{ error }}</p>
      <button class="btn btn-primary auth-submit" type="submit" :disabled="submitting">
        {{ submitting ? 'Verifying…' : 'Verify' }}
      </button>
    </form>

    <p class="auth-note">
      Didn't get it?
      <button
        type="button"
        class="link-button"
        :disabled="resending || resendCooldown > 0"
        @click="resend"
      >
        {{ resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code' }}
      </button>
    </p>
    <p class="auth-note text-faint">
      Wrong account? <button type="button" class="link-button" @click="logout">Sign out</button>
    </p>
  </div>
</template>

<style scoped>
.verify-copy {
  margin-bottom: 18px;
  font-size: 13.5px;
}

.link-button {
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: var(--brand);
  cursor: pointer;
}

.link-button:disabled {
  color: var(--text-faint);
  cursor: default;
}
</style>
