-- Site Finder: given a keyword list, walk Google positions 11–100 for each keyword and
-- collect (domain, content URL). Deliberately narrow — no provider metrics are stored,
-- because this feature scrapes the SERP directly rather than paying DataForSEO.
--
-- Two things shape this schema:
--   1. **Resumability.** Scraping Google gets rate-limited/CAPTCHA'd. A run keeps a cursor
--      (next_keyword_index) so a blocked run resumes where it stopped instead of restarting
--      and re-spending its politeness budget. status='blocked' is distinct from 'failed' for
--      exactly this reason.
--   2. **One job per keyword.** The worker processes a single keyword then enqueues a
--      continuation (workers/site-finder.ts) — the handler contract's "chunk long work"
--      rule. keywords_done is what the UI's progress bar reads.

CREATE TABLE site_finder_runs (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id    BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  -- Nullable: Site Finder is keyword-driven and useful without a project attached.
  project_id      BIGINT NULL REFERENCES projects(id) ON DELETE SET NULL,

  keywords        JSONB        NOT NULL,          -- ordered array of keyword strings
  keyword_count   SMALLINT     NOT NULL,
  keywords_done   SMALLINT     NOT NULL DEFAULT 0,
  next_keyword_index SMALLINT  NOT NULL DEFAULT 0, -- resume cursor

  position_from   SMALLINT     NOT NULL DEFAULT 11,
  position_to     SMALLINT     NOT NULL DEFAULT 100,
  -- When true the worker GETs each new domain's content URL once to confirm it's a real
  -- blog (RSS/article markup/published date). Target-site fetches, not Google — cheap and
  -- unlikely to be blocked.
  verify_blogs    BOOLEAN      NOT NULL DEFAULT true,

  status          VARCHAR(16)  NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued','running','blocked','done','failed','cancelled')),
  -- Why it stopped: the block/CAPTCHA message, or the handler error.
  last_error      VARCHAR(500) NULL,
  -- Google requests actually issued — the number that matters for staying unblocked.
  requests_made   INT          NOT NULL DEFAULT 0,

  created_by      BIGINT       NULL,
  started_at      TIMESTAMPTZ  NULL,
  finished_at     TIMESTAMPTZ  NULL,
  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX idx_sfr_ws ON site_finder_runs (workspace_id, status, created_at DESC);
CREATE TRIGGER trg_site_finder_runs_updated_at BEFORE UPDATE ON site_finder_runs
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per (run, URL). Only what the feature promises — domain + content URL — plus the
-- position/keyword that found it and the blog verdict.
CREATE TABLE site_finder_results (
  id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id    BIGINT NOT NULL,
  run_id          BIGINT NOT NULL REFERENCES site_finder_runs(id) ON DELETE CASCADE,

  keyword         VARCHAR(512) NOT NULL,
  domain          VARCHAR(255) NOT NULL,
  content_url     TEXT         NOT NULL,
  url_hash        BYTEA        NOT NULL,          -- md5(content_url) — per-run dedup
  position        SMALLINT     NOT NULL,

  -- Blog classification (packages/core/src/site-finder/blog-detect.ts). NULL verdict means
  -- "not checked yet"; blog_signals holds the reasons so a judgement is explainable rather
  -- than a bare boolean.
  is_blog         BOOLEAN      NULL,
  blog_score      SMALLINT     NULL,              -- 0..100
  blog_signals    JSONB        NULL,
  checked_at      TIMESTAMPTZ  NULL,

  created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),

  CONSTRAINT uq_sf_result UNIQUE (run_id, url_hash)
);
CREATE INDEX idx_sf_res_run   ON site_finder_results (workspace_id, run_id, position);
CREATE INDEX idx_sf_res_blog  ON site_finder_results (workspace_id, run_id, is_blog);
CREATE INDEX idx_sf_res_domain ON site_finder_results (workspace_id, run_id, domain);
