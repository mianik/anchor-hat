/**
 * The review conversation between a moderator and the author of a listing/request, and the
 * in-app notifications that tell the author something happened.
 *
 * This is the second cross-tenant surface in the codebase, and its rule is *not* the
 * marketplace's status gate — a review conversation is about a row that is deliberately **not**
 * public yet. So the safety net here is authorship: only the workspace that wrote the row, or a
 * platform admin, may read or post. `loadReviewSubject` is the single place that decides it, and
 * every review route goes through it — see 014_review_conversations.sql for why this can't just
 * reuse marketplace_threads.
 */
import type { H3Event } from 'h3';

const TABLES = {
  listing: 'marketplace_listings',
  request: 'marketplace_requests',
} as const;

export type ReviewSubjectType = keyof typeof TABLES;

export interface ReviewSubject {
  type: ReviewSubjectType;
  id: number;
  title: string;
  status: string;
  workspaceId: string;
  /** True when the caller reached this as a platform admin rather than as the author. */
  asModerator: boolean;
}

export function parseSubjectType(value: unknown): ReviewSubjectType {
  return value === 'request' ? 'request' : 'listing';
}

/**
 * Resolves a listing/request the caller is allowed to discuss, or throws.
 *
 * 404 rather than 403 for a row belonging to someone else, matching `loadOwnedListing` — the
 * endpoint shouldn't confirm that an id exists to a workspace with no business knowing.
 */
export async function loadReviewSubject(
  event: H3Event,
  type: ReviewSubjectType,
  id: number,
): Promise<ReviewSubject> {
  const session = await requireAuth(event);
  const pool = usePg();

  const titleColumn = type === 'listing' ? `title || ' (' || domain || ')'` : 'title';
  const { rows: [row] } = await pool.query(
    `SELECT id, workspace_id, status, ${titleColumn} AS title FROM ${TABLES[type]} WHERE id = $1`,
    [id],
  );
  if (!row) throw createError({ statusCode: 404, statusMessage: 'Not found.' });

  const isAuthor = String(row.workspace_id) === String(session.workspaceId);
  const admin = isAuthor ? false : await isPlatformAdmin(session.userId);
  if (!isAuthor && !admin) throw createError({ statusCode: 404, statusMessage: 'Not found.' });

  return {
    type,
    id: Number(row.id),
    title: String(row.title),
    status: String(row.status),
    workspaceId: String(row.workspace_id),
    asModerator: !isAuthor,
  };
}

export async function postReviewMessage(opts: {
  subject: Pick<ReviewSubject, 'type' | 'id'>;
  body: string;
  fromModerator: boolean;
  senderUserId: string;
}) {
  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `INSERT INTO marketplace_review_messages
       (subject_type, subject_id, from_moderator, sender_user_id, body)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [opts.subject.type, opts.subject.id, opts.fromModerator, opts.senderUserId, opts.body],
  );
  return mapReviewMessage(row);
}

export function mapReviewMessage(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    fromModerator: Boolean(row.from_moderator),
    body: row.body as string,
    createdAt: row.created_at,
  };
}

/**
 * Writes an in-app notification for a workspace. Fire-and-forget from the caller's point of
 * view but awaited, so a moderation decision and the notice about it commit or fail together
 * rather than leaving an author silently un-told.
 */
export async function notify(opts: {
  workspaceId: string;
  type: string;
  title: string;
  body?: string | null;
  link?: string | null;
}) {
  const pool = usePg();
  await pool.query(
    `INSERT INTO notifications (workspace_id, type, title, body, link)
     VALUES ($1, $2, $3, $4, $5)`,
    [opts.workspaceId, opts.type, opts.title.slice(0, 200), opts.body?.slice(0, 500) ?? null, opts.link ?? null],
  );
}

export function mapNotification(row: Record<string, unknown>) {
  return {
    id: Number(row.id),
    type: row.type as string,
    title: row.title as string,
    body: (row.body as string) ?? null,
    link: (row.link as string) ?? null,
    readAt: row.read_at ?? null,
    createdAt: row.created_at,
  };
}
