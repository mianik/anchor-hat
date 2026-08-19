/**
 * One Site Finder run: progress, the result list, and the final report aggregate.
 *
 * Query params:
 *   blogsOnly        only results confirmed as real blogs. Omitted → the run's own
 *                    blogs_only setting, so a blogs-only run reports blogs by default and
 *                    the caller has to opt *out* to see what was filtered.
 *   limit / offset   paging over results (default 500 per page)
 */

const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 2000;

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid run id' });
  }

  const query = getQuery(event);
  const limit = Math.min(Math.max(Number(query.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);
  const offset = Math.max(Number(query.offset ?? 0), 0);

  const pool = usePg();
  const { rows: [run] } = await pool.query(
    `SELECT id, project_id, keywords, keyword_count, keywords_done, next_keyword_index,
            position_from, position_to, verify_blogs, blogs_only,
            location_code, language_code, search_engine, fetcher_label, engine_max_position,
            status, last_error, requests_made,
            created_at, started_at, finished_at,
            EXTRACT(EPOCH FROM (COALESCE(finished_at, now()) - started_at))::int AS elapsed_seconds
       FROM site_finder_runs
      WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!run) {
    throw createError({ statusCode: 404, statusMessage: 'run not found' });
  }

  const blogsOnly = query.blogsOnly == null
    ? run.blogs_only === true
    : String(query.blogsOnly) === 'true';

  const { rows: results } = await pool.query(
    `SELECT id, keyword, domain, content_url, position, is_blog, blog_score, blog_signals
       FROM site_finder_results
      WHERE workspace_id = $1 AND run_id = $2
        ${blogsOnly ? 'AND is_blog IS TRUE' : ''}
      ORDER BY (is_blog IS TRUE) DESC, blog_score DESC NULLS LAST, position ASC, domain ASC
      LIMIT $3 OFFSET $4`,
    [session.workspaceId, id, limit, offset],
  );

  // The "final report": what the run actually produced, aggregated.
  const { rows: [report] } = await pool.query(
    `SELECT count(*)::int                                        AS urls,
            count(DISTINCT domain)::int                          AS domains,
            count(*) FILTER (WHERE is_blog IS TRUE)::int          AS blog_urls,
            count(DISTINCT domain) FILTER (WHERE is_blog IS TRUE)::int AS blog_domains,
            count(*) FILTER (WHERE is_blog IS FALSE)::int         AS non_blog_urls,
            count(*) FILTER (WHERE is_blog IS NULL)::int          AS unchecked_urls
       FROM site_finder_results
      WHERE workspace_id = $1 AND run_id = $2`,
    [session.workspaceId, id],
  );

  const { rows: perKeyword } = await pool.query(
    `SELECT keyword,
            count(*)::int AS urls,
            count(*) FILTER (WHERE is_blog IS TRUE)::int AS blogs
       FROM site_finder_results
      WHERE workspace_id = $1 AND run_id = $2
      GROUP BY keyword
      ORDER BY count(*) DESC`,
    [session.workspaceId, id],
  );

  const keywords: string[] = Array.isArray(run.keywords) ? run.keywords : [];

  // Progress is computed here rather than in the page, so the CSV/API and the UI can never
  // disagree about how far along a run is.
  const total = Number(run.keyword_count) || 0;
  const done = Number(run.keywords_done) || 0;
  const remaining = Math.max(0, total - done);
  const elapsedSeconds = run.elapsed_seconds != null ? Number(run.elapsed_seconds) : null;
  // Mean seconds per finished keyword, projected over what is left. Null until at least one
  // keyword has landed — an ETA off zero samples is noise, not information.
  const etaSeconds = done > 0 && elapsedSeconds != null && remaining > 0
    ? Math.round((elapsedSeconds / done) * remaining)
    : null;

  return {
    run: {
      id: Number(run.id),
      projectId: run.project_id != null ? Number(run.project_id) : null,
      keywords,
      keywordCount: total,
      keywordsDone: done,
      keywordsRemaining: remaining,
      percentDone: total > 0 ? Math.round((done / total) * 100) : 0,
      elapsedSeconds,
      etaSeconds,
      // Which keyword the worker is on / would resume at — useful when a run is blocked.
      currentKeyword: keywords[run.next_keyword_index] ?? null,
      positionFrom: run.position_from,
      positionTo: run.position_to,
      verifyBlogs: run.verify_blogs,
      blogsOnly: run.blogs_only,
      locationCode: run.location_code,
      languageCode: run.language_code,
      // Which engine actually produced these positions — a Bing position is not a Google one.
      searchEngine: run.search_engine,
      fetcherLabel: run.fetcher_label,
      // Set when the source couldn't reach the whole requested band (Bing tops out at 10).
      engineMaxPosition: run.engine_max_position,
      /** The band actually searched, which is what the results represent. */
      effectivePositionTo: run.engine_max_position != null
        ? Math.min(run.position_to, run.engine_max_position)
        : run.position_to,
      status: run.status,
      lastError: run.last_error,
      requestsMade: run.requests_made,
      createdAt: run.created_at,
      startedAt: run.started_at,
      finishedAt: run.finished_at,
    },
    /** Whether the returned `results` are filtered to confirmed blogs. */
    blogsOnly,
    report: {
      urls: report.urls,
      domains: report.domains,
      blogUrls: report.blog_urls,
      blogDomains: report.blog_domains,
      nonBlogUrls: report.non_blog_urls,
      uncheckedUrls: report.unchecked_urls,
      perKeyword,
    },
    results: results.map((r) => ({
      id: Number(r.id),
      keyword: r.keyword,
      domain: r.domain,
      contentUrl: r.content_url,
      position: r.position,
      isBlog: r.is_blog,
      blogScore: r.blog_score,
      blogSignals: r.blog_signals ?? null,
    })),
  };
});
