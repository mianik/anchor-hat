-- Prospecting stage: GSC keyword data → client-picked keyword targets → SERP competitor
-- discovery → backlink gap → prospect list (ARCHITECTURE §6 + the product workflow).
-- The prospects/contacts tables already exist in 001_init.sql; this adds the inputs
-- that feed them.

-- Google Search Console *Performance* export rows (distinct from gsc_links, which is the
-- Links report). Accepts the UI export's Queries.csv (query-only rows) and Pages.csv
-- (page-only rows), plus API-shaped page+query pairs if a combined CSV is uploaded —
-- hence both dimension columns are nullable, but never both at once.
CREATE TABLE gsc_queries (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  query         VARCHAR(512) NULL,           -- NULL for page-only rows
  page          TEXT         NULL,           -- NULL for query-only rows
  row_hash      BYTEA        NOT NULL,       -- md5(query|page) — import dedup
  clicks        INT          NOT NULL DEFAULT 0,
  impressions   INT          NOT NULL DEFAULT 0,
  ctr           NUMERIC(7,4) NULL,           -- 0..100 (GSC exports percent)
  position      NUMERIC(6,2) NULL,

  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_gsc_queries UNIQUE (workspace_id, project_id, row_hash),
  CONSTRAINT ck_gsc_queries_dim CHECK (query IS NOT NULL OR page IS NOT NULL)
);
CREATE INDEX idx_gscq_clicks ON gsc_queries (workspace_id, project_id, clicks DESC);

-- The keywords the client is actively building links for (workflow: top 3 suggested from
-- GSC clicks, client can override). Competitor discovery and guest-post footprint searches
-- run off this list.
CREATE TABLE keyword_targets (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  keyword       VARCHAR(512) NOT NULL,
  keyword_hash  BYTEA        NOT NULL,       -- md5(lower(keyword))
  page          TEXT         NULL,           -- the page this keyword should push, when known
  source        VARCHAR(16)  NOT NULL DEFAULT 'gsc'
                  CHECK (source IN ('gsc','manual')),
  -- metrics copied from gsc_queries at selection time, for display
  clicks        INT          NULL,
  impressions   INT          NULL,
  position      NUMERIC(6,2) NULL,

  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_keyword_targets UNIQUE (workspace_id, project_id, keyword_hash)
);

-- SERP competitors: domains ranking in the top 10 for the project's keyword targets.
-- is_selected marks the top 5 the backlink gap run uses.
CREATE TABLE competitors (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  domain        VARCHAR(255) NOT NULL,
  domain_hash   BYTEA        NOT NULL,
  source        VARCHAR(16)  NOT NULL DEFAULT 'serp'
                  CHECK (source IN ('serp','backlinks','manual')),
  serp_queries  JSONB        NULL,           -- { "<keyword>": best position for it }
  query_count   SMALLINT     NOT NULL DEFAULT 0,
  best_position SMALLINT     NULL,
  domain_rank   SMALLINT     NULL,
  is_selected   BOOLEAN      NOT NULL DEFAULT false,

  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_competitors UNIQUE (workspace_id, project_id, domain_hash)
);
CREATE INDEX idx_competitors_sel ON competitors (workspace_id, project_id, is_selected, query_count);
CREATE TRIGGER trg_competitors_updated_at BEFORE UPDATE ON competitors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Same shape as scan_status (003): the UI polls this while the competitor → gap →
-- guest-post job chain runs. The chain's last handler flips it to 'done'.
ALTER TABLE projects
  ADD COLUMN prospect_status VARCHAR(16) NOT NULL DEFAULT 'idle'
    CHECK (prospect_status IN ('idle', 'queued', 'running', 'done', 'failed')),
  ADD COLUMN last_prospect_error VARCHAR(500) NULL;
