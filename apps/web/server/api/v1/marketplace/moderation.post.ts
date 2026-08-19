/**
 * Record a moderation verdict on a pending listing/request. One endpoint for both subject types
 * — the two tables differ in columns, not in what moderation does to them.
 *
 * Three verdicts:
 *   approve         → on the board.
 *   request_changes → still off the board, but an open conversation: the note is posted as the
 *                     first review message and the author can reply, fix, and resubmit.
 *   reject          → the hard no. Also resubmittable (editing resets to 'pending'), but it
 *                     reads as "this breaks a rule" rather than "nearly there".
 *
 * Every verdict notifies the author's workspace, and every note becomes a review message so the
 * conversation reads as one thread rather than a note field plus a chat.
 */

const TABLES = {
  listing: 'marketplace_listings',
  request: 'marketplace_requests',
} as const;

const STATUS_BY_ACTION = {
  approve: 'approved',
  request_changes: 'changes_requested',
  reject: 'rejected',
} as const;

type Action = keyof typeof STATUS_BY_ACTION;

const NOTIFICATION = {
  approve: {
    type: 'moderation_approved',
    title: (t: string) => `Approved: ${t}`,
    body: () => 'It is live on the board now.',
  },
  request_changes: {
    type: 'moderation_changes_requested',
    title: (t: string) => `Changes requested: ${t}`,
    body: (note: string) => note,
  },
  reject: {
    type: 'moderation_rejected',
    title: (t: string) => `Not published: ${t}`,
    body: (note: string) => note,
  },
} as const;

export default defineEventHandler(async (event) => {
  const admin = await requirePlatformAdmin(event);
  const body = await readBody<{ type?: string; id?: number; action?: string; note?: string }>(event);

  const type = parseSubjectType(body?.type);
  const id = parseId(String(body?.id ?? ''), `${type} id`);

  const action = body?.action as Action;
  if (!(action in STATUS_BY_ACTION)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'action must be approve, request_changes or reject.',
    });
  }

  const note = cleanText(body?.note, 500);
  if (action !== 'approve' && !note) {
    // A verdict the author can't act on generates a support ticket, not a fixed listing.
    throw createError({
      statusCode: 400,
      statusMessage: action === 'reject'
        ? 'Give a reason when rejecting.'
        : 'Say what needs changing.',
    });
  }

  const pool = usePg();
  const approve = action === 'approve';

  let row;
  try {
    ({ rows: [row] } = await pool.query(
      // $2 carries the verdict as a boolean rather than reusing the status string in both the
      // SET and the CASE — Postgres infers a parameter's type from its first use, and the same
      // placeholder read as varchar in one place and text in another is a 42P08.
      `UPDATE ${TABLES[type]}
          SET status = $5,
              review_note = $3,
              reviewed_by = $4,
              reviewed_at = now(),
              -- COALESCE keeps the original approval date through a later edit + re-approval,
              -- so browse order reflects when a site actually joined the board.
              approved_at = CASE WHEN $2 THEN COALESCE(approved_at, now()) ELSE approved_at END
        -- 'approved' is in the list on purpose: a problem often surfaces *after* something is
        -- live, and a moderator who spots it needs to be able to raise it and pull the row off
        -- the board. Requesting changes on a live listing unpublishes it; approved_at is kept
        -- by the COALESCE above, so re-approving restores its original place in browse order
        -- rather than bumping it to the top.
        -- (No backticks in this comment: it sits inside a JS template literal.)
        WHERE id = $1 AND status IN ('pending', 'rejected', 'changes_requested', 'approved', 'paused')
        RETURNING *`,
      [id, approve, note, admin.userId, STATUS_BY_ACTION[action]],
    ));
  } catch (err) {
    // uq_ml_domain_approved: some other workspace already holds the approved listing for this
    // domain. Two workspaces claiming one site is a real case (agency vs. site owner), so the
    // moderator gets told which conflict they hit rather than a 500.
    if ((err as { code?: string })?.code === '23505') {
      throw createError({
        statusCode: 409,
        statusMessage: 'Another workspace already has an approved listing for that domain. '
          + 'Reject one of the two claims before approving this one.',
      });
    }
    throw err;
  }

  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Not found, or it is no longer awaiting review.',
    });
  }

  // The note *is* the moderator's message — posting it here keeps the review conversation
  // complete, so an author reading the thread sees the verdict in line with the discussion
  // rather than having to cross-reference a separate field.
  if (note) {
    await postReviewMessage({
      subject: { type, id },
      body: note,
      fromModerator: true,
      senderUserId: admin.userId,
    });
  }

  const title = type === 'listing' ? `${row.title} (${row.domain})` : row.title;
  const copy = NOTIFICATION[action];
  await notify({
    workspaceId: String(row.workspace_id),
    type: copy.type,
    title: copy.title(String(title)),
    body: copy.body(note ?? ''),
    link: '/marketplace/mine',
  });

  return type === 'listing' ? mapListing(row) : mapRequest(row);
});
