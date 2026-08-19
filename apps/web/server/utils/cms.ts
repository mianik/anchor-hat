/**
 * Shared rules for the site CMS (cms_pages): static pages at /<slug>, blog posts at
 * /blog/<slug>. Mirrors server/utils/marketplace.ts's role for the marketplace — one place
 * that decides what's public, so a hand-written status check doesn't drift from the real rule.
 *
 * This file is also where "exactly one indexable page" (the comment atop robots-tag.ts) grows
 * up into "whatever the admin has published as public + indexable". `resolveCmsIndexability`
 * is called from both server/middleware/robots-tag.ts (the X-Robots-Tag header, layer 3) and
 * server/routes/robots.txt.get.ts (layer 1) so the two layers can't disagree about a given URL.
 */
import type { H3Event } from 'h3';
import sanitizeHtml from 'sanitize-html';

export type CmsType = 'page' | 'post';

/**
 * Slugs that would collide with a real app route if a page/post claimed them — /content is the
 * admin CMS itself, /blog is reserved for the generated index, and the rest are every existing
 * root-level page. A colliding slug wouldn't corrupt data (the static route always wins over
 * the [slug].vue catch-all) but the content would silently become unreachable, which is worse
 * than a clear 400 at creation time.
 */
export const RESERVED_SLUGS = new Set([
  'login', 'signup', 'forgot-password', 'reset-password', 'dashboard',
  'marketplace', 'projects', 'review-queue', 'prospecting', 'site-finder', 'outreach',
  'settings', 'content', 'blog', 'api', 'robots.txt', 'favicon.svg',
]);

const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function validateSlug(value: unknown): string {
  const slug = String(value ?? '').trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug) || slug.length > 160) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Slug must be lowercase letters, numbers and hyphens only.',
    });
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw createError({ statusCode: 400, statusMessage: `"${slug}" is a reserved path.` });
  }
  return slug;
}

/**
 * The editor is trusted (super-admin only) but its output still ends up in a page rendered to
 * the public internet, so it goes through the same allowlist a comment box would use — scripts,
 * inline event handlers and iframes are stripped rather than assumed safe.
 */
export function sanitizeContent(html: unknown): string {
  return sanitizeHtml(String(html ?? ''), {
    allowedTags: [
      'p', 'br', 'hr', 'strong', 'em', 'u', 's', 'a', 'ul', 'ol', 'li',
      'h1', 'h2', 'h3', 'h4', 'blockquote', 'code', 'pre', 'img', 'figure', 'figcaption', 'span',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'title', 'width', 'height'],
      '*': ['class'],
    },
    allowedSchemes: ['http', 'https', 'mailto'],
    transformTags: {
      a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer' }, true),
    },
  });
}

export interface CmsPageRow {
  id: number;
  type: CmsType;
  slug: string;
  title: string;
  content: string;
  excerpt: string | null;
  meta_description: string | null;
  featured_image_url: string | null;
  status: string;
  is_public: boolean;
  is_indexable: boolean;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export function mapCmsPage(row: CmsPageRow) {
  return {
    id: Number(row.id),
    type: row.type,
    slug: row.slug,
    title: row.title,
    content: row.content,
    excerpt: row.excerpt,
    metaDescription: row.meta_description,
    featuredImageUrl: row.featured_image_url,
    status: row.status,
    isPublic: row.is_public,
    isIndexable: row.is_indexable,
    publishedAt: row.published_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    url: row.type === 'post' ? `/blog/${row.slug}` : `/${row.slug}`,
  };
}

const PUBLISHED_PUBLIC = `status = 'published' AND is_public = true`;

/**
 * Resolves whether a URL path is CMS content and, if so, whether an engine may index it.
 * Returns null for anything that isn't CMS-shaped (the caller falls back to its own default).
 * Understands both the rendered page path (/about, /blog/my-post) and the public API's JSON
 * path (/api/v1/content/pages/about, /api/v1/content/posts/my-post) since robots-tag.ts stamps
 * both — see that file's header on why a JSON response needs the header too.
 */
export async function resolveCmsIndexability(event: H3Event, path: string): Promise<boolean | null> {
  if (path === '/blog' || path === '/api/v1/content/posts') return true; // generated index, like /marketplace

  const pageApiSlug = /^\/api\/v1\/content\/pages\/([^/]+)$/.exec(path)?.[1] ?? singleSegment(path);
  if (pageApiSlug) return await isIndexable(event, 'page', pageApiSlug);

  const postSlug = /^\/blog\/([^/]+)$/.exec(path)?.[1] ?? /^\/api\/v1\/content\/posts\/([^/]+)$/.exec(path)?.[1];
  if (postSlug) return await isIndexable(event, 'post', postSlug);

  return null;
}

function singleSegment(path: string): string | null {
  const match = /^\/([a-z0-9-]+)$/i.exec(path);
  if (!match) return null;
  const slug = match[1].toLowerCase();
  return RESERVED_SLUGS.has(slug) ? null : slug;
}

async function isIndexable(event: H3Event, type: CmsType, slug: string): Promise<boolean | null> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT is_indexable FROM cms_pages WHERE type = $1 AND slug = $2 AND ${PUBLISHED_PUBLIC}`,
    [type, slug],
  );
  if (!row) return null; // not a real published page — let the caller's default apply (404s noindex anyway)
  return Boolean(row.is_indexable);
}

export { PUBLISHED_PUBLIC };
