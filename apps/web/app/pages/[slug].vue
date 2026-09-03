<script setup lang="ts">
/**
 * Catch-all for CMS static pages (/about, /contact, ...). This only matches a path once every
 * real app route has failed to (Nuxt/vue-router always prefer a static route file over a
 * dynamic one), so it can't shadow /login, /settings, etc. — server/utils/cms.ts's
 * RESERVED_SLUGS additionally blocks an admin from creating a page that collides with one.
 *
 * Fetches through /api/v1/content/pages/:slug, which only returns status='published' AND
 * is_public rows — anything else 404s here rather than in auth.global.ts (which lets any
 * single-segment path through unconditionally; this fetch is the real gate).
 */
definePageMeta({ layout: 'public' });

interface Page {
  title: string;
  content: string;
  excerpt: string | null;
  metaDescription: string | null;
  featuredImageUrl: string | null;
  isIndexable: boolean;
}

const route = useRoute();
const { data: page } = await useFetch<Page>(`/api/v1/content/pages/${route.params.slug}`);

if (!page.value) {
  throw createError({ statusCode: 404, statusMessage: 'Page not found.', fatal: true });
}

useHead({
  title: `${page.value.title} — Anchor Hat`,
  meta: [
    { name: 'robots', content: page.value.isIndexable ? 'index, follow' : 'noindex, nofollow' },
    { name: 'description', content: page.value.metaDescription || page.value.excerpt || '' },
  ],
});
</script>

<template>
  <article v-if="page" class="cms-page">
    <h1>{{ page.title }}</h1>
    <img v-if="page.featuredImageUrl" :src="page.featuredImageUrl" alt="" class="page-hero">
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized server-side on save, see server/utils/cms.ts -->
    <div class="prose" v-html="page.content" />
  </article>
</template>

<style scoped>
.cms-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 760px;
  margin: 0 auto;
}
.cms-page h1 {
  font-size: 28px;
  font-weight: 800;
}
.page-hero {
  width: 100%;
  border-radius: var(--radius-sm);
}
.prose {
  font-size: 15.5px;
  line-height: 1.7;
}
.prose :deep(h2) {
  font-size: 21px;
  font-weight: 700;
  margin-top: 28px;
}
.prose :deep(h3) {
  font-size: 17px;
  font-weight: 700;
  margin-top: 22px;
}
.prose :deep(p) {
  margin-top: 12px;
}
.prose :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
.prose :deep(blockquote) {
  border-left: 3px solid var(--border);
  padding-left: 14px;
  color: var(--text-muted);
}
.prose :deep(a) {
  color: var(--brand);
}

@media (max-width: 560px) {
  .cms-page h1 {
    font-size: 24px;
  }
  .prose {
    font-size: 15px;
  }
  .prose :deep(h2) {
    font-size: 19px;
  }
  .prose :deep(h3) {
    font-size: 16.5px;
  }
  /* Pasted code blocks and tables are the one thing in editor output with no width limit of
     their own — without this they set the article's minimum width. */
  .prose :deep(pre),
  .prose :deep(table) {
    display: block;
    max-width: 100%;
    overflow-x: auto;
  }
}
</style>
