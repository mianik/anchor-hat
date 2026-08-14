# Anchorhat LinkOps

Backlink analysis · quality & toxicity scoring · link prospecting · outreach.

**Nuxt 4 (SSR + Nitro API) · Node.js 20+ (TypeScript, ESM) · Postgres**

Full design rationale: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)

---

## Layout

```
apps/
  web/            Nuxt 4 app — frontend + Nitro server routes (server/api/**) as one deployable
packages/
  core/
    src/scoring/  quality + toxicity engine (pure, no I/O, tested)
    src/queue/    Postgres-backed job queue
    src/providers/ DataForSEO + Hunter.io clients, with spend tracking
workers/          persistent Node.js worker — runs continuously on a VPS
db/migrations/    versioned SQL (Postgres)
deploy/           Cloudflare Pages + VPS worker deployment notes
docs/             architecture
```

## Where things run

**Frontend + API on Cloudflare Pages, worker on a VPS.** Cloudflare's edge is a great fit for the
Nuxt app and the thin API (`server/api/**` via Nitro) — auth, reads, enqueueing jobs. It's a bad fit for
long DataForSEO calls, IMAP polling, and SMTP sending, which need a real Node.js runtime and raw
sockets. So those run as a small persistent worker process on a VPS instead, talking to the same
Postgres database. See `docs/ARCHITECTURE.md` §1 for the reasoning.

**The scoring engine is pure and has no I/O.**
`scoreLink(link, project)` takes plain objects and returns a score plus the flags that produced it.
That means it's testable without a database, re-runnable over stored rows for free when weights change,
and unaffected by whatever the deployment target ends up being.

## Cost control is a feature

DataForSEO bills $0.024/request + $0.000036/row. A 100k-backlink profile costs about **$6.00** per full
pull — re-pulling weekly across projects is what quietly destroys margin.

So: every provider call writes to `api_usage` *before* its response is consumed, workspaces carry a hard
`credit_cap_usd`, and the job leaser refuses to hand out paid work to a workspace over cap. Use
`timeseries_new_lost_summary` (one cheap call) to detect whether a profile actually changed before
spending on a re-pull.

## Local development

```bash
npm install
cp .env.example .env                        # fill in DB + provider credentials
docker compose up -d                         # local Postgres
npm run migrate                              # apply db/migrations/*.sql
npm run test:core                            # scoring engine — no DB or network needed
```

Frontend + API (Nuxt dev server, includes `server/api/**`):
```bash
cd apps/web && npm install && npm run dev
```

Worker (background jobs — needs the DB from above):
```bash
npm run worker
```

## Deploy

```bash
npm run build                                # apps/web → Nuxt build with the cloudflare_pages preset
```

| Artifact | Destination |
|---|---|
| `apps/web` build output | Cloudflare Pages (connect the repo, or `wrangler pages deploy`) |
| `db/migrations/*` | run once per deploy, against the Neon/Supabase Postgres instance |
| `workers/` (compiled) | VPS, run under pm2 or a systemd unit, restarts on crash |

Secrets go in Cloudflare Pages' environment variables (web/API) and the VPS's `.env` (worker) — never
in the repo.

## Build order

1. Foundation — migrations, auth, workspaces, queue, cost tracking
2. Ingest — DataForSEO client, projects, referring domains
3. **Scoring — engine, rules, review queue, disavow export** ← the defensible part
4. Prospecting — intersection queries, opportunity ranking
5. Contacts — Hunter.io enrichment + verification
6. Outreach — sequences, sending, IMAP reply detection
7. Hardening — quotas, billing, rate limits, observability

Ship 1–3 before touching outreach.
