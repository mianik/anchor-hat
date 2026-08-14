/**
 * Minimal enqueue-only client for the `jobs` table (see db/migrations/001_init.sql and
 * packages/core/src/queue/postgres-queue.ts, which is what the VPS worker leases from).
 *
 * Deliberately not importing PostgresQueue from packages/core here: apps/web and the worker
 * are separate npm projects, each with their own `pg` install, and importing a class typed
 * against one package's `Pool` while calling it with the other's produces the classic
 * monorepo dual-instance type error (structurally-identical but nominally-different `Pool`
 * types). The insert this needs is small and stable enough that duplicating it beats fighting
 * that — see workers/handlers.ts / postgres-queue.ts for the leasing side of the same table.
 */
export async function enqueueJob(
  type: string,
  payload: Record<string, unknown>,
  opts: { workspaceId: string; estCostUsd?: number } ,
): Promise<void> {
  const pool = usePg();
  await pool.query(
    `INSERT INTO jobs (workspace_id, queue, type, payload, est_cost_usd)
     VALUES ($1, 'default', $2, $3::jsonb, $4)`,
    [opts.workspaceId, type, JSON.stringify(payload), opts.estCostUsd ?? 0],
  );
}
