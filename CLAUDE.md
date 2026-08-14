# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Anchorhat LinkOps: backlink analysis, quality/toxicity scoring, link prospecting, and outreach.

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
in request handlers.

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
