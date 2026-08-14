import { createHash } from 'node:crypto';
import type { SerpItem } from '../packages/core/src/providers/serp.js';
import { DataForSeoSerpClient } from '../packages/core/src/providers/serp.js';
import type { HandlerContext } from './handlers.js';

/**
 * Shared pieces of the prospect.* job chain
 * (prospect.competitors → prospect.gap → prospect.guest_posts).
 */

export function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

/**
 * Domains that rank for everything and will never give a backlink via outreach — dropped
 * from SERP results before anything is stored.
 */
export const SERP_NOISE_DOMAINS = new Set([
  'google.com', 'youtube.com', 'facebook.com', 'wikipedia.org', 'amazon.com', 'reddit.com',
  'pinterest.com', 'quora.com', 'linkedin.com', 'twitter.com', 'x.com', 'instagram.com',
  'tiktok.com', 'apple.com', 'microsoft.com', 'yelp.com', 'tripadvisor.com', 'etsy.com',
  'ebay.com', 'walmart.com',
]);

/** projects.target may be a bare domain, a subdomain, or a full URL. */
export function normalizeTargetDomain(target: string): string {
  let host = target.trim().toLowerCase();
  if (/^https?:\/\//.test(host)) {
    try { host = new URL(host).hostname; } catch { /* keep as-is */ }
  }
  return host.replace(/^www\./, '').replace(/\/.*$/, '');
}

export interface ProspectProject {
  id: number;
  workspace_id: number;
  target: string;
  country: string | null;
  language: string | null;
}

export async function loadProject(ctx: HandlerContext): Promise<ProspectProject> {
  // Coerce rather than typeof-check: pg returns BIGINT columns as strings, so a payload
  // built from a DB row (as the chain's own enqueues are) carries "9", not 9.
  const projectId = Number(ctx.job.payload.projectId);
  if (!Number.isInteger(projectId)) {
    throw new Error(`${ctx.job.type} job ${ctx.job.id} is missing a numeric projectId in its payload`);
  }
  const { rows: [project] } = await ctx.pool.query(
    `SELECT id, workspace_id, target, country, language FROM projects WHERE id = $1`,
    [projectId],
  );
  if (!project) throw new Error(`project ${projectId} not found`);
  return { ...project, id: Number(project.id), workspace_id: Number(project.workspace_id) };
}

export async function loadKeywordTargets(
  ctx: HandlerContext, project: ProspectProject, limit: number,
): Promise<string[]> {
  const { rows } = await ctx.pool.query(
    `SELECT keyword FROM keyword_targets
      WHERE workspace_id = $1 AND project_id = $2
      ORDER BY clicks DESC NULLS LAST, id ASC
      LIMIT $3`,
    [project.workspace_id, project.id, limit],
  );
  return rows.map((r) => r.keyword as string);
}

/** Domains already linking to the project — a prospect list must never re-pitch them. */
export async function loadExistingReferrers(
  ctx: HandlerContext, project: ProspectProject,
): Promise<Set<string>> {
  const { rows } = await ctx.pool.query(
    `SELECT domain FROM referring_domains WHERE workspace_id = $1 AND project_id = $2`,
    [project.workspace_id, project.id],
  );
  return new Set(rows.map((r) => (r.domain as string).toLowerCase().replace(/^www\./, '')));
}

export async function setProspectStatus(
  ctx: HandlerContext, projectId: number, status: 'running' | 'done' | 'failed', error?: string,
): Promise<void> {
  await ctx.pool.query(
    `UPDATE projects SET prospect_status = $2, last_prospect_error = $3 WHERE id = $1`,
    [projectId, status, error?.slice(0, 500) ?? null],
  );
}

/** Real SERP client when credentials exist, otherwise the caller falls back to mocks. */
export function serpClientOrNull(ctx: HandlerContext): DataForSeoSerpClient | null {
  const login = process.env.DATAFORSEO_LOGIN;
  const password = process.env.DATAFORSEO_PASSWORD;
  if (!login || !password) return null;
  return new DataForSeoSerpClient(
    { login, password, timeoutMs: Number(process.env.DATAFORSEO_TIMEOUT_MS ?? 60_000) },
    ctx.pool,
  );
}

/** Drop SERP noise + the client's own domain, keep first (best-positioned) hit per domain. */
export function usableSerpDomains(items: SerpItem[], targetDomain: string): SerpItem[] {
  const seen = new Set<string>();
  const out: SerpItem[] = [];
  for (const item of items) {
    const root = item.domain.split('.').slice(-2).join('.');
    if (item.domain === targetDomain || item.domain.endsWith(`.${targetDomain}`)) continue;
    if (SERP_NOISE_DOMAINS.has(item.domain) || SERP_NOISE_DOMAINS.has(root)) continue;
    if (seen.has(item.domain)) continue;
    seen.add(item.domain);
    out.push(item);
  }
  return out;
}
