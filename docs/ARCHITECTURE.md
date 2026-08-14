# Anchorhat LinkOps — Architecture

Backlink analysis, quality/toxicity scoring, link prospecting, and outreach — as a multi-tenant SaaS.

**Stack:** Nuxt 4 (SSR, Nitro server routes as the API) · Node.js 20+ (TypeScript, ESM) · Postgres ·
optional Python service
**Target host:** Cloudflare Pages (frontend + API, via Nitro's `cloudflare_pages` preset) for the
request/response path; a small persistent Node.js worker on a VPS for everything asynchronous.

---

## 1. Where each part runs, and why

There is no shared-hosting constraint anymore — this project does not run on cPanel. That changes the
design in one important way from earlier drafts: **the API and the async worker are two different kinds
of process, deployed to two different places, on purpose:**

1. **Nuxt + Nitro on Cloudflare Pages** serves the SPA/SSR frontend and the API (`server/api/**`) as one
   deployable unit, on Cloudflare's edge network. This is request/response work: auth, reads, enqueueing
   jobs. It must stay fast and stateless — Workers-style runtimes are not the place for a 30-second
   DataForSEO call or an IMAP poll.
2. **A persistent Node.js worker on a VPS** does everything that's slow, stateful, or needs a raw TCP
   socket the edge runtime doesn't give you: DataForSEO/Hunter.io calls, the scoring batch job, SMTP
   sending, IMAP polling for replies. It runs continuously (pm2 or a systemd unit), not as a cron tick —
   there's no host reaping it anymore, so the worker can hold a long-lived DB connection pool and just
   loop.

Both sides talk to the same Postgres database. The job queue table is the handoff point: the API
enqueues, the worker leases and executes. Nothing about that contract changed when cPanel went away —
only *where* the two ends of it run.

### Why this split instead of "everything on Cloudflare" or "everything on the VPS"

- Cloudflare Workers/Pages Functions have CPU-time limits and, more importantly, no dependable support
  for the raw sockets IMAP and some MySQL/Postgres drivers want. Outreach and ingest need a real Node.js
  runtime.
- Putting everything on the VPS instead would work, but throws away Cloudflare's edge network for the
  part that actually benefits from it — the frontend and read-heavy API calls.
- The interfaces below (`Queue`, `MailTransport`, `Cache`, `Storage`, `Lock`) keep this swappable. If the
  worker later needs to become several workers, or move to a container platform, the API side doesn't
  change.

---

## 2. Data sources

| Purpose | Provider | Cost model | Notes |
|---|---|---|---|
| Backlink index | **DataForSEO Backlinks API** | $0.024/request + $0.000036/row, ≤1000 rows/req | **Live-only** — no task_post/task_get. 2000 req/min. |
| Spam scores | DataForSEO `bulk_spam_score` | same | Up to 1000 targets per call — always batch. |
| Prospecting | DataForSEO `competitors`, `domain_intersection`, `page_intersection` | same | The link-opportunity engine. |
| Contact discovery | **Hunter.io** `domain-search`, `email-finder`, `email-verifier` | 1 credit/call, 15 req/s | `discover` endpoint is free. |
| Sending | ESP (transactional/marketing) via SMTP or API | — | See §7 deliverability notes. |

**Cost control is a first-class feature, not an afterthought.** Every provider call is written to
`api_usage` with its computed cost before the response is used. Workspaces have hard credit caps; the
worker refuses to lease paid jobs for a workspace over budget. Without this, one recursive crawl of a
2M-backlink domain is a surprise invoice.

### Reference cost
A 100k-backlink profile = 100 requests × $0.024 + 100k rows × $0.000036 = **$2.40 + $3.60 ≈ $6.00**
per full pull. Re-pulling weekly per project is the thing that quietly kills margin — use
`timeseries_new_lost_summary` (1 cheap call) to detect change, and only do a full pull when it moves.

---

## 3. Component map

```
Browser
  └── Nuxt 4 (SSR)              (Cloudflare Pages, edge)
        │ JWT (access 15m / refresh 30d, httpOnly cookie)
        ▼
  Nitro server routes           (server/api/**, same deploy as the frontend)
        │ REST-ish /api/v1 — thin: validate → enqueue → read
        ▼
     Postgres  ◄──── jobs table (queue) ────┐
        ▲                                    │
        │                                    │
  VPS worker (persistent Node.js process) ───┘
    ├── ingest    → DataForSEO
    ├── score     → pure CPU, no network
    ├── enrich    → Hunter.io
    ├── outreach  → SMTP send
    └── inbox     → IMAP poll, reply/bounce detection
        │
        └── (optional) Python analysis service — relevance/TF-IDF, anomaly detection
```

The API **never** calls a paid provider inline. It enqueues and returns `202` with a job id. This keeps
request latency predictable on the edge and makes every paid call retryable and auditable.

---

## 4. Data model

Full DDL: [`db/migrations/001_init.sql`](../db/migrations/001_init.sql) (Postgres).

### Multi-tenancy
Every tenant-scoped table carries `workspace_id` as the **leading column of every index**. All queries
go through a repository layer that injects `workspace_id` — no raw tenant-scoped SQL in handlers.
Composite PKs are `(workspace_id, id)` where practical so range scans stay tenant-local.

### The `backlinks` table is the scaling risk
Backlink profiles are large and mostly worthless — the long tail of scraper sites tells you nothing.
Storage policy:

- **`referring_domains` is the primary analysis unit.** One row per referring domain per project.
  This is what you score, disavow, and act on. It stays small (thousands, not millions).
- **`backlinks` stores a bounded working set** per project: top N by `rank` plus every link that
  trips a toxicity rule plus everything new/lost in the retention window. Default cap 250k/project,
  configurable. Full profiles stay in the provider and are re-fetched on demand.
- Dedup via `link_hash BYTEA` = `digest(url_from || '|' || url_to, 'md5')` with a unique index.
  Indexing two long URL columns directly is what makes these tables unusable.
- URLs stored as `VARCHAR(768)` + overflow to `TEXT` only when longer (rare) — kept from the original
  MySQL prefix-index limit as a sane cap, not a Postgres requirement.

### Job queue on Postgres
```sql
SELECT id FROM jobs
 WHERE status = 'queued' AND run_after <= now()
 ORDER BY priority DESC, run_after
 LIMIT 50
 FOR UPDATE SKIP LOCKED;     -- Postgres 9.5+ — same clause as MySQL 8, no change needed
```
`SKIP LOCKED` gives safe concurrent leasing if the worker is ever scaled to multiple processes. Plus:
- `pg_advisory_lock` as an overlap guard for anything that must run single-flight.
- `lease_until` timestamps so a crashed worker's in-flight jobs are reclaimed automatically.
- `attempts` + exponential `run_after` backoff; `dead` status after `max_attempts`.

The worker no longer needs a wall-clock `--budget-ms` to dodge a host reaping it — that was purely a
cPanel workaround. It still processes in bounded batches and still handles `SIGTERM` gracefully (finish
or cleanly re-queue the in-flight job, then exit) so deploys and restarts don't lose work.

---

## 5. Quality scoring

Two scores, both **explainable**. A score you can't justify is useless when you're deciding whether to
disavow a link, so the engine emits weighted *reasons*, not just a number.

### Signals (all available in the DataForSEO `backlinks/live` response)

| Signal | Field | Reads as |
|---|---|---|
| Authority | `domain_from_rank` (0–1000), `page_from_rank` | Higher = better |
| Toxicity | `backlink_spam_score` (0–100) | Provider's own spam model |
| Link equity | `dofollow`, `is_indirect_link` | Redirect chains dilute |
| Dilution | `page_from_external_links` | >100 = link directory/farm |
| Placement | `semantic_location` (`article` ≫ `footer`/`nav`/`sidebar`) | Editorial vs boilerplate |
| Sitewide | `links_count`, `group_count` | High group_count = templated sitewide |
| Liveness | `page_from_status_code`, `is_broken`, `url_to_status_code` | Dead links are worth nothing |
| Real traffic | `ranked_keywords_info.page_from_keywords_count_top_10` | 0 ranked keywords + low rank = deindexed/PBN |
| Relevance | `page_from_language`, `domain_from_country`, `page_from_title` vs project topic | Off-topic links |
| Anchor risk | `anchor` | Exact-match commercial anchors from weak domains |
| Network | `domain_from_ip` C-class clustering (via `referring_networks`) | Many links, one subnet = PBN |
| Stability | `first_seen`, `last_seen`, `prev_seen` | Churny links = paid/unstable |

### Link Quality Score (0–100)
Weighted sum of normalized signals, then rule-based penalties. Implemented in
`packages/core/src/scoring/` as **pure functions with no I/O** — deterministic, unit-testable, and
re-runnable over stored data without spending a cent on API calls. This part of the codebase is entirely
unaffected by the cPanel → Cloudflare/VPS move; it never touched infrastructure.

Scoring config is **versioned and stored per workspace** (`scoring_profiles`). When you change weights,
existing scores keep their `profile_version` and are recomputed by a background job. Never silently
mutate historical scores.

### Toxicity rules → disavow
Rules are deterministic and each carries a severity. Anything reaching `severity >= high` on ≥2
independent rules is flagged `toxic`; a single `critical` rule flags immediately. Examples:

- `backlink_spam_score >= 60` → critical
- `page_from_external_links > 100 AND domain_from_rank < 150` → high (link farm)
- sitewide footer/sidebar dofollow, `group_count > 50` → high
- exact-match money anchor + `domain_from_rank < 100` → high
- 0 top-100 ranked keywords + `page_from_rank < 50` → high (deindexed/PBN)
- spam TLD allowlist-miss + rank < 100 → medium
- ≥10 referring domains sharing a C-class subnet → high (network)

**Nothing auto-disavows.** Flags land in a review queue with reasons; a human marks `confirmed_toxic` /
`false_positive`. False positives feed back as training data for weight tuning. Disavow export writes
Google's format (`domain:example.com`, `#` comments, ≤100k lines / 2MB).

---

## 6. Prospecting

The strongest signal for "who will link to me" is "who already links to people like me."

1. `backlinks/competitors` → who shares my backlink profile
2. `backlinks/domain_intersection` → domains linking to ≥2 competitors **but not to me** — this is
   the money query
3. Score each prospect with the *same* engine (a bad link is a bad link, whether you have it or not)
4. Rank by `relevance × authority × attainability`, where attainability is learned from your own
   historical reply/win rates by domain segment
5. Dedup against existing links, active campaigns, and a permanent do-not-contact list

---

## 7. Outreach — read this before building it

**Cold outreach needs real deliverability infrastructure**: a dedicated sending domain, DKIM/SPF/DMARC
you control, and a reputable ESP. Build the sending layer behind a `MailTransport` interface with an
SMTP adapter for dev and a real ESP adapter for production, on a **separate dedicated sending domain**
so a burn doesn't take your primary domain's deliverability with it.

Non-negotiables regardless of transport:
- Per-mailbox daily/hourly caps + randomized jitter between sends
- Warmup ramp for new mailboxes
- One-click unsubscribe (`List-Unsubscribe` header) and suppression list enforced at send time
- Bounce handling — hard bounce = permanent suppression
- Reply detection via IMAP poll: match `In-Reply-To`/`References` against stored `Message-ID`,
  plus a plus-addressed return path token as fallback
- Any reply immediately halts the remaining sequence for that prospect
- Full audit trail in `email_events`

Sequences are `campaign_steps` (delay + template); `campaign_targets` tracks per-prospect state.
Templates use a restricted variable set — no arbitrary code execution in templates.

IMAP polling and SMTP sending run on the VPS worker (§1) — Cloudflare's edge runtime is not a place to
hold a long-lived IMAP connection.

---

## 8. Where Python earns its place

Node handles everything transactional. Python is worth adding **only** for:
- Topical relevance (TF-IDF / embeddings between project topic and referring page content)
- Link velocity anomaly detection (negative SEO / paid-link spikes)
- Weight tuning from the human-reviewed false-positive corpus

Run it as a small internal HTTP service the VPS worker calls, not as in-process calls. Keep v1 pure
Node — add Python once you have enough reviewed data to make it meaningful.

---

## 9. Swappable infrastructure

Every environment-specific dependency sits behind an interface with a swappable adapter — this was
useful under cPanel's constraints and stays useful now, because "Cloudflare Pages + one VPS" is not
guaranteed to be the final shape either:

| Interface | Current adapter | Alternative |
|---|---|---|
| `Queue` | Postgres `jobs` table, polled by the VPS worker | Cloudflare Queues, BullMQ + Redis |
| `MailTransport` | SMTP (dev) / ESP API (prod) | Any ESP with an HTTP API |
| `Cache` | Postgres table or in-process | Redis, Cloudflare KV |
| `Storage` | local `storage/` on the VPS | S3-compatible (R2, S3) |
| `Lock` | Postgres `pg_advisory_lock` | Redis/Redlock |

Swapping = writing one adapter and changing config. No business logic touched. All SQL goes through
migrations (never manual edits), the scoring engine has no I/O so it's fully portable, and the frontend
is a normal Nuxt app with no host-specific assumptions baked in.

---

## 10. Deployment

```
web + api:  nuxt build (nitro preset: cloudflare_pages) → Cloudflare Pages, on push to main
db:         migrations run via CI (or manually) against Neon/Supabase Postgres
worker:     persistent Node.js process on a VPS, run under pm2 or a systemd unit, restarts on crash/deploy
```

Secrets: Cloudflare Pages environment variables for the web/API side; a `.env` (not committed) for the
VPS worker. Provider API keys and mailbox passwords in the DB are encrypted at rest (AES-256-GCM, key
from env, different key material per environment).

---

## 11. Build order

1. **Foundation** — migrations, auth, workspaces, job queue, `api_usage` cost tracking
2. **Ingest** — DataForSEO client with retry/backoff/budget guard; projects; referring domains
3. **Scoring** — pure scoring engine + rules + review queue + disavow export ← *the actual product*
4. **Prospecting** — intersection queries, prospect ranking
5. **Contacts** — Hunter.io enrichment, verification, suppression
6. **Outreach** — templates, sequences, sending, IMAP reply detection
7. **Hardening** — quotas, billing, rate limits, observability

Ship 1–3 before touching outreach. Scoring is the defensible part; outreach is a commodity that a
dozen tools already do well.
