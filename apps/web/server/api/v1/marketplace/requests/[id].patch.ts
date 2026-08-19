/**
 * Owner-side edit of a backlink request. `{ action: 'close' | 'reopen' }` toggles whether the
 * buyer is still taking replies; any field edit re-enters moderation, same rule as
 * listings/[id].patch.ts.
 */

const LINK_TYPES = ['dofollow', 'nofollow', 'either'] as const;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = parseId(getRouterParam(event, 'id'), 'request id');
  const body = await readBody<Record<string, unknown>>(event);
  const pool = usePg();

  const existing = await loadOwnedRequest(id, session.workspaceId);

  if (body?.action === 'close' || body?.action === 'reopen') {
    const from = body.action === 'close' ? 'approved' : 'closed';
    const to = body.action === 'close' ? 'closed' : 'approved';
    if (existing.status !== from) {
      throw createError({
        statusCode: 409,
        statusMessage: `Can only ${body.action} a request that is ${from}.`,
      });
    }
    const { rows: [row] } = await pool.query(
      `UPDATE marketplace_requests SET status = $3 WHERE id = $1 AND workspace_id = $2 RETURNING *`,
      [id, session.workspaceId, to],
    );
    return mapRequest({ ...row, buyer_name: session.workspaceName, is_mine: true });
  }

  const budgetMin = optionalNumber(body?.budgetMinUsd, 1_000_000);
  const budgetMax = optionalNumber(body?.budgetMaxUsd, 1_000_000);
  if (budgetMin != null && budgetMax != null && budgetMax < budgetMin) {
    throw createError({ statusCode: 400, statusMessage: 'Maximum budget is below the minimum.' });
  }

  const deadline = cleanText(body?.deadline, 10);
  if (deadline && !/^\d{4}-\d{2}-\d{2}$/.test(deadline)) {
    throw createError({ statusCode: 400, statusMessage: 'Deadline must be a YYYY-MM-DD date.' });
  }

  const { rows: [row] } = await pool.query(
    `UPDATE marketplace_requests SET
       title = $3, description = $4, target_domain = $5, target_url = $6,
       categories = $7::jsonb, anchor_examples = $8::jsonb, language = $9, country = $10,
       link_type = $11, quantity = $12, min_domain_rating = $13, min_monthly_traffic = $14,
       budget_min_usd = $15, budget_max_usd = $16, deadline = $17,
       status = 'pending', review_note = NULL, reviewed_by = NULL, reviewed_at = NULL
     WHERE id = $1 AND workspace_id = $2
     RETURNING *`,
    [
      id,
      session.workspaceId,
      requiredText(body?.title ?? existing.title, 160, 'A short summary of what you need'),
      cleanText(body?.description, 4000),
      normalizeDomain(String(body?.targetDomain ?? body?.targetUrl ?? '')) || null,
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
