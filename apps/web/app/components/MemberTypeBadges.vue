<script setup lang="ts">
/**
 * "Website owner" / "Link buyer" — what a member says they are, shown wherever they're
 * credited (board cards, their profile). Both flags are independent: an agency that sells
 * placements on its own sites and buys links for clients is legitimately both, so this renders
 * one, both, or — when they haven't said — nothing at all rather than guessing a default.
 */
defineProps<{
  isSiteOwner?: boolean;
  isLinkBuyer?: boolean;
  /** `sm` for the dense board cards, default for the profile header. */
  size?: 'sm' | 'md';
}>();
</script>

<template>
  <span v-if="isSiteOwner || isLinkBuyer" class="member-types" :class="size === 'sm' ? 'is-sm' : ''">
    <span v-if="isSiteOwner" class="badge badge-good">Website owner</span>
    <span v-if="isLinkBuyer" class="badge badge-neutral">Link buyer</span>
  </span>
</template>

<style scoped>
.member-types {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 5px;
}

.is-sm .badge {
  font-size: 10.5px;
  padding: 1px 7px;
}
</style>
