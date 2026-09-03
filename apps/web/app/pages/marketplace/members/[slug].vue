<script setup lang="ts">
/**
 * A member's public profile — who they are and what they have on the board. Reached from the
 * "by <name>" credit on every listing/request card, so a member can size up a counterparty
 * before opening a thread.
 *
 * Login-only like the rest of the marketplace. The API returns only approved rows for other
 * people's profiles (see members/[slug].get.ts) — this page doesn't filter, it just renders
 * what it's given, so the status gate can't be lost in the template.
 */
import { computed } from 'vue';

definePageMeta({ layout: 'marketplace' });
useHead({ meta: [{ name: 'robots', content: 'noindex, nofollow' }] });

const route = useRoute();

interface Author { name: string | null; slug: string | null; isLinkBuyer: boolean; isSiteOwner: boolean }
interface Profile {
  slug: string; displayName: string; bio: string | null; websiteUrl: string | null;
  isLinkBuyer: boolean; isSiteOwner: boolean; isMine: boolean;
}
interface Listing {
  id: number; domain: string; siteUrl: string; title: string; description: string | null;
  categories: string[]; accepts: string; acceptsOther: string | null; linkType: string;
  priceUsd: number | null; domainRating: number | null; monthlyTraffic: number | null;
  turnaroundDays: number | null; status: string; threadId: number | null; isMine: boolean;
  author: Author;
}
interface Request {
  id: number; title: string; description: string | null; categories: string[];
  linkType: string; quantity: number | null; budgetMinUsd: number | null;
  budgetMaxUsd: number | null; status: string; threadId: number | null; isMine: boolean;
  author: Author;
}

const { data, error } = await useFetch<{ profile: Profile; listings: Listing[]; requests: Request[] }>(
  () => `/api/v1/marketplace/members/${route.params.slug}`,
);

if (error.value) {
  throw createError({ statusCode: 404, statusMessage: 'Member not found.', fatal: true });
}

const profile = computed(() => data.value?.profile);
const listings = computed(() => data.value?.listings ?? []);
const requests = computed(() => data.value?.requests ?? []);

const ACCEPTS_LABEL: Record<string, string> = {
  guest_post: 'Guest posts',
  link_insert: 'Link inserts',
  both: 'Guest posts & inserts',
};
function acceptsLabel(l: Listing): string {
  if (l.accepts === 'other') return l.acceptsOther || 'Other arrangement';
  return ACCEPTS_LABEL[l.accepts] ?? l.accepts;
}

function price(l: Listing): string {
  return l.priceUsd == null ? 'Free / negotiable' : `$${l.priceUsd.toLocaleString('en-US')}`;
}
function budget(r: Request): string {
  if (r.budgetMinUsd == null && r.budgetMaxUsd == null) return 'Budget: ask';
  if (r.budgetMinUsd != null && r.budgetMaxUsd != null) return `$${r.budgetMinUsd}–$${r.budgetMaxUsd}`;
  return r.budgetMaxUsd != null ? `up to $${r.budgetMaxUsd}` : `from $${r.budgetMinUsd}`;
}

/** Only shown on your own profile, where the API returns unapproved rows too. */
const STATUS_CLASS: Record<string, string> = {
  approved: 'badge-good', pending: 'badge-suspect', rejected: 'badge-toxic',
  paused: 'badge-neutral', closed: 'badge-neutral',
};

const initials = computed(() =>
  (profile.value?.displayName ?? '?').trim().slice(0, 2).toUpperCase());
</script>

<template>
  <div v-if="profile" class="page">
    <header class="card card-pad profile-head">
      <div class="avatar">{{ initials }}</div>
      <div class="profile-main">
        <div class="name-row">
          <h1>{{ profile.displayName }}</h1>
          <MemberTypeBadges :is-site-owner="profile.isSiteOwner" :is-link-buyer="profile.isLinkBuyer" />
        </div>
        <p v-if="profile.bio" class="bio text-muted">{{ profile.bio }}</p>
        <p v-else class="bio text-faint">No description yet.</p>
        <a
          v-if="profile.websiteUrl" :href="profile.websiteUrl"
          target="_blank" rel="noopener nofollow" class="website"
        >{{ profile.websiteUrl }} ↗</a>
      </div>
      <NuxtLink v-if="profile.isMine" to="/marketplace/settings" class="btn btn-secondary">Edit profile</NuxtLink>
    </header>

    <p v-if="profile.isMine" class="own-note text-faint">
      This is your public profile. Other members see only your approved posts — the pending and
      rejected ones below are visible to you alone.
    </p>

    <section class="block">
      <h2>Sites offered <span class="text-faint">({{ listings.length }})</span></h2>
      <div v-if="listings.length" class="grid">
        <article v-for="l in listings" :key="l.id" class="card card-pad item">
          <header class="item-head">
            <div>
              <a :href="l.siteUrl" target="_blank" rel="noopener nofollow" class="domain">{{ l.domain }}</a>
              <h3>{{ l.title }}</h3>
            </div>
            <div class="price">{{ price(l) }}</div>
          </header>
          <p v-if="l.description" class="desc text-muted">{{ l.description }}</p>
          <div class="meta">
            <span v-if="profile.isMine" class="badge" :class="STATUS_CLASS[l.status]">{{ l.status }}</span>
            <span class="badge badge-neutral">{{ acceptsLabel(l) }}</span>
            <span class="badge" :class="l.linkType === 'nofollow' ? 'badge-suspect' : 'badge-good'">{{ l.linkType }}</span>
            <span v-if="l.domainRating != null" class="badge badge-neutral">DR {{ l.domainRating }}</span>
            <span v-if="l.turnaroundDays" class="badge badge-neutral">{{ l.turnaroundDays }}d turnaround</span>
          </div>
        </article>
      </div>
      <p v-else class="card card-pad empty text-faint">No sites listed.</p>
    </section>

    <section class="block">
      <h2>Backlinks wanted <span class="text-faint">({{ requests.length }})</span></h2>
      <div v-if="requests.length" class="grid">
        <article v-for="r in requests" :key="r.id" class="card card-pad item">
          <header class="item-head">
            <h3>{{ r.title }}</h3>
            <div class="price">{{ budget(r) }}</div>
          </header>
          <p v-if="r.description" class="desc text-muted">{{ r.description }}</p>
          <div class="meta">
            <span v-if="profile.isMine" class="badge" :class="STATUS_CLASS[r.status]">{{ r.status }}</span>
            <span class="badge" :class="r.linkType === 'nofollow' ? 'badge-suspect' : 'badge-good'">{{ r.linkType }}</span>
            <span v-if="r.quantity" class="badge badge-neutral">{{ r.quantity }} link{{ r.quantity === 1 ? '' : 's' }}</span>
          </div>
        </article>
      </div>
      <p v-else class="card card-pad empty text-faint">No open requests.</p>
    </section>
  </div>
</template>

<style scoped>
.page {
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.profile-head {
  display: flex;
  align-items: flex-start;
  gap: 18px;
}

.avatar {
  width: 56px;
  height: 56px;
  flex-shrink: 0;
  border-radius: 14px;
  background: linear-gradient(135deg, var(--brand), var(--brand-glow));
  color: var(--on-brand);
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  font-size: 18px;
}

.profile-main {
  flex: 1;
  min-width: 0;
}

.name-row {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.name-row h1 {
  font-size: 22px;
  font-weight: 700;
}

.bio {
  margin-top: 8px;
  font-size: 14px;
  line-height: 1.6;
  max-width: 70ch;
}

.website {
  display: inline-block;
  margin-top: 10px;
  font-size: 13px;
  font-weight: 600;
  color: var(--brand);
}

.own-note {
  margin-top: -10px;
  font-size: 12.5px;
  line-height: 1.5;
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

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 14px;
}

.item {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.item-head {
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

.item-head h3 {
  margin-top: 3px;
  font-size: 15px;
  font-weight: 700;
  line-height: 1.35;
}

.price {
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

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: auto;
}

.empty {
  font-size: 13.5px;
  text-align: center;
}

@media (max-width: 560px) {
  /* Same floor problem as the browse board: minmax(320px, …) can't shrink below 320px, so on a
     narrower screen the grid overflows its column. See marketplace/index.vue. */
  .grid {
    grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
  }

  .profile-head {
    gap: 14px;
  }

  .avatar {
    width: 46px;
    height: 46px;
    font-size: 16px;
  }

  .name-row h1 {
    font-size: 20px;
  }
}
</style>
