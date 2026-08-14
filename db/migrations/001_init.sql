-- Anchorhat LinkOps — initial schema
-- Postgres 14+ (FOR UPDATE SKIP LOCKED is supported since 9.5; identity columns since 10).
--
-- Conventions:
--   * every tenant-scoped table leads its indexes with workspace_id
--   * enums are VARCHAR + CHECK, not native Postgres ENUM types — adding a value later is
--     an ALTER TABLE ... DROP/ADD CONSTRAINT, not the awkward ALTER TYPE dance
--   * dedup via BYTEA MD5 hashes, never by indexing full URLs
--   * timestamps are TIMESTAMPTZ, always written/read as UTC
--   * "updated_at" columns are maintained by the set_updated_at() trigger below, since
--     Postgres has no MySQL-style "ON UPDATE CURRENT_TIMESTAMP" column option

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- digest()/gen_random_uuid(), used ad hoc in queries

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ---------------------------------------------------------------------------
-- Tenancy & identity
-- ---------------------------------------------------------------------------

CREATE TABLE workspaces (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name            VARCHAR(120)    NOT NULL,
  slug            VARCHAR(120)    NOT NULL,
  plan            VARCHAR(40)     NOT NULL DEFAULT 'free',
  -- hard spend ceiling; the job runner refuses paid work above this
  credit_cap_usd  NUMERIC(10,4)   NOT NULL DEFAULT 25.0000,
  credit_used_usd NUMERIC(10,4)   NOT NULL DEFAULT 0.0000,
  credit_period_start DATE        NOT NULL,
  status          VARCHAR(16)     NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active','suspended','deleted')),
  created_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_workspaces_slug UNIQUE (slug)
);
CREATE TRIGGER trg_workspaces_updated_at BEFORE UPDATE ON workspaces
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE users (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email          VARCHAR(255)    NOT NULL,
  password_hash  VARCHAR(255)    NULL,           -- null when SSO-only
  name           VARCHAR(120)    NULL,
  email_verified_at TIMESTAMPTZ  NULL,
  mfa_secret_enc BYTEA           NULL,
  last_login_at  TIMESTAMPTZ     NULL,
  status         VARCHAR(16)     NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','suspended','deleted')),
  created_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_users_email UNIQUE (email)
);
CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE workspace_members (
  workspace_id BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role         VARCHAR(16) NOT NULL DEFAULT 'member'
                 CHECK (role IN ('owner','admin','member','viewer')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX idx_wm_user ON workspace_members (user_id);

CREATE TABLE refresh_tokens (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash   BYTEA       NOT NULL,             -- SHA-256 of the opaque token
  user_agent   VARCHAR(255) NULL,
  ip           BYTEA       NULL,
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_rt_hash UNIQUE (token_hash)
);
CREATE INDEX idx_rt_user ON refresh_tokens (user_id, expires_at);

-- ---------------------------------------------------------------------------
-- Projects (one target domain each)
-- ---------------------------------------------------------------------------

CREATE TABLE projects (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id   BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name           VARCHAR(160)    NOT NULL,
  target         VARCHAR(255)    NOT NULL,       -- domain, subdomain or URL
  target_type    VARCHAR(16)     NOT NULL DEFAULT 'domain'
                   CHECK (target_type IN ('domain','subdomain','url')),
  -- topical context used for relevance scoring
  topic_keywords JSONB           NULL,
  country        CHAR(2)         NULL,
  language       VARCHAR(12)     NULL,
  -- storage policy: cap on retained rows in `backlinks`
  backlink_cap   INT             NOT NULL DEFAULT 250000,
  scoring_profile_id BIGINT      NULL,
  last_synced_at TIMESTAMPTZ     NULL,
  status         VARCHAR(16)     NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','paused','deleted')),
  created_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_projects_ws_target UNIQUE (workspace_id, target)
);
CREATE INDEX idx_projects_ws_status ON projects (workspace_id, status);
CREATE TRIGGER trg_projects_updated_at BEFORE UPDATE ON projects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Snapshot of profile-level metrics over time (from backlinks/summary + timeseries)
CREATE TABLE project_snapshots (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id       BIGINT NOT NULL,
  project_id         BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  captured_on        DATE            NOT NULL,
  backlinks_total    BIGINT          NOT NULL DEFAULT 0,
  referring_domains  INT             NOT NULL DEFAULT 0,
  referring_ips      INT             NOT NULL DEFAULT 0,
  referring_subnets  INT             NOT NULL DEFAULT 0,
  dofollow_count     BIGINT          NOT NULL DEFAULT 0,
  broken_backlinks   INT             NOT NULL DEFAULT 0,
  target_rank        SMALLINT        NULL,        -- DataForSEO rank 0..1000
  new_backlinks      INT             NOT NULL DEFAULT 0,
  lost_backlinks     INT             NOT NULL DEFAULT 0,
  toxic_domains      INT             NOT NULL DEFAULT 0,
  avg_quality_score  NUMERIC(5,2)    NULL,
  raw                JSONB           NULL,
  created_at         TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_snap UNIQUE (workspace_id, project_id, captured_on)
);

-- ---------------------------------------------------------------------------
-- Referring domains — the primary analysis unit
-- ---------------------------------------------------------------------------

CREATE TABLE referring_domains (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id       BIGINT NOT NULL,
  project_id         BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  domain             VARCHAR(255)    NOT NULL,
  domain_hash        BYTEA           NOT NULL,    -- digest(domain, 'md5')
  tld                VARCHAR(24)     NULL,

  -- provider metrics
  domain_rank        SMALLINT        NULL,        -- 0..1000
  spam_score         SMALLINT        NULL,        -- 0..100
  backlinks_count    INT             NOT NULL DEFAULT 0,
  dofollow_count     INT             NOT NULL DEFAULT 0,
  first_seen         TIMESTAMPTZ     NULL,
  last_seen          TIMESTAMPTZ     NULL,
  country            CHAR(2)         NULL,
  language           VARCHAR(12)     NULL,
  platform_type      JSONB           NULL,
  ip                 BYTEA           NULL,
  subnet_c           BYTEA           NULL,         -- first 3 octets, for PBN clustering

  -- computed
  quality_score      NUMERIC(5,2)    NULL,        -- 0.00..100.00
  relevance_score    NUMERIC(5,2)    NULL,
  toxicity_score     NUMERIC(5,2)    NULL,
  scoring_profile_version INT        NULL,
  scored_at          TIMESTAMPTZ     NULL,

  -- human review
  review_status      VARCHAR(16)     NOT NULL DEFAULT 'unreviewed'
                       CHECK (review_status IN ('unreviewed','confirmed_toxic','false_positive','whitelisted','watch')),
  reviewed_by        BIGINT          NULL,
  reviewed_at        TIMESTAMPTZ     NULL,
  review_note        VARCHAR(500)    NULL,

  link_status        VARCHAR(16)     NOT NULL DEFAULT 'live'
                       CHECK (link_status IN ('live','lost','broken')),
  created_at         TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ     NOT NULL DEFAULT now(),

  CONSTRAINT uq_rd UNIQUE (workspace_id, project_id, domain_hash)
);
CREATE INDEX idx_rd_quality  ON referring_domains (workspace_id, project_id, quality_score);
CREATE INDEX idx_rd_review   ON referring_domains (workspace_id, project_id, review_status);
CREATE INDEX idx_rd_toxicity ON referring_domains (workspace_id, project_id, toxicity_score);
CREATE INDEX idx_rd_subnet   ON referring_domains (workspace_id, project_id, subnet_c);
CREATE TRIGGER trg_referring_domains_updated_at BEFORE UPDATE ON referring_domains
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Backlinks — bounded working set (see ARCHITECTURE.md §4)
-- ---------------------------------------------------------------------------

CREATE TABLE backlinks (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id       BIGINT NOT NULL,
  project_id         BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  referring_domain_id BIGINT NOT NULL REFERENCES referring_domains(id) ON DELETE CASCADE,

  link_hash          BYTEA           NOT NULL,    -- digest(url_from || '|' || url_to, 'md5')
  url_from           VARCHAR(768)    NOT NULL,
  url_from_overflow  TEXT            NULL,        -- only when the real URL exceeds 768
  url_to             VARCHAR(768)    NOT NULL,
  domain_from        VARCHAR(255)    NOT NULL,

  -- link properties
  anchor             VARCHAR(512)    NULL,
  item_type          VARCHAR(24)     NULL,        -- anchor | image | redirect | canonical | meta
  dofollow           BOOLEAN         NOT NULL DEFAULT true,
  is_indirect_link   BOOLEAN         NOT NULL DEFAULT false,
  semantic_location  VARCHAR(48)     NULL,        -- article | section | footer | nav | aside ...
  attributes         JSONB           NULL,        -- rel values: sponsored, ugc, noopener...

  -- referring page signals
  page_from_rank         SMALLINT    NULL,
  domain_from_rank       SMALLINT    NULL,
  backlink_spam_score    SMALLINT    NULL,
  page_from_external_links INT       NULL,
  page_from_internal_links INT       NULL,
  page_from_status_code  SMALLINT    NULL,
  page_from_language     VARCHAR(12) NULL,
  page_from_title        VARCHAR(512) NULL,
  page_from_size         INT         NULL,
  kw_top3                INT         NULL,
  kw_top10               INT         NULL,
  kw_top100              INT         NULL,

  -- target-side
  url_to_status_code     SMALLINT    NULL,
  url_to_spam_score      SMALLINT    NULL,
  is_broken              BOOLEAN     NOT NULL DEFAULT false,

  -- sitewide detection
  links_count            INT         NULL,
  group_count            INT         NULL,

  -- lifecycle
  first_seen             TIMESTAMPTZ NULL,
  prev_seen              TIMESTAMPTZ NULL,
  last_seen              TIMESTAMPTZ NULL,
  is_new                 BOOLEAN     NOT NULL DEFAULT false,
  is_lost                BOOLEAN     NOT NULL DEFAULT false,

  -- computed
  quality_score          NUMERIC(5,2) NULL,
  toxicity_score         NUMERIC(5,2) NULL,
  scoring_profile_version INT         NULL,
  scored_at              TIMESTAMPTZ NULL,
  -- why we keep this row despite the cap: top_rank | flagged | new | lost
  retention_reason       VARCHAR(24) NOT NULL DEFAULT 'top_rank',

  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_bl UNIQUE (workspace_id, project_id, link_hash)
);
CREATE INDEX idx_bl_rd       ON backlinks (workspace_id, referring_domain_id);
CREATE INDEX idx_bl_quality  ON backlinks (workspace_id, project_id, quality_score);
CREATE INDEX idx_bl_toxic    ON backlinks (workspace_id, project_id, toxicity_score);
CREATE INDEX idx_bl_state    ON backlinks (workspace_id, project_id, is_lost, is_new);
CREATE INDEX idx_bl_unscored ON backlinks (workspace_id, scored_at);
CREATE TRIGGER trg_backlinks_updated_at BEFORE UPDATE ON backlinks
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Scoring: versioned profiles + explainable flags
-- ---------------------------------------------------------------------------

CREATE TABLE scoring_profiles (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id BIGINT          NULL,              -- NULL = system default profile
  name         VARCHAR(120)    NOT NULL,
  version      INT             NOT NULL DEFAULT 1,
  weights      JSONB           NOT NULL,           -- signal -> weight
  rules        JSONB           NOT NULL,           -- toxicity rule definitions + severities
  is_default   BOOLEAN         NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_sp UNIQUE (workspace_id, name, version)
);

-- One row per triggered rule. This is what makes a score defensible.
CREATE TABLE link_flags (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  project_id    BIGINT NOT NULL,
  subject_type  VARCHAR(20) NOT NULL CHECK (subject_type IN ('backlink','referring_domain')),
  subject_id    BIGINT NOT NULL,
  rule_code     VARCHAR(64)     NOT NULL,          -- e.g. LINK_FARM_OBL, PBN_SUBNET
  severity      VARCHAR(16)     NOT NULL CHECK (severity IN ('info','low','medium','high','critical')),
  weight        NUMERIC(6,3)    NOT NULL DEFAULT 0,
  -- human-readable justification, rendered in the review UI
  reason        VARCHAR(500)    NOT NULL,
  evidence      JSONB           NULL,              -- the field values that tripped the rule
  profile_version INT           NOT NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_lf_subject ON link_flags (workspace_id, subject_type, subject_id);
CREATE INDEX idx_lf_rule    ON link_flags (workspace_id, project_id, rule_code, severity);

CREATE TABLE disavow_entries (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  project_id    BIGINT NOT NULL,
  entry_type    VARCHAR(10) NOT NULL DEFAULT 'domain' CHECK (entry_type IN ('domain','url')),
  value         VARCHAR(768)    NOT NULL,
  value_hash    BYTEA           NOT NULL,
  reason        VARCHAR(500)    NULL,
  added_by      BIGINT          NULL,
  removed_at    TIMESTAMPTZ     NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_de UNIQUE (workspace_id, project_id, value_hash)
);
CREATE INDEX idx_de_active ON disavow_entries (workspace_id, project_id, removed_at);

CREATE TABLE disavow_exports (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  project_id    BIGINT NOT NULL,
  entry_count   INT             NOT NULL,
  byte_size     INT             NOT NULL,
  file_path     VARCHAR(512)    NOT NULL,
  checksum      BYTEA           NOT NULL,
  exported_by   BIGINT          NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_dx ON disavow_exports (workspace_id, project_id, created_at);

-- ---------------------------------------------------------------------------
-- Prospecting
-- ---------------------------------------------------------------------------

CREATE TABLE prospects (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id   BIGINT NOT NULL,
  project_id     BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  domain         VARCHAR(255)    NOT NULL,
  domain_hash    BYTEA           NOT NULL,
  source         VARCHAR(48)     NOT NULL,         -- competitor_intersection | serp | manual | import
  source_detail  JSONB           NULL,             -- which competitors, which query

  domain_rank    SMALLINT        NULL,
  spam_score     SMALLINT        NULL,
  country        CHAR(2)         NULL,
  language       VARCHAR(12)     NULL,

  quality_score      NUMERIC(5,2) NULL,
  relevance_score    NUMERIC(5,2) NULL,
  attainability_score NUMERIC(5,2) NULL,
  opportunity_score  NUMERIC(5,2) NULL,            -- the ranked composite
  competitor_links   SMALLINT     NOT NULL DEFAULT 0,

  status VARCHAR(20) NOT NULL DEFAULT 'new'
    CHECK (status IN ('new','qualified','rejected','contacted','replied','won','lost','do_not_contact')),
  rejected_reason VARCHAR(255)   NULL,
  created_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_prospect UNIQUE (workspace_id, project_id, domain_hash)
);
CREATE INDEX idx_prospect_rank   ON prospects (workspace_id, project_id, opportunity_score);
CREATE INDEX idx_prospect_status ON prospects (workspace_id, project_id, status);
CREATE TRIGGER trg_prospects_updated_at BEFORE UPDATE ON prospects
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE contacts (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id   BIGINT NOT NULL,
  prospect_id    BIGINT NOT NULL REFERENCES prospects(id) ON DELETE CASCADE,
  email          VARCHAR(320)    NOT NULL,
  email_hash     BYTEA           NOT NULL,
  first_name     VARCHAR(80)     NULL,
  last_name      VARCHAR(80)     NULL,
  "position"     VARCHAR(160)    NULL,
  linkedin_url   VARCHAR(512)    NULL,
  source         VARCHAR(48)     NOT NULL,         -- hunter | crawl | manual
  confidence     SMALLINT        NULL,             -- 0..100
  verification   VARCHAR(16)     NOT NULL DEFAULT 'unverified'
                   CHECK (verification IN ('unverified','valid','invalid','accept_all','unknown','disposable')),
  verified_at    TIMESTAMPTZ     NULL,
  is_primary     BOOLEAN         NOT NULL DEFAULT false,
  created_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_contact UNIQUE (workspace_id, prospect_id, email_hash)
);
CREATE INDEX idx_contact_email ON contacts (workspace_id, email_hash);
CREATE TRIGGER trg_contacts_updated_at BEFORE UPDATE ON contacts
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------------
-- Outreach
-- ---------------------------------------------------------------------------

CREATE TABLE mailboxes (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id      BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  label             VARCHAR(120)    NOT NULL,
  from_name         VARCHAR(120)    NOT NULL,
  from_email        VARCHAR(320)    NOT NULL,
  reply_to          VARCHAR(320)    NULL,
  transport         VARCHAR(16)     NOT NULL DEFAULT 'smtp'
                      CHECK (transport IN ('smtp','ses','postmark','sendgrid','mailgun')),
  smtp_host         VARCHAR(255)    NULL,
  smtp_port         SMALLINT        NULL,
  smtp_user         VARCHAR(255)    NULL,
  smtp_pass_enc     BYTEA           NULL,          -- AES-256-GCM, key from env
  imap_host         VARCHAR(255)    NULL,
  imap_port         SMALLINT        NULL,
  imap_user         VARCHAR(255)    NULL,
  imap_pass_enc     BYTEA           NULL,
  imap_last_uid     BIGINT          NOT NULL DEFAULT 0,
  daily_limit       SMALLINT        NOT NULL DEFAULT 50,
  hourly_limit      SMALLINT        NOT NULL DEFAULT 10,
  warmup_stage      SMALLINT        NOT NULL DEFAULT 0,
  sent_today        SMALLINT        NOT NULL DEFAULT 0,
  sent_this_hour    SMALLINT        NOT NULL DEFAULT 0,
  counters_reset_at TIMESTAMPTZ     NULL,
  status            VARCHAR(16)     NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active','paused','error')),
  last_error        VARCHAR(500)    NULL,
  created_at        TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_mailbox UNIQUE (workspace_id, from_email)
);
CREATE TRIGGER trg_mailboxes_updated_at BEFORE UPDATE ON mailboxes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE campaigns (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name          VARCHAR(160)    NOT NULL,
  mailbox_id    BIGINT          NULL,
  status        VARCHAR(16)     NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','running','paused','completed','archived')),
  -- send window in the workspace timezone
  send_days     VARCHAR(20)     NOT NULL DEFAULT '1,2,3,4,5',
  send_start_hour SMALLINT      NOT NULL DEFAULT 9,
  send_end_hour   SMALLINT      NOT NULL DEFAULT 17,
  timezone      VARCHAR(64)     NOT NULL DEFAULT 'UTC',
  daily_cap     SMALLINT        NOT NULL DEFAULT 30,
  created_by    BIGINT          NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_campaign ON campaigns (workspace_id, project_id, status);
CREATE TRIGGER trg_campaigns_updated_at BEFORE UPDATE ON campaigns
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE campaign_steps (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id BIGINT NOT NULL,
  campaign_id  BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  step_order   SMALLINT        NOT NULL,
  delay_hours  SMALLINT        NOT NULL DEFAULT 0, -- after previous step
  subject      VARCHAR(512)    NOT NULL,
  body_text    TEXT            NOT NULL,
  body_html    TEXT            NULL,
  -- replies to step 1 thread rather than starting a new one
  reply_in_thread BOOLEAN      NOT NULL DEFAULT true,
  CONSTRAINT uq_step UNIQUE (campaign_id, step_order)
);

CREATE TABLE campaign_targets (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  campaign_id   BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  prospect_id   BIGINT NOT NULL,
  contact_id    BIGINT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  current_step  SMALLINT        NOT NULL DEFAULT 0,
  next_send_at  TIMESTAMPTZ     NULL,
  thread_message_id VARCHAR(998) NULL,             -- RFC 5322 Message-ID of step 1
  reply_token   VARCHAR(64)     NOT NULL,           -- plus-address token, fallback reply matching
  status VARCHAR(20) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','in_progress','replied','bounced','unsubscribed','completed','stopped','failed')),
  replied_at    TIMESTAMPTZ     NULL,
  stopped_reason VARCHAR(255)  NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_target UNIQUE (campaign_id, contact_id),
  CONSTRAINT uq_reply_token UNIQUE (reply_token)
);
CREATE INDEX idx_target_due ON campaign_targets (workspace_id, status, next_send_at);
CREATE TRIGGER trg_campaign_targets_updated_at BEFORE UPDATE ON campaign_targets
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE email_messages (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL,
  target_id     BIGINT NOT NULL REFERENCES campaign_targets(id) ON DELETE CASCADE,
  step_id       BIGINT          NULL,
  mailbox_id    BIGINT NOT NULL,
  direction     VARCHAR(10)     NOT NULL CHECK (direction IN ('outbound','inbound')),
  message_id    VARCHAR(998)    NOT NULL,
  in_reply_to   VARCHAR(998)    NULL,
  message_id_hash BYTEA         NOT NULL,
  to_email      VARCHAR(320)    NOT NULL,
  subject       VARCHAR(512)    NULL,
  body_text     TEXT            NULL,
  status VARCHAR(16) NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued','sent','delivered','bounced','failed','received')),
  error         VARCHAR(500)    NULL,
  sent_at       TIMESTAMPTZ     NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_msgid UNIQUE (workspace_id, message_id_hash, direction)
);
CREATE INDEX idx_msg_target ON email_messages (workspace_id, target_id, created_at);

CREATE TABLE email_events (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id BIGINT NOT NULL,
  message_id   BIGINT          NULL,
  target_id    BIGINT          NULL,
  event        VARCHAR(20)     NOT NULL
    CHECK (event IN ('queued','sent','delivered','open','click','reply','bounce','complaint','unsubscribe','error')),
  detail       JSONB           NULL,
  occurred_at  TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_ev      ON email_events (workspace_id, target_id, occurred_at);
CREATE INDEX idx_ev_type ON email_events (workspace_id, event, occurred_at);

-- Enforced at send time. Global per workspace, never per campaign.
CREATE TABLE suppressions (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id BIGINT NOT NULL,
  scope        VARCHAR(10)     NOT NULL DEFAULT 'email' CHECK (scope IN ('email','domain')),
  value        VARCHAR(320)    NOT NULL,
  value_hash   BYTEA           NOT NULL,
  reason       VARCHAR(20)     NOT NULL
                 CHECK (reason IN ('unsubscribe','hard_bounce','complaint','manual','competitor')),
  note         VARCHAR(255)    NULL,
  created_at   TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_supp UNIQUE (workspace_id, scope, value_hash)
);

-- ---------------------------------------------------------------------------
-- Infrastructure: queue, cost tracking, cache, audit
-- ---------------------------------------------------------------------------

CREATE TABLE jobs (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT          NULL,             -- NULL = system job
  queue         VARCHAR(40)     NOT NULL DEFAULT 'default',
  type          VARCHAR(64)     NOT NULL,          -- ingest.backlinks, score.project, outreach.send ...
  payload       JSONB           NOT NULL,
  priority      SMALLINT        NOT NULL DEFAULT 0,
  status        VARCHAR(16)     NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued','leased','done','failed','dead','cancelled')),
  attempts      SMALLINT        NOT NULL DEFAULT 0,
  max_attempts  SMALLINT        NOT NULL DEFAULT 5,
  -- paid jobs are refused when the workspace is over its credit cap
  est_cost_usd  NUMERIC(10,6)   NOT NULL DEFAULT 0,
  run_after     TIMESTAMPTZ     NOT NULL DEFAULT now(),
  lease_until   TIMESTAMPTZ     NULL,
  leased_by     VARCHAR(64)     NULL,
  -- idempotency: prevents duplicate enqueue of the same logical work
  dedupe_key    VARCHAR(191)    NULL,
  last_error    VARCHAR(1000)   NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ     NOT NULL DEFAULT now(),
  CONSTRAINT uq_dedupe UNIQUE (dedupe_key)
);
CREATE INDEX idx_jobs_lease   ON jobs (queue, status, run_after, priority);
CREATE INDEX idx_jobs_ws      ON jobs (workspace_id, status, created_at);
CREATE INDEX idx_jobs_reclaim ON jobs (status, lease_until);
CREATE TRIGGER trg_jobs_updated_at BEFORE UPDATE ON jobs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE job_runs (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id      BIGINT NOT NULL,
  worker_id   VARCHAR(64)     NOT NULL,
  started_at  TIMESTAMPTZ     NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ     NULL,
  outcome     VARCHAR(16)     NULL CHECK (outcome IN ('success','error','timeout','reaped')),
  duration_ms INT             NULL,
  error       VARCHAR(1000)   NULL
);
CREATE INDEX idx_jr_job ON job_runs (job_id, started_at);

-- Every paid provider call. Written BEFORE the response is consumed.
CREATE TABLE api_usage (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT          NULL,
  project_id    BIGINT          NULL,
  job_id        BIGINT          NULL,
  provider      VARCHAR(16)     NOT NULL CHECK (provider IN ('dataforseo','hunter','snov','other')),
  endpoint      VARCHAR(160)    NOT NULL,
  request_count INT             NOT NULL DEFAULT 1,
  row_count     INT             NOT NULL DEFAULT 0,
  credits       NUMERIC(10,4)   NOT NULL DEFAULT 0,
  cost_usd      NUMERIC(10,6)   NOT NULL DEFAULT 0,
  status_code   SMALLINT        NULL,
  duration_ms   INT             NULL,
  created_at    TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_usage_ws       ON api_usage (workspace_id, created_at);
CREATE INDEX idx_usage_provider ON api_usage (provider, created_at);

-- Fallback cache table (Redis is the normal adapter — see ARCHITECTURE.md §9).
CREATE TABLE cache (
  cache_key  VARCHAR(191) PRIMARY KEY,
  value      BYTEA        NOT NULL,
  expires_at TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_cache_exp ON cache (expires_at);

CREATE TABLE audit_log (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id BIGINT          NULL,
  user_id      BIGINT          NULL,
  action       VARCHAR(80)     NOT NULL,
  subject_type VARCHAR(48)     NULL,
  subject_id   BIGINT          NULL,
  detail       JSONB           NULL,
  ip           BYTEA           NULL,
  created_at   TIMESTAMPTZ     NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit         ON audit_log (workspace_id, created_at);
CREATE INDEX idx_audit_subject ON audit_log (subject_type, subject_id);

CREATE TABLE schema_migrations (
  version    VARCHAR(32) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
