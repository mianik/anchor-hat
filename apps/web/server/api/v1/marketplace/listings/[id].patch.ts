/**
 * Owner-side edit of a listing. Two shapes:
 *
 *   { action: 'pause' | 'resume' }  — the seller's own off switch. Keeps the approval, so
 *                                     resuming does not re-enter the moderation queue.
 *   { ...fields }                   — a content edit, which *does* send it back to 'pending':
 *                                     an approved listing whose offer was rewritten is an
 *                                     unreviewed listing again.
 */

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'listing id');
  const body = await readBody<Record<string, unknown>>(event);
  const pool = usePg();

  const existing = await loadOwnedListing(id, session.workspaceId);

  if (body?.action === 'pause' || body?.action === 'resume') {
    const from = body.action === 'pause' ? 'approved' : 'paused';
    const to = body.action === 'pause' ? 'paused' : 'approved';
    if (existing.status !== from) {
      throw createError({
        statusCode: 409,
        statusMessage: `Can only ${body.action} a listing that is ${from}.`,
      });
    }
    const { rows: [row] } = await pool.query(
      `UPDATE marketplace_listings SET status = $3 WHERE id = $1 AND workspace_id = $2 RETURNING *`,
      [id, session.workspaceId, to],
    );
    return mapListing({ ...row, seller_name: session.workspaceName, is_mine: true });
  }

  const domain = body?.domain != null || body?.siteUrl != null
    ? normalizeDomain(String(body?.domain ?? body?.siteUrl ?? ''))
    : String(existing.domain);
  if (!domain || !domain.includes('.')) {
    throw createError({ statusCode: 400, statusMessage: 'Enter a valid site domain.' });
  }

  const accepts = oneOf(body?.accepts, ACCEPTS, 'guest_post');

  try {
    const { rows: [row] } = await pool.query(
      `UPDATE marketplace_listings SET
         domain = $3, site_url = $4, title = $5, description = $6, categories = $7::jsonb,
         language = $8, country = $9, monthly_traffic = $10, domain_rating = $11,
         accepts = $12, link_type = $13, price_usd = $14, turnaround_days = $15,
         max_links = $16, sample_url = $17, guidelines = $18, accepts_other = $19,
         status = 'pending', review_note = NULL, reviewed_by = NULL, reviewed_at = NULL
         -- approved_at is deliberately left alone: browse order is by first approval, so
         -- editing a listing can't be used to bounce it back to the top of the board.
       WHERE id = $1 AND workspace_id = $2
       RETURNING *`,
      [
        id,
        session.workspaceId,
        domain,
        siteUrlFor(String(body?.siteUrl ?? existing.site_url ?? ''), domain),
        requiredText(body?.title ?? existing.title, 160, 'A listing title'),
        cleanText(body?.description, 4000),
        JSON.stringify(parseTags(body?.categories)),
        cleanText(body?.language, 12),
        cleanText(body?.country, 2)?.toUpperCase() ?? null,
        optionalNumber(body?.monthlyTraffic, 1_000_000_000),
        optionalNumber(body?.domainRating, 100),
        accepts,
        oneOf(body?.linkType, LINK_TYPES, 'dofollow'),
        optionalNumber(body?.priceUsd, 1_000_000),
        optionalNumber(body?.turnaroundDays, 365),
        optionalNumber(body?.maxLinks, 100),
        cleanText(body?.sampleUrl, 500),
        cleanText(body?.guidelines, 4000),
        acceptsOtherFor(accepts, body?.acceptsOther),
      ],
    );
    return mapListing({ ...row, seller_name: session.workspaceName, is_mine: true });
  } catch (err) {
    if ((err as { code?: string })?.code === '23505') {
      throw createError({
        statusCode: 409,
        statusMessage: `You already have another listing for ${domain}.`,
      });
    }
    throw err;
  }
});
