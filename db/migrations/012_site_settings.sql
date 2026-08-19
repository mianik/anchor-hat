-- Site-wide chrome and home page content, editable by a super admin from /content — the
-- "full control, no hardcoding" ask. A generic key/value store rather than a rigid per-field
-- schema on purpose: a new site-wide setting later (e.g. social links, SEO defaults) is a new
-- key, not a migration. Three keys ship today:
--   'navigation' — header nav links + the header CTA
--   'footer'     — footer brand blurb, link columns, copyright/note
--   'home'       — every section of the public home page (apps/web/app/pages/index.vue)
-- The shape of `value` is owned by the admin form that edits it (apps/web/app/pages/content/
-- navigation.vue, footer.vue, home-page.vue) and the page that renders it — there's no schema
-- validation at the DB layer beyond "valid JSON", same trust boundary as cms_pages.content.
CREATE TABLE site_settings (
  key         VARCHAR(60)  PRIMARY KEY,
  value       JSONB        NOT NULL,
  updated_by  BIGINT       NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_site_settings_updated_at BEFORE UPDATE ON site_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Seed rows so the site renders meaningfully before an admin has touched anything — this is
-- the actual copy from anchorhat-home.html, not placeholder text. An admin edits from here.
INSERT INTO site_settings (key, value) VALUES
('navigation', '{
  "links": [
    { "label": "How it works", "href": "#how" },
    { "label": "For publishers", "href": "#lanes" },
    { "label": "For link builders", "href": "#lanes" },
    { "label": "Security", "href": "#security" }
  ],
  "ctaLabel": "Request access",
  "ctaHref": "/signup"
}'::jsonb),
('footer', '{
  "brandBlurb": "A private harbor for link placements — matched off the index, closed on-platform.",
  "columns": [
    {
      "heading": "Platform",
      "links": [
        { "label": "How it works", "href": "#how" },
        { "label": "For publishers", "href": "#lanes" },
        { "label": "For link builders", "href": "#lanes" },
        { "label": "Security", "href": "#security" }
      ]
    },
    {
      "heading": "Company",
      "links": [
        { "label": "Request access", "href": "/signup" },
        { "label": "Contact", "href": "mailto:hello@anchorhat.com" }
      ]
    }
  ],
  "copyright": "© 2026 Anchor Hat. All rights reserved.",
  "note": "Listings are noindex, nofollow by default."
}'::jsonb),
('home', '{
  "hero": {
    "eyebrow": "A PRIVATE HARBOR FOR LINK DEALS",
    "headlinePrefix": "Where ",
    "headlineEm": "white-hat",
    "headlineSuffix": " link placements get made — off the index, on the record.",
    "lede": "List the placements your site accepts, or post exactly what backlink you are looking for. Browse each other''s listings, message directly, and close the deal — without it ever showing up in a search result.",
    "primaryCtaLabel": "Request access",
    "primaryCtaHref": "/signup",
    "secondaryCtaLabel": "See how it works",
    "secondaryCtaHref": "#how",
    "note": "Free to list · Every member manually reviewed"
  },
  "board": {
    "title": "THE HARBOR BOARD — a preview of what''s inside",
    "subtitle": "noindex, nofollow",
    "rows": [
      { "tag": "offering", "niche": "Home services", "metric": "DR 38–52", "type": "Guest post", "domainSuffix": ".com" },
      { "tag": "seeking", "niche": "SaaS", "metric": "DR 50+", "type": "Niche edit", "domainSuffix": ".io" },
      { "tag": "offering", "niche": "Health & wellness", "metric": "DR 30–45", "type": "Link insertion", "domainSuffix": ".com" },
      { "tag": "seeking", "niche": "Finance", "metric": "DR 45–60", "type": "Guest post", "domainSuffix": ".com" },
      { "tag": "offering", "niche": "News & media", "metric": "DR 60+", "type": "Link insertion", "domainSuffix": ".tv" },
      { "tag": "seeking", "niche": "Legal", "metric": "DR 35–50", "type": "Guest post", "domainSuffix": ".com" }
    ],
    "footNote": "Metrics are public. Identity unlocks after both sides agree to connect.",
    "footCount": "6 of 240+ listings"
  },
  "trust": [
    { "icon": "shield", "text": "Manually reviewed members" },
    { "icon": "eye-off", "text": "Listings set to noindex" },
    { "icon": "mail", "text": "Messaging stays on-platform" },
    { "icon": "lock", "text": "No public bidding threads" }
  ],
  "how": {
    "eyebrow": "HOW IT WORKS",
    "heading": "Three steps between you and a placement that actually fits.",
    "sub": "No cold outreach spreadsheets, no guessing what a site will take.",
    "steps": [
      { "title": "List your side", "body": "Publishers list the sites and placement types they accept. Link builders post what they need — niche, metrics, anchor rules, budget." },
      { "title": "Get matched", "body": "Browse the other side''s listings, filtered by niche, DR range, and link type. See the fit before anyone''s identity is on the table." },
      { "title": "Connect & place", "body": "Message inside Anchor Hat, agree on terms, and get the link live. The whole exchange stays private — no public thread, no crawl trail." }
    ]
  },
  "lanes": {
    "eyebrow": "TWO SIDES OF THE DOCK",
    "heading": "Built for both ends of the deal.",
    "items": [
      {
        "side": "starboard",
        "tag": "Starboard · Accepting placements",
        "title": "For publishers",
        "bullets": [
          "List your site once and get discovered by link builders already looking for your niche.",
          "Set your own terms — niche fit, pricing, turnaround time, anchor text rules.",
          "Decline anything that doesn''t match your editorial standards, no explanation owed.",
          "Get paid for placements you''d consider anyway, instead of fielding cold emails."
        ],
        "ctaLabel": "List your site",
        "ctaHref": "/signup"
      },
      {
        "side": "port",
        "tag": "Port · Looking for placements",
        "title": "For link builders",
        "bullets": [
          "Post exactly what you need — niche, DR range, dofollow or nofollow, anchor text.",
          "Browse manually reviewed sites instead of running outreach campaigns cold.",
          "Message publishers directly — no marketplace middleman taking a cut of the conversation.",
          "Track every placement, from first message to live link, in one place."
        ],
        "ctaLabel": "Post what you need",
        "ctaHref": "/signup"
      }
    ]
  },
  "security": {
    "eyebrow": "SECURITY & PRIVACY",
    "heading": "Listings you can browse. Links you can''t index.",
    "bullets": [
      { "icon": "eye-off", "title": "Noindex by default", "body": "Every listing and profile page is served with noindex, nofollow. Search engines never see who is buying or selling." },
      { "icon": "shield", "title": "Members are reviewed, not open sign-up", "body": "Every publisher and link builder is manually checked before their listings go live." },
      { "icon": "mail", "title": "Messaging stays inside Anchor Hat", "body": "No public negotiation threads. Conversations happen privately between the two parties." },
      { "icon": "lock", "title": "You choose what''s visible", "body": "Metrics and listing details are public inside the platform. Domain and identity unlock only once both sides agree to connect." }
    ],
    "gateLabel": "What a crawler sees"
  },
  "finalCta": {
    "heading": "Stop cold-emailing for links. Start docking deals.",
    "sub": "Join the early access list — we are onboarding publishers and link builders in small batches.",
    "formPlaceholder": "you@yourdomain.com",
    "buttonLabel": "Request access",
    "note": "No public profile until you choose to publish one."
  }
}'::jsonb)
ON CONFLICT (key) DO NOTHING;
