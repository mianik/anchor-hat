/**
 * Shared bits for site-wide feedback (016_feedback.sql) — the widget on every page writes it,
 * the Feedback section of /dashboard reads it.
 *
 * Unlike the marketplace utils next door, there is no visibility rule to centralise here: a
 * feedback row is never readable by anyone but a platform admin, and that's enforced by
 * server/middleware/require-super-admin.ts's deny-by-default gate rather than per-route SQL.
 * The one path that *is* open — the submit endpoint — is a single exact path on that
 * middleware's allowlist. See server/api/v1/feedback/index.post.ts.
 */
import { createHash } from 'node:crypto';

export const FEEDBACK_STATUSES = ['new', 'reviewed', 'resolved'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** Long enough for a real bug report with steps; short enough that the column isn't a dumping
 *  ground. The widget enforces the same number so the cap is visible before submitting. */
export const MESSAGE_MAX = 2000;

/** Throttle for the open submit endpoint: this many per sender per window, then 429. */
export const RATE_LIMIT = 5;
export const RATE_WINDOW_MINUTES = 10;

/** Equality-only handle on "the same sender" for the throttle — never read back as an address. */
export function hashIp(ip: string | undefined): Buffer | null {
  if (!ip) return null;
  return createHash('sha256').update(ip).digest();
}

export function isFeedbackStatus(value: unknown): value is FeedbackStatus {
  return FEEDBACK_STATUSES.includes(value as FeedbackStatus);
}

/**
 * Row → API shape. `submitter` collapses the three provenance columns into one thing the UI can
 * render: a signed-in sender is identified by account and workspace, a signed-out one by the
 * address they volunteered, and an anonymous one stays anonymous rather than rendering as a row
 * of empty fields.
 */
export function mapFeedback(row: Record<string, unknown>) {
  const name = (row.user_name as string) ?? null;
  const email = (row.user_email as string) ?? (row.email as string) ?? null;

  return {
    id: Number(row.id),
    message: row.message as string,
    pagePath: (row.page_path as string) ?? null,
    status: row.status as FeedbackStatus,
    createdAt: row.created_at,
    reviewedAt: row.reviewed_at ?? null,
    submitter: {
      name,
      email,
      workspaceName: (row.workspace_name as string) ?? null,
      signedIn: row.user_id !== null && row.user_id !== undefined,
    },
  };
}
