interface Body {
  target?: string;
  name?: string;
}

/** Bare domain or host, optionally with a scheme/path that gets stripped — "https://x.com/"
 * and "x.com" both end up as "x.com". Deliberately simple; real validation is "did the scan
 * come back with anything," not a regex. */
function normalizeTarget(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  value = value.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value)) {
    return null;
  }
  return value;
}

export default defineEventHandler(async (event) => {
  const session = await requireAuth(event);
  const body = await readBody<Body>(event);

  const target = body.target ? normalizeTarget(body.target) : null;
  if (!target) {
    throw createError({ statusCode: 400, statusMessage: 'Enter a valid domain, like example.com.' });
  }
  const name = body.name?.trim() || target;

  const pool = usePg();
  const { rows: [existing] } = await pool.query(
    `SELECT id FROM projects WHERE workspace_id = $1 AND target = $2`,
    [session.workspaceId, target],
  );
  if (existing) {
    throw createError({ statusCode: 409, statusMessage: 'This site is already a project.' });
  }

  // Creating a project *is* requesting its first backlink analysis — the project row and
  // the ingest.backlinks job land in one transaction so there's no window where a project
  // exists marked 'queued' with no job behind it (or vice versa). Cost estimate matches
  // scan.post.ts: $0.024/request + 200 rows * $0.000036 (packages/core/src/providers/
  // dataforseo.ts); the mock provider spends nothing.
  const client = await pool.connect();
  let project;
  try {
    await client.query('BEGIN');
    ({ rows: [project] } = await client.query(
      `INSERT INTO projects (workspace_id, name, target, scan_status)
       VALUES ($1, $2, $3, 'queued')
       RETURNING id, name, target, scan_status`,
      [session.workspaceId, name, target],
    ));
    await client.query(
      `INSERT INTO jobs (workspace_id, queue, type, payload, est_cost_usd)
       VALUES ($1, 'default', 'ingest.backlinks', $2::jsonb, $3)`,
      // pg returns bigint columns as strings — the worker handler requires a numeric projectId.
      [session.workspaceId, JSON.stringify({ projectId: Number(project.id) }), 0.031],
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  setResponseStatus(event, 201);
  return { id: project.id, name: project.name, target: project.target, scanStatus: project.scan_status };
});
