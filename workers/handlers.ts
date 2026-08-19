import type { Pool } from 'pg';
import type { Job, PostgresQueue } from '../packages/core/src/queue/postgres-queue.js';
import { ingestBacklinks } from './ingest-backlinks.js';
import { prospectCompetitors } from './prospect-competitors.js';
import { prospectGap } from './prospect-gap.js';
import { prospectGuestPosts } from './prospect-guest-posts.js';
import { siteFinderRun } from './site-finder.js';

export interface HandlerContext {
  job: Job;
  pool: Pool;
  queue: PostgresQueue;
}

export type Handler = (ctx: HandlerContext) => Promise<void>;

/**
 * Job type registry.
 *
 * Handler contract — the worker is a persistent process, but it still gets killed
 * mid-execution sometimes (crash, deploy, `kill`), so these still matter:
 *
 *  1. **Idempotent.** A handler may run twice for the same job (worker killed after the
 *     work landed but before `complete()`). Use `ON CONFLICT ... DO UPDATE`, never a blind
 *     `INSERT`.
 *  2. **Chunked for long work.** A handler can run longer than it could under the old
 *     cPanel budget, but should still self-chunk very large jobs (enqueue a continuation
 *     job with an offset) rather than holding one DB transaction open indefinitely.
 *  3. **Throws on failure.** Don't swallow errors — the runner records the message and
 *     schedules a backoff retry.
 *  4. **Records spend.** Any paid provider call goes through a client that writes
 *     `api_usage`. No direct fetch() to a billed API.
 */
export const handlers: Record<string, Handler> = {
  'ingest.backlinks': ingestBacklinks,
  // Prospecting chain — each handler enqueues the next, the last one flips
  // projects.prospect_status to 'done'.
  'prospect.competitors': prospectCompetitors,
  'prospect.gap': prospectGap,
  'prospect.guest_posts': prospectGuestPosts,
  // Site Finder — one keyword per job, chains itself to the next (workers/site-finder.ts).
  'site_finder.run': siteFinderRun,
  // 'ingest.summary':      ingestSummary,
  // 'ingest.spam_scores':  ingestSpamScores,     // batches 1000 targets/call
  // 'score.project':       scoreProject,         // pure CPU, no spend
  // 'contact.enrich':      enrichContacts,       // Hunter.io
  // 'outreach.send':       sendOutreach,         // respects mailbox caps
  // 'outreach.poll_inbox': pollInbox,            // IMAP reply/bounce detection
  // 'maintenance.prune':   pruneBacklinks,       // enforce projects.backlink_cap
};
