/**
 * The demand side of the board: approved "I'm looking for backlinks like this" posts from
 * every workspace. Same visibility rule and same login gate as listings.get.ts.
 */

const SORTS = {
  newest: 'r.approved_at DESC NULLS LAST, r.id DESC',
  budget_desc: 'r.budget_max_usd DESC NULLS LAST, r.id DESC',
  deadline: 'r.deadline ASC NULLS LAST, r.id DESC',
} as const;

const PER_PAGE = 24;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const query = getQuery(event);
  const pool = usePg();

  const params: unknown[] = [session.workspaceId, BROWSE_STATUS];
  const where: string[] = ['r.status = $2'];

  const search = String(query.q ?? '').trim();
  if (search) {
    params.push(`%${search.toLowerCase()}%`);
    where.push(`(lower(r.title) LIKE $${params.length} OR lower(coalesce(r.description,'')) LIKE $${params.length})`);
  }

  const category = parseTags(query.category, 1)[0];
  if (category) {
    params.push(JSON.stringify([category]));
    where.push(`r.categories @> $${params.length}::jsonb`);
  }

  if (query.linkType === 'dofollow') {
    where.push(`r.link_type IN ('dofollow','either')`);
  }

  const minBudget = Number(query.minBudget);
  if (Number.isFinite(minBudget) && minBudget > 0) {
    params.push(minBudget);
    // Match on the top of the buyer's range: a seller filtering "pays at least $X" wants
    // anyone who *could* pay it, and an open-ended budget (NULL max) qualifies.
    where.push(`(r.budget_max_usd IS NULL OR r.budget_max_usd >= $${params.length})`);
  }

  if (query.openOnly === 'true') {
    where.push(`(r.deadline IS NULL OR r.deadline >= current_date)`);
  }

  const sort = oneOf(query.sort, Object.keys(SORTS) as (keyof typeof SORTS)[], 'newest');
  const page = Math.max(1, Number(query.page) || 1);
  params.push(PER_PAGE, (page - 1) * PER_PAGE);

  const { rows } = await pool.query(
    `SELECT r.*, ${PROFILE_COLUMNS},
            (r.workspace_id = $1) AS is_mine,
            t.id AS thread_id,
            count(*) OVER ()::int AS total_count
       FROM marketplace_requests r
       ${profileJoin('r')}
       LEFT JOIN marketplace_threads t
         ON t.subject_type = 'request' AND t.subject_id = r.id
        AND t.initiator_workspace_id = $1
      WHERE ${where.join(' AND ')}
      ORDER BY ${SORTS[sort]}
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    items: rows.map(mapRequest),
    total: rows[0]?.total_count ?? 0,
    page,
    perPage: PER_PAGE,
  };
});
