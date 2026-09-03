<script setup lang="ts">
/**
 * My marketplace: everything this workspace has posted, in every status — the only page where
 * pending and rejected rows are visible, since the boards only ever show approved ones.
 *
 * Both forms submit into moderation rather than straight onto the board, so the copy here says
 * so plainly; a seller who thinks their listing is live and can't find it will file a bug.
 */
import { computed, reactive, ref } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

const { data, refresh } = await useFetch('/api/v1/marketplace/mine', {
  default: () => ({ listings: [] as MineListing[], requests: [] as MineRequest[] }),
});

interface MineListing {
  id: number; domain: string; siteUrl: string; title: string; description: string | null;
  categories: string[]; language: string | null; country: string | null;
  monthlyTraffic: number | null; domainRating: number | null; accepts: string;
  acceptsOther: string | null; linkType: string;
  priceUsd: number | null; turnaroundDays: number | null; maxLinks: number | null;
  sampleUrl: string | null; guidelines: string | null; status: string; reviewNote: string | null;
  threadCount: number; reviewMessageCount: number; createdAt: string;
}
interface MineRequest {
  id: number; title: string; description: string | null; targetDomain: string | null;
  targetUrl: string | null; categories: string[]; anchorExamples: string[]; linkType: string;
  quantity: number | null; minDomainRating: number | null; minMonthlyTraffic: number | null;
  budgetMinUsd: number | null; budgetMaxUsd: number | null; deadline: string | null;
  language: string | null; country: string | null; status: string; reviewNote: string | null;
  threadCount: number; reviewMessageCount: number; createdAt: string;
}

const STATUS_CLASS: Record<string, string> = {
  approved: 'badge-good',
  pending: 'badge-suspect',
  changes_requested: 'badge-severity-high',
  rejected: 'badge-toxic',
  paused: 'badge-neutral',
  closed: 'badge-neutral',
};

const STATUS_LABEL: Record<string, string> = {
  changes_requested: 'changes requested',
};

const STATUS_HINT: Record<string, string> = {
  pending: 'Waiting on review — not visible to other members yet.',
  changes_requested: 'The review team asked for a change. Reply below if you need to, then edit and save to resubmit.',
  rejected: 'Not published. Fix the issue below and save to resubmit.',
  paused: 'Hidden by you. Resume to put it back on the board.',
  closed: 'Closed by you — no longer accepting replies.',
};

/* ---------------------------------------------------------------- listings */

const showListingForm = ref(false);
const editingListingId = ref<number | null>(null);
const listingError = ref('');
const listingBusy = ref(false);

const emptyListing = () => ({
  domain: '', siteUrl: '', title: '', description: '', categories: '', language: '', country: '',
  monthlyTraffic: '', domainRating: '', accepts: 'guest_post', acceptsOther: '', linkType: 'dofollow',
  priceUsd: '', turnaroundDays: '', maxLinks: '', sampleUrl: '', guidelines: '',
});
const listingForm = reactive(emptyListing());

function openListingForm(listing?: MineListing) {
  Object.assign(listingForm, emptyListing());
  editingListingId.value = listing?.id ?? null;
  if (listing) {
    Object.assign(listingForm, {
      domain: listing.domain,
      siteUrl: listing.siteUrl,
      title: listing.title,
      description: listing.description ?? '',
      categories: listing.categories.join(', '),
      language: listing.language ?? '',
      country: listing.country ?? '',
      monthlyTraffic: listing.monthlyTraffic ?? '',
      domainRating: listing.domainRating ?? '',
      accepts: listing.accepts,
      acceptsOther: listing.acceptsOther ?? '',
      linkType: listing.linkType,
      priceUsd: listing.priceUsd ?? '',
      turnaroundDays: listing.turnaroundDays ?? '',
      maxLinks: listing.maxLinks ?? '',
      sampleUrl: listing.sampleUrl ?? '',
      guidelines: listing.guidelines ?? '',
    });
  }
  listingError.value = '';
  showListingForm.value = true;
}

async function submitListing() {
  listingError.value = '';
  listingBusy.value = true;
  try {
    const path = editingListingId.value
      ? `/api/v1/marketplace/listings/${editingListingId.value}`
      : '/api/v1/marketplace/listings';
    await $fetch(path, { method: editingListingId.value ? 'PATCH' : 'POST', body: { ...listingForm } });
    showListingForm.value = false;
    await refresh();
  } catch (err) {
    listingError.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || 'Could not save that listing.';
  } finally {
    listingBusy.value = false;
  }
}

async function listingAction(id: number, action: 'pause' | 'resume') {
  await $fetch(`/api/v1/marketplace/listings/${id}`, { method: 'PATCH', body: { action } });
  await refresh();
}

/* ---------------------------------------------------------------- requests */

const showRequestForm = ref(false);
const editingRequestId = ref<number | null>(null);
const requestError = ref('');
const requestBusy = ref(false);

const emptyRequest = () => ({
  title: '', description: '', targetUrl: '', categories: '', anchorExamples: '',
  linkType: 'dofollow', quantity: '', minDomainRating: '', minMonthlyTraffic: '',
  budgetMinUsd: '', budgetMaxUsd: '', deadline: '', language: '', country: '',
});
const requestForm = reactive(emptyRequest());

function openRequestForm(request?: MineRequest) {
  Object.assign(requestForm, emptyRequest());
  editingRequestId.value = request?.id ?? null;
  if (request) {
    Object.assign(requestForm, {
      title: request.title,
      description: request.description ?? '',
      targetUrl: request.targetUrl ?? request.targetDomain ?? '',
      categories: request.categories.join(', '),
      anchorExamples: request.anchorExamples.join(', '),
      linkType: request.linkType,
      quantity: request.quantity ?? '',
      minDomainRating: request.minDomainRating ?? '',
      minMonthlyTraffic: request.minMonthlyTraffic ?? '',
      budgetMinUsd: request.budgetMinUsd ?? '',
      budgetMaxUsd: request.budgetMaxUsd ?? '',
      // The API returns a date; the input wants YYYY-MM-DD.
      deadline: request.deadline ? String(request.deadline).slice(0, 10) : '',
      language: request.language ?? '',
      country: request.country ?? '',
    });
  }
  requestError.value = '';
  showRequestForm.value = true;
}

async function submitRequest() {
  requestError.value = '';
  requestBusy.value = true;
  try {
    const path = editingRequestId.value
      ? `/api/v1/marketplace/requests/${editingRequestId.value}`
      : '/api/v1/marketplace/requests';
    await $fetch(path, { method: editingRequestId.value ? 'PATCH' : 'POST', body: { ...requestForm } });
    showRequestForm.value = false;
    await refresh();
  } catch (err) {
    requestError.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      || 'Could not save that request.';
  } finally {
    requestBusy.value = false;
  }
}

async function requestAction(id: number, action: 'close' | 'reopen') {
  await $fetch(`/api/v1/marketplace/requests/${id}`, { method: 'PATCH', body: { action } });
  await refresh();
}

/** Which row's review conversation is open. One at a time — these sit inline in a list. */
const openConvo = ref<string | null>(null);
function toggleConvo(key: string) {
  openConvo.value = openConvo.value === key ? null : key;
}

const pendingCount = computed(() =>
  data.value.listings.filter((l) => l.status === 'pending').length
  + data.value.requests.filter((r) => r.status === 'pending').length);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>My listings &amp; posts</h1>
        <p class="text-muted">
          List a site that accepts guest posts, or post what you're looking for. Everything is
          reviewed before it reaches the board.
        </p>
      </div>
      <span v-if="pendingCount" class="badge badge-suspect">{{ pendingCount }} awaiting review</span>
    </div>

    <!-- ---------------------------------------------------------- listings -->
    <section class="block">
      <div class="block-head">
        <h2>Sites I offer</h2>
        <button class="btn btn-primary btn-sm" type="button" @click="openListingForm()">
          List a site
        </button>
      </div>

      <form v-if="showListingForm" class="card card-pad form" @submit.prevent="submitListing">
        <div class="form-grid">
          <div class="field span-2">
            <label for="l-domain">Site domain</label>
            <input id="l-domain" v-model="listingForm.domain" type="text" placeholder="example.com" />
          </div>
          <div class="field span-2">
            <label for="l-title">Headline</label>
            <input id="l-title" v-model="listingForm.title" type="text" placeholder="Home &amp; garden blog, 12k monthly readers" />
          </div>
          <div class="field span-4">
            <label for="l-desc">What you accept</label>
            <textarea id="l-desc" v-model="listingForm.description" rows="3" placeholder="Topics, word count, how the post gets scheduled." />
          </div>
          <div class="field span-2">
            <label for="l-cats">Categories <span class="text-faint">(comma separated)</span></label>
            <input id="l-cats" v-model="listingForm.categories" type="text" placeholder="home, garden, diy" />
          </div>
          <div class="field">
            <label for="l-accepts">Placement</label>
            <select id="l-accepts" v-model="listingForm.accepts">
              <option value="guest_post">Guest posts</option>
              <option value="link_insert">Link inserts</option>
              <option value="both">Both</option>
              <option value="other">Other…</option>
            </select>
          </div>
          <div v-if="listingForm.accepts === 'other'" class="field span-2">
            <label for="l-accepts-other">Describe the placement you accept</label>
            <input
              id="l-accepts-other" v-model="listingForm.acceptsOther" type="text" maxlength="120"
              placeholder="Sponsored review, homepage banner, newsletter mention…"
            >
          </div>
          <div class="field">
            <label for="l-linktype">Link type</label>
            <select id="l-linktype" v-model="listingForm.linkType">
              <option value="dofollow">Dofollow</option>
              <option value="nofollow">Nofollow</option>
              <option value="either">Either</option>
            </select>
          </div>
          <div class="field">
            <label for="l-price">Price USD <span class="text-faint">(blank = negotiable)</span></label>
            <input id="l-price" v-model="listingForm.priceUsd" type="number" min="0" />
          </div>
          <div class="field">
            <label for="l-turn">Turnaround (days)</label>
            <input id="l-turn" v-model="listingForm.turnaroundDays" type="number" min="0" />
          </div>
          <div class="field">
            <label for="l-dr">Domain rating</label>
            <input id="l-dr" v-model="listingForm.domainRating" type="number" min="0" max="100" />
          </div>
          <div class="field">
            <label for="l-traffic">Monthly visits</label>
            <input id="l-traffic" v-model="listingForm.monthlyTraffic" type="number" min="0" />
          </div>
          <div class="field span-2">
            <label for="l-sample">Sample post URL</label>
            <input id="l-sample" v-model="listingForm.sampleUrl" type="url" placeholder="https://example.com/a-published-guest-post" />
          </div>
          <div class="field">
            <label for="l-lang">Language</label>
            <input id="l-lang" v-model="listingForm.language" type="text" placeholder="en" />
          </div>
          <div class="field">
            <label for="l-country">Country</label>
            <input id="l-country" v-model="listingForm.country" type="text" maxlength="2" placeholder="US" />
          </div>
          <div class="field span-4">
            <label for="l-guide">Guidelines for authors</label>
            <textarea id="l-guide" v-model="listingForm.guidelines" rows="3" />
          </div>
        </div>

        <p class="text-faint hint">
          Metrics you enter are shown as your own claims — they are not scored or verified by us.
          Saving an approved listing sends it back for review.
        </p>
        <p v-if="listingError" class="auth-error">{{ listingError }}</p>
        <div class="form-actions">
          <button class="btn btn-secondary" type="button" @click="showListingForm = false">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="listingBusy">
            {{ listingBusy ? 'Saving…' : editingListingId ? 'Save & resubmit' : 'Submit for review' }}
          </button>
        </div>
      </form>

      <div v-for="l in data.listings" :key="l.id" class="card card-pad row">
        <div class="row-main">
          <div class="row-title">
            <a :href="l.siteUrl" target="_blank" rel="noopener nofollow" class="domain">{{ l.domain }}</a>
            <span class="badge" :class="STATUS_CLASS[l.status]">{{ STATUS_LABEL[l.status] ?? l.status }}</span>
          </div>
          <p class="row-sub">{{ l.title }}</p>
          <p v-if="STATUS_HINT[l.status]" class="row-hint text-faint">{{ STATUS_HINT[l.status] }}</p>
          <p v-if="l.reviewNote" class="row-note">Moderator: {{ l.reviewNote }}</p>
          <div v-if="openConvo === `listing-${l.id}`" class="row-convo">
            <ReviewConversation subject-type="listing" :subject-id="l.id" dense />
          </div>
        </div>
        <div class="row-actions">
          <span class="text-faint">{{ l.threadCount }} conversation{{ l.threadCount === 1 ? '' : 's' }}</span>
          <button class="btn btn-sm btn-ghost" type="button" @click="toggleConvo(`listing-${l.id}`)">
            {{ openConvo === `listing-${l.id}` ? 'Hide review notes' : `Review notes${l.reviewMessageCount ? ` (${l.reviewMessageCount})` : ''}` }}
          </button>
          <button class="btn btn-sm btn-secondary" type="button" @click="openListingForm(l)">Edit</button>
          <button v-if="l.status === 'approved'" class="btn btn-sm btn-ghost" type="button" @click="listingAction(l.id, 'pause')">Pause</button>
          <button v-if="l.status === 'paused'" class="btn btn-sm btn-ghost" type="button" @click="listingAction(l.id, 'resume')">Resume</button>
        </div>
      </div>
      <p v-if="data.listings.length === 0 && !showListingForm" class="card card-pad empty text-faint">
        You haven't listed a site yet.
      </p>
    </section>

    <!-- ---------------------------------------------------------- requests -->
    <section class="block">
      <div class="block-head">
        <h2>Backlinks I'm looking for</h2>
        <button class="btn btn-primary btn-sm" type="button" @click="openRequestForm()">
          Post a request
        </button>
      </div>

      <form v-if="showRequestForm" class="card card-pad form" @submit.prevent="submitRequest">
        <div class="form-grid">
          <div class="field span-4">
            <label for="r-title">What do you need?</label>
            <input id="r-title" v-model="requestForm.title" type="text" placeholder="3 dofollow links on UK finance blogs" />
          </div>
          <div class="field span-4">
            <label for="r-desc">Details</label>
            <textarea id="r-desc" v-model="requestForm.description" rows="3" placeholder="The page you want linked, the angle, anything you won't accept." />
          </div>
          <div class="field span-2">
            <label for="r-target">Target URL <span class="text-faint">(optional)</span></label>
            <input id="r-target" v-model="requestForm.targetUrl" type="text" placeholder="https://yoursite.com/page" />
          </div>
          <div class="field span-2">
            <label for="r-cats">Categories <span class="text-faint">(comma separated)</span></label>
            <input id="r-cats" v-model="requestForm.categories" type="text" placeholder="finance, personal finance" />
          </div>
          <div class="field span-2">
            <label for="r-anchors">Anchor examples <span class="text-faint">(comma separated)</span></label>
            <input id="r-anchors" v-model="requestForm.anchorExamples" type="text" placeholder="best isa rates, compare isas" />
          </div>
          <div class="field">
            <label for="r-linktype">Link type</label>
            <select id="r-linktype" v-model="requestForm.linkType">
              <option value="dofollow">Dofollow</option>
              <option value="nofollow">Nofollow</option>
              <option value="either">Either</option>
            </select>
          </div>
          <div class="field">
            <label for="r-qty">How many</label>
            <input id="r-qty" v-model="requestForm.quantity" type="number" min="1" />
          </div>
          <div class="field">
            <label for="r-dr">Minimum DR</label>
            <input id="r-dr" v-model="requestForm.minDomainRating" type="number" min="0" max="100" />
          </div>
          <div class="field">
            <label for="r-traffic">Minimum monthly visits</label>
            <input id="r-traffic" v-model="requestForm.minMonthlyTraffic" type="number" min="0" />
          </div>
          <div class="field">
            <label for="r-bmin">Budget from $</label>
            <input id="r-bmin" v-model="requestForm.budgetMinUsd" type="number" min="0" />
          </div>
          <div class="field">
            <label for="r-bmax">Budget to $</label>
            <input id="r-bmax" v-model="requestForm.budgetMaxUsd" type="number" min="0" />
          </div>
          <div class="field">
            <label for="r-deadline">Deadline</label>
            <input id="r-deadline" v-model="requestForm.deadline" type="date" />
          </div>
          <div class="field">
            <label for="r-lang">Language</label>
            <input id="r-lang" v-model="requestForm.language" type="text" placeholder="en" />
          </div>
          <div class="field">
            <label for="r-country">Country</label>
            <input id="r-country" v-model="requestForm.country" type="text" maxlength="2" placeholder="GB" />
          </div>
        </div>

        <p v-if="requestError" class="auth-error">{{ requestError }}</p>
        <div class="form-actions">
          <button class="btn btn-secondary" type="button" @click="showRequestForm = false">Cancel</button>
          <button class="btn btn-primary" type="submit" :disabled="requestBusy">
            {{ requestBusy ? 'Saving…' : editingRequestId ? 'Save & resubmit' : 'Submit for review' }}
          </button>
        </div>
      </form>

      <div v-for="r in data.requests" :key="r.id" class="card card-pad row">
        <div class="row-main">
          <div class="row-title">
            <span class="row-strong">{{ r.title }}</span>
            <span class="badge" :class="STATUS_CLASS[r.status]">{{ STATUS_LABEL[r.status] ?? r.status }}</span>
          </div>
          <p v-if="r.targetDomain" class="row-sub">for {{ r.targetDomain }}</p>
          <p v-if="STATUS_HINT[r.status]" class="row-hint text-faint">{{ STATUS_HINT[r.status] }}</p>
          <p v-if="r.reviewNote" class="row-note">Moderator: {{ r.reviewNote }}</p>
          <div v-if="openConvo === `request-${r.id}`" class="row-convo">
            <ReviewConversation subject-type="request" :subject-id="r.id" dense />
          </div>
        </div>
        <div class="row-actions">
          <span class="text-faint">{{ r.threadCount }} repl{{ r.threadCount === 1 ? 'y' : 'ies' }}</span>
          <button class="btn btn-sm btn-ghost" type="button" @click="toggleConvo(`request-${r.id}`)">
            {{ openConvo === `request-${r.id}` ? 'Hide review notes' : `Review notes${r.reviewMessageCount ? ` (${r.reviewMessageCount})` : ''}` }}
          </button>
          <button class="btn btn-sm btn-secondary" type="button" @click="openRequestForm(r)">Edit</button>
          <button v-if="r.status === 'approved'" class="btn btn-sm btn-ghost" type="button" @click="requestAction(r.id, 'close')">Close</button>
          <button v-if="r.status === 'closed'" class="btn btn-sm btn-ghost" type="button" @click="requestAction(r.id, 'reopen')">Reopen</button>
        </div>
      </div>
      <p v-if="data.requests.length === 0 && !showRequestForm" class="card card-pad empty text-faint">
        You haven't posted a request yet.
      </p>
    </section>
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  gap: 26px;
}

.page-header p {
  max-width: 640px;
}

.block {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.block-head h2 {
  font-size: 16px;
  font-weight: 700;
}

.form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}

.span-2 {
  grid-column: span 2;
}

.span-4 {
  grid-column: 1 / -1;
}

.hint {
  margin: -4px 0 0;
  font-size: 12px;
  line-height: 1.5;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}

.row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 20px;
  padding: 14px 18px;
}

.row-title {
  display: flex;
  align-items: center;
  gap: 9px;
}

.domain,
.row-strong {
  font-size: 14px;
  font-weight: 700;
}

.domain {
  color: var(--brand);
}

.row-sub {
  margin-top: 3px;
  font-size: 13px;
  color: var(--text-muted);
}

.row-hint,
.row-note {
  margin-top: 5px;
  font-size: 12.5px;
  line-height: 1.5;
}

.row-note {
  color: var(--toxic);
}

.row-convo {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}

.row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  flex-shrink: 0;
}

.empty {
  font-size: 13.5px;
  text-align: center;
}

@media (max-width: 860px) {
  .form-grid {
    grid-template-columns: repeat(2, 1fr);
  }
  .span-2,
  .span-4 {
    grid-column: 1 / -1;
  }
}

@media (max-width: 720px) {
  .block-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
  }

  /* A listing row is its title/status block beside up to five actions. Side by side at this
     width the actions wrap into a column that squeezes the title to a few characters, so the
     row becomes two stacked bands instead. */
  .row {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .row-actions {
    flex-wrap: wrap;
  }

  .form-actions {
    flex-wrap: wrap;
  }

  .form-actions .btn {
    flex: 1;
  }
}

@media (max-width: 560px) {
  /* Two columns of number inputs (DR, traffic, budget from/to) leave no room for their labels,
     which is the only thing distinguishing them from each other. */
  .form-grid {
    grid-template-columns: 1fr;
  }

  .row-title {
    flex-wrap: wrap;
  }
}
</style>
