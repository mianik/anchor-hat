<script setup lang="ts">
definePageMeta({ layout: 'blank' });

const auth = useAuthStore();
const router = useRouter();

const name = ref('');
const email = ref('');
const password = ref('');
const error = ref('');
const submitting = ref(false);

async function submit() {
  if (!email.value || !password.value) {
    error.value = 'Enter an email and password.';
    return;
  }
  if (password.value.length < 8) {
    error.value = 'Password must be at least 8 characters.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    const workspaceName = name.value ? `${name.value}'s workspace` : undefined;
    await auth.signup(email.value, password.value, name.value, workspaceName ?? '');
    // Signing up never grants is_platform_admin (see CLAUDE.md), so this always lands on the
    // marketplace — no need for the isSuperAdmin branch login.vue has.
    router.push('/marketplace');
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Sign up failed.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="auth-card card card-pad">
    <AuthBrandHeader subtitle="LinkOps — create your workspace" />

    <form class="auth-form" @submit.prevent="submit">
      <div class="field">
        <label for="name">Name</label>
        <input id="name" v-model="name" type="text" autocomplete="name" placeholder="Jane Doe" />
      </div>
      <div class="field">
        <label for="email">Email</label>
        <input id="email" v-model="email" type="email" autocomplete="username" placeholder="you@company.com" />
      </div>
      <div class="field">
        <label for="password">Password</label>
        <input id="password" v-model="password" type="password" autocomplete="new-password" placeholder="At least 8 characters" />
      </div>
      <p v-if="error" class="auth-error">{{ error }}</p>
      <button class="btn btn-primary auth-submit" type="submit" :disabled="submitting">
        {{ submitting ? 'Creating account…' : 'Create account' }}
      </button>
    </form>

    <p class="auth-note text-faint">
      Already have an account? <NuxtLink to="/login">Sign in</NuxtLink>
    </p>
  </div>
</template>
