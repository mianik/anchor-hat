import type {
  Flag, LinkInput, NetworkContext, ProjectContext, ScoringProfile, Severity,
} from './types.js';

/**
 * Deterministic toxicity rules.
 *
 * Design principles:
 *  1. Every rule returns a *reason* and the *evidence* that tripped it. You are
 *     going to use this to justify disavowing someone's link — "score: 23" is
 *     not a justification.
 *  2. No single weak signal condemns a link. Rules that fire on one soft signal
 *     are capped at `medium`; `critical` is reserved for cases with no benign
 *     explanation.
 *  3. Rules never mutate state and never call out. They're pure predicates.
 */

const SEVERITY_POINTS: Record<Severity, number> = {
  info: 0, low: 5, medium: 12, high: 25, critical: 55,
};

export interface RuleContext {
  link: LinkInput;
  project: ProjectContext;
  network: NetworkContext;
  profile: ScoringProfile;
}

interface Rule {
  code: string;
  severity: Severity;
  /** returns evidence when it fires, null when it doesn't */
  test(ctx: RuleContext): Record<string, unknown> | null;
  reason(evidence: Record<string, unknown>): string;
}

const FOOTER_LOCATIONS = new Set(['footer', 'nav', 'aside', 'header']);

/**
 * Free/generic hosting platforms — a link from these is a link from a platform anyone can
 * spin up in seconds, not an independent site vouching for you. Not inherently toxic (plenty
 * of legitimate small blogs live here), but it's a real signal, so it's `medium`, not `high`.
 */
const FREE_HOSTING_SUFFIXES = [
  '.blogspot.com', '.wordpress.com', '.wixsite.com', '.weebly.com', '.blogger.com',
  '.tumblr.com', '.webador.com', '.webnode.com', '.jimdofree.com', '.sites.google.com',
  '.neocities.org', '.webs.com', '.yolasite.com', '.strikingly.com', '.carrd.co',
  '.medium.com', '.substack.com', '.livejournal.com',
];

/** Substrings that show up disproportionately in hacked, adult, pharma, and counterfeit-goods
 * spam page titles. Deliberately blunt — a title match alone caps at `high`, never `critical`,
 * since any keyword list produces some false positives. */
const SUSPICIOUS_TITLE_KEYWORDS = [
  'hacked by', 'index of /', 'this domain may be for sale', 'casino', 'roulette',
  'viagra', 'cialis', 'xanax', 'replica watches', 'replica handbags', 'rolex replica',
  'buy followers', 'cheap followers', 'free followers', 'porn', 'xxx', 'escort',
  'crack download', 'keygen', 'warez', 'nulled', 'undetected cheat', 'hack tool',
];

/** Domain "label" = the part right before the public suffix, e.g. "222example" from
 * "222example.com" or "roofing-app-example" from "roofing-app-example.co.uk". Not full
 * public-suffix-list parsing — good enough for the digit/hyphen shape checks below, not
 * precise enough for anything that needs the real registrable domain. */
function domainLabel(domain: string): string {
  const parts = domain.toLowerCase().split('.');
  return parts.length >= 2 ? parts[0]! : domain.toLowerCase();
}

function digitRatio(label: string): number {
  if (!label) return 0;
  const digits = label.replace(/[^0-9]/g, '').length;
  return digits / label.length;
}

export const RULES: Rule[] = [
  {
    code: 'PROVIDER_SPAM_SCORE',
    severity: 'critical',
    test: ({ link }) =>
      (link.backlinkSpamScore ?? 0) >= 60 ? { spamScore: link.backlinkSpamScore } : null,
    reason: (e) =>
      `Provider spam score is ${e.spamScore}/100 — well into the range where links are ` +
      `typically from automated or manipulative sources.`,
  },

  {
    code: 'LINK_FARM_OBL',
    severity: 'high',
    // A page with hundreds of outbound links AND no authority is a directory or
    // farm. Either condition alone is innocent (news homepages have many links;
    // new sites have low rank), so both are required.
    test: ({ link }) => {
      const obl = link.pageFromExternalLinks ?? 0;
      const rank = link.domainFromRank ?? 0;
      return obl > 100 && rank < 150 ? { outboundLinks: obl, domainRank: rank } : null;
    },
    reason: (e) =>
      `Referring page has ${e.outboundLinks} outbound external links on a domain ranked ` +
      `${e.domainRank}/1000 — the profile of a link directory or farm, where any single ` +
      `link carries near-zero value.`,
  },

  {
    code: 'SITEWIDE_BOILERPLATE',
    severity: 'high',
    test: ({ link }) => {
      const loc = (link.semanticLocation ?? '').toLowerCase();
      const group = link.groupCount ?? 0;
      return link.dofollow && FOOTER_LOCATIONS.has(loc) && group > 50
        ? { location: loc, pagesWithLink: group }
        : null;
    },
    reason: (e) =>
      `Dofollow link placed in the ${e.location} and repeated across ~${e.pagesWithLink} pages. ` +
      `Sitewide boilerplate links are heavily discounted and, at this volume, read as paid ` +
      `placements.`,
  },

  {
    code: 'DEINDEXED_OR_PBN',
    severity: 'high',
    // A page that ranks for literally nothing, on a low-authority domain, is
    // either deindexed or was built purely to host links.
    test: ({ link }) => {
      const top100 = link.kwTop100;
      const pageRank = link.pageFromRank ?? 0;
      if (top100 === null || top100 === undefined) return null;
      return top100 === 0 && pageRank < 50 ? { rankedKeywords: top100, pageRank } : null;
    },
    reason: (e) =>
      `Referring page ranks for 0 keywords in the top 100 and has a page rank of ${e.pageRank}/1000. ` +
      `Pages with no organic visibility at all are usually deindexed or purpose-built for links.`,
  },

  {
    code: 'PBN_SUBNET_CLUSTER',
    severity: 'high',
    test: ({ network }) => {
      const n = network.subnetDomainCount ?? 0;
      return n >= 10 ? { domainsOnSubnet: n } : null;
    },
    reason: (e) =>
      `${e.domainsOnSubnet} referring domains in this profile share the same class-C subnet. ` +
      `Independent sites rarely cluster this tightly — this is the classic private blog ` +
      `network footprint.`,
  },

  {
    code: 'EXACT_MATCH_MONEY_ANCHOR',
    severity: 'high',
    test: ({ link, project }) => {
      const anchor = (link.anchor ?? '').trim().toLowerCase();
      if (!anchor || !link.dofollow) return null;
      const rank = link.domainFromRank ?? 0;
      const isMoney = project.moneyTerms.some((t) => anchor === t.toLowerCase());
      return isMoney && rank < 100 ? { anchor, domainRank: rank } : null;
    },
    reason: (e) =>
      `Exact-match commercial anchor "${e.anchor}" from a domain ranked ${e.domainRank}/1000. ` +
      `Low-authority sites don't naturally choose exact commercial anchors — this pattern is ` +
      `what over-optimization penalties target.`,
  },

  {
    code: 'ANCHOR_OVER_OPTIMIZATION',
    severity: 'medium',
    // Ratio-based, so it needs the whole profile, not just this link.
    test: ({ link, network }) => {
      const anchor = (link.anchor ?? '').trim().toLowerCase();
      const total = network.totalReferringDomains ?? 0;
      const withAnchor = network.anchorDomainCount ?? 0;
      if (!anchor || total < 20) return null;
      const ratio = withAnchor / total;
      return ratio > 0.2 ? { anchor, ratio: Number(ratio.toFixed(3)), total } : null;
    },
    reason: (e) =>
      `The anchor "${e.anchor}" appears on ${(Number(e.ratio) * 100).toFixed(1)}% of all ` +
      `referring domains. Natural profiles are dominated by branded and URL anchors; ` +
      `concentration this high looks built.`,
  },

  {
    code: 'SPAM_TLD_LOW_AUTHORITY',
    severity: 'medium',
    test: ({ link, profile }) => {
      const tld = (link.tldFrom ?? '').toLowerCase();
      const rank = link.domainFromRank ?? 0;
      return profile.spamTlds.includes(tld) && rank < 100 ? { tld, domainRank: rank } : null;
    },
    reason: (e) =>
      `.${e.tld} domain with a rank of ${e.domainRank}/1000. This TLD has an unusually high ` +
      `spam rate, and there's no offsetting authority here.`,
  },

  {
    code: 'SPAM_DOMAIN_PATTERN',
    severity: 'medium',
    // Two independent shapes that legitimate domains rarely take: mostly-numeric labels
    // (auto-registered spam batches love these — "222example.com") and heavily
    // hyphen-stuffed keyword strings ("example-app-roofing-something.app"). Either alone
    // is a soft signal, so this stays `medium` regardless of which one fired.
    test: ({ link }) => {
      const label = domainLabel(link.domainFrom);
      const ratio = digitRatio(label);
      const leadingDigits = (label.match(/^\d+/) ?? [''])[0]!.length;
      const hyphens = (label.match(/-/g) ?? []).length;
      // Auto-registered spam batches favor a numeric prefix ("222example") or an
      // all-digits label ("123456") over a random digit scattered mid-word.
      if (leadingDigits >= 2 || (ratio >= 0.4 && label.length >= 3)) {
        return { pattern: 'numeric_label', domain: link.domainFrom, digitRatio: Number(ratio.toFixed(2)) };
      }
      if (hyphens >= 3) return { pattern: 'hyphen_stuffed', domain: link.domainFrom, hyphenCount: hyphens };
      return null;
    },
    reason: (e) =>
      e.pattern === 'numeric_label'
        ? `Domain "${e.domain}" is ${Math.round(Number(e.digitRatio) * 100)}% digits — the shape ` +
          `of an auto-registered domain from a spam batch, not a chosen brand name.`
        : `Domain "${e.domain}" has ${e.hyphenCount} hyphens — keyword-stuffed domains at this ` +
          `density are almost always programmatically generated, not registered by a real business.`,
  },

  {
    code: 'FREE_HOSTING_PLATFORM',
    severity: 'medium',
    test: ({ link }) => {
      const domain = link.domainFrom.toLowerCase();
      const suffix = FREE_HOSTING_SUFFIXES.find((s) => domain.endsWith(s));
      return suffix ? { platform: suffix.replace(/^\./, '') } : null;
    },
    reason: (e) =>
      `Hosted on ${e.platform}, a free platform anyone can sign up for in seconds. Not ` +
      `disqualifying on its own, but it's not an independent site vouching for you either — ` +
      `weigh it alongside the domain's other signals.`,
  },

  {
    code: 'SUSPICIOUS_PAGE_TITLE',
    severity: 'high',
    test: ({ link }) => {
      const title = (link.pageFromTitle ?? '').toLowerCase();
      if (!title) return null;
      const hit = SUSPICIOUS_TITLE_KEYWORDS.find((kw) => title.includes(kw));
      return hit ? { title: link.pageFromTitle, matched: hit } : null;
    },
    reason: (e) =>
      `Referring page title ("${e.title}") contains "${e.matched}" — consistent with a hacked, ` +
      `adult, pharma, or counterfeit-goods page rather than editorial content that happens to ` +
      `link to you.`,
  },

  {
    code: 'TEMPLATED_TITLE_NETWORK',
    severity: 'high',
    // The worker computes this by grouping the whole batch by normalized page title before
    // scoring — a single link can't know this about itself, same as subnet clustering.
    test: ({ network }) => {
      const n = network.titleSharedDomainCount ?? 0;
      return n >= 3 ? { domainsWithSameTitle: n } : null;
    },
    reason: (e) =>
      `${e.domainsWithSameTitle} different referring domains carry the exact same page title. ` +
      `Independent sites don't ship identical titles — this is a templated network, not ` +
      `coincidence.`,
  },

  {
    code: 'OFF_TOPIC_LANGUAGE',
    severity: 'medium',
    test: ({ link, project }) => {
      const pageLang = (link.pageFromLanguage ?? '').slice(0, 2).toLowerCase();
      const projLang = (project.language ?? '').slice(0, 2).toLowerCase();
      if (!pageLang || !projLang || pageLang === projLang) return null;
      return { pageLanguage: pageLang, projectLanguage: projLang };
    },
    reason: (e) =>
      `Referring page is in "${e.pageLanguage}" while the project targets "${e.projectLanguage}". ` +
      `Cross-language links aren't inherently bad, but they rarely pass relevant equity and are ` +
      `common in bulk link schemes.`,
  },

  {
    code: 'REFERRING_PAGE_DEAD',
    severity: 'medium',
    test: ({ link }) => {
      const code = link.pageFromStatusCode;
      return code !== null && code !== undefined && code >= 400 ? { statusCode: code } : null;
    },
    reason: (e) =>
      `Referring page returns HTTP ${e.statusCode} — the link no longer resolves and passes ` +
      `nothing.`,
  },

  {
    code: 'BROKEN_TARGET',
    severity: 'medium',
    test: ({ link }) => {
      const code = link.urlToStatusCode ?? 0;
      return link.isBroken || code >= 400 ? { targetStatus: code || 'broken' } : null;
    },
    reason: (e) =>
      `The link points at a page returning ${e.targetStatus} on your own site. This is a ` +
      `reclaimable opportunity, not a toxicity problem — fix the target or redirect it.`,
  },

  {
    code: 'PAID_LINK_ATTRIBUTE',
    severity: 'info',
    test: ({ link }) => {
      const attrs = (link.attributes ?? []).map((a) => a.toLowerCase());
      const found = attrs.filter((a) => a === 'sponsored' || a === 'ugc');
      return found.length ? { attributes: found } : null;
    },
    reason: (e) =>
      `Marked rel="${(e.attributes as string[]).join('", rel="')}" — correctly disclosed, so it ` +
      `passes no equity but carries no risk either.`,
  },

  {
    code: 'REDIRECT_CHAIN',
    severity: 'low',
    test: ({ link }) => (link.isIndirectLink ? { indirect: true } : null),
    reason: () =>
      `Link reaches the target through a redirect rather than directly. Equity still flows, but ` +
      `it's diluted and the chain can break silently.`,
  },

  {
    code: 'UNSTABLE_LINK',
    severity: 'low',
    // Appeared and vanished inside 60 days — typical of expired paid placements.
    test: ({ link }) => {
      if (!link.isLost || !link.firstSeen || !link.lastSeen) return null;
      const days = (link.lastSeen.getTime() - link.firstSeen.getTime()) / 86_400_000;
      return days < 60 ? { lifespanDays: Math.round(days) } : null;
    },
    reason: (e) =>
      `Link survived only ${e.lifespanDays} days before disappearing. Short lifespans usually ` +
      `mean an expired paid placement or an editor removing it.`,
  },
];

/** Runs every rule and returns the flags that fired. Pure. */
export function evaluateRules(ctx: RuleContext): Flag[] {
  const flags: Flag[] = [];
  for (const rule of RULES) {
    const evidence = rule.test(ctx);
    if (!evidence) continue;
    flags.push({
      ruleCode: rule.code,
      severity: rule.severity,
      weight: SEVERITY_POINTS[rule.severity],
      reason: rule.reason(evidence),
      evidence,
    });
  }
  return flags;
}

export { SEVERITY_POINTS };
