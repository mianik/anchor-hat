-- Marketplace member profiles, and a free-form "other" placement type.
--
-- Both of these hang off the marketplace, which is the one deliberately cross-tenant part of
-- the schema (see 010_marketplace.sql's header). A profile is read by *other* workspaces —
-- that's the point of it — so the same rule applies here as to listings: workspace_id is
-- ownership provenance, and what's safe to show is decided per-column, not by a tenant filter.

-- ---------------------------------------------------------------------------
-- "Other" placement
-- ---------------------------------------------------------------------------

-- Sellers accept things this enum never anticipated (sponsored reviews, homepage banners,
-- resource-page adds, newsletter mentions…). Rather than keep guessing at the list, 'other'
-- lets them name it themselves in accepts_other.
ALTER TABLE marketplace_listings DROP CONSTRAINT IF EXISTS marketplace_listings_accepts_check;
ALTER TABLE marketplace_listings
  ADD CONSTRAINT marketplace_listings_accepts_check
  CHECK (accepts IN ('guest_post', 'link_insert', 'both', 'other'));

ALTER TABLE marketplace_listings ADD COLUMN accepts_other VARCHAR(120) NULL;

-- The label is required by, and only meaningful for, accepts='other'. Enforcing the pairing
-- here means a stale label can't survive a switch back to 'guest_post' and reappear in the UI.
ALTER TABLE marketplace_listings
  ADD CONSTRAINT ck_ml_accepts_other
  CHECK (
    (accepts = 'other' AND accepts_other IS NOT NULL AND length(btrim(accepts_other)) > 0)
    OR (accepts <> 'other' AND accepts_other IS NULL)
  );

-- ---------------------------------------------------------------------------
-- Member profiles
-- ---------------------------------------------------------------------------

-- A separate table rather than columns on `workspaces`: a workspace is core tenancy (billing,
-- credit caps, membership) and exists whether or not its owner ever touches the marketplace.
-- This is the marketplace's own public face for that workspace, and keeping it separate means
-- the cross-tenant read here can select the whole row without worrying about what else might
-- later be added to `workspaces`.
--
-- The public URL is /marketplace/members/<workspaces.slug> — slug is already unique and
-- already generated at signup, so there's no second identifier to keep in step.
CREATE TABLE marketplace_profiles (
  workspace_id   BIGINT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,

  -- Falls back to workspaces.name when NULL (readers COALESCE), so a member who never opens
  -- the settings page still renders with a sensible name on the board.
  display_name   VARCHAR(120) NULL,
  bio            VARCHAR(1000) NULL,
  website_url    TEXT         NULL,

  -- Not a single `type` column with a CHECK: an agency that sells placements on its own sites
  -- *and* buys links for clients is both, and forcing an exclusive choice would push it into
  -- either misrepresenting itself or running two workspaces. Both default false = "not stated",
  -- which the UI renders as no badge rather than as a claim the member never made.
  is_link_buyer  BOOLEAN      NOT NULL DEFAULT false,
  is_site_owner  BOOLEAN      NOT NULL DEFAULT false,

  created_at     TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_marketplace_profiles_updated_at BEFORE UPDATE ON marketplace_profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Backfill so every existing workspace has a row. New workspaces don't get one at signup —
-- the read paths LEFT JOIN and COALESCE, and the write path upserts, so a missing row is a
-- valid "hasn't set anything yet" state rather than a 404.
INSERT INTO marketplace_profiles (workspace_id)
SELECT id FROM workspaces
ON CONFLICT (workspace_id) DO NOTHING;
