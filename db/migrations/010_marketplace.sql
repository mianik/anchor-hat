-- Marketplace: site owners list sites that accept guest posts, link buyers post what they
-- need, and the two sides talk in-platform.
--
-- **This is the one deliberately cross-tenant part of the schema.** Everywhere else,
-- workspace_id is a filter — a row belongs to a workspace and nobody outside it ever reads it
-- (see 001_init.sql's conventions). Here workspace_id is *ownership provenance*: a listing is
-- authored by one workspace and browsed by all of them. So the indexes below lead with
-- `status`, not `workspace_id`, because the hot query is "every approved listing", not "this
-- workspace's listings".
--
-- The safety property that replaces tenant filtering is the status gate: a row is visible to
-- other workspaces only in status 'approved', and every read path goes through
-- apps/web/server/utils/marketplace.ts rather than hand-rolling that predicate per route.
--
-- Nothing here is search-engine visible. The browse pages are login-gated, robots.txt-denied
-- and noindex'd (see apps/web/server/middleware/robots-tag.ts) — only the /marketplace
-- landing page is public and indexable.

-- Moderation is a platform-level power, not a workspace role: workspace_members.role says
-- what you can do inside *your* workspace, which is exactly the wrong scope for approving
-- someone else's listing. Grant it by hand:
--   UPDATE users SET is_platform_admin = true WHERE email = 'you@example.com';
ALTER TABLE users ADD COLUMN is_platform_admin BOOLEAN NOT NULL DEFAULT false;

-- ---------------------------------------------------------------------------
-- Supply side: "my site accepts guest posts"
-- ---------------------------------------------------------------------------

CREATE TABLE marketplace_listings (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id    BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by      BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,

  domain          VARCHAR(255) NOT NULL,          -- normalized: lowercase, no scheme/www
  site_url        TEXT         NOT NULL,
  title           VARCHAR(160) NOT NULL,
  description     TEXT         NULL,
  categories      JSONB        NOT NULL DEFAULT '[]'::jsonb,  -- array of slugs
  language        VARCHAR(12)  NULL,
  country         CHAR(2)      NULL,

  -- Self-reported metrics. Deliberately NOT the scoring engine's numbers: those are computed
  -- from a paid provider pull against a project the seller doesn't own. Treated as claims,
  -- labelled as such in the UI, and never fed into packages/core/src/scoring.
  monthly_traffic INT          NULL,
  domain_rating   SMALLINT     NULL CHECK (domain_rating BETWEEN 0 AND 100),

  accepts         VARCHAR(16)  NOT NULL DEFAULT 'guest_post'
                    CHECK (accepts IN ('guest_post','link_insert','both')),
  link_type       VARCHAR(12)  NOT NULL DEFAULT 'dofollow'
                    CHECK (link_type IN ('dofollow','nofollow','either')),
  price_usd       NUMERIC(10,2) NULL,             -- NULL = free / negotiable, not "$0"
  turnaround_days SMALLINT     NULL,
  max_links       SMALLINT     NULL,
  sample_url      TEXT         NULL,
  guidelines      TEXT         NULL,

  -- 'pending' on create *and* after a material edit — an approved listing whose owner rewrites
  -- the offer is an unreviewed listing again. 'paused' is the owner's own off switch and keeps
  -- its approval (unpausing does not re-queue it).
  status          VARCHAR(16)  NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected','paused')),
  review_note     VARCHAR(500) NULL,
  reviewed_by     BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ  NULL,
  approved_at     TIMESTAMPTZ  NULL,              -- first approval; drives browse ordering

  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  -- A workspace lists a given site once.
  CONSTRAINT uq_ml_ws_domain UNIQUE (workspace_id, domain)
);

-- ...and platform-wide, only one workspace can hold the *approved* listing for a domain.
-- Partial, so two workspaces may both have a pending claim on the same site — moderation is
-- what decides which is the real owner, rather than first-to-submit squatting the domain.
CREATE UNIQUE INDEX uq_ml_domain_approved ON marketplace_listings (domain) WHERE status = 'approved';

CREATE INDEX idx_ml_browse     ON marketplace_listings (status, approved_at DESC);
CREATE INDEX idx_ml_owner      ON marketplace_listings (workspace_id, status, created_at DESC);
CREATE INDEX idx_ml_price      ON marketplace_listings (status, price_usd);
CREATE INDEX idx_ml_categories ON marketplace_listings USING GIN (categories);
CREATE TRIGGER trg_marketplace_listings_updated_at BEFORE UPDATE ON marketplace_listings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Demand side: "I'm looking for backlinks like this"
-- ---------------------------------------------------------------------------

CREATE TABLE marketplace_requests (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id    BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  created_by      BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,

  title           VARCHAR(160) NOT NULL,
  description     TEXT         NULL,
  target_domain   VARCHAR(255) NULL,              -- may stay private; the URL is optional too
  target_url      TEXT         NULL,
  categories      JSONB        NOT NULL DEFAULT '[]'::jsonb,
  anchor_examples JSONB        NOT NULL DEFAULT '[]'::jsonb,
  language        VARCHAR(12)  NULL,
  country         CHAR(2)      NULL,

  link_type       VARCHAR(12)  NOT NULL DEFAULT 'dofollow'
                    CHECK (link_type IN ('dofollow','nofollow','either')),
  quantity        SMALLINT     NULL,
  min_domain_rating   SMALLINT NULL CHECK (min_domain_rating BETWEEN 0 AND 100),
  min_monthly_traffic INT      NULL,
  budget_min_usd  NUMERIC(10,2) NULL,
  budget_max_usd  NUMERIC(10,2) NULL,
  deadline        DATE         NULL,

  -- 'closed' is the buyer's own "I got what I needed" — distinct from 'rejected', which is a
  -- moderator's verdict, so a closed request doesn't look like it broke a rule.
  status          VARCHAR(16)  NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending','approved','rejected','closed')),
  review_note     VARCHAR(500) NULL,
  reviewed_by     BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at     TIMESTAMPTZ  NULL,
  approved_at     TIMESTAMPTZ  NULL,

  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT ck_mr_budget CHECK (
    budget_min_usd IS NULL OR budget_max_usd IS NULL OR budget_max_usd >= budget_min_usd
  )
);
CREATE INDEX idx_mr_browse     ON marketplace_requests (status, approved_at DESC);
CREATE INDEX idx_mr_owner      ON marketplace_requests (workspace_id, status, created_at DESC);
CREATE INDEX idx_mr_categories ON marketplace_requests USING GIN (categories);
CREATE TRIGGER trg_marketplace_requests_updated_at BEFORE UPDATE ON marketplace_requests
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Messaging
-- ---------------------------------------------------------------------------

-- A thread is always anchored to a listing or a request, and always has exactly two sides:
-- `owner` (whoever posted the subject) and `initiator` (whoever reached out). Two sides rather
-- than a participant table because the marketplace conversation *is* a negotiation between a
-- buyer and a seller — a group chat would be a different product.
--
-- subject_id has no FK: it's polymorphic over two tables. The subject is validated in the API
-- (utils/marketplace.ts loadSubject) before a thread is opened, and subject_title is snapshotted
-- so rendering an inbox stays a single query and a deleted subject leaves a readable history.
CREATE TABLE marketplace_threads (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subject_type    VARCHAR(12)  NOT NULL CHECK (subject_type IN ('listing','request')),
  subject_id      BIGINT       NOT NULL,
  subject_title   VARCHAR(200) NOT NULL,

  owner_workspace_id     BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  initiator_workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  initiator_user_id      BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,

  status          VARCHAR(12)  NOT NULL DEFAULT 'open'
                    CHECK (status IN ('open','archived')),
  message_count   INT          NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
  -- Per-side read cursors instead of a per-message read flag: unread counts are the only thing
  -- the UI asks for, and a timestamp answers that without a row per message per reader.
  owner_last_read_at     TIMESTAMPTZ NULL,
  initiator_last_read_at TIMESTAMPTZ NULL,

  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  -- One thread per (subject, interested workspace) — a second "contact" click reopens the
  -- existing conversation instead of forking it.
  CONSTRAINT uq_mt_subject_initiator UNIQUE (subject_type, subject_id, initiator_workspace_id),
  CONSTRAINT ck_mt_two_sides CHECK (owner_workspace_id <> initiator_workspace_id)
);
CREATE INDEX idx_mt_owner     ON marketplace_threads (owner_workspace_id, last_message_at DESC);
CREATE INDEX idx_mt_initiator ON marketplace_threads (initiator_workspace_id, last_message_at DESC);
CREATE INDEX idx_mt_subject   ON marketplace_threads (subject_type, subject_id);
CREATE TRIGGER trg_marketplace_threads_updated_at BEFORE UPDATE ON marketplace_threads
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE marketplace_messages (
  id                  BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  thread_id           BIGINT NOT NULL REFERENCES marketplace_threads(id) ON DELETE CASCADE,
  sender_workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sender_user_id      BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  body                TEXT   NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_mm_thread ON marketplace_messages (thread_id, created_at);
