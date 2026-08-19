<script setup lang="ts">
import { ref, watchEffect } from 'vue';

interface NavLink { label: string; href: string }
interface NavigationSettings { links: NavLink[]; ctaLabel: string; ctaHref: string }

const { data } = await useFetch<{ key: string; value: NavigationSettings | null }>('/api/v1/settings/navigation');

const links = ref<NavLink[]>([]);
const ctaLabel = ref('');
const ctaHref = ref('');
const saving = ref(false);
const saved = ref(false);

watchEffect(() => {
  if (data.value?.value) {
    links.value = data.value.value.links;
    ctaLabel.value = data.value.value.ctaLabel;
    ctaHref.value = data.value.value.ctaHref;
  }
});

async function save() {
  saving.value = true;
  saved.value = false;
  try {
    await $fetch('/api/v1/settings/navigation', {
      method: 'PUT',
      body: { links: links.value, ctaLabel: ctaLabel.value, ctaHref: ctaHref.value },
    });
    saved.value = true;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <ContentTabs active="navigation" />
    <div class="page-header">
      <div>
        <h1>Navigation</h1>
        <p class="text-muted">The header shown on every public page (home, blog, static pages).</p>
      </div>
    </div>

    <div class="card card-pad form-section">
      <h2>Nav links</h2>
      <LinkListEditor v-model="links" />
    </div>

    <div class="card card-pad form-section">
      <h2>Header CTA button</h2>
      <div class="field-row">
        <div class="field">
          <label for="cta-label">Label</label>
          <input id="cta-label" v-model="ctaLabel" type="text">
        </div>
        <div class="field">
          <label for="cta-href">Link</label>
          <input id="cta-href" v-model="ctaHref" type="text" placeholder="/signup">
        </div>
      </div>
    </div>

    <div class="form-actions">
      <button type="button" class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : 'Save' }}</button>
      <span v-if="saved" class="text-muted">Saved.</span>
    </div>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 760px;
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
  gap: 14px;
}
.form-section h2 {
  font-size: 14.5px;
  font-weight: 700;
}
.field-row {
  display: flex;
  gap: 16px;
}
.field-row .field {
  flex: 1;
}
.form-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
</style>
