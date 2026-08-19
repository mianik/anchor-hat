/**
 * Starts a Site Finder run: stores the keyword list and enqueues `site_finder.run` for the
 * first keyword. The worker chains itself through the rest (workers/site-finder.ts).
 *
 * Enqueue-and-return, like scan.post.ts — the scraping is minutes of throttled wall clock
 * per keyword and has no business happening inside a request.
 */

interface Body {
  keywords?: unknown;
  projectId?: number | null;
  positionFrom?: number;
  positionTo?: number;
  verifyBlogs?: boolean;
  blogsOnly?: boolean;
}

const MAX_KEYWORDS = 200;
const MAX_KEYWORD_LENGTH = 200;

/**
 * The searched band. Site Finder targets positions 3–30: the top two are almost always the
 * brand or a giant that will never accept a pitch, and past 30 relevance falls off faster
 * than the list grows. DEEPEST_POSITION is a hard ceiling, not just a default — widening it
 * is a deliberate change here rather than something a request body can ask for.
 */
const DEFAULT_POSITION_FROM = 3;
const DEFAULT_POSITION_TO = 30;
const DEEPEST_POSITION = 30;

/** US English. 2840 is DataForSEO's location code for the United States. */
const US_LOCATION_CODE = 2840;
const US_LANGUAGE_CODE = 'en';

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Body>(event);

  // Accept a newline/comma-separated blob (what the textarea sends) or a JSON array.
  const raw: string[] = Array.isArray(body?.keywords)
    ? body.keywords.map((k) => String(k))
    : String(body?.keywords ?? '').split(/[\n,]+/);

  const seen = new Set<string>();
  const keywords: string[] = [];
  for (const entry of raw) {
    const keyword = entry.trim().replace(/\s+/g, ' ');
    if (!keyword || keyword.length > MAX_KEYWORD_LENGTH) continue;
    const key = keyword.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    keywords.push(keyword);
  }

  if (keywords.length === 0) {
    throw createError({ statusCode: 400, statusMessage: 'Enter at least one keyword.' });
  }
  if (keywords.length > MAX_KEYWORDS) {
    throw createError({
      statusCode: 400,
      statusMessage: `At most ${MAX_KEYWORDS} keywords per run — each one costs 9 throttled Google requests.`,
    });
  }

  const positionFrom = Math.max(
    1, Math.min(Number(body?.positionFrom ?? DEFAULT_POSITION_FROM), DEEPEST_POSITION),
  );
  const positionTo = Math.max(
    positionFrom, Math.min(Number(body?.positionTo ?? DEFAULT_POSITION_TO), DEEPEST_POSITION),
  );

  // blogs_only is the default and it forces verification: the run is only allowed to claim a
  // domain is a blog if it actually fetched and classified it.
  const blogsOnly = body?.blogsOnly !== false;
  const verifyBlogs = blogsOnly || body?.verifyBlogs !== false;

  const pool = usePg();

  // A project is optional (Site Finder is keyword-driven), but if one is named it must belong
  // to the caller's workspace.
  let projectId: number | null = null;
  if (body?.projectId != null && body.projectId !== ('' as unknown)) {
    const candidate = Number(body.projectId);
    if (!Number.isInteger(candidate)) {
      throw createError({ statusCode: 400, statusMessage: 'invalid project id' });
    }
    const { rows: [project] } = await pool.query(
      `SELECT id FROM projects WHERE id = $1 AND workspace_id = $2`,
      [candidate, session.workspaceId],
    );
    if (!project) throw createError({ statusCode: 404, statusMessage: 'project not found' });
    projectId = candidate;
  }

  const { rows: [run] } = await pool.query(
    `INSERT INTO site_finder_runs
       (workspace_id, project_id, keywords, keyword_count, position_from, position_to,
        verify_blogs, blogs_only, location_code, language_code, status, created_by)
     VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, $9, $10, 'queued', $11)
     RETURNING id`,
    [
      session.workspaceId, projectId, JSON.stringify(keywords), keywords.length,
      positionFrom, positionTo, verifyBlogs, blogsOnly,
      US_LOCATION_CODE, US_LANGUAGE_CODE, session.userId ?? null,
    ],
  );

  const runId = Number(run.id);
  await enqueueJob('site_finder.run', { runId, keywordIndex: 0 }, { workspaceId: session.workspaceId });

  return {
    id: runId,
    status: 'queued',
    keywordCount: keywords.length,
    keywords,
    positionFrom,
    positionTo,
    blogsOnly,
  };
});
