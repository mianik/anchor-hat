import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectBlock, extractTargetUrl, pageOffsetsFor, parseGoogleResults,
} from '../src/site-finder/parse-google.js';
import {
  classifyBlog, extractPageSignals, urlSignals,
} from '../src/site-finder/blog-detect.js';
import { dedupeByDomain } from '../src/site-finder/dedupe.js';
import { resolveFetcherKind } from '../src/site-finder/fetcher-config.js';
import {
  bingFirstFor, decodeBingUrl, detectBingBlock, parseBingResults,
} from '../src/site-finder/parse-bing.js';

// ---------------------------------------------------------------------------------------
// URL extraction
// ---------------------------------------------------------------------------------------

test('extractTargetUrl: unwraps the /url?q= redirect and decodes entities', () => {
  const href = '/url?q=https%3A%2F%2Fexample.com%2Fblog%2Fmy-post&amp;sa=U&amp;ved=2ahUKEwi';
  assert.equal(extractTargetUrl(href), 'https://example.com/blog/my-post');
});

test('extractTargetUrl: accepts a direct off-site href', () => {
  assert.equal(
    extractTargetUrl('https://example.com/posts/hello'),
    'https://example.com/posts/hello',
  );
});

test('extractTargetUrl: rejects Google-owned hosts, chrome, ads and relative links', () => {
  for (const href of [
    'https://support.google.com/websearch',
    'https://accounts.google.com/ServiceLogin',
    'https://webcache.googleusercontent.com/search?q=cache:x',
    '/search?q=next+page',
    '#',
    'javascript:void(0)',
    'https://www.googleadservices.com/pagead/aclk?sa=L',
    'https://youtube.com/watch?v=abc',
  ]) {
    assert.equal(extractTargetUrl(href), null, `should reject ${href}`);
  }
});

test('extractTargetUrl: strips the fragment so #anchors do not defeat dedup', () => {
  assert.equal(
    extractTargetUrl('https://example.com/blog/post#section-2'),
    'https://example.com/blog/post',
  );
});

// ---------------------------------------------------------------------------------------
// Block detection — the difference between "no results" and "we got shut out"
// ---------------------------------------------------------------------------------------

test('detectBlock: recognizes the CAPTCHA / unusual-traffic interstitial', () => {
  const html = '<html><body>Our systems have detected unusual traffic from your computer network.</body></html>';
  assert.equal(detectBlock(html, 200), 'captcha');
});

test('detectBlock: recognizes rate-limit status codes', () => {
  assert.equal(detectBlock('<html></html>', 429), 'http_error');
  assert.equal(detectBlock('<html></html>', 503), 'http_error');
});

test('detectBlock: recognizes a consent wall', () => {
  assert.equal(detectBlock('<a href="https://consent.google.com/ml?continue=">x</a>', 200), 'consent');
});

test('detectBlock: a normal page is not a block', () => {
  assert.equal(detectBlock('<html><body><a href="https://example.com/">hi</a></body></html>', 200), null);
});

test('parseGoogleResults: a CAPTCHA page yields zero hits and a block reason, never silent emptiness', () => {
  const result = parseGoogleResults('<html>recaptcha</html>', 200, 10);
  assert.equal(result.hits.length, 0);
  assert.equal(result.blocked, 'captcha');
});

test('parseGoogleResults: a 200 with no off-site links reports empty_layout rather than success', () => {
  const result = parseGoogleResults('<html><body><a href="/search?q=x">next</a></body></html>', 200, 10);
  assert.equal(result.blocked, 'empty_layout');
});

// ---------------------------------------------------------------------------------------
// Result-page parsing
// ---------------------------------------------------------------------------------------

test('parseGoogleResults: extracts results in order and numbers positions from the offset', () => {
  const html = `
    <html><body>
      <a href="https://support.google.com/">google chrome link</a>
      <a href="/url?q=https%3A%2F%2Ffirst.com%2Fblog%2Fa&amp;sa=U">First</a>
      <a href="/url?q=https%3A%2F%2Fsecond.com%2Fposts%2Fb&amp;sa=U">Second</a>
      <a href="/url?q=https%3A%2F%2Ffirst.com%2Fblog%2Fa&amp;sa=U">First again (dupe)</a>
      <a href="https://third.io/article/c">Third</a>
    </body></html>`;

  const { hits, blocked } = parseGoogleResults(html, 200, 10);
  assert.equal(blocked, null);
  assert.deepEqual(hits.map((h) => h.domain), ['first.com', 'second.com', 'third.io']);
  // start=10 means the first hit on this page is position 11.
  assert.deepEqual(hits.map((h) => h.position), [11, 12, 13]);
});

test('parseGoogleResults: www is stripped from the reported domain', () => {
  const html = '<a href="/url?q=https%3A%2F%2Fwww.example.com%2Fblog%2Fx">x</a>';
  const { hits } = parseGoogleResults(html, 200, 20);
  assert.equal(hits[0]!.domain, 'example.com');
  assert.equal(hits[0]!.position, 21);
});

// ---------------------------------------------------------------------------------------
// Pagination band
// ---------------------------------------------------------------------------------------

test('pageOffsetsFor: positions 11-100 map to start=10..90, skipping page 1', () => {
  assert.deepEqual(pageOffsetsFor(11, 100), [10, 20, 30, 40, 50, 60, 70, 80, 90]);
});

test('pageOffsetsFor: a narrow band asks for only the pages it needs', () => {
  assert.deepEqual(pageOffsetsFor(11, 30), [10, 20]);
  assert.deepEqual(pageOffsetsFor(11, 20), [10]);
});

test('pageOffsetsFor: the 3-30 band includes page 1, which the old 11-100 band skipped', () => {
  assert.deepEqual(pageOffsetsFor(3, 30), [0, 10, 20]);
});

// ---------------------------------------------------------------------------------------
// Per-domain dedup
// ---------------------------------------------------------------------------------------

test('dedupeByDomain: one row per domain', () => {
  const hits = [
    { domain: 'click.co.uk', url: 'https://click.co.uk/a', position: 80 },
    { domain: 'click.co.uk', url: 'https://click.co.uk/b', position: 81 },
    { domain: 'click.co.uk', url: 'https://click.co.uk/c', position: 82 },
    { domain: 'other.com', url: 'https://other.com/x', position: 83 },
  ];
  const out = dedupeByDomain(hits);
  assert.equal(out.length, 2);
  assert.deepEqual([...new Set(out.map((h) => h.domain))].sort(), ['click.co.uk', 'other.com']);
});

test('dedupeByDomain: the most blog-shaped URL wins the domain, not merely the first seen', () => {
  const hits = [
    { domain: 'shop.com', url: 'https://shop.com/products/widget', position: 4 },
    { domain: 'shop.com', url: 'https://shop.com/blog/2024/how-to-pick-a-widget', position: 19 },
  ];
  const [kept] = dedupeByDomain(hits);
  assert.equal(kept!.url, 'https://shop.com/blog/2024/how-to-pick-a-widget');
});

test('dedupeByDomain: equal-scoring URLs fall back to the better position', () => {
  const hits = [
    { domain: 'a.com', url: 'https://a.com/blog/second-post', position: 22 },
    { domain: 'a.com', url: 'https://a.com/blog/first-post', position: 6 },
  ];
  const [kept] = dedupeByDomain(hits);
  assert.equal(kept!.position, 6);
});

// ---------------------------------------------------------------------------------------
// Bing parsing
// ---------------------------------------------------------------------------------------

// Shape taken from a real 2026-08-15 response: the title href is a /ck/a redirect whose `u`
// param is the base64url-encoded destination, prefixed with "a1".
const BING_BLOCK = (href: string, cite: string) =>
  `<li class="b_algo"><h2><a href="${href}">Title</a></h2>`
  + `<div class="b_attribution"><cite>${cite}</cite></div></li>`;

function bingCk(target: string): string {
  const payload = Buffer.from(target, 'utf8').toString('base64url');
  return `https://www.bing.com/ck/a?!&amp;&amp;p=abc&amp;u=a1${payload}&amp;ntb=1`;
}

test('decodeBingUrl: unwraps the /ck/a redirect and base64url-decodes the target', () => {
  assert.equal(decodeBingUrl(bingCk('https://www.bestbuy.com/')), 'https://www.bestbuy.com/');
});

test('decodeBingUrl: accepts a direct off-site href', () => {
  assert.equal(decodeBingUrl('https://example.com/post'), 'https://example.com/post');
});

test('decodeBingUrl: rejects Bing-owned and Microsoft nav hosts', () => {
  assert.equal(decodeBingUrl('https://www.bing.com/images/search?q=x'), null);
  assert.equal(decodeBingUrl('https://go.microsoft.com/fwlink/?linkid=1'), null);
  assert.equal(decodeBingUrl(bingCk('https://www.bing.com/maps')), null);
});

test('decodeBingUrl: rejects non-http and undecodable payloads', () => {
  assert.equal(decodeBingUrl('javascript:void(0)'), null);
  assert.equal(decodeBingUrl('https://www.bing.com/ck/a?p=1'), null);
  assert.equal(decodeBingUrl(''), null);
});

test('decodeBingUrl: strips the fragment so #anchors do not defeat dedup', () => {
  assert.equal(decodeBingUrl(bingCk('https://a.com/p#top')), 'https://a.com/p');
});

test('parseBingResults: extracts one hit per b_algo block, numbered from the offset', () => {
  const html = '<ol id="b_results">'
    + BING_BLOCK(bingCk('https://one.com/a'), 'one.com')
    + BING_BLOCK(bingCk('https://two.com/b'), 'two.com')
    + BING_BLOCK(bingCk('https://three.com/c'), 'three.com')
    + '</ol>';
  const { hits, blocked } = parseBingResults(html, 200, 10);
  assert.equal(blocked, null);
  assert.deepEqual(hits.map((h) => h.domain), ['one.com', 'two.com', 'three.com']);
  assert.deepEqual(hits.map((h) => h.position), [11, 12, 13]);
});

test('parseBingResults: www is stripped and duplicates collapse within a page', () => {
  const html = BING_BLOCK(bingCk('https://www.dup.com/x'), 'dup.com')
    + BING_BLOCK(bingCk('https://www.dup.com/x'), 'dup.com');
  const { hits } = parseBingResults(html, 200, 0);
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.domain, 'dup.com');
});

test('parseBingResults: a 202 challenge is a block, not an empty result set', () => {
  assert.equal(parseBingResults('<html></html>', 202, 0).blocked, 'http_error');
});

test('parseBingResults: a 200 with no parseable blocks reports empty_layout', () => {
  assert.equal(parseBingResults('<html><body>nothing</body></html>', 200, 0).blocked, 'empty_layout');
});

test('detectBingBlock: a normal 200 is not a block', () => {
  assert.equal(detectBingBlock('<li class="b_algo">', 200), null);
});

test('bingFirstFor: 0-based page offsets map to Bing 1-based `first`', () => {
  assert.deepEqual([0, 10, 20].map(bingFirstFor), [1, 11, 21]);
});

// ---------------------------------------------------------------------------------------
// Fetcher selection
// ---------------------------------------------------------------------------------------

test('resolveFetcherKind: defaults to scrape when nothing is set', () => {
  assert.equal(resolveFetcherKind({}).kind, 'scrape');
  assert.equal(resolveFetcherKind({}).warning, null);
});

test('resolveFetcherKind: selects Bing, the free local engine', () => {
  assert.equal(resolveFetcherKind({ SITE_FINDER_FETCHER: 'bing' }).kind, 'bing');
  assert.equal(resolveFetcherKind({ SITE_FINDER_FETCHER: 'BING' }).kind, 'bing');
});

test('resolveFetcherKind: selects the local browser', () => {
  assert.equal(resolveFetcherKind({ SITE_FINDER_FETCHER: 'browser' }).kind, 'browser');
  assert.equal(resolveFetcherKind({ SITE_FINDER_FETCHER: ' Playwright ' }).kind, 'browser');
  assert.equal(resolveFetcherKind({ SITE_FINDER_FETCHER: 'HEADLESS' }).kind, 'browser');
});

test('resolveFetcherKind: the legacy boolean still selects the paid API', () => {
  assert.equal(resolveFetcherKind({ SITE_FINDER_USE_SERP_API: 'true' }).kind, 'serpapi');
});

test('resolveFetcherKind: an explicit setting beats the legacy boolean', () => {
  // The point of this: someone switching to local scraping must not keep spending money
  // because an old SITE_FINDER_USE_SERP_API=true is still sitting in their .env.
  const env = { SITE_FINDER_FETCHER: 'browser', SITE_FINDER_USE_SERP_API: 'true' };
  assert.equal(resolveFetcherKind(env).kind, 'browser');
});

test('resolveFetcherKind: an unrecognized value warns instead of silently defaulting', () => {
  const { kind, warning } = resolveFetcherKind({ SITE_FINDER_FETCHER: 'brwoser' });
  assert.equal(kind, 'scrape');
  assert.match(warning ?? '', /brwoser/);
});

test('dedupeByDomain: output stays in SERP order and leaves the input untouched', () => {
  const hits = [
    { domain: 'c.com', url: 'https://c.com/p', position: 30 },
    { domain: 'a.com', url: 'https://a.com/p', position: 3 },
    { domain: 'b.com', url: 'https://b.com/p', position: 12 },
  ];
  const snapshot = JSON.stringify(hits);
  assert.deepEqual(dedupeByDomain(hits).map((h) => h.position), [3, 12, 30]);
  assert.equal(JSON.stringify(hits), snapshot);
});

// ---------------------------------------------------------------------------------------
// Blog classification
// ---------------------------------------------------------------------------------------

/** Page signals for an unmistakable blog post. */
const blogPage = {
  hasRssFeed: true,
  hasArticleMarkup: true,
  hasBlogPostingSchema: true,
  hasPublishedDate: true,
  hasAuthorByline: true,
  hasCommentSection: true,
  generator: 'WordPress 6.5',
  hasProductSchema: false,
  hasCartMarkup: false,
  hasForumMarkup: false,
};

test('classifyBlog: a WordPress post with a feed, schema and byline is a blog', () => {
  const verdict = classifyBlog('https://example.com/blog/how-to-build-links', blogPage);
  assert.equal(verdict.isBlog, true);
  assert.ok(verdict.score >= 55, `score was ${verdict.score}`);
  assert.equal(verdict.urlOnly, false);
});

test('classifyBlog: platform hosts are recognized (Substack, Medium, blogspot)', () => {
  for (const url of [
    'https://someone.substack.com/p/a-long-post-title-here',
    'https://medium.com/@writer/a-long-post-title-here-123',
    'https://writer.blogspot.com/2024/05/a-post.html',
  ]) {
    const verdict = classifyBlog(url, blogPage);
    assert.equal(verdict.isBlog, true, `${url} should classify as a blog`);
  }
});

test('classifyBlog: platform giants are vetoed no matter how article-like the page looks', () => {
  for (const url of [
    'https://en.wikipedia.org/wiki/Backlink',
    'https://www.reddit.com/r/SEO/comments/abc/how-to-build-links',
    'https://stackoverflow.com/questions/12345/how-to-do-a-thing',
    'https://www.amazon.com/dp/B0000000',
  ]) {
    const verdict = classifyBlog(url, blogPage);
    assert.equal(verdict.isBlog, false, `${url} must be vetoed`);
    assert.ok(verdict.signals.some((s) => s.veto), `${url} should carry a veto signal`);
  }
});

test('classifyBlog: a store product page is not a blog even on a /blog/-shaped host', () => {
  const shopPage = { ...blogPage, hasProductSchema: true, hasCartMarkup: true, hasBlogPostingSchema: false };
  const verdict = classifyBlog('https://shop.example.com/products/blue-widget', shopPage);
  assert.equal(verdict.isBlog, false);
});

test('classifyBlog: news publishers are excluded — editorial but not guest-post targets', () => {
  const verdict = classifyBlog('https://techcrunch.com/2025/03/01/some-startup-raised-money', blogPage);
  assert.equal(verdict.isBlog, false);
  assert.ok(verdict.signals.some((s) => s.code === 'NEWS_PUBLISHER'));
});

test('classifyBlog: PDFs and gov/edu domains are vetoed', () => {
  assert.equal(classifyBlog('https://example.com/files/whitepaper.pdf', blogPage).isBlog, false);
  assert.equal(classifyBlog('https://stanford.edu/blog/some-post-about-things', blogPage).isBlog, false);
  assert.equal(classifyBlog('https://irs.gov/newsroom/some-update-here', blogPage).isBlog, false);
});

test('classifyBlog: a forum thread is not a blog', () => {
  const forumPage = { ...blogPage, hasForumMarkup: true, hasBlogPostingSchema: false, hasRssFeed: false };
  const verdict = classifyBlog('https://example.com/forum/threads/how-do-i-rank-my-site', forumPage);
  assert.equal(verdict.isBlog, false);
});

test('classifyBlog: a bare homepage with no evidence is not a blog', () => {
  const verdict = classifyBlog('https://example.com/');
  assert.equal(verdict.isBlog, false);
  assert.equal(verdict.urlOnly, true);
});

test('classifyBlog: url-only verdicts are marked so the UI can say "unconfirmed"', () => {
  const verdict = classifyBlog('https://example.com/blog/2024/05/a-nice-long-post-slug');
  assert.equal(verdict.urlOnly, true);
  assert.ok(verdict.signals.some((s) => s.code === 'DATE_IN_URL'));
  assert.ok(verdict.signals.some((s) => s.code === 'BLOG_PATH'));
});

test('classifyBlog: every verdict carries reasons, so a judgement is explainable', () => {
  const verdict = classifyBlog('https://example.com/blog/a-post-about-things', blogPage);
  assert.ok(verdict.signals.length > 0);
  for (const signal of verdict.signals) {
    assert.ok(signal.code.length > 0);
    assert.ok(signal.reason.length > 0);
  }
});

test('urlSignals: commerce, forum, directory and job paths all score negative', () => {
  const codes = (url: string) => urlSignals(url).map((s) => s.code);
  assert.ok(codes('https://a.com/shop/thing').includes('ECOMMERCE_PATH'));
  assert.ok(codes('https://a.com/forum/topic/x').includes('FORUM_PATH'));
  assert.ok(codes('https://a.com/directory/listings').includes('DIRECTORY_PATH'));
  assert.ok(codes('https://a.com/careers/engineer').includes('JOB_BOARD_PATH'));
});

// ---------------------------------------------------------------------------------------
// Page-signal extraction
// ---------------------------------------------------------------------------------------

test('extractPageSignals: reads feed, schema, date, byline and generator out of real-ish markup', () => {
  const html = `
    <html><head>
      <meta name="generator" content="WordPress 6.5" />
      <link rel="alternate" type="application/rss+xml" href="/feed" />
      <meta property="article:published_time" content="2025-03-01T10:00:00Z" />
      <script type="application/ld+json">{"@type":"BlogPosting","headline":"x"}</script>
    </head><body>
      <article><span class="byline">By Jane</span></article>
      <div id="comments"></div>
    </body></html>`;

  const signals = extractPageSignals(html);
  assert.equal(signals.hasRssFeed, true);
  assert.equal(signals.hasBlogPostingSchema, true);
  assert.equal(signals.hasArticleMarkup, true);
  assert.equal(signals.hasPublishedDate, true);
  assert.equal(signals.hasAuthorByline, true);
  assert.equal(signals.hasCommentSection, true);
  assert.equal(signals.generator, 'WordPress 6.5');
});

test('extractPageSignals: infers WordPress from asset paths when no generator meta exists', () => {
  const signals = extractPageSignals('<link href="/wp-content/themes/x/style.css" rel="stylesheet">');
  assert.equal(signals.generator, 'WordPress');
});

test('extractPageSignals: detects shop markup', () => {
  const signals = extractPageSignals('<script src="https://cdn.shopify.com/s/x.js"></script><button>Add to Cart</button>');
  assert.equal(signals.hasCartMarkup, true);
});
