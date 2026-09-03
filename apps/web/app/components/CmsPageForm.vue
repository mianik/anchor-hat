<script setup lang="ts">
import { computed, ref, watch } from 'vue';

interface CmsPage {
  id: number;
  type: 'page' | 'post';
  slug: string;
  title: string;
  content: string;
  excerpt: string | null;
  metaDescription: string | null;
  featuredImageUrl: string | null;
  status: 'draft' | 'published';
  isPublic: boolean;
  isIndexable: boolean;
  url: string;
}

const props = defineProps<{
  page?: CmsPage | null;
  /** Only used for a new, unsaved page — locked once a row exists. */
  initialType?: 'page' | 'post';
  /**
   * Plain event emits can't be awaited, and this form needs to know whether the parent's
   * $fetch call succeeded before it clears `saving` / shows an error — so submission is a
   * prop function, not an emit, the same way v-model-with-validation forms often need to be.
   */
  submitFn: (payload: Record<string, unknown>) => Promise<void>;
  deleteFn?: () => Promise<void>;
}>();

const isEdit = computed(() => Boolean(props.page));
const type = ref<'page' | 'post'>(props.page?.type ?? props.initialType ?? 'page');
const title = ref(props.page?.title ?? '');
const slug = ref(props.page?.slug ?? '');
const slugTouched = ref(isEdit.value);
const content = ref(props.page?.content ?? '');
const excerpt = ref(props.page?.excerpt ?? '');
const metaDescription = ref(props.page?.metaDescription ?? '');
const featuredImageUrl = ref(props.page?.featuredImageUrl ?? '');
const status = ref(props.page?.status ?? 'draft');
const isPublic = ref(props.page?.isPublic ?? false);
const isIndexable = ref(props.page?.isIndexable ?? false);
const uploadingFeatured = ref(false);
const saving = ref(false);
const error = ref('');

watch(title, (value) => {
  if (slugTouched.value) return;
  slug.value = value.trim().toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
});

watch(isPublic, (value) => {
  if (!value) isIndexable.value = false;
});

async function onFeaturedImageSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  uploadingFeatured.value = true;
  try {
    const form = new FormData();
    form.append('file', file);
    const { url } = await $fetch<{ url: string }>('/api/v1/pages/upload', { method: 'POST', body: form });
    featuredImageUrl.value = url;
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Upload failed.';
  } finally {
    uploadingFeatured.value = false;
  }
}

async function handleSubmit() {
  error.value = '';
  saving.value = true;
  try {
    await props.submitFn({
      type: type.value,
      slug: slug.value,
      title: title.value,
      content: content.value,
      excerpt: excerpt.value || null,
      metaDescription: metaDescription.value || null,
      featuredImageUrl: featuredImageUrl.value || null,
      status: status.value,
      isPublic: isPublic.value,
      isIndexable: isIndexable.value,
    });
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Save failed.';
  } finally {
    saving.value = false;
  }
}

async function handleDelete() {
  if (!props.deleteFn) return;
  if (!window.confirm('Delete this permanently? This cannot be undone.')) return;
  error.value = '';
  try {
    await props.deleteFn();
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Delete failed.';
  }
}
</script>

<template>
  <form class="cms-form" @submit.prevent="handleSubmit">
    <div class="card card-pad form-section">
      <div class="field-row">
        <div class="field">
          <label for="cms-type">Type</label>
          <select id="cms-type" v-model="type" :disabled="isEdit">
            <option value="page">Static page (e.g. About, Contact)</option>
            <option value="post">Blog post</option>
          </select>
        </div>
        <div class="field">
          <label for="cms-status">Status</label>
          <select id="cms-status" v-model="status">
            <option value="draft">Draft</option>
            <option value="published">Published</option>
          </select>
        </div>
      </div>

      <div class="field">
        <label for="cms-title">Title</label>
        <input id="cms-title" v-model="title" type="text" required maxlength="200">
      </div>

      <div class="field">
        <label for="cms-slug">URL slug</label>
        <div class="slug-row">
          <span class="slug-prefix">{{ type === 'post' ? '/blog/' : '/' }}</span>
          <input
            id="cms-slug" v-model="slug" type="text" required maxlength="160"
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            @input="slugTouched = true"
          >
        </div>
        <p class="field-hint text-faint">Lowercase letters, numbers and hyphens only.</p>
      </div>

      <div class="field">
        <label>Content</label>
        <RichTextEditor v-model="content" />
      </div>

      <div class="field">
        <label for="cms-excerpt">Excerpt</label>
        <textarea id="cms-excerpt" v-model="excerpt" rows="2" maxlength="500" placeholder="Short teaser shown on the blog index and as a fallback meta description." />
      </div>

      <div class="field">
        <label for="cms-meta">Meta description</label>
        <textarea id="cms-meta" v-model="metaDescription" rows="2" maxlength="300" placeholder="Overrides the excerpt for search engines, if set." />
      </div>

      <div class="field">
        <label>Featured image</label>
        <div class="featured-image">
          <img v-if="featuredImageUrl" :src="featuredImageUrl" alt="" class="featured-preview">
          <label class="btn btn-secondary btn-sm upload-btn">
            {{ uploadingFeatured ? 'Uploading…' : (featuredImageUrl ? 'Replace image' : 'Upload image') }}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden-input" :disabled="uploadingFeatured" @change="onFeaturedImageSelected">
          </label>
          <button v-if="featuredImageUrl" type="button" class="btn btn-ghost btn-sm" @click="featuredImageUrl = ''">Remove</button>
        </div>
      </div>
    </div>

    <div class="card card-pad form-section">
      <h2>Visibility</h2>
      <label class="checkbox-row">
        <input v-model="isPublic" type="checkbox">
        <span>
          <strong>Public</strong> — reachable by signed-out visitors at
          <code>{{ type === 'post' ? `/blog/${slug || '…'}` : `/${slug || '…'}` }}</code>.
          Still requires status "Published" above.
        </span>
      </label>
      <label class="checkbox-row">
        <input v-model="isIndexable" type="checkbox" :disabled="!isPublic">
        <span>
          <strong>Allow search engines to index this page</strong> — sets
          <code>X-Robots-Tag: index, follow</code> and lists it in <code>/robots.txt</code>.
          Requires "Public" above.
        </span>
      </label>
    </div>

    <p v-if="error" class="form-error">{{ error }}</p>

    <div class="form-actions">
      <button type="submit" class="btn btn-primary" :disabled="saving">{{ saving ? 'Saving…' : 'Save' }}</button>
      <button v-if="isEdit && deleteFn" type="button" class="btn btn-ghost btn-danger" @click="handleDelete">Delete</button>
    </div>
  </form>
</template>

<style scoped>
.cms-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-width: 760px;
}
.form-section {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.form-section h2 {
  font-size: 14.5px;
  font-weight: 700;
}
.field-row {
  display: flex;
  gap: 16px;
}
.field-row .field {
  flex: 1;
}
.slug-row {
  display: flex;
  align-items: center;
  gap: 2px;
}
.slug-prefix {
  font-size: 13.5px;
  color: var(--text-faint);
  padding: 0 4px;
}
.slug-row input {
  flex: 1;
}
.field-hint {
  margin-top: 6px;
  font-size: 12px;
}
.featured-image {
  display: flex;
  align-items: center;
  gap: 12px;
}
.featured-preview {
  width: 96px;
  height: 64px;
  object-fit: cover;
  border-radius: 6px;
  border: 1px solid var(--border);
}
.upload-btn {
  cursor: pointer;
}
.hidden-input {
  display: none;
}
.checkbox-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13.5px;
  line-height: 1.5;
}
.checkbox-row input {
  margin-top: 3px;
}
.checkbox-row code {
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12px;
}
.form-error {
  color: var(--toxic);
  font-size: 13px;
}
.form-actions {
  display: flex;
  gap: 10px;
}
.btn-danger {
  color: var(--toxic);
}

@media (max-width: 640px) {
  .field-row {
    flex-direction: column;
    gap: 16px;
  }
  /* "/blog/" + the slug field + nothing else fits; the prefix wraps above the input instead of
     eating half of it. */
  .slug-row {
    flex-wrap: wrap;
  }
  .slug-row input {
    flex-basis: 100%;
  }
  .featured-image {
    flex-wrap: wrap;
  }
  .form-actions {
    flex-wrap: wrap;
  }
}
</style>
