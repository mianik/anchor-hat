-- Index-wide profile totals from the provider's backlinks/summary endpoint (1 request,
-- no per-row billing — see packages/core/src/providers/dataforseo.ts). These are what the
-- UI shows as headline numbers: the stored referring_domains/backlinks rows are a bounded
-- *working set* (ARCHITECTURE §4), and displaying working-set counts as if they were
-- profile totals is what made our numbers look wrong next to Semrush/Ahrefs.
-- JSONB rather than columns: the shape follows the provider's summary payload, which we
-- don't control and don't want a migration for every time it grows a field.

ALTER TABLE projects
  ADD COLUMN backlink_summary JSONB NULL,
  ADD COLUMN summary_synced_at TIMESTAMPTZ NULL;
