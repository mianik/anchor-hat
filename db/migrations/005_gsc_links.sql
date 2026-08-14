-- Google Search Console "Links" export rows, imported per project via CSV upload
-- (apps/web/server/api/v1/projects/[id]/gsc-import.post.ts). Google's Search Console API
-- does not expose the Links report — manual export from the GSC UI is the only door, so
-- this is an upload, not an OAuth sync.
--
-- Purpose is triangulation, not replacement: a referring domain that appears here is
-- confirmed *seen by Google* — the ground truth that matters for disavow decisions — while
-- the provider index supplies breadth and metrics. Domains normalize with the leading
-- "www." stripped so GSC's site-level rows match provider hostnames either way.

CREATE TABLE gsc_links (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  workspace_id  BIGINT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  project_id    BIGINT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,

  domain        VARCHAR(255) NOT NULL,       -- lowercased, leading www. stripped
  linking_page  TEXT NULL,                   -- NULL for site-level rows ("Top linking sites")
  link_hash     BYTEA NOT NULL,              -- md5(domain|linking_page) — import dedup
  last_crawled  DATE NULL,                   -- only present in "Latest links" exports

  imported_at   TIMESTAMPTZ NOT NULL DEFAULT now(),

  CONSTRAINT uq_gsc_links UNIQUE (workspace_id, project_id, link_hash)
);

CREATE INDEX idx_gsc_links_domain ON gsc_links (workspace_id, project_id, domain);
