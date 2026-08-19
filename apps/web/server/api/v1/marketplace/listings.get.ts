/**
 * Browse the marketplace: approved listings from every workspace, filtered/sorted.
 *
 * Login-gated (requireAuth) even though it reads public-ish data — the whole point of the
 * board is that it isn't crawlable, and an anonymous JSON endpoint would undo the
 * robots.txt/noindex work on the pages (server/middleware/robots-tag.ts).
 *
 * BROWSE_STATUS / mapListing / parseTags come from server/utils/marketplace.ts via Nitro's
 * auto-imports, same as requireAuth and usePg.
 */

const SORTS = {
  newest: 'l.approved_at DESC NULLS LAST, l.id DESC',
  price_asc: 'l.price_usd ASC NULLS FIRST, l.id DESC',
  price_desc: 'l.price_usd DESC NULLS LAST, l.id DESC',
  dr_desc: 'l.domain_rating DESC NULLS LAST, l.id DESC',
  traffic_desc: 'l.monthly_traffic DESC NULLS LAST, l.id DESC',
} as const;

const PER_PAGE = 24;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const query = getQuery(event);
  const pool = usePg();

  // $1 is the viewer's workspace throughout: it drives `is_mine` and the existing-thread
  // lookup, not any visibility filter — visibility is status alone.
  const params: unknown[] = [session.workspaceId, BROWSE_STATUS];
  const where: string[] = ['l.status = $2'];

  const search = String(query.q ?? '').trim();
  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    where.push(`(lower(l.domain) LIKE $${params.length} OR lower(l.title) LIKE $${params.length})`);
  }

  const category = parseTags(query.category, 1)[0];
  if (category) {
    params.push(JSON.stringify([category]));
    where.push(`l.categories @> $${params.length}::jsonb`);
  }

  if (query.linkType === 'dofollow') {
    // 'either' sellers will place a dofollow on request, so they belong in this filter too.
    where.push(`l.link_type IN ('dofollow','either')`);
  }

  if (query.accepts === 'guest_post' || query.accepts === 'link_insert') {
    params.push(query.accepts);
    where.push(`(l.accepts = $${params.length} OR l.accepts = 'both')`);
  } else if (query.accepts === 'other') {
    // 'both' deliberately excluded here — it means guest posts *and* link inserts, not
    // "anything", so it isn't an answer to "show me the unusual arrangements".
    where.push(`l.accepts = 'other'`);
  }

  const maxPrice = Number(query.maxPrice);
  if (Number.isFinite(maxPrice) && maxPrice > 0) {
    params.push(maxPrice);
    // NULL price means free/negotiable — those stay in a "under $X" filter rather than
    // being silently dropped by a NULL comparison.
    where.push(`(l.price_usd IS NULL OR l.price_usd <= $${params.length})`);
  }

  const minDr = Number(query.minDr);
  if (Number.isFinite(minDr) && minDr > 0) {
    params.push(minDr);
    where.push(`l.domain_rating >= $${params.length}`);
  }

  const sort = oneOf(query.sort, Object.keys(SORTS) as (keyof typeof SORTS)[], 'newest');
  const page = Math.max(1, Number(query.page) || 1);
  params.push(PER_PAGE, (page - 1) * PER_PAGE);

  const { rows } = await pool.query(
    `SELECT l.*, ${PROFILE_COLUMNS},
            (l.workspace_id = $1) AS is_mine,
            t.id AS thread_id,
            count(*) OVER ()::int AS total_count
       FROM marketplace_listings l
       ${profileJoin('l')}
       LEFT JOIN marketplace_threads t
         ON t.subject_type = 'listing' AND t.subject_id = l.id
        AND t.initiator_workspace_id = $1
      WHERE ${where.join(' AND ')}
      ORDER BY ${SORTS[sort]}
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    items: rows.map(mapListing),
    total: rows[0]?.total_count ?? 0,
    page,
    perPage: PER_PAGE,
  };
});
