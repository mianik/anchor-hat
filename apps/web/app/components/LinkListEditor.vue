<script setup lang="ts">
interface LinkItem { label: string; href: string }

const links = defineModel<LinkItem[]>({ required: true });

function add() {
  links.value = [...links.value, { label: '', href: '' }];
}
function remove(i: number) {
  links.value = links.value.filter((_, idx) => idx !== i);
}
</script>

<template>
  <div class="link-list">
    <div v-for="(link, i) in links" :key="i" class="link-row">
      <input v-model="link.label" type="text" placeholder="Label" class="link-label">
      <input v-model="link.href" type="text" placeholder="/path, #anchor, or https://..." class="link-href">
      <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="remove(i)">Remove</button>
    </div>
    <button type="button" class="btn btn-secondary btn-sm" @click="add">Add link</button>
  </div>
</template>

<style scoped>
.link-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.link-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.link-label {
  flex: 0 0 200px;
}
.link-href {
  flex: 1;
}
.btn-danger {
  color: var(--toxic);
}

@media (max-width: 640px) {
  /* Label (200px fixed) + URL + Remove on one row leaves the URL field about 60px wide, which is
     unusable for the thing it holds. Each row becomes its own small stack instead, with the
     border marking where one link ends and the next begins. */
  .link-row {
    flex-direction: column;
    align-items: stretch;
    gap: 6px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border);
  }
  .link-label {
    flex: none;
  }
  .link-row .btn {
    align-self: flex-start;
  }
  .link-label,
  .link-href {
    font-size: 16px;
  }
}
</style>
