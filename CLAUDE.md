# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Anchorhat LinkOps: backlink analysis, quality/toxicity scoring, link prospecting, and outreach.

**Three audiences, and the split is not cosmetic.** `/` is the public marketing home page —
**for signed-out visitors only**, content editable by a super admin from `/content` (nav, footer,
every home page section — `site_settings` table, `apps/web/server/utils/settings.ts`) rather than
hardcoded. Its CTAs lead to `/login`/`/signup`, and a signed-in user who hits `/` is forwarded
into the app (`?preview` is the one exception, for the CMS's own preview link). Signing out
returns you there. The **backlink marketplace** is the product a signed-up regular user lands in:
`/marketplace` (the merged available-backlinks/requests board, tabbed) and two siblings
(`/marketplace/mine`, `/marketplace/inbox`), all login-only. The **automation tool** —
`/dashboard` and everything under `/projects`, `/review-queue`, `/prospecting`, `/site-finder`,
`/outreach`, `/settings`, `/content`, plus every worker/provider path behind them — is internal,
reachable only by a super admin (`users.is_platform_admin`, granted by hand). When you add a page
or an API route, decide which of the three it belongs to first; the default for anything under
`/api/v1/**` is admin-only (see "Who can see what" below).

**One palette, site-wide.** Marketing pages, blog/CMS pages, auth pages, the marketplace and the
internal tool all render in the dark/brass "harbor" theme — `.theme-harbor` in
`apps/web/app/assets/css/main.css`, applied by `composables/useHarborTheme.ts`, which every
layout calls. It works by overriding the same CSS custom properties (`--surface`, `--text`,
`--brand`, `--on-brand`, the verdict colors, the sidebar tokens) that the shared classes already
consume, so no page's own markup or scoped CSS knows about the theme. Two rules when touching it:
**apply the class to `<html>`, never a wrapper div** (`pages/dashboard.vue` resolves echarts
colors off `document.documentElement`, and `body`'s own `background`/`color` resolve against the
root — scoping it lower silently breaks both), and **reach for a token, not a literal** — a
hardcoded `#fff` on a filled button is the recurring bug this replaced (`--on-brand` exists
precisely because the readable choice flips between the light blue and the brass).

**Stack:** Nuxt 4 (SSR, with Nitro server routes as the API) · Node.js 20+ (TypeScript, ESM) · Postgres.
**Deployment:** Cloudflare Pages for the frontend + API (one Nuxt deploy). A small persistent Node.js
worker process on a VPS for everything asynchronous (provider calls, scoring batches, email sending,
IMAP polling).

Full design rationale lives in `docs/ARCHITECTURE.md` — read it, don't re-derive it. §1 explains *why*
the app is split this way (API on the edge, worker on a VPS) instead of everything in one place.

**This project does not run on cPanel or shared hosting.** If you see references to Passenger,
`.htaccess`, cron-based worker reaping, or forced CommonJS output in old context/memory, treat them as
stale — the project moved off that entirely. There is no host reaping the worker process anymore, so it
runs continuously rather than as a short-lived cron tick.

## Current state

Actively being built out from a skeleton:
- `apps/web` is scaffolded as a real Nuxt 4 app (layouts, pages, mock-data-driven UI) but most pages
  still read from `apps/web/app/utils/mock-data.ts` rather than real API routes — check whether the page
  you're touching has been wired to `server/api/**` yet before assuming it's live data.
- `packages/core/src/scoring/` is the one fully implemented, tested, infrastructure-independent piece —
  it doesn't change regardless of what's happening with the DB or deployment target.
- `packages/core/src/queue/` and `packages/core/src/providers/` target Postgres (`pg`), not MySQL —
  if you find code still importing `mysql2`, it's a leftover from before the Postgres decision and
  should be ported, not extended.
- `workers/` is being redesigned as a persistent process (a loop, not a single leased tick that exits).
- Build order is deliberate (README "Build order" / ARCHITECTURE §11): foundation → ingest →
  **scoring** → prospecting → contacts → outreach → hardening. Scoring is the defensible part; don't
  jump ahead to outreach.

## Commands

```bash
npm install
cp .env.example .env                        # fill in DB + provider credentials
docker compose up -d                         # local Postgres
npm run migrate                              # apply db/migrations/*.sql

npm run test:core                            # scoring engine only — no DB/network needed, run this often
npm test                                     # tsc --noEmit, then node --test on everything under dist/
npm run lint                                 # eslint . --ext .ts

npm run build                                # apps/web → nuxt build (cloudflare_pages preset)
npm run worker                               # runs the persistent worker process locally
```

Frontend + API dev server (Nuxt's dev server serves `server/api/**` too, no separate process needed):
```bash
cd apps/web && npm install && npm run dev
```

Running a single scoring test: compile (`tsc -p tsconfig.json`) then
`node --test dist/packages/core/test/scoring.test.js`. Node's built-in test runner also honors
`--test-name-pattern` for filtering by test name.

## Module system

The whole repo is ESM (`"type": "module"`, `tsconfig.json` targets Node's ESM resolution). There is no
CommonJS constraint anymore — that only existed because of Passenger on shared cPanel, which is gone.
Don't reintroduce `require()`/`module.exports` in new server-side code.

## Architecture

### Two runtimes, one database — know which side you're editing
`apps/web/server/api/**` (Nitro, deployed to Cloudflare Pages) handles request/response: auth, reads,
enqueueing jobs. `workers/` (a persistent Node.js process on a VPS) handles everything slow or
socket-heavy: DataForSEO/Hunter.io calls, scoring batches, SMTP sending, IMAP polling. They share
Postgres and the `jobs` table is the handoff — the API enqueues, the worker leases and executes. Don't
add a long-running or paid-provider call to a `server/api/**` route; enqueue a job instead. Don't add
edge-only assumptions (Workers KV, Cloudflare bindings) to `workers/` — it's a normal Node.js process.

### The job queue is Postgres, not Redis
No separate queue infra — `packages/core/src/queue/` implements leasing against a Postgres `jobs`
table using `FOR UPDATE SKIP LOCKED` (see `db/migrations/001_init.sql`). Key mechanics:
- The credit-cap check (workspace `credit_used_usd + est_cost_usd <= credit_cap_usd`) is inlined into
  the leasing query, not done per-job in application code — otherwise a burst of parallel leases can
  each pass a check that's stale by the time they spend.
- `lease_until` + a reclaim query recover jobs whose worker crashed or was redeployed mid-flight.
- New job types are registered in `workers/handlers.ts`'s `handlers` map. Handler contract is
  non-negotiable: **idempotent** (a handler may run twice — use `ON CONFLICT ... DO UPDATE`, never a
  blind `INSERT`), **throws on failure** (don't swallow — the runner records the error and backs off),
  and **records spend** (paid provider calls go through a client that writes `api_usage`, never a direct
  `fetch()` to a billed API).
- To move this to Redis/BullMQ later, implement the same `Queue` interface — nothing outside that file
  should know the queue is Postgres.

### The scoring engine is pure — keep it that way
`packages/core/src/scoring/score.ts` (`scoreLink(link, project, opts)`) takes plain objects and returns
a plain `ScoreResult`. No I/O, no ambient clock reads (`now` is injected). This is what makes it
unit-testable without a DB, re-runnable over stored rows for free when weights change, and completely
unaffected by infrastructure decisions (Postgres vs. MySQL, Cloudflare vs. cPanel — none of it matters
here). Don't add a DB call or fetch inside `scoring/`.

- `score.ts` computes normalized per-signal scores (rank uses log normalization — rank 50→150 matters
  far more than 800→900), weights them per `ScoringProfile` (`profile.ts`), and combines with rule-based
  toxicity flags (`rules.ts`) into quality/toxicity/relevance scores and a verdict
  (`good`/`neutral`/`suspect`/`toxic`).
- Toxicity suppresses quality multiplicatively (a link can be authoritative and still be poison), and
  toxicity itself accumulates with diminishing returns (`1 - exp(-raw/55)`) so five medium flags don't
  outrank one critical one.
- `ScoringProfile` is versioned (`profile.ts` → `DEFAULT_PROFILE.version`). **Bump the version on any
  weight/threshold change** — stored scores keep the version they were computed under; existing scores
  are recomputed by a background job, never silently mutated in place.
- Nothing auto-disavows. Flags are advisory (`Flag[]` with severity + evidence); a human confirms via a
  review queue.

### Site Finder scrapes the SERP — and plain-HTTP scraping does not work
`workers/site-finder.ts` + `packages/core/src/site-finder/` implement Site Finder: a keyword list
in, **Google US positions 3–30** searched per keyword, **one `(domain, content URL)` row per
domain** out, filtered to confirmed real blogs. It was built to avoid provider cost by scraping.

The scope is deliberate and enforced in three places, so change all three together
(`db/migrations/008_site_finder_scope.sql`):
- **Positions 3–30.** 30 is a hard ceiling in `runs.post.ts`, not just a default — the top two
  are the brand/giant that never accepts a pitch, and past 30 relevance decays faster than the
  list grows. Note this band *includes page 1*, which the old 11–100 band skipped.
- **One row per domain**, via `UNIQUE (run_id, domain)`. A prospect is a site, not a URL.
  `packages/core/src/site-finder/dedupe.ts` decides which URL represents a domain (most
  blog-shaped by URL-only score, then best position) — the DB constraint is first-writer-wins
  across keywords, so the pure ranking is what makes the common case pick the *right* row.
- **`blogs_only`** (default true) forces verification and filters the reported list, the report
  headline and the CSV. Non-blog rows are still stored — they're the audit trail behind a
  verdict — so opting out with `?blogsOnly=false` shows what was filtered.

**Verified 2026-08-14: a plain HTTP GET of a Google results page returns no results at all** —
200 OK, ~92KB, one off-site link, a `<noscript>` redirect to `/httpservice/retry/enablejs`. Google
does not server-render organic results any more. This is not a rate limit and proxies/User-Agent
rotation do not fix it; the results simply aren't in the payload. Don't "fix" the parser — it
correctly reports `js_required` instead of silently writing empty results.

**Four fetchers, none of them strictly best.** Selected by `SITE_FINDER_FETCHER`
(`packages/core/src/site-finder/fetcher-config.ts`; the old `SITE_FINDER_USE_SERP_API=true`
boolean still works but loses to it). Measured 2026-08-15 — don't re-litigate these from
first principles:

| kind | source | cost | band reached | verdict |
|---|---|---|---|---|
| `scrape` | Google, plain HTTP | free | none | returns nothing — JS shell |
| `bing` | Bing, plain HTTP | free | **3–10 only** | works; patchier relevance |
| `browser` | Google, real browser | free | full | works, then CAPTCHAs |
| `serpapi` | DataForSEO | ~$0.002/kw | full | reliable; needs funded account |

- **Bing only returns the top 10 and ignores `first=`** — `first=1`, `11` and `21` all return
  the identical ten, and `count=50` still returns ten; a cookie-warmed session doesn't help.
  This is the dangerous kind of limit because deep pages come back looking like valid results.
  `SerpFetcher.maxPosition` declares the ceiling, the worker clamps the band to it, and
  `site_finder_runs.engine_max_position` records it so the UI says "positions 3–10", never
  "3–30". Do not "fix" Bing pagination by requesting deeper pages — you'll store page 1 three
  times under invented positions.
- Bing relevance is inconsistent: some queries come back keyed on one word (observed:
  "beginner bread baking mistakes" → dictionary/typing results, while "sourdough starter
  troubleshooting" returned five genuine baking blogs scoring 99–100).
- **The browser fetcher is optional-dependency only** (`playwright`, dynamic import). The
  Cloudflare Pages side must never pull it. It got real Google results on a cold profile, then
  the IP was flagged and every subsequent request hit `/sorry/`. Headful + a persistent
  profile (`SITE_FINDER_BROWSER_PROFILE_DIR`) or CDP-attaching to your own Chrome
  (`SITE_FINDER_BROWSER_CDP_URL`) are the levers that matter; UA spoofing is not one — a
  hardcoded UA that contradicts the actual build is itself a tell.
- Because engines disagree, `site_finder_runs.search_engine` records which one produced a
  run's positions. **A Bing position is not a Google position** — never display one under the
  other's label.

Fetching sits behind the `SerpFetcher` interface (`workers/site-finder/fetch-serp.ts`):
`GoogleScrapeFetcher` (retained, returns nothing today), `BingSerpFetcher`,
`BrowserSerpFetcher`, and
`DataForSeoSerpFetcher` (`SITE_FINDER_USE_SERP_API=true`) — one request at `depth` = the run's
deepest position covers the whole band at ~$0.002/keyword (anything ≤ 100 is the same single
billing unit, so depth tracks the band only to save wall clock, not money). The run pins its own
`location_code`/`language_code` (2840/`en`) so results stay reproducible if the default changes.
**A DataForSEO account at zero balance returns HTTP 402**, and the job then dies after 5 attempts
— that is an account problem, not a code one; check `/v3/appendix/user_data` (free) for the
balance before debugging anything else. Blog verification fetches the
*target site*, not Google, so it neither costs credits nor risks the SERP limit — and a failed
probe (403/Cloudflare) leaves `is_blog` NULL rather than asserting "not a blog".

### Cost control is load-bearing, not incidental
DataForSEO bills per-request + per-row (`packages/core/src/providers/dataforseo.ts`:
`COST_PER_REQUEST`/`COST_PER_ROW`). Every provider call writes to `api_usage` *in the same transaction*
that increments the workspace's `credit_used_usd`, and this happens in the client's `finally` block so
it's recorded even on failure (failed calls are frequently still billed). Any new provider integration
must follow this pattern — never call a billed API directly from a worker handler without routing
through a client that records usage first. Use cheap change-detection endpoints (e.g.
`timeseries_new_lost_summary`) before an expensive full re-pull.

### Multi-tenancy
Every tenant-scoped table carries `workspace_id` as the leading column of every index (see
`db/migrations/001_init.sql`); composite PKs are `(workspace_id, id)` where practical. Route
tenant-scoped queries through a repository layer that injects `workspace_id` — no raw tenant-scoped SQL
in request handlers. **The marketplace is the one deliberate exception** — see below.

### The marketplace is cross-tenant on purpose, and gated by status instead
`db/migrations/010_marketplace.sql` + `apps/web/server/api/v1/marketplace/**` +
`apps/web/app/pages/marketplace/**`. Site owners list sites that accept guest posts
(`marketplace_listings`), link buyers post what they need (`marketplace_requests`), and the two
sides negotiate in `marketplace_threads` / `marketplace_messages`.

Everywhere else in this codebase a missing `workspace_id` predicate is a broken feature. Here it
would be a leak, because the whole point is reading rows other workspaces wrote — `workspace_id` is
*ownership provenance*, not a filter, and the browse indexes lead with `status`. What replaces the
tenant filter:

- **Status is the visibility rule.** A row is visible to other workspaces only in `'approved'`.
  Nothing a user submits reaches the board without a moderator; a content edit resets an approved
  row to `'pending'` (`approved_at` is *not* bumped, so editing can't be used to jump the board).
  All of this goes through `server/utils/marketplace.ts` (`BROWSE_STATUS`, `loadOwnedListing`,
  `loadSubject`) — don't hand-write `WHERE status = 'approved'` in a new route.
- **Review is a conversation, not a verdict.** Three moderator actions (`moderation.post.ts`):
  approve, `request_changes` → `'changes_requested'`, and reject. `'changes_requested'` is the
  open case — off the board, but the author is expected to reply and resubmit; `'rejected'` stays
  the hard no. Both are resubmittable, because a content edit resets to `'pending'` either way.
  A verdict is accepted on an *already approved* row too, so a moderator can pull a live listing
  back when a problem surfaces later — the entry point for that is the admin-only "Review as
  moderator" strip on the board cards, since the queue only holds rows awaiting a first verdict.
  **`marketplace_review_messages` is a separate channel from `marketplace_threads` on purpose**
  (014_review_conversations.sql): threads model a negotiation between two member workspaces and
  structurally require them to differ, and a moderator has no workspace standing in one. Access
  is authorship-based, not status-based — `loadReviewSubject` in `server/utils/review.ts` is the
  only gate, and it 404s for anyone who is neither the author nor a platform admin.
- **Notifications are workspace-scoped and in-app only.** `notifications` + `notify()` in
  `server/utils/review.ts`; every moderation verdict and every moderator message writes one.
  Email is deliberately not wired up yet — when a `MailTransport` exists, a sender reads this
  same table rather than needing a second write path at each call site.
- **Moderation is platform-level, not a workspace role.** `users.is_platform_admin` — the super-admin
  flag, granted by hand (`UPDATE users SET is_platform_admin = true WHERE email = …`), checked by
  `requirePlatformAdmin`. `workspace_members.role` is the wrong scope — it says what you can do
  inside *your* workspace. A moderator approves public content and still cannot read a thread.
- **Contact is in-platform.** Browse responses carry the counterparty's *public profile* only —
  display name, profile slug, buyer/owner badges — never an email or user id. One thread per
  (subject, interested workspace); a second "contact" reopens it rather than forking the
  negotiation.
- **Member profiles are workspace-level** (`marketplace_profiles`, keyed by `workspace_id`,
  013_marketplace_profiles.sql) — the board credits workspaces, not users, so the profile does
  too. A separate table rather than columns on `workspaces` because a workspace is core tenancy
  and exists whether or not it ever touches the marketplace. Public page at
  `/marketplace/members/<workspaces.slug>`; owner-editable at `/marketplace/settings`. The rows
  it lists go through the same status gate — **only `BROWSE_STATUS` for someone else's profile**,
  any status for your own, so a pending post can't be discovered by walking to its author.
  `is_link_buyer` / `is_site_owner` are two independent booleans, not one exclusive `type`: an
  agency that sells placements and buys links is legitimately both, and both-false means "not
  stated", which renders as no badge rather than a claim they never made.
- **`accepts = 'other'`** lets a seller name an arrangement the enum never anticipated, in
  `accepts_other`. The DB pairs the two (`ck_ml_accepts_other`: label required for 'other',
  NULL otherwise); `acceptsOtherFor()` in `server/utils/marketplace.ts` enforces the same thing
  in-app so the failure is a 400 the form can show, not a raw constraint 500 — and so a stale
  label can't survive a switch back to 'guest_post'.
- **Self-reported metrics stay out of scoring.** A seller's claimed DR/traffic is a claim, labelled
  as such in the UI, and never feeds `packages/core/src/scoring/`.
- `uq_ml_domain_approved` allows only one *approved* listing per domain platform-wide while letting
  several workspaces hold a pending claim — moderation decides who really owns the site, so
  approving the second one returns a 409 that the route explains rather than a 500.

### Who can see what
Two layers, and only one of them is real:

- `apps/web/app/middleware/auth.global.ts` decides *navigation*. `/` is reachable signed out
  unconditionally (it's the home page). A regular user typing `/projects` (or `/dashboard`, or
  `/marketplace/moderation`) is redirected to `/marketplace`, and `AppSidebar` (now purely the
  internal tool's nav — see below) never renders for them. This runs in the browser off a Pinia
  store, so treat it as UX, never as a boundary. `/marketplace` itself is login-only like the rest
  of the marketplace app — deliberately *not* in `PUBLIC_PATHS`, and explicitly excluded from the
  CMS-candidate catch-all (`CLOSED_TOP_LEVEL_PATHS`) so that catch-all can't accidentally open it
  back up to signed-out visitors.
- `apps/web/server/middleware/require-super-admin.ts` decides *access*. Every `/api/v1/**` path that
  isn't `/api/v1/auth/**`, `/api/v1/marketplace/**`, `/api/v1/content/**`, `/api/v1/uploads/**`,
  `/api/v1/workspace` or `/api/v1/feedback` (the exact path, POST-only handler) requires
  `is_platform_admin` and 403s otherwise. It's an allowlist on purpose: **a new automation route is
  protected the moment it exists**, and forgetting to opt in fails closed. New marketplace/public-content
  routes need no thought — they sit under an allowed prefix and keep doing their own `requireAuth`
  (or stay fully public, for reads).

`isPlatformAdmin` rides along on the login/signup responses as well as `/auth/me`, so the route
middleware can place a user the instant login resolves instead of after the next page load. Signing
up never grants it. `login.vue`/`signup.vue` route explicitly to `/dashboard` (super admin) or
`/marketplace` (everyone else) after a successful auth call — `/` is public now, so it can't be
used as a "push here and let the middleware sort it out" landing spot the way the old admin-gated
`/` could.

`AppSidebar` (used by `layouts/default.vue`) is admin-only nav now, not a dual-purpose
marketplace+admin sidebar — every page behind that layout is admin-gated, so the marketplace's
own nav lives in `layouts/marketplace.vue` instead. `AppSidebar` keeps one shortcut link over to
`/marketplace` for an admin who wants to check the product. Neither shell's brand mark links to
`/`: a signed-in user is bounced off it, so they point at `/dashboard` and `/marketplace`
respectively.

**Search-engine visibility is part of the feature, not a nice-to-have, and it's data, not a fixed
allowlist.** `/` (the home page) is always indexable; its nav, footer and every section's copy come
from `site_settings` (`apps/web/server/utils/settings.ts`), edited by a super admin from `/content`'s
Navigation/Footer/Home page tabs — not hardcoded. Beyond that, a super admin manages static pages and
blog posts from `/content`'s Pages & posts tab (`cms_pages`, `apps/web/server/utils/cms.ts`), each
with two independent switches: `is_public` (reachable signed out, at `/<slug>` or `/blog/<slug>`)
and `is_indexable` (additionally crawlable/indexable; requires `is_public`, enforced by a DB
`CHECK`). `resolveCmsIndexability()` in `cms.ts` is the single query both `robots-tag.ts` (the
header, including for `/api/v1/content/**` JSON routes) and `robots.txt.get.ts` (the dynamically
generated Allow list) call — they must not diverge. The marketplace app
(`/marketplace`, `/marketplace/mine`, `/marketplace/inbox`, `/marketplace/moderation`) is login-gated and
default to `X-Robots-Tag: noindex, nofollow`; a non-CMS, non-home path still defaults to
noindex/login-gated exactly as before.

### Feedback is platform-level, not tenant-scoped
`db/migrations/016_feedback.sql` + `apps/web/app/components/FeedbackButton.vue` (the widget on
every page, mounted once per layout) + `apps/web/app/components/DashboardFeedback.vue` (the
Feedback section of `/dashboard`, the only place it's read).

The widget renders on all four layouts, including `public.vue` and `blank.vue`, so **the submit
endpoint has to accept signed-out callers** — `/api/v1/feedback` is on `OPEN_EXACT` in
`require-super-admin.ts` by *exact path*, which is what keeps `feedback/list` and
`feedback/status` admin-only by falling through to the gate. `getSessionUser`, not `requireAuth`:
a session is used when there is one, never required, which is why `workspace_id`/`user_id` are
nullable provenance columns (`ON DELETE SET NULL` — a closed account's bug report is still a bug
report) rather than the tenant filter they are everywhere else. Being open, the endpoint throttles
per sender on a hashed IP; that hash exists for nothing else.

The widget styles itself from the harbor tokens rather than the shared `.btn`/`.card` classes,
because `layouts/public.vue` redefines those inside `.harbor-shell` and a widget built from them
would render differently depending on which shell it appeared in.

### `backlinks` vs `referring_domains`
`referring_domains` (one row per referring domain per project) is the primary analysis/scoring unit and
stays small. `backlinks` stores only a bounded working set per project (top-N by rank + anything that
trips a toxicity rule + new/lost-in-window), capped by `projects.backlink_cap` (default 250k) — full
profiles are re-fetched from the provider on demand rather than stored in full. Dedup via a hashed
`link_hash` column, never by indexing full URLs.

### Frontend
Nuxt 4 with SSR enabled (the old `ssr: false` static-SPA setup was a cPanel/Passenger workaround and no
longer applies). `apps/web/app/` follows Nuxt 4's `app/` source-directory convention
(`app/pages`, `app/layouts`, `app/components`, `app/stores`, `app/middleware`); `server/api/**` under
`apps/web/server/` is the API, sharing the same deploy as the frontend via Nitro's `cloudflare_pages`
preset.

### Swappable infrastructure
Host-specific dependencies (`Queue`, `MailTransport`, `Cache`, `Storage`, `Lock`) sit behind interfaces
with a current adapter — see ARCHITECTURE §9. This isn't cPanel-era caution kept out of habit: the
Cloudflare Pages + one-VPS shape isn't guaranteed to be final either, and the interfaces are what make a
later change (e.g. splitting the worker into several, or moving it to a container platform) an adapter
swap instead of a rewrite.
