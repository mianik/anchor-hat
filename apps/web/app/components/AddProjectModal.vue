<script setup lang="ts">
const emit = defineEmits<{ close: []; created: [project: { id: number }] }>();

const target = ref('');
const name = ref('');
const error = ref('');
const submitting = ref(false);

async function submit() {
  if (!target.value.trim()) {
    error.value = 'Enter a domain, like example.com.';
    return;
  }
  error.value = '';
  submitting.value = true;
  try {
    const project = await $fetch('/api/v1/projects', {
      method: 'POST',
      body: { target: target.value, name: name.value },
    });
    emit('created', project);
  } catch (err) {
    const e = err as { data?: { statusMessage?: string } };
    error.value = e?.data?.statusMessage || 'Could not add that site.';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal card">
      <div class="modal-header">
        <h2>Add a website</h2>
        <button class="btn btn-ghost btn-sm" type="button" @click="emit('close')">✕</button>
      </div>

      <form class="modal-form" @submit.prevent="submit">
        <div class="field">
          <label for="target">Domain</label>
          <input id="target" v-model="target" type="text" placeholder="example.com" autofocus />
        </div>
        <div class="field">
          <label for="name">Label <span class="text-faint">(optional)</span></label>
          <input id="name" v-model="name" type="text" placeholder="Defaults to the domain" />
        </div>
        <p v-if="error" class="auth-error">{{ error }}</p>
        <div class="modal-actions">
          <button class="btn btn-secondary" type="button" @click="emit('close')">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="submitting">
            {{ submitting ? 'Adding…' : 'Add & continue' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
/* The backdrop/panel/header/actions shell — including its bottom-sheet behaviour on a phone —
   is shared across the three modals and lives in main.css. Only the width differs here. */
.modal {
  width: 420px;
}

.modal-header {
  align-items: center;
}
</style>
