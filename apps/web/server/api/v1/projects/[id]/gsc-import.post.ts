import { createHash } from 'node:crypto';

/**
 * Imports a Google Search Console "Links" CSV export for a project. GSC's API doesn't
 * expose the Links report (UI export is the only way out of Google), so this accepts the
 * file contents rather than doing an OAuth sync. Handles both export shapes:
 *
 *  - "Top linking sites"  — one bare domain per row (site-level)
 *  - "Latest links" / "Top linking pages" — one linking-page URL per row, optionally with
 *    a last-crawled date column
 *
 * Format is detected per-row from the first cell (URL vs. bare domain), not from the
 * header — GSC localizes header text, so it can't be relied on. Re-importing the same
 * file is a no-op (ON CONFLICT DO NOTHING on the row hash).
 */

interface Body {
  csv?: string;
}

interface ParsedRow {
  domain: string;
  linkingPage: string | null;
  lastCrawled: Date | null;
}

const MAX_CSV_BYTES = 25_000_000; // "Latest links" caps at 100k rows — well under this

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

/** Minimal CSV line split with quote handling — GSC exports are simple, but URLs can be quoted. */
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

function normalizeDomain(host: string): string | null {
  const value = host.trim().toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/.test(value)) {
    return null;
  }
  return value;
}

function parseGscCsv(csv: string): ParsedRow[] {
  const rows: ParsedRow[] = [];
  for (const rawLine of csv.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const cells = splitCsvLine(line);
    const first = (cells[0] ?? '').trim();
    if (!first) continue;

    if (/^https?:\/\//i.test(first)) {
      let url: URL;
      try { url = new URL(first); } catch { continue; }
      const domain = normalizeDomain(url.hostname);
      if (!domain) continue;
      const dateCell = (cells[1] ?? '').trim();
      const parsed = dateCell ? new Date(dateCell) : null;
      rows.push({
        domain,
        linkingPage: first,
        lastCrawled: parsed && !Number.isNaN(parsed.getTime()) ? parsed : null,
      });
    } else {
      // Bare domain ⇒ "Top linking sites" row. Header lines fail domain validation and drop out.
      const domain = normalizeDomain(first);
      if (domain) rows.push({ domain, linkingPage: null, lastCrawled: null });
    }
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
    throw createError({ statusCode: 400, statusMessage: 'Attach a Search Console links export (.csv).' });
  }
  if (body.csv.length > MAX_CSV_BYTES) {
    throw createError({ statusCode: 413, statusMessage: 'That file is too large for a GSC links export.' });
  }

  const parsed = parseGscCsv(body.csv);
  if (parsed.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'No link rows recognized — export "Top linking sites" or "Latest links" from Search Console → Links.',
    });
  }

  let imported = 0;
  for (let i = 0; i < parsed.length; i += 500) {
    const chunk = parsed.slice(i, i + 500);
    const values: unknown[] = [];
    const placeholders = chunk.map((row, j) => {
      const base = j * 6;
      values.push(
        session.workspaceId, id, row.domain, row.linkingPage,
        md5(`${row.domain}|${row.linkingPage ?? ''}`), row.lastCrawled,
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`;
    });
    const result = await pool.query(
      `INSERT INTO gsc_links (workspace_id, project_id, domain, linking_page, link_hash, last_crawled)
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (workspace_id, project_id, link_hash) DO NOTHING`,
      values,
    );
    imported += result.rowCount ?? 0;
  }

  const { rows: [agg] } = await pool.query(
    `SELECT count(DISTINCT domain) AS domains FROM gsc_links WHERE workspace_id = $1 AND project_id = $2`,
    [session.workspaceId, id],
  );

  return { rowsParsed: parsed.length, imported, gscDomains: Number(agg.domains) };
});
