<script setup lang="ts">
import { computed } from 'vue';

/**
 * The public home page — anchorhat-home.html, ported to Vue with every section's copy driven
 * by /api/v1/content/home (edited from /content/home-page) instead of hardcoded, per the "full
 * control, no hardcoding" ask. Shared chrome (nav/footer) and the harbor design tokens/utility
 * classes (.wrap, .btn, .eyebrow, --brass etc.) live in layouts/public.vue.
 */
definePageMeta({ layout: 'public' });

useHead({
  title: 'Anchor Hat — The private harbor for link deals',
  meta: [
    { name: 'robots', content: 'index, follow' },
    {
      name: 'description',
      content: 'Anchor Hat is where publishers list link placements and link builders post what they need — matched privately, off the search index.',
    },
  ],
});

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

const { data: home } = await useFetch<HomeContent>('/api/v1/content/home');

if (!home.value) {
  throw createError({ statusCode: 500, statusMessage: 'Home page content is not configured.', fatal: true });
}

const rowDelay = (i: number) => `${0.02 + i * 0.07}s`;
const iconId = (icon: string) => `#icon-${icon}`;
const boardPreview = computed(() => home.value?.board.rows.slice(0, 6) ?? []);
</script>

<template>
  <div v-if="home">
    <section class="hero">
      <div class="wrap hero-inner">
        <div class="eyebrow">{{ home.hero.eyebrow }}</div>
        <h1>{{ home.hero.headlinePrefix }}<em>{{ home.hero.headlineEm }}</em>{{ home.hero.headlineSuffix }}</h1>
        <p class="lede">{{ home.hero.lede }}</p>
        <div class="cta-row">
          <NuxtLink :to="home.hero.primaryCtaHref" class="btn btn-primary">{{ home.hero.primaryCtaLabel }}</NuxtLink>
          <a :href="home.hero.secondaryCtaHref" class="btn btn-ghost">{{ home.hero.secondaryCtaLabel }}</a>
        </div>
        <div class="cta-note">{{ home.hero.note }}</div>
      </div>

      <div class="wrap">
        <div class="board-shell">
          <div class="board-head">
            <div class="board-title"><span class="dot" /> {{ home.board.title }}</div>
            <div class="board-sub">{{ home.board.subtitle }}</div>
          </div>
          <div class="board-cols">
            <div>Listing</div><div>Niche</div><div>Metric</div><div class="col-type">Link type</div><div class="col-domain" style="text-align:right">Domain</div>
          </div>
          <div class="board-rows">
            <div v-for="(row, i) in boardPreview" :key="i" class="row" :style="{ animationDelay: rowDelay(i) }">
              <span class="tag" :class="row.tag">{{ row.tag === 'offering' ? 'Offering' : 'Seeking' }}</span>
              <span class="niche">{{ row.niche }}</span>
              <span class="metric">{{ row.metric }}</span>
              <span class="type">{{ row.type }}</span>
              <span class="redacted"><svg class="lock" width="12" height="12"><use :href="iconId('lock')" /></svg><span class="bar" />{{ row.domainSuffix }}</span>
            </div>
          </div>
          <div class="board-foot">
            <span>{{ home.board.footNote }}</span>
            <span class="mono">{{ home.board.footCount }}</span>
          </div>
        </div>
      </div>
    </section>

    <div class="trust">
      <div class="wrap">
        <div v-for="(item, i) in home.trust" :key="i" class="trust-item">
          <svg width="17" height="17"><use :href="iconId(item.icon)" /></svg> {{ item.text }}
        </div>
      </div>
    </div>

    <section id="how">
      <div class="wrap">
        <div class="section-head">
          <div class="eyebrow">{{ home.how.eyebrow }}</div>
          <h2>{{ home.how.heading }}</h2>
          <p>{{ home.how.sub }}</p>
        </div>
        <div class="steps">
          <div v-for="(step, i) in home.how.steps" :key="i" class="step">
            <div class="step-num">{{ String(i + 1).padStart(2, '0') }}</div>
            <h3>{{ step.title }}</h3>
            <p>{{ step.body }}</p>
          </div>
        </div>
      </div>
    </section>

    <section id="lanes">
      <div class="wrap">
        <div class="section-head">
          <div class="eyebrow">{{ home.lanes.eyebrow }}</div>
          <h2>{{ home.lanes.heading }}</h2>
        </div>
        <div class="lanes-grid">
          <div v-for="lane in home.lanes.items" :key="lane.side" class="lane" :class="lane.side">
            <div class="lane-tag">{{ lane.tag }}</div>
            <h3>{{ lane.title }}</h3>
            <ul>
              <li v-for="(bullet, i) in lane.bullets" :key="i">
                <svg width="15" height="15"><use href="#icon-check" /></svg><span>{{ bullet }}</span>
              </li>
            </ul>
            <NuxtLink :to="lane.ctaHref" class="btn btn-ghost">{{ lane.ctaLabel }}</NuxtLink>
          </div>
        </div>
      </div>
    </section>

    <section id="security">
      <div class="wrap security-grid">
        <div>
          <div class="eyebrow">{{ home.security.eyebrow }}</div>
          <h2>{{ home.security.heading }}</h2>
          <ul>
            <li v-for="(bullet, i) in home.security.bullets" :key="i">
              <svg width="19" height="19"><use :href="iconId(bullet.icon)" /></svg>
              <div><h4>{{ bullet.title }}</h4><p>{{ bullet.body }}</p></div>
            </li>
          </ul>
        </div>

        <div class="gate">
          <div class="gate-label">{{ home.security.gateLabel }}</div>
          <svg viewBox="0 0 320 220" width="100%">
            <line x1="170" y1="20" x2="170" y2="200" stroke="var(--line-strong)" stroke-width="2" />
            <g stroke="var(--brass)" stroke-width="2" fill="none">
              <rect x="160" y="14" width="20" height="192" rx="3" />
              <line x1="160" y1="60" x2="180" y2="60" /><line x1="160" y1="110" x2="180" y2="110" /><line x1="160" y1="160" x2="180" y2="160" />
            </g>
            <g transform="translate(60,95)" stroke="#9BA4B8" stroke-width="1.6" fill="none" stroke-linecap="round">
              <rect x="-16" y="-10" width="32" height="24" rx="6" />
              <circle cx="-6" cy="0" r="2.2" fill="#9BA4B8" stroke="none" /><circle cx="6" cy="0" r="2.2" fill="#9BA4B8" stroke="none" />
              <line x1="0" y1="-10" x2="0" y2="-18" /><circle cx="0" cy="-21" r="2.5" />
              <line x1="-16" y1="4" x2="-26" y2="10" /><line x1="16" y1="4" x2="26" y2="10" />
            </g>
            <text x="60" y="150" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6C768C">SEARCH CRAWLER</text>
            <g transform="translate(120,95)" stroke="var(--port)" stroke-width="2.2" stroke-linecap="round">
              <line x1="-8" y1="-8" x2="8" y2="8" /><line x1="8" y1="-8" x2="-8" y2="8" />
            </g>
            <g transform="translate(245,95)">
              <rect x="-38" y="-26" width="76" height="52" rx="8" fill="var(--ink-3)" stroke="var(--line-strong)" />
              <rect x="-24" y="-8" width="48" height="6" rx="2" fill="#6C768C" opacity=".5" />
              <rect x="-24" y="2" width="30" height="6" rx="2" fill="#6C768C" opacity=".35" />
              <circle cx="0" cy="-16" r="3" fill="var(--starboard)" />
            </g>
            <text x="245" y="150" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="10.5" fill="#6C768C">LISTING (PRIVATE)</text>
          </svg>
        </div>
      </div>
    </section>

    <section class="final-cta" id="join">
      <div class="wrap">
        <h2>{{ home.finalCta.heading }}</h2>
        <p>{{ home.finalCta.sub }}</p>
        <NuxtLink to="/signup" class="btn btn-primary final-cta-btn">{{ home.finalCta.buttonLabel }}</NuxtLink>
        <p class="cta-note" style="margin-top:16px;">{{ home.finalCta.note }}</p>
      </div>
    </section>
  </div>
</template>

<style scoped>
.hero { padding: 88px 0 40px; position: relative; overflow: hidden; }
.hero::before {
  content: "";
  position: absolute; inset: -20% -10% auto -10%; height: 520px;
  background: radial-gradient(60% 60% at 30% 20%, rgba(201,162,39,.10), transparent 70%),
              radial-gradient(50% 50% at 85% 10%, rgba(79,143,114,.10), transparent 70%);
  pointer-events: none;
}
.hero-inner { position: relative; max-width: 760px; }
.hero h1 { font-size: clamp(34px, 5.2vw, 58px); line-height: 1.06; margin: 18px 0 20px; }
.hero h1 em { color: var(--brass-light); font-style: italic; font-weight: 500; }
.hero p.lede { font-size: 18px; color: var(--slate); max-width: 560px; margin: 0 0 32px; }
.cta-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.cta-note { font-size: 13px; color: var(--slate-dim); }

.board-shell {
  margin-top: 64px;
  background: linear-gradient(180deg, var(--ink-3), var(--ink-2));
  border: 1px solid var(--line-strong);
  border-radius: var(--harbor-radius);
  overflow: hidden;
  box-shadow: 0 30px 60px -30px rgba(0,0,0,.6);
}
.board-head { display: flex; align-items: center; justify-content: space-between; padding: 16px 22px; border-bottom: 1px solid var(--line); }
.board-title { display: flex; align-items: center; gap: 10px; font-family: 'JetBrains Mono', monospace; font-size: 13px; color: var(--slate); letter-spacing: .04em; }
.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--starboard); box-shadow: 0 0 0 3px var(--starboard-soft); }
.board-sub { font-size: 12px; color: var(--slate-dim); font-family: 'JetBrains Mono', monospace; }

.board-cols {
  display: grid; grid-template-columns: 108px 1fr 108px 150px 1fr; gap: 0; padding: 10px 22px 4px;
  font-family: 'JetBrains Mono', monospace; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--slate-dim);
}
.board-rows { padding: 2px 12px 18px; }
.row {
  display: grid; grid-template-columns: 108px 1fr 108px 150px 1fr; align-items: center; gap: 0;
  padding: 12px 10px; margin: 2px 0; border-radius: 10px; font-size: 13.5px;
  transform-origin: top center; animation: flipIn .55s ease both;
}
.row:hover { background: rgba(237,234,224,.03); }
.row + .row { border-top: 1px dashed var(--line); }
@keyframes flipIn {
  from { opacity: 0; transform: rotateX(55deg) translateY(-6px); }
  to { opacity: 1; transform: rotateX(0) translateY(0); }
}

.tag {
  display: inline-flex; align-items: center; gap: 6px;
  font-family: 'JetBrains Mono', monospace; font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase;
  padding: 5px 9px; border-radius: 6px; width: fit-content;
}
.tag.seeking { color: var(--port); background: var(--port-soft); }
.tag.offering { color: var(--starboard); background: var(--starboard-soft); }
.niche { color: var(--parchment); }
.metric { color: var(--slate); font-family: 'JetBrains Mono', monospace; font-size: 12.5px; }
.type { color: var(--slate); }
.redacted { display: flex; align-items: center; gap: 8px; color: var(--slate-dim); font-family: 'JetBrains Mono', monospace; font-size: 12px; justify-content: flex-end; }
.redacted .bar { height: 9px; width: 96px; border-radius: 2px; background: repeating-linear-gradient(90deg, var(--slate-dim) 0 5px, transparent 5px 7px); opacity: .55; }
.lock { color: var(--slate-dim); flex: none; }

.board-foot { display: flex; align-items: center; justify-content: space-between; padding: 14px 22px; border-top: 1px solid var(--line); font-size: 12.5px; color: var(--slate-dim); }

@media (max-width: 700px) {
  .board-cols, .row { grid-template-columns: 84px 1fr 84px; }
  .col-type, .type, .col-domain, .redacted { display: none; }
}

.trust { border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); padding: 26px 0; }
.trust .wrap { display: grid; grid-template-columns: repeat(4,1fr); gap: 22px; }
.trust-item { display: flex; align-items: center; gap: 10px; font-size: 13.5px; color: var(--slate); }
.trust-item svg { color: var(--brass); flex: none; }
@media (max-width: 860px) { .trust .wrap { grid-template-columns: repeat(2,1fr); } }
@media (max-width: 520px) { .trust .wrap { grid-template-columns: 1fr; } }

section { padding: 96px 0; }
.section-head { max-width: 640px; margin-bottom: 52px; }
.section-head h2 { font-size: clamp(26px,3.4vw,38px); margin-top: 16px; line-height: 1.15; }
.section-head p { color: var(--slate); font-size: 16px; margin-top: 14px; }

.steps { display: grid; grid-template-columns: repeat(3,1fr); gap: 28px; }
.step { border: 1px solid var(--line); border-radius: var(--harbor-radius); padding: 28px 24px; background: var(--ink-2); position: relative; }
.step-num {
  font-family: 'Fraunces', serif; font-weight: 700; font-size: 15px; color: var(--brass);
  border: 1px solid var(--line-strong); width: 34px; height: 34px; border-radius: 50%;
  display: flex; align-items: center; justify-content: center; margin-bottom: 18px;
}
.step h3 { font-size: 19px; margin-bottom: 10px; }
.step p { color: var(--slate); font-size: 14.5px; margin: 0; }
@media (max-width: 860px) { .steps { grid-template-columns: 1fr; } }

.lanes-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
.lane { border-radius: var(--harbor-radius); padding: 32px 28px; border: 1px solid var(--line-strong); background: linear-gradient(180deg, var(--ink-2), var(--ink)); }
.lane.starboard { border-top: 3px solid var(--starboard); }
.lane.port { border-top: 3px solid var(--port); }
.lane-tag { font-family: 'JetBrains Mono', monospace; font-size: 11.5px; letter-spacing: .1em; text-transform: uppercase; }
.lane.starboard .lane-tag { color: var(--starboard); }
.lane.port .lane-tag { color: var(--port); }
.lane h3 { font-size: 23px; margin: 12px 0 18px; }
.lane ul { display: flex; flex-direction: column; gap: 13px; margin-bottom: 24px; }
.lane li { display: flex; gap: 10px; font-size: 14.5px; color: var(--parchment); align-items: flex-start; }
.lane li svg { margin-top: 3px; flex: none; }
.lane.starboard li svg { color: var(--starboard); }
.lane.port li svg { color: var(--port); }
@media (max-width: 860px) { .lanes-grid { grid-template-columns: 1fr; } }

.security-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 56px; align-items: center; }
.security-grid ul { display: flex; flex-direction: column; gap: 18px; margin-top: 26px; }
.security-grid li { display: flex; gap: 14px; }
.security-grid li svg { color: var(--brass); flex: none; margin-top: 2px; }
.security-grid li h4 { font-size: 15.5px; font-weight: 600; margin: 0 0 4px; font-family: 'Inter', sans-serif; }
.security-grid li p { font-size: 14px; color: var(--slate); margin: 0; }

.gate { border: 1px solid var(--line-strong); border-radius: var(--harbor-radius); background: var(--ink-2); padding: 36px; position: relative; overflow: hidden; }
.gate-label { font-family: 'JetBrains Mono', monospace; font-size: 11px; color: var(--slate-dim); letter-spacing: .1em; text-transform: uppercase; margin-bottom: 18px; }
@media (max-width: 860px) { .security-grid { grid-template-columns: 1fr; } .gate { order: -1; } }

.final-cta { text-align: center; background: radial-gradient(60% 100% at 50% 0%, rgba(201,162,39,.10), transparent 60%); border-top: 1px solid var(--line); }
.final-cta h2 { font-size: clamp(28px,4vw,44px); max-width: 640px; margin: 0 auto 16px; line-height: 1.15; }
.final-cta p { color: var(--slate); margin-bottom: 36px; }
.final-cta-btn { padding: 13px 28px; }

/* The headings already scale with `clamp()`; what doesn't is the spacing *between* sections —
   96px of padding plus a 52px section head is a full phone screen of nothing before the first
   line of each section. */
@media (max-width: 720px) {
  section { padding: 60px 0; }
  .hero { padding: 52px 0 32px; }
  .hero p.lede { font-size: 16.5px; margin-bottom: 26px; }
  .section-head { margin-bottom: 32px; }
  .section-head p { font-size: 15px; }
  .board-shell { margin-top: 40px; }
  .board-head, .board-foot { padding: 13px 16px; }
  .board-cols { padding: 10px 16px 4px; }
  .steps { gap: 18px; }
  .step { padding: 22px 20px; }
  .lane { padding: 26px 22px; }
  .security-grid { gap: 32px; }
  .gate { padding: 24px 20px; }
  .final-cta p { margin-bottom: 28px; }
}

@media (max-width: 560px) {
  section { padding: 48px 0; }
  /* The two CTAs are the point of the page; side by side they shrink-wrap to two half-buttons
     that both truncate. */
  .cta-row { flex-direction: column; align-items: stretch; gap: 10px; }
  .cta-row .btn { width: 100%; }
  .final-cta-btn { width: 100%; }
  .board-foot { flex-direction: column; align-items: flex-start; gap: 6px; }
}
</style>
