<script setup lang="ts">
import { ref, watchEffect } from 'vue';

interface BoardRow { tag: 'offering' | 'seeking'; niche: string; metric: string; type: string; domainSuffix: string }
interface TrustItem { icon: string; text: string }
interface Step { title: string; body: string }
interface Lane { side: 'starboard' | 'port'; tag: string; title: string; bullets: string[]; ctaLabel: string; ctaHref: string }
interface SecurityBullet { icon: string; title: string; body: string }

interface HomeContent {
  hero: {
    eyebrow: string; headlinePrefix: string; headlineEm: string; headlineSuffix: string; lede: string;
    primaryCtaLabel: string; primaryCtaHref: string; secondaryCtaLabel: string; secondaryCtaHref: string; note: string;
  };
  board: { title: string; subtitle: string; rows: BoardRow[]; footNote: string; footCount: string };
  trust: TrustItem[];
  how: { eyebrow: string; heading: string; sub: string; steps: Step[] };
  lanes: { eyebrow: string; heading: string; items: Lane[] };
  security: { eyebrow: string; heading: string; bullets: SecurityBullet[]; gateLabel: string };
  finalCta: { heading: string; sub: string; buttonLabel: string; note: string };
}

const ICONS = ['shield', 'eye-off', 'mail', 'lock', 'anchor', 'check'];

function emptyHome(): HomeContent {
  return {
    hero: { eyebrow: '', headlinePrefix: '', headlineEm: '', headlineSuffix: '', lede: '', primaryCtaLabel: '', primaryCtaHref: '', secondaryCtaLabel: '', secondaryCtaHref: '', note: '' },
    board: { title: '', subtitle: '', rows: [], footNote: '', footCount: '' },
    trust: [],
    how: { eyebrow: '', heading: '', sub: '', steps: [] },
    lanes: { eyebrow: '', heading: '', items: [] },
    security: { eyebrow: '', heading: '', bullets: [], gateLabel: '' },
    finalCta: { heading: '', sub: '', buttonLabel: '', note: '' },
  };
}

const { data } = await useFetch<{ key: string; value: HomeContent | null }>('/api/v1/settings/home');

const home = ref<HomeContent>(emptyHome());
const saving = ref(false);
const saved = ref(false);

watchEffect(() => {
  if (data.value?.value) home.value = data.value.value;
});

function addBoardRow() {
  home.value.board.rows.push({ tag: 'offering', niche: '', metric: '', type: '', domainSuffix: '' });
}
function removeBoardRow(i: number) {
  home.value.board.rows.splice(i, 1);
}
function addTrust() {
  home.value.trust.push({ icon: 'shield', text: '' });
}
function removeTrust(i: number) {
  home.value.trust.splice(i, 1);
}
function addStep() {
  home.value.how.steps.push({ title: '', body: '' });
}
function removeStep(i: number) {
  home.value.how.steps.splice(i, 1);
}
function addLane() {
  home.value.lanes.items.push({ side: 'starboard', tag: '', title: '', bullets: [], ctaLabel: '', ctaHref: '' });
}
function removeLane(i: number) {
  home.value.lanes.items.splice(i, 1);
}
function addSecurityBullet() {
  home.value.security.bullets.push({ icon: 'shield', title: '', body: '' });
}
function removeSecurityBullet(i: number) {
  home.value.security.bullets.splice(i, 1);
}

async function save() {
  saving.value = true;
  saved.value = false;
  try {
    await $fetch('/api/v1/settings/home', { method: 'PUT', body: home.value });
    saved.value = true;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="page">
    <ContentTabs active="home" />
    <div class="page-header">
      <div>
        <h1>Home page</h1>
        <!-- ?preview keeps auth.global.ts from forwarding a signed-in admin into the app, which
             is what "/" does for everyone else once they have a session. -->
        <p class="text-muted">Every section of the public home page ("/"). <NuxtLink to="/?preview=1" target="_blank">Preview it live →</NuxtLink></p>
      </div>
    </div>

    <!-- Hero -->
    <div class="card card-pad form-section">
      <h2>Hero</h2>
      <div class="field"><label>Eyebrow</label><input v-model="home.hero.eyebrow" type="text"></div>
      <div class="field-row">
        <div class="field"><label>Headline (before emphasis)</label><input v-model="home.hero.headlinePrefix" type="text"></div>
        <div class="field"><label>Headline (emphasized word)</label><input v-model="home.hero.headlineEm" type="text"></div>
      </div>
      <div class="field"><label>Headline (after emphasis)</label><textarea v-model="home.hero.headlineSuffix" rows="2" /></div>
      <div class="field"><label>Lede</label><textarea v-model="home.hero.lede" rows="3" /></div>
      <div class="field-row">
        <div class="field"><label>Primary CTA label</label><input v-model="home.hero.primaryCtaLabel" type="text"></div>
        <div class="field"><label>Primary CTA link</label><input v-model="home.hero.primaryCtaHref" type="text"></div>
      </div>
      <div class="field-row">
        <div class="field"><label>Secondary CTA label</label><input v-model="home.hero.secondaryCtaLabel" type="text"></div>
        <div class="field"><label>Secondary CTA link</label><input v-model="home.hero.secondaryCtaHref" type="text"></div>
      </div>
      <div class="field"><label>Note</label><input v-model="home.hero.note" type="text"></div>
    </div>

    <!-- Harbor board preview -->
    <div class="card card-pad form-section">
      <h2>Harbor board preview</h2>
      <div class="field-row">
        <div class="field"><label>Title</label><input v-model="home.board.title" type="text"></div>
        <div class="field"><label>Subtitle</label><input v-model="home.board.subtitle" type="text"></div>
      </div>
      <div v-for="(row, i) in home.board.rows" :key="i" class="repeat-row board-row">
        <select v-model="row.tag"><option value="offering">Offering</option><option value="seeking">Seeking</option></select>
        <input v-model="row.niche" type="text" placeholder="Niche">
        <input v-model="row.metric" type="text" placeholder="Metric (e.g. DR 38–52)">
        <input v-model="row.type" type="text" placeholder="Link type">
        <input v-model="row.domainSuffix" type="text" placeholder=".com">
        <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeBoardRow(i)">Remove</button>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" @click="addBoardRow">Add row</button>
      <div class="field-row">
        <div class="field"><label>Foot note</label><input v-model="home.board.footNote" type="text"></div>
        <div class="field"><label>Foot count</label><input v-model="home.board.footCount" type="text"></div>
      </div>
    </div>

    <!-- Trust strip -->
    <div class="card card-pad form-section">
      <h2>Trust strip</h2>
      <div v-for="(item, i) in home.trust" :key="i" class="repeat-row trust-row">
        <select v-model="item.icon"><option v-for="ic in ICONS" :key="ic" :value="ic">{{ ic }}</option></select>
        <input v-model="item.text" type="text" placeholder="Text">
        <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeTrust(i)">Remove</button>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" @click="addTrust">Add item</button>
    </div>

    <!-- How it works -->
    <div class="card card-pad form-section">
      <h2>How it works</h2>
      <div class="field-row">
        <div class="field"><label>Eyebrow</label><input v-model="home.how.eyebrow" type="text"></div>
        <div class="field"><label>Heading</label><input v-model="home.how.heading" type="text"></div>
      </div>
      <div class="field"><label>Subheading</label><input v-model="home.how.sub" type="text"></div>
      <div v-for="(step, i) in home.how.steps" :key="i" class="repeat-block">
        <div class="repeat-block-head">
          <strong>Step {{ i + 1 }}</strong>
          <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeStep(i)">Remove</button>
        </div>
        <input v-model="step.title" type="text" placeholder="Title">
        <textarea v-model="step.body" rows="2" placeholder="Body" />
      </div>
      <button type="button" class="btn btn-secondary btn-sm" @click="addStep">Add step</button>
    </div>

    <!-- Lanes -->
    <div class="card card-pad form-section">
      <h2>Lanes (publishers / link builders)</h2>
      <div class="field-row">
        <div class="field"><label>Eyebrow</label><input v-model="home.lanes.eyebrow" type="text"></div>
        <div class="field"><label>Heading</label><input v-model="home.lanes.heading" type="text"></div>
      </div>
      <div v-for="(lane, i) in home.lanes.items" :key="i" class="repeat-block">
        <div class="repeat-block-head">
          <strong>Lane {{ i + 1 }}</strong>
          <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeLane(i)">Remove</button>
        </div>
        <div class="field-row">
          <div class="field"><label>Side</label><select v-model="lane.side"><option value="starboard">Starboard</option><option value="port">Port</option></select></div>
          <div class="field"><label>Tag label</label><input v-model="lane.tag" type="text"></div>
        </div>
        <div class="field"><label>Title</label><input v-model="lane.title" type="text"></div>
        <div class="field">
          <label>Bullets</label>
          <StringListEditor v-model="lane.bullets" />
        </div>
        <div class="field-row">
          <div class="field"><label>CTA label</label><input v-model="lane.ctaLabel" type="text"></div>
          <div class="field"><label>CTA link</label><input v-model="lane.ctaHref" type="text"></div>
        </div>
      </div>
      <button type="button" class="btn btn-secondary btn-sm" @click="addLane">Add lane</button>
    </div>

    <!-- Security -->
    <div class="card card-pad form-section">
      <h2>Security & privacy</h2>
      <div class="field-row">
        <div class="field"><label>Eyebrow</label><input v-model="home.security.eyebrow" type="text"></div>
        <div class="field"><label>Heading</label><input v-model="home.security.heading" type="text"></div>
      </div>
      <div v-for="(bullet, i) in home.security.bullets" :key="i" class="repeat-block">
        <div class="repeat-block-head">
          <strong>Bullet {{ i + 1 }}</strong>
          <button type="button" class="btn btn-ghost btn-sm btn-danger" @click="removeSecurityBullet(i)">Remove</button>
        </div>
        <div class="field-row">
          <div class="field"><label>Icon</label><select v-model="bullet.icon"><option v-for="ic in ICONS" :key="ic" :value="ic">{{ ic }}</option></select></div>
          <div class="field"><label>Title</label><input v-model="bullet.title" type="text"></div>
        </div>
        <textarea v-model="bullet.body" rows="2" placeholder="Body" />
      </div>
      <button type="button" class="btn btn-secondary btn-sm" @click="addSecurityBullet">Add bullet</button>
      <div class="field"><label>"What a crawler sees" panel label</label><input v-model="home.security.gateLabel" type="text"></div>
    </div>

    <!-- Final CTA -->
    <div class="card card-pad form-section">
      <h2>Final CTA</h2>
      <div class="field"><label>Heading</label><input v-model="home.finalCta.heading" type="text"></div>
      <div class="field"><label>Subheading</label><textarea v-model="home.finalCta.sub" rows="2" /></div>
      <div class="field"><label>Button label</label><input v-model="home.finalCta.buttonLabel" type="text"></div>
      <div class="field"><label>Note</label><input v-model="home.finalCta.note" type="text"></div>
    </div>

    <div class="form-actions">
      <button type="button" class="btn btn-primary" :disabled="saving" @click="save">{{ saving ? 'Saving…' : 'Save' }}</button>
      <span v-if="saved" class="text-muted">Saved.</span>
    </div>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  max-width: 820px;
}
.form-section {
  display: flex;
  flex-direction: column;
  gap: 14px;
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
.repeat-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.board-row select,
.board-row input {
  flex: 1;
  min-width: 0;
}
.trust-row select {
  flex: 0 0 120px;
}
.trust-row input {
  flex: 1;
}
.repeat-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}
.repeat-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}
.btn-danger {
  color: var(--toxic);
}
.form-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}

@media (max-width: 720px) {
  .field-row {
    flex-direction: column;
    gap: 14px;
  }
  /* A board row is five inputs plus a Remove button on one line — nowhere near a phone width, so
     each row becomes a small stack with a rule under it marking where the next row starts. */
  .repeat-row {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border);
  }
  .repeat-row .btn {
    align-self: flex-start;
  }
  .trust-row select {
    flex: none;
  }
  .repeat-block-head {
    flex-wrap: wrap;
    gap: 8px;
  }
}

@media (max-width: 560px) {
  /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
  .repeat-row input,
  .repeat-row select {
    font-size: 16px;
  }
}
</style>
