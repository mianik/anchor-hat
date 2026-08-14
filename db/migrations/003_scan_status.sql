-- Tracks the state of the "scan this project" job the UI kicks off (server/api/v1/projects/
-- [id]/scan.post.ts enqueues ingest.backlinks; the worker updates this as it runs).

ALTER TABLE projects
  ADD COLUMN scan_status VARCHAR(16) NOT NULL DEFAULT 'idle'
    CHECK (scan_status IN ('idle', 'queued', 'scanning', 'done', 'failed')),
  ADD COLUMN last_scan_error VARCHAR(500) NULL;
