-- Site Finder scope change: positions 3–30, blogs only, one row per domain, US locale.
--
-- The original design walked positions 11–100 and returned every content URL it found. In
-- practice that produced a list padded with repeats of the same site and with pages nobody
-- would pitch. The feature is a *prospect list*, so it is now narrowed on three axes:
--
--   1. **Positions 3–30.** Below the top two (usually the brand/giant that will never take a
--      guest post) and no deeper than 30, where relevance falls off. Note this band now
--      includes page 1, which the 11–100 band deliberately skipped.
--   2. **One row per domain.** A prospect is a site, not a URL — see
--      packages/core/src/site-finder/dedupe.ts for which URL wins a collision.
--   3. **Blogs only.** blogs_only makes verification mandatory and filters the reported list
--      down to confirmed blogs.
--
-- location_code/language_code are stored per run rather than assumed, so a run's results are
-- reproducible after the default changes. 2840 = United States (DataForSEO location code).

-- --------------------------------------------------------------------------------------
-- Collapse existing rows to one per (run, domain) before the constraint can be added.
-- Keeps a confirmed blog over an unconfirmed one, then the best-ranked URL.
-- --------------------------------------------------------------------------------------
WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY run_id, domain
           ORDER BY (is_blog IS TRUE) DESC, position ASC, id ASC
         ) AS rn
    FROM site_finder_results
)
DELETE FROM site_finder_results r
 USING ranked
 WHERE r.id = ranked.id
   AND ranked.rn > 1;

-- (run_id, url_hash) is now implied by the stronger per-domain constraint: two rows with the
-- same URL necessarily share a domain. url_hash stays as a column — it is still how the
-- worker identifies a specific URL — but it no longer carries a uniqueness guarantee.
ALTER TABLE site_finder_results DROP CONSTRAINT uq_sf_result;
ALTER TABLE site_finder_results ADD CONSTRAINT uq_sf_domain UNIQUE (run_id, domain);

-- --------------------------------------------------------------------------------------
-- Run-level scope
-- --------------------------------------------------------------------------------------
ALTER TABLE site_finder_runs ALTER COLUMN position_from SET DEFAULT 3;
ALTER TABLE site_finder_runs ALTER COLUMN position_to   SET DEFAULT 30;

-- When true (the default) the run verifies every domain and the reported list is confined to
-- confirmed blogs. Non-blog rows are still stored — they are the audit trail behind a
-- verdict, and re-running the classifier over stored rows is free — but they are filtered
-- out of the list, the report headline and the CSV.
ALTER TABLE site_finder_runs ADD COLUMN blogs_only BOOLEAN NOT NULL DEFAULT true;

-- Search locale, pinned per run. Defaults to US English.
ALTER TABLE site_finder_runs ADD COLUMN location_code INT         NOT NULL DEFAULT 2840;
ALTER TABLE site_finder_runs ADD COLUMN language_code VARCHAR(8)  NOT NULL DEFAULT 'en';

-- blogs_only implies verification; a run cannot report "these are blogs" without checking.
UPDATE site_finder_runs SET verify_blogs = true WHERE blogs_only AND NOT verify_blogs;
