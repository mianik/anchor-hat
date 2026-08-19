/**
 * List a site as accepting guest posts. Always lands in 'pending' — nothing a user submits
 * appears on the board until a moderator approves it (moderation.post.ts).
 */

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Record<string, unknown>>(event);

  const domain = normalizeDomain(String(body?.domain ?? body?.siteUrl ?? ''));
  if (!domain || !domain.includes('.')) {
    throw createError({ statusCode: 400, statusMessage: 'Enter a valid site domain.' });
  }

  const title = requiredText(body?.title, 160, 'A listing title');
  const accepts = oneOf(body?.accepts, ACCEPTS, 'guest_post');
  const pool = usePg();

  try {
    const { rows: [row] } = await pool.query(
      `INSERT INTO marketplace_listings
         (workspace_id, created_by, domain, site_url, title, description, categories,
          language, country, monthly_traffic, domain_rating, accepts, accepts_other, link_type,
          price_usd, turnaround_days, max_links, sample_url, guidelines, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12, $13, $14, $15, $16,
               $17, $18, $19, 'pending')
       RETURNING *`,
      [
        session.workspaceId,
        session.userId,
        domain,
        siteUrlFor(String(body?.siteUrl ?? ''), domain),
        title,
        cleanText(body?.description, 4000),
        JSON.stringify(parseTags(body?.categories)),
        cleanText(body?.language, 12),
        cleanText(body?.country, 2)?.toUpperCase() ?? null,
        optionalNumber(body?.monthlyTraffic, 1_000_000_000),
        optionalNumber(body?.domainRating, 100),
        accepts,
        acceptsOtherFor(accepts, body?.acceptsOther),
        oneOf(body?.linkType, LINK_TYPES, 'dofollow'),
        optionalNumber(body?.priceUsd, 1_000_000),
        optionalNumber(body?.turnaroundDays, 365),
        optionalNumber(body?.maxLinks, 100),
        cleanText(body?.sampleUrl, 500),
        cleanText(body?.guidelines, 4000),
      ],
    );
    return mapListing({ ...row, seller_name: session.workspaceName, is_mine: true });
  } catch (err) {
    // uq_ml_ws_domain — this workspace already has a listing for the site. The *other*
    // uniqueness rule (one approved listing per domain platform-wide) can't fire here,
    // since nothing is inserted as approved.
    if ((err as { code?: string })?.code === '23505') {
      throw createError({
        statusCode: 409,
        statusMessage: `You already have a listing for ${domain}. Edit that one instead.`,
      });
    }
    throw err;
  }
});
