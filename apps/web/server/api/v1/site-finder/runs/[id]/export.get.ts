/**
 * CSV export of a run's results — the deliverable is a list, so it should leave the app as
 * one. Two columns by default (domain, content URL), exactly what the feature promises;
 * `?columns=full` adds keyword/position/blog verdict for anyone who wants the working detail.
 *
 * `?blogsOnly=true` exports only confirmed real blogs.
 */

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  // Quote when the value contains a delimiter, quote, or newline; escape inner quotes.
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const id = Number(getRouterParam(event, 'id'));
  if (!Number.isInteger(id)) {
    throw createError({ statusCode: 400, statusMessage: 'invalid run id' });
  }

  const query = getQuery(event);
  const full = String(query.columns ?? '') === 'full';

  const pool = usePg();
  const { rows: [run] } = await pool.query(
    `SELECT id, blogs_only FROM site_finder_runs WHERE id = $1 AND workspace_id = $2`,
    [id, session.workspaceId],
  );
  if (!run) {
    throw createError({ statusCode: 404, statusMessage: 'run not found' });
  }

  // Same rule as the detail endpoint: absent the param, the run's own setting decides, so a
  // blogs-only run exports blogs and nobody has to remember to add a flag.
  const blogsOnly = query.blogsOnly == null
    ? run.blogs_only === true
    : String(query.blogsOnly) === 'true';

  const { rows } = await pool.query(
    `SELECT domain, content_url, keyword, position, is_blog, blog_score
       FROM site_finder_results
      WHERE workspace_id = $1 AND run_id = $2
        ${blogsOnly ? 'AND is_blog IS TRUE' : ''}
      ORDER BY domain ASC, position ASC`,
    [session.workspaceId, id],
  );

  const header = full
    ? ['domain', 'content_url', 'keyword', 'position', 'is_blog', 'blog_score']
    : ['domain', 'content_url'];

  const lines = [header.join(',')];
  for (const r of rows) {
    const cells = full
      ? [r.domain, r.content_url, r.keyword, r.position, r.is_blog, r.blog_score]
      : [r.domain, r.content_url];
    lines.push(cells.map(csvCell).join(','));
  }

  const suffix = blogsOnly ? '-blogs' : '';
  setHeader(event, 'Content-Type', 'text/csv; charset=utf-8');
  setHeader(event, 'Content-Disposition', `attachment; filename="site-finder-run-${id}${suffix}.csv"`);
  return lines.join('\n');
});
