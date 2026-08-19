/**
 * Aggregate marketplace numbers for the public /marketplace landing page.
 *
 * **The only unauthenticated route in the marketplace**, and the reason it can be is that it
 * returns nothing row-level: counts, a median price, and category *names*. No domain, no
 * workspace, no URL — nothing a scraper could turn into the link list that the browse pages
 * deliberately keep behind the login.
 */
export default defineEventHandler(async () => {
  const pool = usePg();

  const [totals, categories] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT count(*) FROM marketplace_listings WHERE status = 'approved')::int AS listings,
         (SELECT count(*) FROM marketplace_requests WHERE status = 'approved')::int AS requests,
         (SELECT percentile_disc(0.5) WITHIN GROUP (ORDER BY price_usd)
            FROM marketplace_listings
           WHERE status = 'approved' AND price_usd IS NOT NULL) AS median_price,
         (SELECT count(*) FROM marketplace_listings
           WHERE status = 'approved' AND (price_usd IS NULL OR price_usd = 0))::int AS free_listings`,
    ),
    pool.query(
      `SELECT c.value AS name, count(*)::int AS count
         FROM marketplace_listings l
         CROSS JOIN LATERAL jsonb_array_elements_text(l.categories) AS c(value)
        WHERE l.status = 'approved'
        GROUP BY c.value
        ORDER BY count DESC
        LIMIT 12`,
    ),
  ]);

  const row = totals.rows[0] ?? {};
  return {
    listings: row.listings ?? 0,
    requests: row.requests ?? 0,
    freeListings: row.free_listings ?? 0,
    medianPriceUsd: row.median_price != null ? Number(row.median_price) : null,
    categories: categories.rows.map((c) => ({ name: c.name as string, count: c.count as number })),
  };
});
