<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';

/**
 * WYSIWYG content editor for CMS pages/posts. Emits sanitized-on-save HTML — the browser-side
 * output here is never trusted as-is, server/utils/cms.ts's sanitizeContent() runs again on
 * every save, since this component only guards the admin's own session, not the public page
 * the HTML ends up rendered on.
 */
const props = defineProps<{ modelValue: string }>();
const emit = defineEmits<{ 'update:modelValue': [string] }>();

const uploading = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

const editor = useEditor({
  content: props.modelValue,
  extensions: [
    StarterKit,
    Link.configure({ openOnClick: false, autolink: true }),
    Image,
  ],
  onUpdate: ({ editor: e }) => emit('update:modelValue', e.getHTML()),
});

watch(() => props.modelValue, (value) => {
  if (editor.value && value !== editor.value.getHTML()) {
    editor.value.commands.setContent(value, { emitUpdate: false });
  }
});

onBeforeUnmount(() => editor.value?.destroy());

function setLink() {
  const url = window.prompt('Link URL');
  if (url === null) return;
  if (url === '') {
    editor.value?.chain().focus().unsetLink().run();
    return;
  }
  editor.value?.chain().focus().setLink({ href: url }).run();
}

function pickImage() {
  fileInput.value?.click();
}

async function onImageSelected(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  uploading.value = true;
  try {
    const form = new FormData();
    form.append('file', file);
    const { url } = await $fetch<{ url: string }>('/api/v1/pages/upload', { method: 'POST', body: form });
    editor.value?.chain().focus().setImage({ src: url }).run();
  } catch (err) {
    window.alert((err as { data?: { statusMessage?: string } })?.data?.statusMessage ?? 'Upload failed.');
  } finally {
    uploading.value = false;
    if (fileInput.value) fileInput.value.value = '';
  }
}
</script>

<template>
  <div class="editor-shell">
    <div v-if="editor" class="editor-toolbar">
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('bold') }" @click="editor.chain().focus().toggleBold().run()">B</button>
      <button type="button" class="tb-btn italic" :class="{ active: editor.isActive('italic') }" @click="editor.chain().focus().toggleItalic().run()">I</button>
      <button type="button" class="tb-btn strike" :class="{ active: editor.isActive('strike') }" @click="editor.chain().focus().toggleStrike().run()">S</button>
      <span class="tb-sep" />
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('heading', { level: 2 }) }" @click="editor.chain().focus().toggleHeading({ level: 2 }).run()">H2</button>
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('heading', { level: 3 }) }" @click="editor.chain().focus().toggleHeading({ level: 3 }).run()">H3</button>
      <span class="tb-sep" />
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('bulletList') }" @click="editor.chain().focus().toggleBulletList().run()">• List</button>
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('orderedList') }" @click="editor.chain().focus().toggleOrderedList().run()">1. List</button>
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('blockquote') }" @click="editor.chain().focus().toggleBlockquote().run()">Quote</button>
      <span class="tb-sep" />
      <button type="button" class="tb-btn" :class="{ active: editor.isActive('link') }" @click="setLink">Link</button>
      <button type="button" class="tb-btn" :disabled="uploading" @click="pickImage">{{ uploading ? 'Uploading…' : 'Image' }}</button>
      <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="hidden-input" @change="onImageSelected">
    </div>
    <EditorContent :editor="editor" class="editor-body" />
  </div>
</template>

<style scoped>
.editor-shell {
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
}

.editor-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 8px;
  border-bottom: 1px solid var(--border);
}

.tb-btn {
  padding: 5px 9px;
  border-radius: 5px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-muted);
  border: 1px solid transparent;
}

.tb-btn.italic { font-style: italic; }
.tb-btn.strike { text-decoration: line-through; }

.tb-btn:hover {
  background: var(--surface-muted);
}

.tb-btn.active {
  background: var(--surface-muted);
  border-color: var(--border);
  color: var(--text);
}

.tb-sep {
  width: 1px;
  height: 18px;
  background: var(--border);
  margin: 0 4px;
}

.hidden-input {
  display: none;
}

.editor-body {
  padding: 14px 16px;
  min-height: 260px;
}

.editor-body :deep(.ProseMirror) {
  outline: none;
  min-height: 240px;
  font-size: 14px;
  line-height: 1.6;
}

.editor-body :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}

.editor-body :deep(blockquote) {
  border-left: 3px solid var(--border);
  padding-left: 12px;
  color: var(--text-muted);
}

@media (max-width: 640px) {
  /* The toolbar already wraps; what it needs on a phone is taps that land — 5px of vertical
     padding on a wrapped row of buttons puts adjacent controls inside one fingertip. */
  .editor-toolbar {
    gap: 2px;
    padding: 6px;
  }
  .tb-btn {
    padding: 8px 10px;
  }
  .tb-sep {
    margin: 0 2px;
  }
  .editor-body {
    padding: 12px;
  }
  /* Below 16px iOS zooms in on focus; the editor is a contenteditable, so the size has to go on
     the ProseMirror node itself rather than an input rule. */
  .editor-body :deep(.ProseMirror) {
    font-size: 16px;
  }
}
</style>
