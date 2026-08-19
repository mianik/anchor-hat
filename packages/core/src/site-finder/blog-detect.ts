/**
 * "Is this a real blog?" — a scored, explainable classifier. Pure functions only, like
 * scoring/ and parse-google.ts: URL in, optional page HTML in, verdict + reasons out.
 *
 * "Real blog" here means *a site that publishes dated articles and could plausibly accept
 * an outreach pitch* — which is narrower than "has a /blog/ path". Three things are
 * deliberately NOT blogs for this purpose, even though they're full of articles:
 *   - news wires and major publishers (they don't take guest posts; they take pitches from PR)
 *   - stores, forums, directories, job boards (article-shaped URLs, wrong intent)
 *   - platform/UGC giants (Wikipedia, Reddit, YouTube …) — un-pitchable at any scale
 *
 * Structure mirrors scoring/rules.ts on purpose: every judgement carries a `code`, a weight,
 * and a human-readable `reason`, so a user asking "why is this marked a blog?" gets an
 * answer instead of a boolean. Some checks are **vetoes** — no amount of blog-shaped signal
 * makes a PDF or a Wikipedia article pitchable.
 */

export interface BlogSignal {
  code: string;
  /** Positive = blog-like, negative = not-a-blog. Vetoes carry weight 0 and set `veto`. */
  weight: number;
  reason: string;
  veto?: boolean;
}

export interface BlogVerdict {
  isBlog: boolean;
  /** 0..100 after clamping. */
  score: number;
  signals: BlogSignal[];
  /** True when only URL-shape evidence was available (no page fetch). */
  urlOnly: boolean;
}

/** What a single GET of the content URL can tell us. Extracted by `extractPageSignals`. */
export interface PageSignals {
  hasRssFeed: boolean;
  hasArticleMarkup: boolean;
  hasBlogPostingSchema: boolean;
  hasPublishedDate: boolean;
  hasAuthorByline: boolean;
  hasCommentSection: boolean;
  /** Detected CMS/SSG from a generator meta or fingerprint path. */
  generator: string | null;
  hasProductSchema: boolean;
  hasCartMarkup: boolean;
  hasForumMarkup: boolean;
}

/** A blog-shaped verdict needs corroboration, not one lucky match. */
const BLOG_THRESHOLD = 55;

// ---------------------------------------------------------------------------------------
// Domain lists
// ---------------------------------------------------------------------------------------

/** Hosting a blog *is* the product — a hit here is strong evidence on its own. */
const BLOG_PLATFORM_HOSTS = [
  'medium.com', 'substack.com', 'wordpress.com', 'blogspot.com', 'blogger.com',
  'ghost.io', 'hashnode.dev', 'hashnode.com', 'dev.to', 'tumblr.com', 'svbtle.com',
  'write.as', 'bearblog.dev', 'mataroa.blog', 'posthaven.com', 'typepad.com',
  'weebly.com', 'squarespace.com', 'wixsite.com', 'webflow.io', 'notion.site',
  'telegra.ph', 'hubpages.com', 'livejournal.com', 'wp.com',
];

/**
 * Platform/UGC/commerce giants. Article-shaped, sometimes even blog-shaped, but never a
 * realistic outreach target — vetoed rather than merely penalized.
 */
const NON_BLOG_PLATFORMS = [
  'wikipedia.org', 'wikimedia.org', 'wiktionary.org', 'fandom.com',
  'amazon.com', 'amazon.co.uk', 'ebay.com', 'etsy.com', 'walmart.com', 'aliexpress.com',
  'youtube.com', 'youtu.be', 'vimeo.com', 'dailymotion.com',
  'facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'tiktok.com', 'pinterest.com',
  'linkedin.com', 'reddit.com', 'quora.com', 'tumblr.co',
  'stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com',
  'github.com', 'gitlab.com', 'bitbucket.org', 'npmjs.com', 'pypi.org',
  'yelp.com', 'tripadvisor.com', 'booking.com', 'airbnb.com',
  'indeed.com', 'glassdoor.com', 'ziprecruiter.com', 'monster.com',
  'crunchbase.com', 'g2.com', 'capterra.com', 'trustpilot.com', 'producthunt.com',
  'apple.com', 'microsoft.com', 'google.com', 'play.google.com',
  'slideshare.net', 'scribd.com', 'issuu.com', 'academia.edu', 'researchgate.net',
];

/**
 * Major news/wire publishers. These are **vetoed, not penalized**, and the reason is worth
 * recording: a news article legitimately scores maximum on every positive signal (feed,
 * BlogPosting schema, byline, published date, publishing CMS, dated permalink — ~146 raw).
 * No weight small enough to be fair to genuine blogs is large enough to hold that under the
 * threshold, so category exclusion has to be categorical. Guest posting isn't the
 * relationship these sites offer at any score.
 */
const NEWS_PUBLISHERS = [
  'nytimes.com', 'washingtonpost.com', 'wsj.com', 'bbc.com', 'bbc.co.uk', 'cnn.com',
  'reuters.com', 'apnews.com', 'bloomberg.com', 'ft.com', 'theguardian.com',
  'forbes.com', 'cnbc.com', 'businessinsider.com', 'usatoday.com', 'nbcnews.com',
  'abcnews.go.com', 'cbsnews.com', 'foxnews.com', 'npr.org', 'aljazeera.com',
  'techcrunch.com', 'theverge.com', 'wired.com', 'arstechnica.com', 'engadget.com',
  'mashable.com', 'venturebeat.com', 'zdnet.com', 'cnet.com',
];

function hostMatches(host: string, list: string[]): string | null {
  for (const entry of list) {
    if (host === entry || host.endsWith(`.${entry}`)) return entry;
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// URL-shape classification
// ---------------------------------------------------------------------------------------

const BLOG_PATH_SEGMENTS = [
  'blog', 'blogs', 'post', 'posts', 'article', 'articles', 'journal', 'diary',
  'insights', 'stories', 'story', 'writing', 'essays', 'notes', 'thoughts',
];

const COMMERCE_SEGMENTS = [
  'product', 'products', 'shop', 'store', 'cart', 'checkout', 'basket',
  'collections', 'collection', 'catalog', 'catalogue', 'buy', 'order', 'pricing',
];

const FORUM_SEGMENTS = ['forum', 'forums', 'thread', 'threads', 'topic', 'viewtopic', 'showthread', 'discussion'];

const DIRECTORY_SEGMENTS = ['directory', 'listing', 'listings', 'companies', 'business-directory', 'yellowpages'];

const JOB_SEGMENTS = ['jobs', 'job', 'careers', 'vacancy', 'vacancies', 'hiring'];

const DOC_EXTENSIONS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.rar', '.csv'];

/** Signals available from the URL alone — no network access needed. */
export function urlSignals(rawUrl: string): BlogSignal[] {
  const signals: BlogSignal[] = [];

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return [{ code: 'INVALID_URL', weight: 0, reason: 'URL could not be parsed', veto: true }];
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname.toLowerCase();
  const segments = path.split('/').filter(Boolean);

  // --- vetoes ---------------------------------------------------------------------------
  const platform = hostMatches(host, NON_BLOG_PLATFORMS);
  if (platform) {
    signals.push({
      code: 'NON_BLOG_PLATFORM', weight: 0, veto: true,
      reason: `${platform} is a platform/marketplace, not a pitchable blog`,
    });
  }

  const ext = DOC_EXTENSIONS.find((e) => path.endsWith(e));
  if (ext) {
    signals.push({
      code: 'DOCUMENT_FILE', weight: 0, veto: true,
      reason: `points at a ${ext} file, not a web page`,
    });
  }

  if (/\.(gov|mil)$/.test(host) || /\.gov\.[a-z]{2}$/.test(host) || /\.edu$/.test(host) || /\.ac\.[a-z]{2}$/.test(host)) {
    signals.push({
      code: 'GOV_EDU_DOMAIN', weight: 0, veto: true,
      reason: 'government/academic domain — not an outreach target',
    });
  }

  // --- positive shape -------------------------------------------------------------------
  const blogPlatform = hostMatches(host, BLOG_PLATFORM_HOSTS);
  if (blogPlatform) {
    signals.push({
      code: 'BLOG_PLATFORM_HOST', weight: 35,
      reason: `hosted on ${blogPlatform}, a blogging platform`,
    });
  }

  if (/^blog\./.test(host) || /^(news|journal|magazine)\./.test(host)) {
    signals.push({ code: 'BLOG_SUBDOMAIN', weight: 25, reason: `"${host.split('.')[0]}" subdomain` });
  }

  const blogSegment = segments.find((s) => BLOG_PATH_SEGMENTS.includes(s));
  if (blogSegment) {
    signals.push({ code: 'BLOG_PATH', weight: 25, reason: `URL path contains /${blogSegment}/` });
  }

  // A dated permalink (/2024/05/ or /2024-05-) is the classic blog archive shape.
  if (/\/(19|20)\d{2}\/(0[1-9]|1[0-2])(\/|$)/.test(path) || /\/(19|20)\d{2}-(0[1-9]|1[0-2])-/.test(path)) {
    signals.push({ code: 'DATE_IN_URL', weight: 22, reason: 'dated permalink in the URL' });
  }

  // Long hyphenated final segment = a post slug rather than a nav page.
  const last = segments[segments.length - 1] ?? '';
  const slugWords = last.split('-').filter(Boolean).length;
  if (slugWords >= 4 && !DOC_EXTENSIONS.some((e) => last.endsWith(e))) {
    signals.push({ code: 'POST_SLUG', weight: 14, reason: `final path segment looks like a post slug (${slugWords} words)` });
  } else if (segments.length === 0) {
    // A bare homepage tells us nothing about publishing — and can't be the "content URL"
    // the feature promises.
    signals.push({ code: 'HOMEPAGE_ONLY', weight: -12, reason: 'homepage URL, no article path' });
  }

  // --- negative shape -------------------------------------------------------------------
  const commerce = segments.find((s) => COMMERCE_SEGMENTS.includes(s));
  if (commerce) {
    signals.push({ code: 'ECOMMERCE_PATH', weight: -35, reason: `commerce path /${commerce}/` });
  }

  const forum = segments.find((s) => FORUM_SEGMENTS.includes(s));
  if (forum) {
    signals.push({ code: 'FORUM_PATH', weight: -30, reason: `forum path /${forum}/` });
  }

  const directory = segments.find((s) => DIRECTORY_SEGMENTS.includes(s));
  if (directory) {
    signals.push({ code: 'DIRECTORY_PATH', weight: -25, reason: `directory path /${directory}/` });
  }

  const jobs = segments.find((s) => JOB_SEGMENTS.includes(s));
  if (jobs) {
    signals.push({ code: 'JOB_BOARD_PATH', weight: -25, reason: `job-listing path /${jobs}/` });
  }

  const news = hostMatches(host, NEWS_PUBLISHERS);
  if (news) {
    signals.push({
      code: 'NEWS_PUBLISHER', weight: 0, veto: true,
      reason: `${news} is a news publisher — editorial, but not guest-post territory`,
    });
  }

  return signals;
}

// ---------------------------------------------------------------------------------------
// Page-HTML signals
// ---------------------------------------------------------------------------------------

/**
 * Signals from one GET of the content URL. Note this fetches the *target site*, not Google,
 * so it neither risks the SERP rate limit nor costs provider credits.
 *
 * Only the head + a slice of body is worth scanning; blog evidence is front-loaded in
 * <head> (feed links, schema, generator) and callers pass a truncated body anyway.
 */
export function extractPageSignals(html: string): PageSignals {
  const lower = html.toLowerCase();

  const hasRssFeed = /<link[^>]+type=["']application\/(rss|atom)\+xml["']/i.test(html);

  const hasArticleMarkup = /<article[\s>]/i.test(html)
    || /itemtype=["'][^"']*schema\.org\/(blogposting|article|newsarticle)["']/i.test(html);

  const hasBlogPostingSchema = /"@type"\s*:\s*"(blogposting|article|newsarticle|techarticle)"/i.test(html);

  const hasPublishedDate = /property=["']article:published_time["']/i.test(html)
    || /"datepublished"\s*:/i.test(lower)
    || /<time[^>]+datetime=/i.test(html);

  const hasAuthorByline = /property=["']article:author["']/i.test(html)
    || /rel=["']author["']/i.test(html)
    || /"@type"\s*:\s*"person"/i.test(lower)
    || /class=["'][^"']*\b(byline|author-name|post-author|entry-author)\b/i.test(html);

  const hasCommentSection = /id=["'](comments|disqus_thread|respond)["']/i.test(html)
    || /class=["'][^"']*\bcomment(s|-list|-form)\b/i.test(html);

  let generator: string | null = null;
  const generatorMatch = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)["']/i);
  if (generatorMatch?.[1]) {
    generator = generatorMatch[1].trim();
  } else if (lower.includes('/wp-content/') || lower.includes('/wp-includes/')) {
    generator = 'WordPress';
  } else if (lower.includes('ghost-sdk') || lower.includes('content/images/size/')) {
    generator = 'Ghost';
  } else if (lower.includes('substackcdn.com')) {
    generator = 'Substack';
  }

  const hasProductSchema = /"@type"\s*:\s*"product"/i.test(lower)
    || /itemtype=["'][^"']*schema\.org\/product["']/i.test(html);

  const hasCartMarkup = /add[-_ ]to[-_ ]cart/i.test(lower)
    || /class=["'][^"']*\b(add-to-cart|woocommerce|shopify)\b/i.test(html)
    || lower.includes('cdn.shopify.com');

  const hasForumMarkup = /class=["'][^"']*\b(forum|thread-list|topic-list|post-reply)\b/i.test(html)
    || lower.includes('powered by phpbb')
    || lower.includes('powered by discourse')
    || lower.includes('powered by xenforo');

  return {
    hasRssFeed, hasArticleMarkup, hasBlogPostingSchema, hasPublishedDate,
    hasAuthorByline, hasCommentSection, generator, hasProductSchema, hasCartMarkup, hasForumMarkup,
  };
}

/** CMS/SSG names that indicate a publishing setup rather than a shopfront. */
const PUBLISHING_GENERATORS = /wordpress|ghost|substack|hugo|jekyll|gatsby|eleventy|hexo|blogger|medium|typepad|drupal|joomla|astro/i;

function pageSignalList(page: PageSignals): BlogSignal[] {
  const signals: BlogSignal[] = [];

  if (page.hasBlogPostingSchema) {
    signals.push({ code: 'BLOGPOSTING_SCHEMA', weight: 30, reason: 'declares Article/BlogPosting structured data' });
  } else if (page.hasArticleMarkup) {
    signals.push({ code: 'ARTICLE_MARKUP', weight: 20, reason: 'uses <article> / article microdata' });
  }

  if (page.hasRssFeed) {
    signals.push({ code: 'RSS_FEED', weight: 25, reason: 'publishes an RSS/Atom feed' });
  }
  if (page.hasPublishedDate) {
    signals.push({ code: 'PUBLISHED_DATE', weight: 18, reason: 'carries a published date' });
  }
  if (page.hasAuthorByline) {
    signals.push({ code: 'AUTHOR_BYLINE', weight: 12, reason: 'has an author byline' });
  }
  if (page.hasCommentSection) {
    signals.push({ code: 'COMMENT_SECTION', weight: 10, reason: 'has a comment section' });
  }
  if (page.generator && PUBLISHING_GENERATORS.test(page.generator)) {
    signals.push({ code: 'PUBLISHING_CMS', weight: 15, reason: `runs on ${page.generator}` });
  }

  // Commerce and forum evidence in the page body outranks a blog-shaped URL: a shop with a
  // /blog/ path that renders a product page is a product page.
  if (page.hasProductSchema) {
    signals.push({ code: 'PRODUCT_SCHEMA', weight: -40, reason: 'declares Product structured data' });
  }
  if (page.hasCartMarkup) {
    signals.push({ code: 'CART_MARKUP', weight: -30, reason: 'has shopping-cart markup' });
  }
  if (page.hasForumMarkup) {
    signals.push({ code: 'FORUM_MARKUP', weight: -30, reason: 'runs forum software' });
  }

  return signals;
}

/**
 * Final verdict. Pass `page` when the content URL was fetched; omit it for a URL-only guess
 * (marked `urlOnly` so the UI can distinguish "looks like a blog" from "confirmed").
 *
 * URL-only verdicts are held to the same threshold but can rarely clear it on shape alone —
 * which is intended. A `/blog/` path is a hint; a feed plus dated article markup is proof.
 */
export function classifyBlog(url: string, page?: PageSignals | null): BlogVerdict {
  const signals = [...urlSignals(url)];
  if (page) signals.push(...pageSignalList(page));

  const vetoed = signals.some((s) => s.veto);
  const raw = signals.reduce((sum, s) => sum + s.weight, 0);
  const score = Math.max(0, Math.min(100, raw));

  return {
    isBlog: !vetoed && score >= BLOG_THRESHOLD,
    score,
    signals,
    urlOnly: !page,
  };
}

export { BLOG_THRESHOLD };
