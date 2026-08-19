/**
 * Post what kind of backlinks you're looking for. Like listings, starts 'pending' and is
 * invisible to other workspaces until moderated.
 */

const LINK_TYPES = ['dofollow', 'nofollow', 'either'] as const;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Record<string, unknown>>(event);

  const title = requiredText(body?.title, 160, 'A short summary of what you need');

  // The target is optional on purpose — plenty of buyers won't name the money site publicly,
  // and forcing it would just get a fake domain typed in.
  const targetDomain = body?.targetDomain || body?.targetUrl
    ? normalizeDomain(String(body?.targetDomain ?? body?.targetUrl ?? ''))
    : '';

  const budgetMin = optionalNumber(body?.budgetMinUsd, 1_000_000);
  const budgetMax = optionalNumber(body?.budgetMaxUsd, 1_000_000);
  if (budgetMin != null && budgetMax != null && budgetMax < budgetMin) {
    throw createError({ statusCode: 400, statusMessage: 'Maximum budget is below the minimum.' });
  }

  const deadline = cleanText(body?.deadline, 10);
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    throw createError({ statusCode: 400, statusMessage: 'Deadline must be a YYYY-MM-DD date.' });
  }

  const pool = usePg();
  const { rows: [row] } = await pool.query(
    `INSERT INTO marketplace_requests
       (workspace_id, created_by, title, description, target_domain, target_url, categories,
        anchor_examples, language, country, link_type, quantity, min_domain_rating,
        min_monthly_traffic, budget_min_usd, budget_max_usd, deadline, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $12, $13, $14, $15,
             $16, $17, 'pending')
     RETURNING *`,
    [
      session.workspaceId,
      session.userId,
      title,
      cleanText(body?.description, 4000),
      targetDomain || null,
      cleanText(body?.targetUrl, 500),
      JSON.stringify(parseTags(body?.categories)),
      JSON.stringify(parseTags(body?.anchorExamples, 10, 80)),
      cleanText(body?.language, 12),
      cleanText(body?.country, 2)?.toUpperCase() ?? null,
      oneOf(body?.linkType, LINK_TYPES, 'dofollow'),
      optionalNumber(body?.quantity, 1000),
      optionalNumber(body?.minDomainRating, 100),
      optionalNumber(body?.minMonthlyTraffic, 1_000_000_000),
      budgetMin,
      budgetMax,
      deadline,
    ],
  );

  return mapRequest({ ...row, buyer_name: session.workspaceName, is_mine: true });
});
