export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();
  const { rows: [ws] } = await pool.query(
    `SELECT id, name, plan, credit_cap_usd, credit_used_usd, credit_period_start
       FROM workspaces
      WHERE id = $1`,
    [session.workspaceId],
  );
  if (!ws) {
    throw createError({ statusCode: 404, statusMessage: 'Workspace not found' });
  }
  return {
    id: ws.id,
    name: ws.name,
    plan: ws.plan,
    creditCapUsd: Number(ws.credit_cap_usd),
    creditUsedUsd: Number(ws.credit_used_usd),
    creditPeriodStart: ws.credit_period_start,
  };
});
