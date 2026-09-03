<script setup lang="ts">
import { ref, watchEffect } from 'vue';

const { data: workspace } = await useFetch('/api/v1/workspace');

const name = ref('');
const creditCap = ref(0);
watchEffect(() => {
  if (workspace.value) {
    name.value = workspace.value.name;
    creditCap.value = workspace.value.creditCapUsd;
  }
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <!-- The wrapper is what keeps the heading and its intro stacked: .page-header is a flex
           row (main.css) whose children are the title block and the page's actions. -->
      <div>
        <h1>Settings</h1>
        <p class="text-muted">Workspace configuration and spend controls.</p>
      </div>
    </div>

    <div class="card card-pad settings-section">
      <h2>Workspace</h2>
      <div class="field">
        <label for="ws-name">Workspace name</label>
        <input id="ws-name" v-model="name" type="text" />
      </div>
      <div class="field">
        <label for="credit-cap">Credit cap (USD / period)</label>
        <input id="credit-cap" v-model.number="creditCap" type="number" min="0" step="1" />
        <p class="field-hint text-faint">
          The job leaser refuses to hand out paid work to a workspace over this cap (ARCHITECTURE §2).
        </p>
      </div>
      <button class="btn btn-primary">Save changes</button>
    </div>

    <div class="card card-pad settings-section">
      <h2>Provider credentials</h2>
      <div class="field">
        <label for="dfs-login">DataForSEO login</label>
        <input id="dfs-login" type="text" placeholder="Set via Cloudflare Pages env vars, not stored in-app" disabled />
      </div>
      <div class="field">
        <label for="hunter-key">Hunter.io API key</label>
        <input id="hunter-key" type="text" placeholder="Set via Cloudflare Pages env vars, not stored in-app" disabled />
      </div>
      <p class="text-faint">
        Secrets live in Cloudflare Pages' environment variables (web/API) or the VPS's own
        <code>.env</code> (worker), never in the repo or this UI (see <code>.env.example</code>).
      </p>
    </div>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  max-width: 640px;
}
.settings-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.settings-section h2 {
  font-size: 14.5px;
  font-weight: 700;
}
.field-hint {
  margin-top: 6px;
  font-size: 12px;
}
code {
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12.5px;
}
</style>
