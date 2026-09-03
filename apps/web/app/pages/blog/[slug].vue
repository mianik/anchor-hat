<script setup lang="ts">
/**
 * Public blog post. Fetches through /api/v1/content/posts/:slug, which only returns rows that
 * are status='published' AND is_public — anything else is a real 404, not a login redirect
 * (auth.global.ts lets /blog/* through unconditionally; this fetch is what actually enforces
 * "is this post real"). Indexability is per-post (server/utils/cms.ts), unlike the index above.
 */
definePageMeta({ layout: 'public' });

interface Post {
  title: string;
  content: string;
  excerpt: string | null;
  metaDescription: string | null;
  featuredImageUrl: string | null;
  isIndexable: boolean;
  publishedAt: string | null;
}

const route = useRoute();
const { data: post } = await useFetch<Post>(`/api/v1/content/posts/${route.params.slug}`);

if (!post.value) {
  throw createError({ statusCode: 404, statusMessage: 'Post not found.', fatal: true });
}

useHead({
  title: `${post.value.title} — Anchor Hat blog`,
  meta: [
    { name: 'robots', content: post.value.isIndexable ? 'index, follow' : 'noindex, nofollow' },
    { name: 'description', content: post.value.metaDescription || post.value.excerpt || '' },
  ],
});

function formatDate(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
</script>

<template>
  <article v-if="post" class="post">
    <header class="post-header">
      <h1>{{ post.title }}</h1>
      <span class="text-faint">{{ formatDate(post.publishedAt) }}</span>
    </header>
    <img v-if="post.featuredImageUrl" :src="post.featuredImageUrl" alt="" class="post-hero">
    <!-- eslint-disable-next-line vue/no-v-html -- sanitized server-side on save, see server/utils/cms.ts -->
    <div class="prose" v-html="post.content" />
  </article>
</template>

<style scoped>
.post {
  display: flex;
  flex-direction: column;
  gap: 20px;
  max-width: 760px;
  margin: 0 auto;
}
.post-header h1 {
  font-size: 28px;
  font-weight: 800;
  margin-bottom: 6px;
}
.post-hero {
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
  .post-header h1 {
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
