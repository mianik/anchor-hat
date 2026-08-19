-- Site CMS: super-admin-authored public content (static pages + blog posts).
--
-- Like the marketplace, this is deliberately not workspace-scoped — it isn't tenant data at
-- all, it's the site's own public content, authored by whoever holds is_platform_admin. See
-- db/migrations/010_marketplace.sql's header for the tenancy convention this departs from.
--
-- Two rows of the same slug in different `type`s address different URLs and don't collide:
-- a 'page' lives at /<slug>, a 'post' at /blog/<slug>. See apps/web/app/pages/[slug].vue and
-- apps/web/app/pages/blog/[slug].vue.
--
-- Visibility is two independent switches, not one:
--   * is_public   — reachable at all by a signed-out visitor (still requires status='published')
--   * is_indexable — additionally allowed into search engines (requires is_public; enforced by
--     the CHECK below, not just convention)
-- A draft is neither, regardless of the flags — status gates both. This mirrors the existing
-- "exactly one indexable page" machinery in server/middleware/robots-tag.ts, public/robots.txt
-- and app/middleware/auth.global.ts, which move from a hardcoded path to a DB-driven lookup in
-- this same change — see apps/web/server/utils/cms.ts.
CREATE TABLE cms_pages (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type               VARCHAR(8)    NOT NULL CHECK (type IN ('page', 'post')),
  slug               VARCHAR(160)  NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title              VARCHAR(200)  NOT NULL,
  content            TEXT          NOT NULL DEFAULT '',   -- sanitized HTML from the admin editor
  excerpt            VARCHAR(500)  NULL,                  -- blog index teaser; falls back to meta_description
  meta_description   VARCHAR(300)  NULL,
  featured_image_url TEXT          NULL,

  status             VARCHAR(16)   NOT NULL DEFAULT 'draft'
                        CHECK (status IN ('draft', 'published')),
  is_public          BOOLEAN       NOT NULL DEFAULT false,
  is_indexable       BOOLEAN       NOT NULL DEFAULT false,

  created_by         BIGINT        NULL REFERENCES users(id) ON DELETE SET NULL,
  published_at       TIMESTAMPTZ   NULL,   -- first publish; drives blog ordering, never reset by later edits
  created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),

  CONSTRAINT uq_cms_pages_type_slug UNIQUE (type, slug),
  CONSTRAINT ck_cms_pages_indexable_requires_public CHECK (NOT is_indexable OR is_public)
);

-- Both the admin list and the public renderers filter on (type, status); is_public/is_indexable
-- are cheap booleans checked in the same scan rather than separate indexes at this table's size.
CREATE INDEX idx_cms_pages_list       ON cms_pages (type, updated_at DESC);
CREATE INDEX idx_cms_pages_published  ON cms_pages (type, status, published_at DESC);

CREATE TRIGGER trg_cms_pages_updated_at BEFORE UPDATE ON cms_pages
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
