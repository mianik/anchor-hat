<script setup lang="ts">
/**
 * The Anchor Hat wordmark. One component for all four shells (public, marketplace, admin
 * sidebar, auth) so the asset path and the alt text exist in one place.
 *
 * Two files, both transparent PNGs cut from the same master:
 *   - `anchorhat-logo-light.png` — ink lifted to `--text` (#edeae0), the yellow dot untouched.
 *     This is the default because every shell renders in the harbor theme (dark ground).
 *   - `anchorhat-logo.png` — the original near-black ink, for a light ground (print, email,
 *     an og:image on white). Nothing in the app uses it today; it exists so nobody re-derives
 *     it from the JPEG the next time a light surface shows up.
 *
 * Size by `height` only — the intrinsic `width`/`height` attributes hand the browser the
 * aspect ratio up front so the header doesn't reflow when the image lands.
 */
withDefaults(defineProps<{ height?: number; variant?: 'light' | 'ink' }>(), {
  height: 26,
  variant: 'light',
});
</script>

<template>
  <img
    class="brand-logo"
    :src="variant === 'ink' ? '/brand/anchorhat-logo.png' : '/brand/anchorhat-logo-light.png'"
    :style="{ height: `${height}px` }"
    width="1428"
    height="318"
    alt="Anchor Hat"
    decoding="async"
  >
</template>

<style scoped>
.brand-logo {
  display: block;
  width: auto;
  max-width: 100%;
}
</style>
