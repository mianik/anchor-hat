/**
 * Mock data for the pages that aren't backed by a real API yet — prospecting and outreach
 * are later build-order phases (see root CLAUDE.md) with no tables populated. Dashboard,
 * projects, and the review queue fetch from server/api/v1/** now; their mock arrays lived
 * here before that and are gone.
 */

export type Verdict = 'good' | 'neutral' | 'suspect' | 'toxic';
export type Severity = 'info' | 'low' | 'medium' | 'high' | 'critical';

export interface Prospect {
  id: number;
  domain: string;
  domainRank: number;
  sharedCompetitors: number;
  relevance: number;
  attainability: number;
  status: 'new' | 'queued' | 'contacted' | 'dismissed';
}

export interface CampaignStep {
  id: number;
  name: string;
  target: number;
  contacted: number;
  replied: number;
  status: 'draft' | 'active' | 'paused';
}

export const prospects: Prospect[] = [
  { id: 1, domain: 'saastools-weekly.com', domainRank: 588, sharedCompetitors: 4, relevance: 0.87, attainability: 0.42, status: 'new' },
  { id: 2, domain: 'marketingland-digest.co', domainRank: 471, sharedCompetitors: 3, relevance: 0.74, attainability: 0.55, status: 'new' },
  { id: 3, domain: 'indiehackers-resources.dev', domainRank: 392, sharedCompetitors: 5, relevance: 0.81, attainability: 0.63, status: 'queued' },
  { id: 4, domain: 'growthstack.io', domainRank: 340, sharedCompetitors: 2, relevance: 0.69, attainability: 0.38, status: 'new' },
  { id: 5, domain: 'seoreviewhub.com', domainRank: 615, sharedCompetitors: 6, relevance: 0.9, attainability: 0.29, status: 'contacted' },
];

export const campaigns: CampaignStep[] = [
  { id: 1, name: 'Q3 SaaS tools roundups', target: 40, contacted: 12, replied: 3, status: 'active' },
  { id: 2, name: 'Broken link replacement — Acme', target: 25, contacted: 0, replied: 0, status: 'draft' },
];

export function verdictLabel(v: Verdict): string {
  return { good: 'Good', neutral: 'Neutral', suspect: 'Suspect', toxic: 'Toxic' }[v];
}
