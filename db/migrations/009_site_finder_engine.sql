-- Record which search engine actually produced a run's results.
--
-- Site Finder can now source results from Google (HTTP scrape, headless browser, or the paid
-- DataForSEO SERP API) or from Bing (HTTP scrape). Which one is a worker-side setting
-- (SITE_FINDER_FETCHER), so the run row is the only place that can honestly say where its
-- positions came from.
--
-- This is not bookkeeping for its own sake: **a Bing position is not a Google position**. The
-- UI states "Google US positions 3-30", and without this column a Bing-sourced run would be
-- displayed under that label — the results would be real but the claim about them false.
--
-- Existing rows predate Bing support and were all Google-sourced, so the default backfills
-- them correctly.

ALTER TABLE site_finder_runs
  ADD COLUMN search_engine VARCHAR(16) NOT NULL DEFAULT 'google'
    CHECK (search_engine IN ('google', 'bing'));

-- Which fetcher implementation was used, for debugging a run whose results look wrong
-- ('google-scrape', 'headless-browser', 'dataforseo-serp', 'bing-scrape'). Nullable: it is
-- only known once the worker picks the run up.
ALTER TABLE site_finder_runs ADD COLUMN fetcher_label VARCHAR(32) NULL;

-- The deepest position the chosen source could actually reach, when it is shallower than the
-- run's requested band. Bing serves only the top 10 and silently re-serves page 1 for deeper
-- pages, so a run asking for 3-30 against Bing genuinely covers 3-10 — and the UI has to say
-- so, rather than showing "positions 3-30" over ten domains. NULL = no limit hit.
ALTER TABLE site_finder_runs ADD COLUMN engine_max_position SMALLINT NULL;
