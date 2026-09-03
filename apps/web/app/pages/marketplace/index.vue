<script setup lang="ts">
/**
 * The marketplace board — available backlinks and open requests, in one place. Was two
 * separate pages (listings.vue, requests.vue); merged per the user's "it should be the all
 * listings... and also the requests" ask, as two tabs rather than one long scroll so each side
 * keeps its own focused filter set. Login-only (auth.global.ts) — this is the actual product,
 * not the pitch (that's "/").
 */
import { computed, ref, watch } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();

/**
 * Moderator-only affordance on the live board. The moderation queue only holds rows awaiting a
 * verdict, but problems surface after something is published too — this is how a moderator
 * raises one against a listing that is already live (the API accepts a verdict on 'approved'
 * for the same reason).
 */
const reviewing = ref<string | null>(null);
const reviewBusy = ref(false);
const reviewNote = ref('');
const reviewError = ref('');

function toggleReview(key: string) {
  reviewing.value = reviewing.value === key ? null : key;
  reviewNote.value = '';
  reviewError.value = '';
}

async function requestChanges(type: 'listing' | 'request', id: number) {
  if (!reviewNote.value.trim()) {
    reviewError.value = 'Say what needs changing.';
    return;
  }
  reviewBusy.value = true;
  reviewError.value = '';
  try {
    await $fetch('/api/v1/marketplace/moderation', {
      method: 'POST',
      body: { type, id, action: 'request_changes', note: reviewNote.value },
    });
    reviewing.value = null;
    reviewNote.value = '';
    await refreshNuxtData();
  } catch (err) {
    reviewError.value = (err as { data?: { statusMessage?: string } })?.data?.statusMessage
      ?? 'Could not record that.';
  } finally {
    reviewBusy.value = false;
  }
}

const tab = ref<'listings' | 'requests'>(route.query.tab === 'requests' ? 'requests' : 'listings');
watch(tab, (value) => router.replace({ query: { ...route.query, tab: value === 'requests' ? 'requests' : undefined } }));

/* ============================================================ listings (offer side) */

interface Listing {
  id: number; domain: string; siteUrl: string; title: string; description: string | null;
  categories: string[]; language: string | null; country: string | null;
  monthlyTraffic: number | null; domainRating: number | null; accepts: string; linkType: string;
  priceUsd: number | null; turnaroundDays: number | null; sampleUrl: string | null;
  guidelines: string | null; sellerName: string | null; isMine: boolean; threadId: number | null;
  approvedAt: string | null; acceptsOther: string | null; author: Author;
}

interface Author {
  name: string | null;
  slug: string | null;
  isLinkBuyer: boolean;
  isSiteOwner: boolean;
}

const lSearch = ref('');
const lDebouncedSearch = ref('');
const lCategory = ref('');
const lLinkType = ref('');
const lAccepts = ref('');
const lMaxPrice = ref('');
const lMinDr = ref('');
const lSort = ref('newest');
const lPage = ref(1);

let lSearchTimer: ReturnType<typeof setTimeout> | undefined;
watch(lSearch, (value) => {
  clearTimeout(lSearchTimer);
  lSearchTimer = setTimeout(() => { lDebouncedSearch.value = value; lPage.value = 1; }, 300);
});
watch([lCategory, lLinkType, lAccepts, lMaxPrice, lMinDr, lSort], () => { lPage.value = 1; });

const lQuery = computed(() => ({
  q: lDebouncedSearch.value || undefined,
  category: lCategory.value || undefined,
  linkType: lLinkType.value || undefined,
  accepts: lAccepts.value || undefined,
  maxPrice: lMaxPrice.value || undefined,
  minDr: lMinDr.value || undefined,
  sort: lSort.value,
  page: lPage.value,
}));

const { data: listingsData, pending: listingsPending } = await useFetch('/api/v1/marketplace/listings', {
  query: lQuery,
  default: () => ({ items: [] as Listing[], total: 0, page: 1, perPage: 24 }),
});
const listingsTotalPages = computed(() => Math.max(1, Math.ceil((listingsData.value?.total ?? 0) / (listingsData.value?.perPage || 24))));

const ACCEPTS_LABEL: Record<string, string> = {
  guest_post: 'Guest posts',
  link_insert: 'Link inserts',
  both: 'Guest posts & inserts',
};

/** 'other' carries the seller's own wording — show that, not the word "other". */
function acceptsLabel(listing: Listing): string {
  if (listing.accepts === 'other') return listing.acceptsOther || 'Other arrangement';
  return ACCEPTS_LABEL[listing.accepts] ?? listing.accepts;
}

function price(listing: Listing): string {
  if (listing.priceUsd == null) return 'Free / negotiable';
  return `$${listing.priceUsd.toLocaleString('en-US')}`;
}
function traffic(n: number | null): string | null {
  if (n == null) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M/mo`;
  if (n >= 1_000) return `${Math.round(n / 1000)}k/mo`;
  return `${n}/mo`;
}

/* ============================================================ requests (demand side) */

interface Request {
  id: number; title: string; description: string | null; targetDomain: string | null;
  categories: string[]; anchorExamples: string[]; language: string | null; linkType: string;
  quantity: number | null; minDomainRating: number | null; minMonthlyTraffic: number | null;
  budgetMinUsd: number | null; budgetMaxUsd: number | null; deadline: string | null;
  buyerName: string | null; isMine: boolean; threadId: number | null; createdAt: string;
  author: Author;
}

const rSearch = ref('');
const rDebouncedSearch = ref('');
const rCategory = ref('');
const rLinkType = ref('');
const rMinBudget = ref('');
const rOpenOnly = ref(true);
const rSort = ref('newest');
const rPage = ref(1);

let rSearchTimer: ReturnType<typeof setTimeout> | undefined;
watch(rSearch, (value) => {
  clearTimeout(rSearchTimer);
  rSearchTimer = setTimeout(() => { rDebouncedSearch.value = value; rPage.value = 1; }, 300);
});
watch([rCategory, rLinkType, rMinBudget, rOpenOnly, rSort], () => { rPage.value = 1; });

const rQuery = computed(() => ({
  q: rDebouncedSearch.value || undefined,
  category: rCategory.value || undefined,
  linkType: rLinkType.value || undefined,
  minBudget: rMinBudget.value || undefined,
  openOnly: rOpenOnly.value ? 'true' : undefined,
  sort: rSort.value,
  page: rPage.value,
}));

const { data: requestsData, pending: requestsPending } = await useFetch('/api/v1/marketplace/requests', {
  query: rQuery,
  default: () => ({ items: [] as Request[], total: 0, page: 1, perPage: 24 }),
});
const requestsTotalPages = computed(() => Math.max(1, Math.ceil((requestsData.value?.total ?? 0) / (requestsData.value?.perPage || 24))));

function budget(r: Request): string {
  if (r.budgetMinUsd == null && r.budgetMaxUsd == null) return 'Budget: ask';
  if (r.budgetMinUsd != null && r.budgetMaxUsd != null) return `$${r.budgetMinUsd}–$${r.budgetMaxUsd}`;
  return r.budgetMaxUsd != null ? `up to $${r.budgetMaxUsd}` : `from $${r.budgetMinUsd}`;
}
function formatDate(value: string) {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/* ============================================================ contact modal (shared) */

const contactingListing = ref<Listing | null>(null);
const contactingRequest = ref<Request | null>(null);

function onSent(threadId: number) {
  contactingListing.value = null;
  contactingRequest.value = null;
  router.push(`/marketplace/inbox?thread=${threadId}`);
}
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div>
        <h1>Marketplace</h1>
        <p class="text-muted">
          Approved sites accepting guest posts, and open requests from members looking for
          backlinks. Metrics are self-reported by the poster — treat them as claims, not scored data.
        </p>
      </div>
      <NuxtLink to="/marketplace/mine" class="btn btn-primary">List your site / post a request</NuxtLink>
    </div>

    <div class="tabs">
      <button type="button" class="tab" :class="{ active: tab === 'listings' }" @click="tab = 'listings'">
        Available backlinks <span class="tab-count text-faint">{{ listingsData.total }}</span>
      </button>
      <button type="button" class="tab" :class="{ active: tab === 'requests' }" @click="tab = 'requests'">
        Backlink requests <span class="tab-count text-faint">{{ requestsData.total }}</span>
      </button>
    </div>

    <!-- ---------------------------------------------------------- listings -->
    <div v-show="tab === 'listings'" class="tab-panel">
      <div class="card card-pad filters">
        <input v-model="lSearch" type="search" class="filter-search" placeholder="Search domain or title…">
        <input v-model="lCategory" type="text" class="filter-input" placeholder="Category">
        <select v-model="lAccepts" class="filter-input">
          <option value="">Any placement</option>
          <option value="guest_post">Guest posts</option>
          <option value="link_insert">Link inserts</option>
          <option value="other">Other arrangements</option>
        </select>
        <select v-model="lLinkType" class="filter-input">
          <option value="">Any link type</option>
          <option value="dofollow">Dofollow</option>
        </select>
        <input v-model="lMaxPrice" type="number" min="0" class="filter-input" placeholder="Max $">
        <input v-model="lMinDr" type="number" min="0" max="100" class="filter-input" placeholder="Min DR">
        <select v-model="lSort" class="filter-input">
          <option value="newest">Newest</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
          <option value="dr_desc">Highest DR</option>
          <option value="traffic_desc">Most traffic</option>
        </select>
      </div>

      <p class="result-count text-faint">
        {{ listingsPending ? 'Loading…' : `${listingsData.total} listing${listingsData.total === 1 ? '' : 's'}` }}
      </p>

      <div class="grid">
        <article v-for="listing in listingsData.items" :key="listing.id" class="card card-pad listing">
          <header class="listing-head">
            <div>
              <a :href="listing.siteUrl" target="_blank" rel="noopener nofollow" class="domain">{{ listing.domain }}</a>
              <h2>{{ listing.title }}</h2>
            </div>
            <div class="price">{{ price(listing) }}</div>
          </header>

          <p v-if="listing.description" class="desc text-muted">{{ listing.description }}</p>

          <div class="meta">
            <span class="badge badge-neutral">{{ acceptsLabel(listing) }}</span>
            <span class="badge" :class="listing.linkType === 'nofollow' ? 'badge-suspect' : 'badge-good'">{{ listing.linkType }}</span>
            <span v-if="listing.domainRating != null" class="badge badge-neutral">DR {{ listing.domainRating }}</span>
            <span v-if="traffic(listing.monthlyTraffic)" class="badge badge-neutral">{{ traffic(listing.monthlyTraffic) }}</span>
            <span v-if="listing.turnaroundDays" class="badge badge-neutral">{{ listing.turnaroundDays }}d turnaround</span>
            <span v-if="listing.language" class="badge badge-neutral">{{ listing.language }}</span>
          </div>

          <div v-if="listing.categories.length" class="cats">
            <span v-for="c in listing.categories" :key="c" class="cat">{{ c }}</span>
          </div>

          <footer class="listing-foot">
            <span class="by-line">
              <NuxtLink v-if="listing.author.slug" :to="`/marketplace/members/${listing.author.slug}`" class="by-link">
                {{ listing.author.name }}
              </NuxtLink>
              <span v-else class="text-faint">{{ listing.sellerName }}</span>
              <MemberTypeBadges size="sm" :is-site-owner="listing.author.isSiteOwner" :is-link-buyer="listing.author.isLinkBuyer" />
            </span>
            <span v-if="listing.isMine" class="badge badge-neutral">Your listing</span>
            <NuxtLink v-else-if="listing.threadId" :to="`/marketplace/inbox?thread=${listing.threadId}`" class="btn btn-sm btn-secondary">Open conversation</NuxtLink>
            <button v-else class="btn btn-sm btn-primary" type="button" @click="contactingListing = listing">Contact</button>
          </footer>

          <div v-if="auth.isSuperAdmin" class="mod-strip">
            <button class="btn btn-sm btn-ghost" type="button" @click="toggleReview(`listing-${listing.id}`)">
              {{ reviewing === `listing-${listing.id}` ? 'Close review' : 'Review as moderator' }}
            </button>
            <div v-if="reviewing === `listing-${listing.id}`" class="mod-panel">
              <ReviewConversation subject-type="listing" :subject-id="listing.id" dense />
              <div class="mod-actions">
                <input v-model="reviewNote" type="text" placeholder="Ask for a change (unpublishes it)">
                <button class="btn btn-sm btn-secondary" type="button" :disabled="reviewBusy" @click="requestChanges('listing', listing.id)">
                  Request changes
                </button>
              </div>
              <p v-if="reviewError" class="auth-error">{{ reviewError }}</p>
            </div>
          </div>
        </article>

        <p v-if="!listingsPending && listingsData.items.length === 0" class="empty text-faint">Nothing matches those filters yet.</p>
      </div>

      <div v-if="listingsTotalPages > 1" class="pager">
        <button class="btn btn-sm btn-secondary" :disabled="lPage <= 1" @click="lPage--">Previous</button>
        <span class="text-muted">Page {{ lPage }} of {{ listingsTotalPages }}</span>
        <button class="btn btn-sm btn-secondary" :disabled="lPage >= listingsTotalPages" @click="lPage++">Next</button>
      </div>
    </div>

    <!-- ---------------------------------------------------------- requests -->
    <div v-show="tab === 'requests'" class="tab-panel">
      <div class="card card-pad filters">
        <input v-model="rSearch" type="search" class="filter-search" placeholder="Search requests…">
        <input v-model="rCategory" type="text" class="filter-input" placeholder="Category">
        <select v-model="rLinkType" class="filter-input">
          <option value="">Any link type</option>
          <option value="dofollow">Dofollow</option>
        </select>
        <input v-model="rMinBudget" type="number" min="0" class="filter-input" placeholder="Pays at least $">
        <select v-model="rSort" class="filter-input">
          <option value="newest">Newest</option>
          <option value="budget_desc">Biggest budget</option>
          <option value="deadline">Soonest deadline</option>
        </select>
        <label class="toggle">
          <input v-model="rOpenOnly" type="checkbox">
          <span>Hide expired deadlines</span>
        </label>
      </div>

      <p class="result-count text-faint">
        {{ requestsPending ? 'Loading…' : `${requestsData.total} request${requestsData.total === 1 ? '' : 's'}` }}
      </p>

      <div class="grid">
        <article v-for="r in requestsData.items" :key="r.id" class="card card-pad request">
          <header class="request-head">
            <h2>{{ r.title }}</h2>
            <div class="budget">{{ budget(r) }}</div>
          </header>

          <p v-if="r.description" class="desc text-muted">{{ r.description }}</p>

          <div class="meta">
            <span class="badge" :class="r.linkType === 'nofollow' ? 'badge-suspect' : 'badge-good'">{{ r.linkType }}</span>
            <span v-if="r.quantity" class="badge badge-neutral">{{ r.quantity }} link{{ r.quantity === 1 ? '' : 's' }}</span>
            <span v-if="r.minDomainRating != null" class="badge badge-neutral">DR {{ r.minDomainRating }}+</span>
            <span v-if="r.minMonthlyTraffic != null" class="badge badge-neutral">{{ r.minMonthlyTraffic.toLocaleString('en-US') }}+ visits/mo</span>
            <span v-if="r.targetDomain" class="badge badge-neutral">for {{ r.targetDomain }}</span>
            <span v-if="r.deadline" class="badge badge-suspect">by {{ formatDate(r.deadline) }}</span>
          </div>

          <div v-if="r.categories.length || r.anchorExamples.length" class="cats">
            <span v-for="c in r.categories" :key="`c-${c}`" class="cat">{{ c }}</span>
            <span v-for="a in r.anchorExamples" :key="`a-${a}`" class="cat cat-anchor">"{{ a }}"</span>
          </div>

          <footer class="request-foot">
            <span class="by-line">
              <NuxtLink v-if="r.author.slug" :to="`/marketplace/members/${r.author.slug}`" class="by-link">
                {{ r.author.name }}
              </NuxtLink>
              <span v-else class="text-faint">{{ r.buyerName }}</span>
              <MemberTypeBadges size="sm" :is-site-owner="r.author.isSiteOwner" :is-link-buyer="r.author.isLinkBuyer" />
            </span>
            <span v-if="r.isMine" class="badge badge-neutral">Your post</span>
            <NuxtLink v-else-if="r.threadId" :to="`/marketplace/inbox?thread=${r.threadId}`" class="btn btn-sm btn-secondary">Open conversation</NuxtLink>
            <button v-else class="btn btn-sm btn-primary" type="button" @click="contactingRequest = r">Offer a site</button>
          </footer>

          <div v-if="auth.isSuperAdmin" class="mod-strip">
            <button class="btn btn-sm btn-ghost" type="button" @click="toggleReview(`request-${r.id}`)">
              {{ reviewing === `request-${r.id}` ? 'Close review' : 'Review as moderator' }}
            </button>
            <div v-if="reviewing === `request-${r.id}`" class="mod-panel">
              <ReviewConversation subject-type="request" :subject-id="r.id" dense />
              <div class="mod-actions">
                <input v-model="reviewNote" type="text" placeholder="Ask for a change (unpublishes it)">
                <button class="btn btn-sm btn-secondary" type="button" :disabled="reviewBusy" @click="requestChanges('request', r.id)">
                  Request changes
                </button>
              </div>
              <p v-if="reviewError" class="auth-error">{{ reviewError }}</p>
            </div>
          </div>
        </article>

        <p v-if="!requestsPending && requestsData.items.length === 0" class="empty text-faint">No open requests match those filters.</p>
      </div>

      <div v-if="requestsTotalPages > 1" class="pager">
        <button class="btn btn-sm btn-secondary" :disabled="rPage <= 1" @click="rPage--">Previous</button>
        <span class="text-muted">Page {{ rPage }} of {{ requestsTotalPages }}</span>
        <button class="btn btn-sm btn-secondary" :disabled="rPage >= requestsTotalPages" @click="rPage++">Next</button>
      </div>
    </div>

    <MarketplaceContactModal
      v-if="contactingListing"
      subject-type="listing"
      :subject-id="contactingListing.id"
      :subject-title="`${contactingListing.title} (${contactingListing.domain})`"
      @close="contactingListing = null"
      @sent="onSent"
    />
    <MarketplaceContactModal
      v-if="contactingRequest"
      subject-type="request"
      :subject-id="contactingRequest.id"
      :subject-title="contactingRequest.title"
      @close="contactingRequest = null"
      @sent="onSent"
    />
  </div>
</template>

<style scoped>
/* .page / .page-header come from main.css; only the deltas live here. */
.page {
  gap: 16px;
}

.page-header p {
  max-width: 640px;
}

.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--border);
}

.tab {
  padding: 10px 16px;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-muted);
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.tab:hover {
  color: var(--text);
}

.tab.active {
  color: var(--brand);
  border-bottom-color: var(--brand);
}

.tab-count {
  font-size: 11.5px;
}

.tab-panel {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
}

.filter-search {
  flex: 1 1 240px;
}

.filter-search,
.filter-input {
  padding: 8px 11px;
  font-size: 13px;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
}

.filter-input {
  width: 148px;
}

.filter-search:focus,
.filter-input:focus {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px var(--brand-tint);
}

.toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  color: var(--text-muted);
}

.result-count {
  margin: -6px 0 0;
  font-size: 12.5px;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 14px;
}

.listing,
.request {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.listing-head,
.request-head {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  align-items: flex-start;
}

.domain {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--brand);
}

.listing-head h2 {
  margin-top: 3px;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
}

.request-head h2 {
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
}

.price,
.budget {
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.desc {
  font-size: 13px;
  line-height: 1.55;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta,
.cats {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cat {
  font-size: 11.5px;
  color: var(--text-muted);
  background: var(--surface-muted);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 2px 9px;
}

.cat-anchor {
  font-style: italic;
}

.listing-foot,
.request-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 10px;
  border-top: 1px solid var(--border);
  font-size: 12.5px;
}

.mod-strip {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--border);
}

.mod-panel {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.mod-actions {
  display: flex;
  gap: 8px;
}

.mod-actions input {
  flex: 1;
  min-width: 0;
  padding: 7px 10px;
  font-size: 12.5px;
  font-family: inherit;
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
}

.by-line {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
}

.by-link {
  color: var(--text-muted);
  font-weight: 600;
}

.by-link:hover {
  color: var(--brand);
}

.empty {
  grid-column: 1 / -1;
  padding: 32px;
  text-align: center;
  font-size: 13.5px;
}

.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  font-size: 13px;
}

/**
 * `minmax(340px, 1fr)` is a floor, not a request — a track can't shrink below it, so on a 360px
 * phone the grid overflows its own column by the width of the padding. `min()` keeps the 340px
 * preference on a wide screen while letting a single-column track fall to whatever is available.
 */
@media (max-width: 560px) {
  .grid {
    grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr));
  }
}

@media (max-width: 720px) {
  /* Two tabs, both long enough to wrap ("Available backlinks", "Backlink requests"). */
  .tabs {
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }

  .tabs::-webkit-scrollbar {
    display: none;
  }

  .tab {
    flex-shrink: 0;
    white-space: nowrap;
    padding: 10px 12px;
  }

  /* Seven filters at 148px each is a five-row block of half-width controls with no relationship
     to each other; full width and one per row reads as the list it is. */
  .filters {
    flex-direction: column;
    align-items: stretch;
  }

  .filter-search,
  .filter-input {
    width: 100%;
    /* Below 16px iOS zooms in on focus; see main.css's note on the same rule for .field. */
    font-size: 16px;
  }

  /* `flex: 1 1 240px` is a *main-axis* rule: once .filters turns into a column it stops meaning
     "at least 240px wide" and starts meaning "at least 240px tall, and grow", which renders the
     search box as a 500px slab. */
  .filter-search {
    flex: none;
  }

  .listing-foot,
  .request-foot {
    flex-wrap: wrap;
  }

  .mod-actions {
    flex-direction: column;
    align-items: stretch;
  }

  .mod-actions input {
    font-size: 16px;
  }

  .empty {
    padding: 24px 12px;
  }
}
</style>
