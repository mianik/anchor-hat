<script setup lang="ts">
import { ref, watchEffect } from 'vue';

interface NavLink { label: string; href: string }
interface FooterColumn { heading: string; links: NavLink[] }
interface FooterSettings { brandBlurb: string; columns: FooterColumn[]; copyright: string; note: string }

const { data } = await useFetch<{ key: string; value: FooterSettings | null }>('/api/v1/settings/footer');

const brandBlurb = ref('');
const columns = ref<FooterColumn[]>([]);
const copyright = ref('');
const note = ref('');
const saving = ref(false);
const saved = ref(false);

watchEffect(() => {
  if (data.value?.value) {
    brandBlurb.value = data.value.value.brandBlurb;
    columns.value = data.value.value.columns;
    copyright.value = data.value.value.copyright;
    note.value = data.value.value.note;
  }
});

function addColumn() {
  columns.value = [...columns.value, { heading: '', links: [] }];
}
function removeColumn(i: number) {
  columns.value = columns.value.filter((_, idx) => idx !== i);
}

async function save() {
  saving.value = true;
  saved.value = false;
  try {
    await $fetch('/api/v1/settings/footer', {
      method: 'PUT',
      body: { brandBlurb: brandBlurb.value, columns: columns.value, copyright: copyright.value, note: note.value },
    });
    saved.value = true;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <ContentTabs active="footer" />
    <div class="page-header">
      <div>
        <h1>Footer</h1>
        <p class="text-muted">Shown on every public page (home, blog, static pages).</p>
      </div>
    </div>

    <div class="card card-pad form-section">
      <h2>Brand blurb</h2>
      <textarea v-model="brandBlurb" rows="2" maxlength="300" />
    </div>

    <div class="card card-pad form-section">
      <div class="section-head-row">
        <h2>Link columns</h2>
        <button type="button" class="btn btn-secondary btn-sm" @click="addColumn">Add column</button>
      </div>
      <div v-for="(col, i) in columns" :key="i" class="column-block">
        <div class="column-head">
          <input v-model="col.heading" type="text" placeholder="Column heading" class="column-heading">
          <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeColumn(i)">Remove column</button>
        </div>
        <LinkListEditor v-model="col.links" />
      </div>
      <p v-if="!columns.length" class="text-faint">No columns yet.</p>
    </div>

    <div class="card card-pad form-section">
      <h2>Bottom bar</h2>
      <div class="field">
        <label for="copyright">Copyright text</label>
        <input id="copyright" v-model="copyright" type="text">
      </div>
      <div class="field">
        <label for="note">Note</label>
        <input id="note" v-model="note" type="text">
      </div>
    </div>

    <div class="form-actions">
      <button type="button" class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : 'Save' }}</button>
      <span v-if="saved" class="text-muted">Saved.</span>
    </div>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  max-width: 760px;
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
.section-head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.column-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.column-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.column-heading {
  flex: 1;
  font-weight: 600;
}
.btn-danger {
  color: var(--toxic);
}
.form-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

@media (max-width: 560px) {
  .section-head-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }
  /* Heading input + Remove on one row squeezes the input to a couple of characters. */
  .column-head {
    flex-wrap: wrap;
  }
  .column-heading {
    flex-basis: 100%;
    font-size: 16px;
  }
}
</style>
