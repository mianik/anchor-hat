# Deploying

Two independent deploys — see `docs/ARCHITECTURE.md` §1 for why they're split.

## Web + API → Cloudflare Pages

Nuxt's `cloudflare_pages` Nitro preset builds the frontend and `apps/web/server/api/**` as one
deployable unit.

1. Connect the repo in the Cloudflare dashboard (Workers & Pages → Create → Pages → Connect to Git),
   or deploy manually with `wrangler pages deploy` after building.
2. Build settings:
   - Build command: `npm run build:web` (from the repo root) or `npm run build` inside `apps/web`
   - Build output directory: `apps/web/.output/public`
   - Root directory: `apps/web` (if building from within Pages' own checkout instead of CI)
3. Environment variables (Pages → Settings → Environment variables) — see `.env.example` for the
   full list. At minimum: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `JWT_SECRET`,
   `ENCRYPTION_KEY`.
4. Database access: Cloudflare Pages Functions run on Workers, which can't hold a raw TCP pool the
   way `apps/web/server/utils/db.ts` does today. Before deploying for real, put
   [Hyperdrive](https://developers.cloudflare.com/hyperdrive/) in front of the Postgres instance
   (Neon/Supabase) and point `DB_HOST`/`DB_PORT` at the Hyperdrive binding instead of connecting
   directly.
5. CMS image uploads (`/content` dashboard — see `apps/web/server/utils/storage.ts`): bind an R2
   bucket named `CMS_UPLOADS` to the Pages project (Settings → Functions → R2 bucket bindings).
   Without it, `putUpload`/`getUpload` fall back to the local-disk adapter, which has no durable
   storage on Workers — uploads would silently vanish on the next deploy.

## Worker → VPS

The worker (`workers/run.ts`) is a persistent Node.js process — it does not run on Cloudflare.

```bash
git clone <repo> /opt/anchorhat-linkops
cd /opt/anchorhat-linkops
npm install --omit=dev
npm run build:api
cp .env.example .env   # fill in production values, never commit this file
```

Then install `deploy/anchorhat-worker.service` (systemd) — copy it to
`/etc/systemd/system/`, adjust `User`/`WorkingDirectory` if needed, and:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now anchorhat-worker
journalctl -u anchorhat-worker -f   # logs
```

Prefer pm2 instead of systemd? `pm2 start dist/workers/run.js --name anchorhat-worker -- --queue=default`
works the same way — the graceful-shutdown and advisory-lock behavior in `workers/run.ts` doesn't
care which process manager restarts it.

## Database migrations

Run once per deploy, from wherever you have `DATABASE_URL`/`DB_*` env vars pointed at the
production Postgres instance (CI, or manually from the VPS):

```bash
npm run migrate
```
