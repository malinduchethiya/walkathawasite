import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PUBLIC_SITE_URL,
  buildCategoryPath,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  buildStoryPath,
  escapeXml,
  formatSitemapLastMod,
  parseAppRoute,
  refreshExistingSitemapXml,
  resolveSiteOrigin,
  unescapeXml,
} from './seoFiles.ts';

test('resolveSiteOrigin prefers request headers, then env URL, then fallback', () => {
  assert.equal(
    resolveSiteOrigin({
      forwardedProto: 'https',
      forwardedHost: 'walkathawa.lk',
      envUrl: 'https://env.example.com',
    }),
    'https://walkathawa.lk'
  );

  assert.equal(
    resolveSiteOrigin({
      host: 'localhost:3000',
    }),
    'http://localhost:3000'
  );

  assert.equal(
    resolveSiteOrigin({
      envUrl: 'https://my-site.run.app/some/path',
    }),
    'https://my-site.run.app'
  );

  assert.equal(resolveSiteOrigin({}), DEFAULT_PUBLIC_SITE_URL);
});

test('escapeXml escapes all XML special characters', () => {
  assert.equal(
    escapeXml(`https://example.com/?a=1&b="2"&c='3'<4>`),
    'https://example.com/?a=1&amp;b=&quot;2&quot;&amp;c=&apos;3&apos;&lt;4&gt;'
  );
});

test('formatSitemapLastMod formats dates to YYYY-MM-DD and ignores invalid input', () => {
  assert.equal(formatSitemapLastMod('2026-11-26T02:00:49.000Z'), '2026-11-26');
  assert.equal(formatSitemapLastMod(Date.UTC(2026, 4, 9)), '2026-05-09');
  assert.equal(formatSitemapLastMod('not-a-date'), undefined);
});

test('buildRobotsTxt generates Google Search Console compliant robots.txt', () => {
  const txt = buildRobotsTxt('https://walkathawa.lk');
  assert.match(txt, /^User-agent: \*\n/);
  assert.match(txt, /Allow: \//);
  assert.match(txt, /Disallow: \/admin\n/);
  assert.match(txt, /Disallow: \/admin\/\n/);
  assert.match(txt, /Sitemap: https:\/\/walkathawa\.lk\/sitemap\.xml\n$/);
});

test('buildSitemapEntries and buildSitemapXml produce valid deduplicated Sitemap 0.9 XML', () => {
  const entries = buildSitemapEntries({
    origin: 'https://walkathawa.lk/',
    stories: [
      { id: 'story_1', updatedAt: '2026-11-20T10:00:00Z' },
      { id: 'story_1', updatedAt: '2026-11-21T10:00:00Z' }, // duplicate
      { id: 'story_2', updatedAt: '2026-11-25T12:00:00Z' },
    ],
    categories: ['Drama', 'Slice of Life', 'Drama'],
    now: new Date('2026-11-26T00:00:00Z'),
  });

  assert.equal(entries.length, 6); // home + /sitemap + 2 stories + 2 unique categories
  assert.equal(entries[0].loc, 'https://walkathawa.lk/');
  assert.equal(entries[1].loc, 'https://walkathawa.lk/sitemap');
  assert.equal(entries[2].loc, 'https://walkathawa.lk/story/story_1');
  assert.equal(entries[2].lastmod, '2026-11-20');
  assert.equal(entries[4].loc, 'https://walkathawa.lk/?category=Drama');
  assert.equal(entries[5].loc, 'https://walkathawa.lk/?category=Slice%20of%20Life');

  const xml = buildSitemapXml(entries);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n'));
  assert.ok(xml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
  assert.ok(xml.includes('<loc>https://walkathawa.lk/sitemap</loc>'));
  assert.ok(xml.includes('<loc>https://walkathawa.lk/story/story_2</loc>'));
  assert.ok(xml.includes('<loc>https://walkathawa.lk/?category=Slice%20of%20Life</loc>'));
  assert.ok(xml.trimEnd().endsWith('</urlset>'));
});

test('buildSitemapEntries generates gallery and category pagination pages', () => {
  const entries = buildSitemapEntries({
    origin: 'https://www.walkathawa.site',
    pageSize: 2,
    stories: [
      { id: 's1', category: 'Drama', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 's2', category: 'Drama', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 's3', category: 'Drama', updatedAt: '2026-12-01T00:00:00Z' },
      { id: 's4', category: 'Mystery', updatedAt: '2026-12-01T00:00:00Z' },
    ],
    categories: ['Drama', 'Mystery'],
    now: new Date('2026-12-04T00:00:00Z'),
  });

  const locs = entries.map((e) => e.loc);
  assert.ok(locs.includes('https://www.walkathawa.site/'));
  assert.ok(locs.includes('https://www.walkathawa.site/sitemap'));
  assert.ok(locs.includes('https://www.walkathawa.site/?page=2'));
  assert.ok(locs.includes('https://www.walkathawa.site/?category=Drama'));
  assert.ok(locs.includes('https://www.walkathawa.site/?category=Drama&page=2'));
  assert.ok(!locs.includes('https://www.walkathawa.site/?category=Mystery&page=2'));
});

test('parseAppRoute and path builders handle admin, sitemap, story, category, and page routes', () => {
  assert.deepEqual(parseAppRoute('/admin'), {
    isAdmin: true,
    isSitemap: false,
    storyId: null,
    category: null,
    page: 1,
  });
  assert.deepEqual(parseAppRoute('/sitemap'), {
    isAdmin: false,
    isSitemap: true,
    storyId: null,
    category: null,
    page: 1,
  });
  assert.deepEqual(parseAppRoute('/story/story_abc123'), {
    isAdmin: false,
    isSitemap: false,
    storyId: 'story_abc123',
    category: null,
    page: 1,
  });
  assert.deepEqual(parseAppRoute('/', '?category=Slice%20of%20Life&page=3'), {
    isAdmin: false,
    isSitemap: false,
    storyId: null,
    category: 'Slice of Life',
    page: 3,
  });
  assert.deepEqual(parseAppRoute('/', '?category=All&page=2'), {
    isAdmin: false,
    isSitemap: false,
    storyId: null,
    category: null,
    page: 2,
  });

  assert.equal(buildStoryPath('story_1'), '/story/story_1');
  assert.equal(buildCategoryPath('All'), '/');
  assert.equal(buildCategoryPath('All', 2), '/?page=2');
  assert.equal(buildCategoryPath('Slice of Life'), '/?category=Slice%20of%20Life');
  assert.equal(buildCategoryPath('Slice of Life', 3), '/?category=Slice%20of%20Life&page=3');
});

test('Firestore runQuery parsers extract published story IDs, updatedAt, and active categories', async () => {
  const {
    extractDocIdFromResourceName,
    parseCategoriesFromRunQuery,
    parsePublishedStoriesFromRunQuery,
  } = await import('./firestoreSitemap.ts');

  assert.equal(
    extractDocIdFromResourceName(
      'projects/example-project/databases/ai-studio-1/documents/stories/story_abc'
    ),
    'story_abc'
  );

  const parsedStories = parsePublishedStoriesFromRunQuery([
    {
      document: {
        name: 'projects/p/databases/d/documents/stories/story_101',
        updateTime: '2026-12-01T10:00:00Z',
        fields: {
          category: { stringValue: 'Coastal Legends' },
          updatedAt: { timestampValue: '2026-12-02T05:30:00Z' },
        },
      },
    },
    { readTime: '2026-12-02T05:30:00Z' },
  ]);

  assert.deepEqual(parsedStories.stories, [
    { id: 'story_101', category: 'Coastal Legends', updatedAt: '2026-12-02T05:30:00Z' },
  ]);
  assert.deepEqual(parsedStories.categories, ['Coastal Legends']);

  const parsedCats = parseCategoriesFromRunQuery([
    {
      document: {
        name: 'projects/p/databases/d/documents/categories/cat_1',
        fields: { name: { stringValue: 'Folklore' } },
      },
    },
  ]);
  assert.deepEqual(parsedCats, ['Folklore']);
});

test('refreshExistingSitemapXml updates origin and non-story lastmod while preserving stories and unescaping ampersands', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://walkathawa.site/</loc>
    <lastmod>2026-12-04</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>https://walkathawa.site/story/story_abc</loc>
    <lastmod>2026-11-26</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>https://walkathawa.site/?category=Other&amp;page=2</loc>
    <lastmod>2026-12-04</lastmod>
    <changefreq>daily</changefreq>
    <priority>0.7</priority>
  </url>
</urlset>
`;

  assert.equal(unescapeXml('a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;'), 'a&b<c>"d"\'e\'');

  const refreshed = refreshExistingSitemapXml(
    sampleXml,
    'https://www.walkathawa.site',
    new Date('2026-12-05T08:00:00Z')
  );

  assert.ok(refreshed.includes('<loc>https://www.walkathawa.site/</loc>'));
  assert.ok(refreshed.includes('<lastmod>2026-12-05</lastmod>'));
  assert.ok(refreshed.includes('<loc>https://www.walkathawa.site/story/story_abc</loc>'));
  assert.ok(refreshed.includes('<lastmod>2026-11-26</lastmod>'));
  assert.ok(refreshed.includes('<loc>https://www.walkathawa.site/?category=Other&amp;page=2</loc>'));
  assert.ok(!refreshed.includes('&amp;amp;'));
});


