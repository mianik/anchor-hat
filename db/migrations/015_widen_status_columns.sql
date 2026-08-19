-- Widen the marketplace status columns.
--
-- 014 added 'changes_requested' to the status CHECK on both tables — but the columns are
-- VARCHAR(16) and that value is 17 characters, so every attempt to set it failed at runtime
-- with `value too long for type character varying(16)`. The CHECK constraint listing a value
-- says nothing about whether the column can physically hold it; the two have to agree, and
-- only one of them errors at write time.
--
-- Widened past the current longest value rather than to exactly 17, so the next status doesn't
-- need a third migration. VARCHAR(n) in Postgres has no storage cost for the unused length.
ALTER TABLE marketplace_listings ALTER COLUMN status TYPE VARCHAR(32);
ALTER TABLE marketplace_requests ALTER COLUMN status TYPE VARCHAR(32);
