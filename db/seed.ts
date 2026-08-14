/**
 * Local/dev seed data. Mirrors what apps/web/app/utils/mock-data.ts used to hardcode in the
 * UI, so the switch from mock data to real API calls doesn't change what the app looks like —
 * it changes where the data comes from. Idempotent: re-running clears and re-inserts.
 *
 * Usage: node dist/db/seed.js
 */

import { createHash, randomBytes, scrypt } from 'node:crypto';
import { promisify } from 'node:util';
import { Client } from 'pg';

function md5(value: string): Buffer {
  return createHash('md5').update(value).digest();
}

// Duplicated from apps/web/server/utils/password.ts (Nitro auto-import, not reachable from
// this plain Node script) — must stay byte-for-byte compatible with it so the seeded demo
// user can actually log in.
const scryptAsync = promisify(scrypt);
async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt.toString('hex')}:${derived.toString('hex')}`;
}

const DEMO_EMAIL = 'demo@anchorhat.com';
const DEMO_PASSWORD = 'anchorhat-demo';

async function seed(): Promise<void> {
  const client = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
  await client.connect();

  try {
    await client.query('BEGIN');

    // Clean slate for dev re-seeding. Deleting the demo user cascades to workspace_members,
    // refresh_tokens, and password_reset_tokens; deleting the workspace cascades to projects.
    await client.query(`DELETE FROM users WHERE email = $1`, [DEMO_EMAIL]);
    await client.query(`DELETE FROM link_flags`);
    await client.query(`DELETE FROM referring_domains`);
    await client.query(`DELETE FROM projects`);
    await client.query(`DELETE FROM workspaces WHERE slug = 'anchor-hat'`);

    const { rows: [ws] } = await client.query(
      `INSERT INTO workspaces (name, slug, plan, credit_cap_usd, credit_used_usd, credit_period_start)
       VALUES ('Anchor Hat', 'anchor-hat', 'beta', 25.00, 8.42, date_trunc('month', now()))
       RETURNING id`,
    );

    const passwordHash = await hashPassword(DEMO_PASSWORD);
    const { rows: [demoUser] } = await client.query(
      `INSERT INTO users (email, password_hash, name, email_verified_at)
       VALUES ($1, $2, 'Demo User', now())
       RETURNING id`,
      [DEMO_EMAIL, passwordHash],
    );
    await client.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [ws.id, demoUser.id],
    );

    const projects = [
      { name: 'Anchor Hat — main site', target: 'anchorhat.com' },
      { name: 'Anchor Hat — blog', target: 'blog.anchorhat.com' },
      { name: 'Acme Co. (client)', target: 'client-acme.io' },
      { name: 'Northwind Dev (client)', target: 'client-northwind.dev' },
    ];
    const projectIds: Record<string, number> = {};
    for (const p of projects) {
      const { rows: [row] } = await client.query(
        `INSERT INTO projects (workspace_id, name, target, last_synced_at)
         VALUES ($1, $2, $3, now() - (random() * interval '3 days'))
         RETURNING id`,
        [ws.id, p.name, p.target],
      );
      projectIds[p.target] = row.id;
    }

    interface DomainSeed {
      domain: string;
      rank: number;
      quality: number;
      toxicity: number;
      backlinks: number;
      dofollow: number;
      firstSeen: string;
      flag?: { ruleCode: string; severity: string; reason: string };
    }

    const domainsByProject: Record<string, DomainSeed[]> = {
      'anchorhat.com': [
        { domain: 'techcrunch.com', rank: 912, quality: 94.2, toxicity: 0, backlinks: 2, dofollow: 2, firstSeen: '2024-02-11' },
        { domain: 'searchengineland.com', rank: 861, quality: 91.5, toxicity: 0, backlinks: 1, dofollow: 1, firstSeen: '2024-05-03' },
        { domain: 'devtoolsreview.io', rank: 402, quality: 71.8, toxicity: 6, backlinks: 1, dofollow: 1, firstSeen: '2024-09-27' },
        { domain: 'niche-seo-blog.net', rank: 210, quality: 52.3, toxicity: 18, backlinks: 3, dofollow: 3, firstSeen: '2025-01-19' },
        {
          domain: 'guest-post-network.club', rank: 88, quality: 28.6, toxicity: 52, backlinks: 4, dofollow: 4, firstSeen: '2025-07-08',
          flag: { ruleCode: 'exact_match_money_anchor', severity: 'high', reason: 'exact-match anchor "buy backlinks" from domain_from_rank 88' },
        },
        {
          domain: 'freewebdirectory.xyz', rank: 34, quality: 11.4, toxicity: 78, backlinks: 1, dofollow: 1, firstSeen: '2025-11-02',
          flag: { ruleCode: 'link_farm_dilution', severity: 'high', reason: 'page_from_external_links 340 with domain_from_rank 34' },
        },
        {
          domain: 'linkfarm-hub.top', rank: 12, quality: 4.1, toxicity: 96, backlinks: 1, dofollow: 1, firstSeen: '2026-01-14',
          flag: { ruleCode: 'spam_score_critical', severity: 'critical', reason: 'backlink_spam_score 92 >= 60' },
        },
      ],
      'client-acme.io': [
        { domain: 'acme-partners.org', rank: 540, quality: 79.4, toxicity: 2, backlinks: 1, dofollow: 1, firstSeen: '2023-12-01' },
        {
          domain: 'subnet-share-04.ru', rank: 45, quality: 19.2, toxicity: 66, backlinks: 2, dofollow: 2, firstSeen: '2025-09-10',
          flag: { ruleCode: 'subnet_clustering', severity: 'high', reason: '14 referring domains share this /24 subnet' },
        },
        {
          domain: 'cheap-links-4u.win', rank: 9, quality: 2.8, toxicity: 99, backlinks: 6, dofollow: 6, firstSeen: '2026-03-22',
          flag: { ruleCode: 'spam_score_critical', severity: 'critical', reason: 'backlink_spam_score 97 >= 60' },
        },
      ],
    };

    for (const [target, domains] of Object.entries(domainsByProject)) {
      const projectId = projectIds[target];
      for (const d of domains) {
        const { rows: [rd] } = await client.query(
          `INSERT INTO referring_domains
             (workspace_id, project_id, domain, domain_hash, domain_rank, quality_score,
              toxicity_score, backlinks_count, dofollow_count, first_seen, scored_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, now())
           RETURNING id`,
          [ws.id, projectId, d.domain, md5(d.domain), d.rank, d.quality, d.toxicity,
            d.backlinks, d.dofollow, d.firstSeen],
        );

        if (d.flag) {
          await client.query(
            `INSERT INTO link_flags
               (workspace_id, project_id, subject_type, subject_id, rule_code, severity,
                weight, reason, profile_version)
             VALUES ($1, $2, 'referring_domain', $3, $4, $5, $6, $7, 1)`,
            [ws.id, projectId, rd.id, d.flag.ruleCode, d.flag.severity, d.toxicity, d.flag.reason],
          );
        }
      }
    }

    await client.query('COMMIT');
    console.log('seeded 1 workspace, 1 user, 4 projects, 10 referring domains, 4 flags');
    console.log(`log in with ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    await client.end();
  }
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
