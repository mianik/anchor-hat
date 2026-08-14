<script setup lang="ts">
const props = defineProps<{ projectId: number }>();
const emit = defineEmits<{ close: []; imported: [result: { rowsParsed: number; imported: number; gscDomains: number }] }>();

const file = ref<File | null>(null);
const error = ref('');
const submitting = ref(false);

function onFileChange(e: Event) {
  const input = e.target as HTMLInputElement;
  file.value = input.files?.[0] ?? null;
  error.value = '';
}

async function submit() {
  if (!file.value) {
    error.value = 'Choose the exported .csv file first.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    const csv = await file.value.text();
    const result = await $fetch(`/api/v1/projects/${props.projectId}/gsc-import`, {
      method: 'POST',
      body: { csv },
    });
    emit('imported', result);
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    error.value = e?.data?.statusMessage || 'Could not import that file.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal card">
      <div class="modal-header">
        <h2>Import Search Console links</h2>
        <button class="btn btn-ghost btn-sm" type="button" @click="emit('close')">✕</button>
      </div>

      <p class="text-muted intro">
        Google doesn't expose the Links report through any API, so this is a file import.
        In <strong>Search Console → Links → External links</strong>, use
        <strong>Export</strong> on “Top linking sites” or “Latest links” and upload the CSV here.
        Domains found in both sources are marked as confirmed by Google; domains only Google
        knows about are listed separately.
      </p>

      <form class="modal-form" @submit.prevent="submit">
        <div class="field">
          <label for="gsc-file">Links export (.csv)</label>
          <input id="gsc-file" type="file" accept=".csv,text/csv" @change="onFileChange" />
        </div>
        <p v-if="error" class="auth-error">{{ error }}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" @click="emit('close')">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="submitting">
            {{ submitting ? 'Importing…' : 'Import' }}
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
  width: 460px;
  max-width: 100%;
  padding: 22px 24px;
}

.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}

.modal-header h2 {
  font-size: 16px;
  font-weight: 700;
}

.intro {
  font-size: 13px;
  line-height: 1.5;
  margin-bottom: 16px;
}

.modal-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 4px;
}
</style>
