<script setup lang="ts">
definePageMeta({ layout: 'blank' });

const auth = useAuthStore();
const router = useRouter();

const email = ref('');
const password = ref('');
const error = ref('');
const submitting = ref(false);

async function submit() {
  if (!email.value || !password.value) {
    error.value = 'Enter an email and password.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    await auth.login(email.value, password.value);
    // '/' is the public marketing page now (auth.global.ts), not an admin-gated route that
    // would sort this out on its own — route explicitly to where this user actually belongs.
    // An unverified account (e.g. they signed up, closed the tab, came back to log in) goes to
    // /verify-email instead — auth.global.ts would redirect there anyway, this just skips the hop.
    if (!auth.isEmailVerified) {
      router.push('/verify-email');
    } else {
      router.push(auth.isSuperAdmin ? '/dashboard' : '/marketplace');
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Login failed.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-card card card-pad">
    <AuthBrandHeader subtitle="LinkOps — sign in to your workspace" />

    <form class="auth-form" @submit.prevent="submit">
      <div class="field">
        <label for="email">Email</label>
        <input id="email" v-model="email" type="email" autocomplete="username" placeholder="you@company.com" />
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="password" type="password" autocomplete="current-password" placeholder="••••••••" />
      </div>
      <p v-if="error" class="auth-error">{{ error }}</p>
      <button class="btn btn-primary auth-submit" type="submit" :disabled="submitting">
        {{ submitting ? 'Signing in…' : 'Sign in' }}
      </button>
    </form>

    <p class="auth-note">
      <NuxtLink to="/forgot-password">Forgot your password?</NuxtLink>
    </p>
    <p class="auth-note text-faint">
      No account? <NuxtLink to="/signup">Create one</NuxtLink>
    </p>
  </div>
</template>
