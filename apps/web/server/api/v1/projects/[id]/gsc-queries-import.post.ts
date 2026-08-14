import { createHash } from 'node:crypto';

/**
 * Imports a Google Search Console *Performance* export for a project (distinct from
 * gsc-import.post.ts, which takes the Links report). The UI export ZIP contains
 * Queries.csv (query,clicks,impressions,ctr,position) and Pages.csv (page,...) — either
 * can be uploaded here, as can an API-shaped CSV with both page and query columns.
 *
 * Shape is detected per row, not from the header (GSC localizes header text): a first cell
 * that parses as a URL is a page row, anything else is a query row; a second cell that
 * parses as a URL makes it a combined query+page row. Header lines drop out because their
 * numeric cells don't parse.
 *
 * This data drives keyword-target suggestion (top pages + top queries by clicks) — the
 * workflow's "pick top 3 pages and keywords or let the client pick".
 */

interface Body {
  csv?: string;
}

interface ParsedRow {
  query: string | null;
  page: string | null;
  clicks: number;
  impressions: number;
  ctr: number | null;
  position: number | null;
}

const MAX_CSV_BYTES = 25_000_000;

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cells.push(cur); cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells;
}

function isUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

/** GSC exports CTR as "12.34%" and position with locale variance — parse forgivingly. */
function num(value: string | undefined): number | null {
  if (value == null) return null;
  const cleaned = value.trim().replace(/%$/, '').replace(/,/g, '');
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function parsePerformanceCsv(csv: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  for (const rawLine of csv.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cells = splitCsvLine(line).map((c) => c.trim());
    const first = cells[0] ?? '';
    if (!first) continue;

    let query: string | null = null;
    let page: string | null = null;
    let metricsStart: number;

    if (isUrl(first)) {
      page = first;
      metricsStart = 1;
    } else if (isUrl(cells[1] ?? '')) {
      query = first.toLowerCase();
      page = cells[1] ?? null;
      metricsStart = 2;
    } else {
      query = first.toLowerCase();
      metricsStart = 1;
    }

    const clicks = num(cells[metricsStart]);
    const impressions = num(cells[metricsStart + 1]);
    // Header lines ("Top queries,Clicks,...") fail here and drop out.
    if (clicks == null || impressions == null) continue;

    rows.push({
      query,
      page,
      clicks: Math.round(clicks),
      impressions: Math.round(impressions),
      ctr: num(cells[metricsStart + 2]),
      position: num(cells[metricsStart + 3]),
    });
  }
  return rows;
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
  if (typeof body?.csv !== 'string' || !body.csv.trim()) {
    throw createError({ statusCode: 400, statusMessage: 'Attach a Search Console performance export (.csv).' });
  }
  if (body.csv.length > MAX_CSV_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'That file is too large for a GSC performance export.' });
  }

  const parsed = parsePerformanceCsv(body.csv);
  if (parsed.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No performance rows recognized — export Queries.csv or Pages.csv from Search Console → Performance.',
    });
  }

  let imported = 0;
  for (let i = 0; i < parsed.length; i += 500) {
    const chunk = parsed.slice(i, i + 500);
    const values: unknown[] = [];
    const placeholders = chunk.map((row, j) => {
      const base = j * 9;
      values.push(
        session.workspaceId, id, row.query, row.page,
        md5(`${row.query ?? ''}|${row.page ?? ''}`),
        row.clicks, row.impressions, row.ctr, row.position,
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9})`;
    });
    const result = await pool.query(
      `INSERT INTO gsc_queries
         (workspace_id, project_id, query, page, row_hash, clicks, impressions, ctr, position)
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (workspace_id, project_id, row_hash) DO UPDATE SET
         clicks = EXCLUDED.clicks,
         impressions = EXCLUDED.impressions,
         ctr = EXCLUDED.ctr,
         position = EXCLUDED.position,
         imported_at = now()`,
      values,
    );
    imported += result.rowCount ?? 0;
  }

  const { rows: [agg] } = await pool.query(
    `SELECT count(*) FILTER (WHERE query IS NOT NULL) AS queries,
            count(*) FILTER (WHERE page IS NOT NULL AND query IS NULL) AS pages
       FROM gsc_queries WHERE workspace_id = $1 AND project_id = $2`,
    [session.workspaceId, id],
  );

  return { rowsParsed: parsed.length, imported, queries: Number(agg.queries), pages: Number(agg.pages) };
});
