<script setup lang="ts">
/**
 * Moderation queue — the gate between "someone submitted this" and "everyone can see it".
 *
 * Platform-admin only. The server enforces that (requirePlatformAdmin); this page just avoids
 * rendering a wall of 403s for anyone else, and the sidebar link is hidden for non-moderators.
 */
import { computed, reactive, ref } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

const auth = useAuthStore();
const allowed = computed(() => auth.isSuperAdmin);

const { data, refresh } = await useFetch('/api/v1/marketplace/moderation', {
  immediate: allowed.value,
  default: () => ({ listings: [] as ModListing[], requests: [] as ModRequest[] }),
});

interface ModListing {
  id: number; domain: string; siteUrl: string; title: string; description: string | null;
  categories: string[]; priceUsd: number | null; accepts: string; acceptsOther: string | null;
  linkType: string;
  domainRating: number | null; monthlyTraffic: number | null; sampleUrl: string | null;
  guidelines: string | null; sellerName: string | null; status: string; reviewNote: string | null;
  createdAt: string; reviewMessageCount: number; lastAuthorReplyAt: string | null;
}
interface ModRequest {
  id: number; title: string; description: string | null; targetDomain: string | null;
  categories: string[]; anchorExamples: string[]; linkType: string; quantity: number | null;
  budgetMinUsd: number | null; budgetMaxUsd: number | null; buyerName: string | null;
  status: string; reviewNote: string | null; createdAt: string;
  reviewMessageCount: number; lastAuthorReplyAt: string | null;
}

/** Same wording the board uses — a moderator should read the listing as a member will see it. */
const ACCEPTS_LABEL: Record<string, string> = {
  guest_post: 'Guest posts',
  link_insert: 'Link inserts',
  both: 'Guest posts & inserts',
};

/** 'other' is the seller's own wording — a moderator needs to read what they actually claimed. */
function acceptsLabel(l: ModListing): string {
  if (l.accepts === 'other') return l.acceptsOther || 'Other arrangement';
  return ACCEPTS_LABEL[l.accepts] ?? l.accepts;
}

const notes = reactive<Record<string, string>>({});
const busy = ref('');
const error = ref('');

type Verdict = 'approve' | 'request_changes' | 'reject';

/** Which row's review conversation is expanded. */
const openConvo = ref<string | null>(null);
function toggleConvo(key: string) {
  openConvo.value = openConvo.value === key ? null : key;
}

async function decide(type: 'listing' | 'request', id: number, action: Verdict) {
  const key = `${type}-${id}`;
  busy.value = key;
  error.value = '';
  try {
    await $fetch('/api/v1/marketplace/moderation', {
      method: 'POST',
      body: { type, id, action, note: notes[key] ?? '' },
    });
    notes[key] = '';
    await refresh();
  } catch (err) {
    error.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || 'Could not record that decision.';
  } finally {
    busy.value = '';
  }
}

const pendingListings = computed(() => data.value.listings.filter((l) => l.status === 'pending'));
const pendingRequests = computed(() => data.value.requests.filter((r) => r.status === 'pending'));
/** Open cases: the moderator asked for something and is waiting on the author. */
const awaitingAuthor = computed(() => [
  ...data.value.listings.filter((l) => l.status === 'changes_requested')
    .map((l) => ({ kind: 'listing' as const, id: l.id, label: `${l.domain} — ${l.title}`, note: l.reviewNote, replied: l.lastAuthorReplyAt })),
  ...data.value.requests.filter((r) => r.status === 'changes_requested')
    .map((r) => ({ kind: 'request' as const, id: r.id, label: r.title, note: r.reviewNote, replied: r.lastAuthorReplyAt })),
]);

const rejected = computed(() => [
  ...data.value.listings.filter((l) => l.status === 'rejected').map((l) => ({ kind: 'listing' as const, id: l.id, label: `${l.domain} — ${l.title}`, note: l.reviewNote })),
  ...data.value.requests.filter((r) => r.status === 'rejected').map((r) => ({ kind: 'request' as const, id: r.id, label: r.title, note: r.reviewNote })),
]);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Marketplace moderation</h1>
        <p class="text-muted">
          Nothing here is on the board yet. Approving publishes it to every signed-in member;
          rejecting sends the author your reason so they can fix it and resubmit.
        </p>
      </div>
    </div>

    <p v-if="!allowed" class="card card-pad empty text-faint">
      You don't have moderator access.
    </p>

    <template v-else>
      <p v-if="error" class="auth-error">{{ error }}</p>

      <section class="block">
        <h2>Sites awaiting review <span class="text-faint">({{ pendingListings.length }})</span></h2>

        <article v-for="l in pendingListings" :key="l.id" class="card card-pad item">
          <div class="item-head">
            <div>
              <a :href="l.siteUrl" target="_blank" rel="noopener nofollow" class="domain">{{ l.domain }}</a>
              <h3>{{ l.title }}</h3>
              <p class="text-faint">submitted by {{ l.sellerName }}</p>
            </div>
            <div class="price">{{ l.priceUsd != null ? `$${l.priceUsd}` : 'Negotiable' }}</div>
          </div>

          <p v-if="l.description" class="body text-muted">{{ l.description }}</p>
          <p v-if="l.guidelines" class="body text-muted"><strong>Guidelines:</strong> {{ l.guidelines }}</p>

          <div class="meta">
            <span class="badge badge-neutral">{{ acceptsLabel(l) }}</span>
            <span class="badge badge-neutral">{{ l.linkType }}</span>
            <span v-if="l.domainRating != null" class="badge badge-neutral">claims DR {{ l.domainRating }}</span>
            <span v-if="l.monthlyTraffic != null" class="badge badge-neutral">claims {{ l.monthlyTraffic.toLocaleString('en-US') }}/mo</span>
            <span v-for="c in l.categories" :key="c" class="badge badge-neutral">{{ c }}</span>
            <a v-if="l.sampleUrl" :href="l.sampleUrl" target="_blank" rel="noopener nofollow" class="sample">Sample post ↗</a>
          </div>

          <div v-if="openConvo === `listing-${l.id}`" class="convo">
            <ReviewConversation subject-type="listing" :subject-id="l.id" dense @sent="refresh()" />
          </div>

          <div class="decide">
            <input v-model="notes[`listing-${l.id}`]" type="text" placeholder="Note to the author (required unless approving)" />
            <button class="btn btn-sm btn-primary" type="button" :disabled="busy === `listing-${l.id}`" @click="decide('listing', l.id, 'approve')">Approve</button>
            <button class="btn btn-sm btn-secondary" type="button" :disabled="busy === `listing-${l.id}`" @click="decide('listing', l.id, 'request_changes')">Request changes</button>
            <button class="btn btn-sm btn-danger" type="button" :disabled="busy === `listing-${l.id}`" @click="decide('listing', l.id, 'reject')">Reject</button>
            <button class="btn btn-sm btn-ghost" type="button" @click="toggleConvo(`listing-${l.id}`)">
              {{ openConvo === `listing-${l.id}` ? 'Hide notes' : `Notes${l.reviewMessageCount ? ` (${l.reviewMessageCount})` : ''}` }}
            </button>
          </div>
        </article>

        <p v-if="pendingListings.length === 0" class="card card-pad empty text-faint">
          No sites waiting.
        </p>
      </section>

      <section class="block">
        <h2>Requests awaiting review <span class="text-faint">({{ pendingRequests.length }})</span></h2>

        <article v-for="r in pendingRequests" :key="r.id" class="card card-pad item">
          <div class="item-head">
            <div>
              <h3>{{ r.title }}</h3>
              <p class="text-faint">submitted by {{ r.buyerName }}</p>
            </div>
            <div class="price">
              {{ r.budgetMaxUsd != null ? `up to $${r.budgetMaxUsd}` : 'Budget: ask' }}
            </div>
          </div>

          <p v-if="r.description" class="body text-muted">{{ r.description }}</p>

          <div class="meta">
            <span class="badge badge-neutral">{{ r.linkType }}</span>
            <span v-if="r.quantity" class="badge badge-neutral">{{ r.quantity }} links</span>
            <span v-if="r.targetDomain" class="badge badge-neutral">for {{ r.targetDomain }}</span>
            <span v-for="c in r.categories" :key="c" class="badge badge-neutral">{{ c }}</span>
            <span v-for="a in r.anchorExamples" :key="a" class="badge badge-neutral">“{{ a }}”</span>
          </div>

          <div v-if="openConvo === `request-${r.id}`" class="convo">
            <ReviewConversation subject-type="request" :subject-id="r.id" dense @sent="refresh()" />
          </div>

          <div class="decide">
            <input v-model="notes[`request-${r.id}`]" type="text" placeholder="Note to the author (required unless approving)" />
            <button class="btn btn-sm btn-primary" type="button" :disabled="busy === `request-${r.id}`" @click="decide('request', r.id, 'approve')">Approve</button>
            <button class="btn btn-sm btn-secondary" type="button" :disabled="busy === `request-${r.id}`" @click="decide('request', r.id, 'request_changes')">Request changes</button>
            <button class="btn btn-sm btn-danger" type="button" :disabled="busy === `request-${r.id}`" @click="decide('request', r.id, 'reject')">Reject</button>
            <button class="btn btn-sm btn-ghost" type="button" @click="toggleConvo(`request-${r.id}`)">
              {{ openConvo === `request-${r.id}` ? 'Hide notes' : `Notes${r.reviewMessageCount ? ` (${r.reviewMessageCount})` : ''}` }}
            </button>
          </div>
        </article>

        <p v-if="pendingRequests.length === 0" class="card card-pad empty text-faint">
          No requests waiting.
        </p>
      </section>

      <section v-if="awaitingAuthor.length" class="block">
        <h2>Waiting on the author <span class="text-faint">({{ awaitingAuthor.length }})</span></h2>
        <div class="card">
          <div v-for="row in awaitingAuthor" :key="`${row.kind}-${row.id}`" class="rejected-row">
            <div>
              <span class="badge badge-neutral">{{ row.kind }}</span>
              <span class="rejected-label">{{ row.label }}</span>
              <p class="text-faint">You asked: {{ row.note }}</p>
              <p v-if="row.replied" class="replied">The author has replied — open the notes below.</p>
            </div>
            <button class="btn btn-sm btn-secondary" type="button" @click="toggleConvo(`${row.kind}-${row.id}`)">
              {{ openConvo === `${row.kind}-${row.id}` ? 'Hide notes' : 'Open notes' }}
            </button>
          </div>
          <div v-if="openConvo && awaitingAuthor.some((x) => `${x.kind}-${x.id}` === openConvo)" class="convo card-pad">
            <ReviewConversation
              :subject-type="openConvo.startsWith('request-') ? 'request' : 'listing'"
              :subject-id="Number(openConvo.split('-')[1])"
              dense
              @sent="refresh()"
            />
          </div>
        </div>
      </section>

      <section v-if="rejected.length" class="block">
        <h2>Recently rejected</h2>
        <div class="card">
          <div v-for="row in rejected" :key="`${row.kind}-${row.id}`" class="rejected-row">
            <div>
              <span class="badge badge-neutral">{{ row.kind }}</span>
              <span class="rejected-label">{{ row.label }}</span>
              <p class="text-faint">{{ row.note }}</p>
            </div>
            <button class="btn btn-sm btn-secondary" type="button" @click="decide(row.kind, row.id, 'approve')">
              Approve after all
            </button>
          </div>
        </div>
      </section>
    </template>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  gap: 24px;
}

.page-header p {
  max-width: 680px;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.block h2 {
  font-size: 16px;
  font-weight: 700;
}

.item {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.item-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

.domain {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
}

.item-head h3 {
  margin-top: 2px;
  font-size: 15px;
  font-weight: 700;
}

.item-head p {
  margin-top: 3px;
  font-size: 12px;
}

.price {
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
}

.body {
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.sample {
  font-size: 12px;
  font-weight: 600;
  color: var(--brand);
}

.decide {
  display: flex;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--border);
}

.decide input {
  flex: 1;
  padding: 7px 11px;
  font-size: 13px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.decide input:focus {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-tint);
}

.rejected-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 18px;
  border-bottom: 1px solid var(--border);
}

.rejected-row:last-child {
  border-bottom: none;
}

.rejected-label {
  margin-left: 8px;
  font-size: 13.5px;
  font-weight: 600;
}

.rejected-row p {
  margin-top: 4px;
  font-size: 12.5px;
}

.convo {
  padding-top: 12px;
  border-top: 1px solid var(--border);
}

.replied {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--brand);
  font-weight: 600;
}

.empty {
  font-size: 13.5px;
  text-align: center;
}

@media (max-width: 720px) {
  .item-head {
    flex-direction: column;
    gap: 6px;
  }

  /* The note field plus four verdict buttons on one line. The note is what the three
     non-approve verdicts require, so it takes a full-width row of its own and the verdicts wrap
     underneath — wrapping rather than stacking, so four buttons stay two rows, not four. */
  .decide {
    flex-wrap: wrap;
  }

  .decide input {
    flex: 1 1 100%;
    /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
    font-size: 16px;
  }

  .rejected-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }
}
</style>
