/** Cross-project verdict counts for the dashboard donut — same thresholds as
 * server/utils/verdict.ts, computed in SQL so it scales past what's reasonable to pull
 * client-side and re-bucket in JS. */
export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const pool = usePg();
  const { rows: [row] } = await pool.query(`
    SELECT
      COUNT(*) FILTER (WHERE toxicity_score >= 60)                                    AS toxic,
      COUNT(*) FILTER (WHERE toxicity_score >= 30 AND toxicity_score < 60)             AS suspect,
      COUNT(*) FILTER (WHERE toxicity_score < 30 AND quality_score >= 55)              AS good,
      COUNT(*) FILTER (WHERE toxicity_score < 30 AND quality_score < 55)               AS neutral,
      COUNT(*)                                                                         AS total
    FROM referring_domains
    WHERE workspace_id = $1
  `, [session.workspaceId]);

  return {
    good: Number(row.good),
    neutral: Number(row.neutral),
    suspect: Number(row.suspect),
    toxic: Number(row.toxic),
    total: Number(row.total),
  };
});
