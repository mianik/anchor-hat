/**
 * Shared rules for the marketplace routes.
 *
 * The rest of the API is safe by construction: every query filters on the caller's
 * workspace_id, so a missing predicate is a broken feature, not a leak. The marketplace
 * inverts that — its whole point is reading rows other workspaces wrote — so the equivalent
 * safety net has to live somewhere explicit. That's this file:
 *
 *   - `BROWSE_STATUS` is the only status other workspaces may see, and every browse route
 *     builds its WHERE clause from it rather than typing 'approved' inline.
 *   - `loadOwnedListing` / `loadOwnedRequest` are the only way a route mutates a row, and
 *     they check ownership before returning it.
 *   - `requirePlatformAdmin` gates moderation, which is the one power that crosses tenants.
 *
 * If you add a marketplace route, reach for these — a hand-written `WHERE status = ...` is
 * how a pending or rejected listing ends up on someone else's screen.
 */
import type { H3Event } from 'h3';

/** The one status a row is visible to workspaces other than its author. */
export const BROWSE_STATUS = 'approved';

/**
 * What a site will run. 'other' is the escape hatch — the seller names the arrangement
 * themselves in `accepts_other` (sponsored review, homepage banner, newsletter mention…)
 * instead of us guessing at an ever-growing enum. Kept here rather than duplicated per route
 * so the create and edit paths can't drift apart from the DB CHECK.
 */
export const ACCEPTS = ['guest_post', 'link_insert', 'both', 'other'] as const;
export const LINK_TYPES = ['dofollow', 'nofollow', 'either'] as const;

/**
 * `accepts_other` is only meaningful for accepts='other', and the DB enforces the pairing
 * (ck_ml_accepts_other). Normalizing here turns what would be a raw 500 from that constraint
 * into a 400 the form can show, and drops any stale label when the seller switches away.
 */
export function acceptsOtherFor(accepts: string, value: unknown): string | null {
  if (accepts !== 'other') return null;
  const label = cleanText(value, 120);
  if (!label) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Describe the placement type you accept.',
    });
  }
  return label;
}

/**
 * Joins the author's marketplace profile onto a listing/request query. Every board row carries
 * the author's public identity — display name, profile slug, and whether they've said they're
 * a site owner and/or a link buyer — so a card can badge and link them without a second query.
 *
 * LEFT JOIN, not INNER: a workspace with no profile row simply hasn't opened the settings page
 * yet, which is a normal state, not a missing row (see 013_marketplace_profiles.sql). The
 * COALESCE onto workspaces.name is what keeps such a member from rendering as blank.
 *
 * `alias` is the listings/requests table alias the caller used ('l' or 'r').
 */
export function profileJoin(alias: string): string {
  return `JOIN workspaces w ON w.id = ${alias}.workspace_id
          LEFT JOIN marketplace_profiles p ON p.workspace_id = ${alias}.workspace_id`;
}

/** The profile columns every board row selects. Pairs with profileJoin(). */
export const PROFILE_COLUMNS = `
  COALESCE(NULLIF(btrim(p.display_name), ''), w.name) AS author_name,
  w.slug AS author_slug,
  COALESCE(p.is_link_buyer, false) AS author_is_link_buyer,
  COALESCE(p.is_site_owner, false) AS author_is_site_owner`;

/** Shared shape for the author block on a listing/request, and for the profile page itself. */
function mapAuthor(row: Record<string, unknown>) {
  return {
    name: (row.author_name as string) ?? null,
    slug: (row.author_slug as string) ?? null,
    isLinkBuyer: Boolean(row.author_is_link_buyer),
    isSiteOwner: Boolean(row.author_is_site_owner),
  };
}

export function mapProfile(row: Record<string, unknown>) {
  return {
    slug: row.slug as string,
    displayName: (row.display_name as string) || (row.name as string),
    bio: (row.bio as string) ?? null,
    websiteUrl: (row.website_url as string) ?? null,
    isLinkBuyer: Boolean(row.is_link_buyer),
    isSiteOwner: Boolean(row.is_site_owner),
    isMine: Boolean(row.is_mine),
  };
}

export type SubjectType = 'listing' | 'request';

export interface Subject {
  type: SubjectType;
  id: number;
  title: string;
  status: string;
  ownerWorkspaceId: string;
}

export async function requirePlatformAdmin(event: H3Event) {
  const session = await requireAuth(event);
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT is_platform_admin FROM users WHERE id = $1`,
    [session.userId],
  );
  if (!row?.is_platform_admin) {
    throw createError({ statusCode: 403, statusMessage: 'Moderator access required.' });
  }
  return session;
}

export async function isPlatformAdmin(userId: string): Promise<boolean> {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT is_platform_admin FROM users WHERE id = $1`,
    [userId],
  );
  return Boolean(row?.is_platform_admin);
}

/**
 * Strips scheme, credentials, www. and path so `https://WWW.Example.com/blog/` and
 * `example.com` collide on the uq_ml_domain_approved index instead of both being "approved".
 */
export function normalizeDomain(input: string): string {
  const trimmed = String(input ?? '').trim().toLowerCase();
  if (!trimmed) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  let host: string;
  try {
    host = new URL(withScheme).hostname;
  } catch {
    return '';
  }
  return host.replace(/^www\./, '');
}

/** A displayable https:// URL for a listing, whatever shape the seller typed. */
export function siteUrlFor(input: string, domain: string): string {
  const trimmed = String(input ?? '').trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 500);
  return `https://${domain}`;
}

export function cleanText(value: unknown, maxLength: number): string | null {
  const text = String(value ?? '').trim();
  if (!text) return null;
  return text.slice(0, maxLength);
}

export function requiredText(value: unknown, maxLength: number, field: string): string {
  const text = cleanText(value, maxLength);
  if (!text) throw createError({ statusCode: 400, statusMessage: `${field} is required.` });
  return text;
}

/** Non-negative number or null — empty strings from a form field mean "unset", not 0. */
export function optionalNumber(value: unknown, max: number): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(n, max);
}

/** Free-text tag list from a comma-separated blob or a JSON array; deduped, lowercased. */
export function parseTags(value: unknown, maxTags = 8, maxLength = 40): string[] {
  const raw = Array.isArray(value) ? value.map(String) : String(value ?? '').split(',');
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const entry of raw) {
    const tag = entry.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!tag || tag.length > maxLength || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
    if (tags.length >= maxTags) break;
  }
  return tags;
}

export function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback;
}

/**
 * Loads a listing the caller owns — 404 (not 403) when it belongs to someone else, so the
 * endpoint doesn't confirm that an id exists to a workspace with no business knowing.
 */
export async function loadOwnedListing(id: number, workspaceId: string) {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT * FROM marketplace_listings WHERE id = $1 AND workspace_id = $2`,
    [id, workspaceId],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Listing not found.' });
  return row;
}

export async function loadOwnedRequest(id: number, workspaceId: string) {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `SELECT * FROM marketplace_requests WHERE id = $1 AND workspace_id = $2`,
    [id, workspaceId],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Request not found.' });
  return row;
}

/**
 * Resolves the thing a thread hangs off. Only approved subjects can be contacted: a pending
 * listing isn't public yet, so nobody outside the author's workspace should be able to
 * discover it by opening a thread against its id.
 */
export async function loadSubject(type: SubjectType, id: number): Promise<Subject> {
  const pool = usePg();
  const table = type === 'listing' ? 'marketplace_listings' : 'marketplace_requests';
  const titleColumn = type === 'listing' ? `title || ' (' || domain || ')'` : 'title';
  const { rows: [row] } = await pool.query(
    `SELECT id, workspace_id, status, ${titleColumn} AS title FROM ${table} WHERE id = $1`,
    [id],
  );
  if (!row || row.status !== BROWSE_STATUS) {
    throw createError({ statusCode: 404, statusMessage: 'That post is no longer available.' });
  }
  return {
    type,
    id: Number(row.id),
    title: String(row.title).slice(0, 200),
    status: row.status,
    ownerWorkspaceId: String(row.workspace_id),
  };
}

export function parseId(value: string | undefined, label = 'id'): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw createError({ statusCode: 400, statusMessage: `Invalid ${label}.` });
  }
  return id;
}

/* -------------------------------------------------------------------------- */
/* Row mappers — one place that decides what leaves the server                 */
/* -------------------------------------------------------------------------- */

/**
 * Browse responses carry the *workspace name* of the author, never an email or user id.
 * Contact happens through a thread; the marketplace is not an email-harvesting surface.
 */
export function mapListing(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    domain: row.domain as string,
    siteUrl: row.site_url as string,
    title: row.title as string,
    description: (row.description as string) ?? null,
    categories: (row.categories as string[]) ?? [],
    language: (row.language as string) ?? null,
    country: (row.country as string) ?? null,
    monthlyTraffic: row.monthly_traffic != null ? Number(row.monthly_traffic) : null,
    domainRating: row.domain_rating != null ? Number(row.domain_rating) : null,
    accepts: row.accepts as string,
    acceptsOther: (row.accepts_other as string) ?? null,
    linkType: row.link_type as string,
    priceUsd: row.price_usd != null ? Number(row.price_usd) : null,
    turnaroundDays: row.turnaround_days != null ? Number(row.turnaround_days) : null,
    maxLinks: row.max_links != null ? Number(row.max_links) : null,
    sampleUrl: (row.sample_url as string) ?? null,
    guidelines: (row.guidelines as string) ?? null,
    status: row.status as string,
    reviewNote: (row.review_note as string) ?? null,
    sellerName: (row.author_name as string) ?? (row.seller_name as string) ?? null,
    author: mapAuthor(row),
    reviewMessageCount: row.message_count != null ? Number(row.message_count) : 0,
    lastAuthorReplyAt: row.last_author_reply_at ?? null,
    isMine: Boolean(row.is_mine),
    threadId: row.thread_id != null ? Number(row.thread_id) : null,
    approvedAt: row.approved_at ?? null,
    createdAt: row.created_at,
  };
}

export function mapRequest(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    title: row.title as string,
    description: (row.description as string) ?? null,
    targetDomain: (row.target_domain as string) ?? null,
    targetUrl: (row.target_url as string) ?? null,
    categories: (row.categories as string[]) ?? [],
    anchorExamples: (row.anchor_examples as string[]) ?? [],
    language: (row.language as string) ?? null,
    country: (row.country as string) ?? null,
    linkType: row.link_type as string,
    quantity: row.quantity != null ? Number(row.quantity) : null,
    minDomainRating: row.min_domain_rating != null ? Number(row.min_domain_rating) : null,
    minMonthlyTraffic: row.min_monthly_traffic != null ? Number(row.min_monthly_traffic) : null,
    budgetMinUsd: row.budget_min_usd != null ? Number(row.budget_min_usd) : null,
    budgetMaxUsd: row.budget_max_usd != null ? Number(row.budget_max_usd) : null,
    deadline: row.deadline ?? null,
    status: row.status as string,
    reviewNote: (row.review_note as string) ?? null,
    buyerName: (row.author_name as string) ?? (row.buyer_name as string) ?? null,
    author: mapAuthor(row),
    reviewMessageCount: row.message_count != null ? Number(row.message_count) : 0,
    lastAuthorReplyAt: row.last_author_reply_at ?? null,
    isMine: Boolean(row.is_mine),
    threadId: row.thread_id != null ? Number(row.thread_id) : null,
    approvedAt: row.approved_at ?? null,
    createdAt: row.created_at,
  };
}
