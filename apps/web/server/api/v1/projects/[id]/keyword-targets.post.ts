import { createHash } from 'node:crypto';

/**
 * Replaces the project's keyword-target selection. The workflow suggests the top 3 GSC
 * queries but the client can override — anything present in gsc_queries keeps its metrics
 * for display; unknown keywords are stored as manual entries.
 */

interface Body {
  keywords?: Array<{ keyword?: string; page?: string | null }>;
}

const MAX_TARGETS = 10;

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
  }

  const pool = usePg();
  const { rows: [project] } = await pool.query(
    `SELECT id FROM projects WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!project) {
    throw createError({ statusCode: 404, statusMessage: 'project not found' });
  }

  const body = await readBody<Body>(event);
  if (!Array.isArray(body?.keywords) || body.keywords.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Pick at least one keyword.' });
  }
  if (body.keywords.length > MAX_TARGETS) {
    throw createError({ statusCode: 400, statusMessage: `At most ${MAX_TARGETS} keyword targets.` });
  }

  // Normalize + dedupe before touching the DB, so a duplicate in the request body doesn't
  // blow up the insert's unique constraint.
  const seen = new Set<string>();
  const targets: Array<{ keyword: string; page: string | null }> = [];
  for (const entry of body.keywords) {
    const keyword = (entry?.keyword ?? '').trim().toLowerCase();
    if (!keyword || keyword.length > 512 || seen.has(keyword)) continue;
    seen.add(keyword);
    const page = typeof entry?.page === 'string' && /^https?:\/\//i.test(entry.page) ? entry.page : null;
    targets.push({ keyword, page });
  }
  if (targets.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'No valid keywords in the request.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM keyword_targets WHERE workspace_id = $1 AND project_id = $2`,
      [session.workspaceId, id],
    );
    for (const t of targets) {
      await client.query(
        `INSERT INTO keyword_targets
           (workspace_id, project_id, keyword, keyword_hash, page, source, clicks, impressions, position)
         SELECT $1, $2, $3, $4, $5,
                CASE WHEN g.query IS NULL THEN 'manual' ELSE 'gsc' END,
                g.clicks, g.impressions, g.position
           FROM (SELECT 1) AS one
           LEFT JOIN LATERAL (
             SELECT sum(clicks)::int AS clicks, sum(impressions)::int AS impressions,
                    round(avg(position), 1) AS position, min(query) AS query
               FROM gsc_queries
              WHERE workspace_id = $1 AND project_id = $2 AND query = $3
              HAVING count(*) > 0
           ) g ON true`,
        [session.workspaceId, id, t.keyword, md5(t.keyword), t.page],
      );
    }
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }

  return { ok: true, count: targets.length };
});
