<script setup lang="ts">
/**
 * Marketplace profile settings — the member-facing settings page. Distinct from the admin
 * `/settings` (workspace credit caps, provider keys), which is internal tooling behind
 * layouts/default.vue; this one is what a regular member gets, and it only edits how they
 * appear on the board.
 */
import { ref, watchEffect } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

interface Profile {
  slug: string; displayName: string; bio: string | null; websiteUrl: string | null;
  isLinkBuyer: boolean; isSiteOwner: boolean;
}

const { data } = await useFetch<Profile>('/api/v1/marketplace/profile');

const displayName = ref('');
const bio = ref('');
const websiteUrl = ref('');
const isLinkBuyer = ref(false);
const isSiteOwner = ref(false);
const slug = ref('');

const saving = ref(false);
const saved = ref(false);
const error = ref('');

watchEffect(() => {
  if (!data.value) return;
  displayName.value = data.value.displayName ?? '';
  bio.value = data.value.bio ?? '';
  websiteUrl.value = data.value.websiteUrl ?? '';
  isLinkBuyer.value = data.value.isLinkBuyer;
  isSiteOwner.value = data.value.isSiteOwner;
  slug.value = data.value.slug;
});

async function save() {
  saving.value = true;
  saved.value = false;
  error.value = '';
  try {
    data.value = await $fetch<Profile>('/api/v1/marketplace/profile', {
      method: 'PATCH',
      body: {
        displayName: displayName.value,
        bio: bio.value,
        websiteUrl: websiteUrl.value,
        isLinkBuyer: isLinkBuyer.value,
        isSiteOwner: isSiteOwner.value,
      },
    });
    saved.value = true;
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? 'Could not save your profile.';
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Profile settings</h1>
        <p class="text-muted">
          How you appear to other members on the board and on your public profile.
        </p>
      </div>
      <NuxtLink v-if="slug" :to="`/marketplace/members/${slug}`" class="btn btn-secondary">
        View my profile
      </NuxtLink>
    </div>

    <form class="card card-pad form-section" @submit.prevent="save">
      <h2>Identity</h2>
      <div class="field">
        <label for="p-name">Display name</label>
        <input id="p-name" v-model="displayName" type="text" maxlength="120" placeholder="Your brand or company name">
        <p class="field-hint text-faint">Shown as the author of every listing and request you post.</p>
      </div>
      <div class="field">
        <label for="p-bio">About</label>
        <textarea id="p-bio" v-model="bio" rows="4" maxlength="1000" placeholder="What you do, what kind of sites you run or what links you're after." />
      </div>
      <div class="field">
        <label for="p-website">Website</label>
        <input id="p-website" v-model="websiteUrl" type="url" maxlength="500" placeholder="https://yoursite.com">
      </div>
    </form>

    <div class="card card-pad form-section">
      <h2>What you are here for</h2>
      <p class="text-muted section-note">
        Shown as a badge next to your name on every post. Pick both if you do both — plenty of
        members sell placements on their own sites and buy links elsewhere.
      </p>
      <label class="checkbox-row">
        <input v-model="isSiteOwner" type="checkbox">
        <span><strong>Website owner</strong> — I own sites and accept placements on them.</span>
      </label>
      <label class="checkbox-row">
        <input v-model="isLinkBuyer" type="checkbox">
        <span><strong>Link buyer</strong> — I'm looking to place links on other people's sites.</span>
      </label>
    </div>

    <p v-if="error" class="auth-error">{{ error }}</p>

    <div class="form-actions">
      <button type="button" class="btn btn-primary" :disabled="saving" @click="save">
        {{ saving ? 'Saving…' : 'Save profile' }}
      </button>
      <span v-if="saved" class="text-muted">Saved.</span>
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  max-width: 720px;
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
}

.page-header h1 {
  font-size: 22px;
  font-weight: 700;
}

.page-header p {
  margin-top: 4px;
  font-size: 13.5px;
}

.form-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-section h2 {
  font-size: 14.5px;
  font-weight: 700;
}

.section-note {
  margin-top: -8px;
  font-size: 13px;
  line-height: 1.5;
}

.field-hint {
  margin-top: 6px;
  font-size: 12px;
}

.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13.5px;
  line-height: 1.5;
}

.checkbox-row input {
  margin-top: 3px;
}

.form-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
</style>
