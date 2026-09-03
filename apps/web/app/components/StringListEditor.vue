<script setup lang="ts">
const items = defineModel<string[]>({ required: true });

function add() {
  items.value = [...items.value, ''];
}
function remove(i: number) {
  items.value = items.value.filter((_, idx) => idx !== i);
}
</script>

<template>
  <div class="string-list">
    <div v-for="(_, i) in items" :key="i" class="string-row">
      <input v-model="items[i]" type="text" class="string-input">
      <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="remove(i)">Remove</button>
    </div>
    <button type="button" class="btn btn-secondary btn-sm" @click="add">Add</button>
  </div>
</template>

<style scoped>
.string-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.string-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.string-input {
  flex: 1;
  min-width: 0;
}
.btn-danger {
  color: var(--toxic);
}

@media (max-width: 640px) {
  /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
  .string-input {
    font-size: 16px;
  }
}
</style>
