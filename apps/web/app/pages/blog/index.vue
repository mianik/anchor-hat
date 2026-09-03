<script setup lang="ts">
/**
 * The blog index is always crawlable, like /marketplace — it's generated infrastructure, not
 * admin-authored content, so per-post indexability (server/utils/cms.ts) governs the posts
 * themselves, not this listing. See server/middleware/robots-tag.ts.
 */
definePageMeta({ layout: 'public' });

useHead({
  title: 'Blog — Anchor Hat',
  meta: [{ name: 'robots', content: 'index, follow' }],
});

interface Post {
  slug: string;
  title: string;
  excerpt: string | null;
  metaDescription: string | null;
  featuredImageUrl: string | null;
  publishedAt: string | null;
  url: string;
}

const { data: posts } = await useFetch<Post[]>('/api/v1/content/posts', { default: () => [] });

function formatDate(iso: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}
</script>

<template>
  <div class="blog-index">
    <header class="blog-header">
      <h1>Blog</h1>
    </header>

    <div v-if="!posts.length" class="empty text-muted">Nothing published yet — check back soon.</div>

    <div v-else class="post-grid">
      <NuxtLink v-for="post in posts" :key="post.slug" :to="post.url" class="post-card">
        <img v-if="post.featuredImageUrl" :src="post.featuredImageUrl" alt="" class="post-image">
        <div class="post-body">
          <h2>{{ post.title }}</h2>
          <p class="text-muted">{{ post.excerpt || post.metaDescription }}</p>
          <span class="post-date text-faint">{{ formatDate(post.publishedAt) }}</span>
        </div>
      </NuxtLink>
    </div>
  </div>
</template>

<style scoped>
.blog-index {
  display: flex;
  flex-direction: column;
  gap: 28px;
}
.blog-header h1 {
  font-size: 30px;
  font-weight: 800;
}
.post-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 20px;
}
.post-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--surface);
}
.post-image {
  width: 100%;
  aspect-ratio: 16 / 9;
  object-fit: cover;
}
.post-body {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.post-body h2 {
  font-size: 16px;
  font-weight: 700;
}
.post-body p {
  font-size: 13.5px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.post-date {
  font-size: 12px;
  margin-top: 4px;
}
.empty {
  padding: 40px 0;
}

@media (max-width: 560px) {
  .blog-index {
    gap: 22px;
  }
  .blog-header h1 {
    font-size: 25px;
  }
  /* minmax(280px, …) can't shrink below its floor, so a 320px viewport minus the layout gutter
     overflows sideways. */
  .post-grid {
    grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
    gap: 16px;
  }
}
</style>
