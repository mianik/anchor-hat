import type { LinkInput } from '../scoring/types.js';

/**
 * Stand-in for a real DataForSEO `backlinks()` call — used by `ingest.backlinks`
 * (workers/handlers.ts) whenever DATAFORSEO_LOGIN/PASSWORD aren't set, so the full add-site
 * → scan → flag pipeline is testable without paid API credentials. Deliberately includes one
 * example of every bad-backlink pattern packages/core/src/scoring/rules.ts checks for, plus
 * enough clean links that a real project would still look plausible. Not meant to survive
 * contact with a real DataForSEO key — remove the fallback in workers/handlers.ts once one
 * exists.
 */
export function generateMockBacklinks(target: string): LinkInput[] {
  const now = new Date();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000);

  const base: Omit<LinkInput, 'urlFrom' | 'urlTo' | 'domainFrom' | 'tldFrom'> = {
    anchor: target,
    itemType: 'anchor',
    dofollow: true,
    isIndirectLink: false,
    semanticLocation: 'article',
    attributes: [],
    domainFromRank: 500,
    pageFromRank: 300,
    backlinkSpamScore: 5,
    pageFromExternalLinks: 20,
    pageFromInternalLinks: 40,
    pageFromStatusCode: 200,
    pageFromLanguage: 'en',
    pageFromTitle: null,
    domainFromCountry: 'US',
    kwTop3: 5, kwTop10: 20, kwTop100: 200,
    urlToStatusCode: 200,
    isBroken: false,
    linksCount: 1,
    groupCount: 1,
    firstSeen: daysAgo(400),
    prevSeen: daysAgo(30),
    lastSeen: now,
    isLost: false,
  };

  const links: LinkInput[] = [
    // -- clean, authoritative editorial links --------------------------------------------
    {
      ...base,
      urlFrom: 'https://techcrunch.com/2025/backlink-analysis-tools-roundup',
      urlTo: `https://${target}/`,
      domainFrom: 'techcrunch.com',
      tldFrom: 'com',
      domainFromRank: 912,
      pageFromRank: 640,
      backlinkSpamScore: 0,
      pageFromTitle: 'The Best Backlink Analysis Tools in 2025',
      kwTop3: 40, kwTop10: 180, kwTop100: 2200,
      firstSeen: daysAgo(600),
    },
    {
      ...base,
      urlFrom: 'https://searchengineland.com/guide-to-toxic-link-detection',
      urlTo: `https://${target}/features/scoring`,
      domainFrom: 'searchengineland.com',
      tldFrom: 'com',
      domainFromRank: 861,
      pageFromRank: 510,
      backlinkSpamScore: 0,
      anchor: 'toxic backlink detection',
      pageFromTitle: 'How to Detect and Disavow Toxic Backlinks',
      kwTop3: 22, kwTop10: 95, kwTop100: 1400,
      firstSeen: daysAgo(500),
    },
    {
      ...base,
      urlFrom: 'https://devtoolsreview.io/reviews/seo-tooling',
      urlTo: `https://${target}/`,
      domainFrom: 'devtoolsreview.io',
      tldFrom: 'io',
      domainFromRank: 402,
      pageFromRank: 210,
      backlinkSpamScore: 4,
      pageFromTitle: 'SEO Tooling Review: What We Actually Use',
      firstSeen: daysAgo(300),
    },

    // -- neutral / thin but not toxic ----------------------------------------------------
    {
      ...base,
      urlFrom: 'https://niche-marketing-blog.net/posts/link-tools',
      urlTo: `https://${target}/`,
      domainFrom: 'niche-marketing-blog.net',
      tldFrom: 'net',
      domainFromRank: 180,
      pageFromRank: 90,
      backlinkSpamScore: 15,
      pageFromExternalLinks: 60,
      pageFromTitle: 'Some Link Building Tools We Tried',
      kwTop3: 0, kwTop10: 2, kwTop100: 30,
      firstSeen: daysAgo(200),
    },

    // -- SPAM_DOMAIN_PATTERN: numeric label ----------------------------------------------
    {
      ...base,
      urlFrom: 'https://222linkhub.top/page/9981',
      urlTo: `https://${target}/`,
      domainFrom: '222linkhub.top',
      tldFrom: 'top',
      domainFromRank: 18,
      pageFromRank: 8,
      backlinkSpamScore: 55,
      pageFromExternalLinks: 380,
      pageFromTitle: 'Link Directory Entry 9981',
      groupCount: 600,
      kwTop3: 0, kwTop10: 0, kwTop100: 0,
      firstSeen: daysAgo(20),
    },

    // -- SPAM_DOMAIN_PATTERN: hyphen-stuffed ---------------------------------------------
    {
      ...base,
      urlFrom: `https://best-cheap-roofing-app-deals-now.app/blog/1`,
      urlTo: `https://${target}/`,
      domainFrom: 'best-cheap-roofing-app-deals-now.app',
      tldFrom: 'app',
      domainFromRank: 60,
      pageFromRank: 20,
      backlinkSpamScore: 30,
      pageFromTitle: 'Blog Post 1',
      firstSeen: daysAgo(15),
    },

    // -- FREE_HOSTING_PLATFORM ------------------------------------------------------------
    {
      ...base,
      urlFrom: 'https://random-reviews-2025.blogspot.com/2025/03/tools.html',
      urlTo: `https://${target}/`,
      domainFrom: 'random-reviews-2025.blogspot.com',
      tldFrom: 'com',
      domainFromRank: 90,
      pageFromRank: 30,
      backlinkSpamScore: 20,
      pageFromTitle: 'Tools I Like',
      firstSeen: daysAgo(90),
    },

    // -- SUSPICIOUS_PAGE_TITLE ------------------------------------------------------------
    {
      ...base,
      urlFrom: 'https://pharma-deals-online.xyz/shop/item-4471',
      urlTo: `https://${target}/`,
      domainFrom: 'pharma-deals-online.xyz',
      tldFrom: 'xyz',
      domainFromRank: 25,
      pageFromRank: 5,
      backlinkSpamScore: 82,
      pageFromExternalLinks: 200,
      pageFromTitle: 'Buy Cheap Viagra Online Without Prescription - Fast Shipping',
      anchor: 'cheap seo services',
      kwTop3: 0, kwTop10: 0, kwTop100: 0,
      firstSeen: daysAgo(10),
    },

    // -- TEMPLATED_TITLE_NETWORK: three distinct domains, identical page title -----------
    ...['directory-listing-hub.info', 'best-resources-online.info', 'top-sites-directory.click'].map(
      (domain, i): LinkInput => ({
        ...base,
        urlFrom: `https://${domain}/resources/${target.replace(/\./g, '-')}`,
        urlTo: `https://${target}/`,
        domainFrom: domain,
        tldFrom: domain.slice(domain.lastIndexOf('.') + 1),
        domainFromRank: 30 + i * 5,
        pageFromRank: 10,
        backlinkSpamScore: 45,
        pageFromExternalLinks: 300,
        pageFromTitle: 'Top 10 Resources You Need to Know About',
        groupCount: 400,
        kwTop3: 0, kwTop10: 0, kwTop100: 0,
        firstSeen: daysAgo(5 + i),
      }),
    ),
  ];

  return links;
}
