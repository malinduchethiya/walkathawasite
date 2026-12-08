import assert from 'node:assert/strict';
import test from 'node:test';
import {
  mapRestDocumentToCategory,
  mapRestDocumentToChapter,
  mapRestDocumentToSeo,
  mapRestDocumentToStory,
} from './firestoreDynamic.ts';
import { parseAppRoute } from './seoFiles.ts';
import { escapeJsonForHtmlScript, renderDynamicHtml } from './ssrHtml.ts';
import type { SiteSeoSettings, Story, StoryChapter } from '../types/story.ts';

const BASE_TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Static Placeholder</title>
    <meta name="description" content="Static description" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="https://example.com/" />
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>`;

const SAMPLE_SEO: SiteSeoSettings = {
  siteTitle: 'walkathawa — Live Sinhala & English Stories',
  metaDescription: 'Dynamic live story catalog from Firestore.',
  keywords: 'walkathawa, sinhala stories, serial fiction',
};

const SAMPLE_STORY: Story = {
  id: 'story_moon_hill',
  title: 'Midnight on Moon Hill',
  excerpt: 'A rainstorm reveals a hidden lantern trail above the valley.',
  category: 'Mystery',
  coverImageURL: 'https://images.example.com/moon-hill.jpg',
  authorId: 'user_1',
  authorName: 'Kasun Perera',
  authorPhotoURL: '',
  authorVerified: true,
  views: 420,
  chapterCount: 2,
  status: 'published',
  createdAtMs: 1733011200000,
  updatedAtMs: 1733097600000,
  source: 'firebase',
};

const SAMPLE_CHAPTERS: StoryChapter[] = [
  {
    id: 'ch_1',
    storyId: 'story_moon_hill',
    authorId: 'user_1',
    status: 'published',
    chapterNumber: 1,
    title: 'Part 1: The Bell',
    content: 'The temple bell rang once across the mist.',
    imageURL: '',
    createdAtMs: 1733011200000,
    updatedAtMs: 1733011200000,
  },
];

test('renderDynamicHtml injects dynamic article metadata, JSON-LD, and bootstrap payload for /story/:id', () => {
  const html = renderDynamicHtml({
    templateHtml: BASE_TEMPLATE,
    origin: 'https://www.walkathawa.site',
    route: parseAppRoute('/story/story_moon_hill', ''),
    seoSettings: SAMPLE_SEO,
    story: SAMPLE_STORY,
    chapters: SAMPLE_CHAPTERS,
  });

  assert.match(html, /<title>Midnight on Moon Hill — walkathawa<\/title>/);
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/www\.walkathawa\.site\/story\/story_moon_hill" \/>/
  );
  assert.match(html, /"@type":"Article"/);
  assert.match(html, /id="walkathawa-ssr-data"/);
  assert.match(html, /Part 1: The Bell/);
  assert.doesNotMatch(html, /Static Placeholder/);
});

test('renderDynamicHtml marks /admin as noindex, nofollow and renders category pagination metadata', () => {
  const adminHtml = renderDynamicHtml({
    templateHtml: BASE_TEMPLATE,
    origin: 'https://www.walkathawa.site',
    route: parseAppRoute('/admin', ''),
    seoSettings: SAMPLE_SEO,
  });
  assert.match(adminHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(adminHtml, /<title>Admin — walkathawa<\/title>/);

  const catHtml = renderDynamicHtml({
    templateHtml: BASE_TEMPLATE,
    origin: 'https://www.walkathawa.site',
    route: parseAppRoute('/', '?category=Drama&page=2'),
    seoSettings: SAMPLE_SEO,
    stories: [SAMPLE_STORY],
  });
  assert.match(catHtml, /<title>Drama Stories \(Page 2\) — walkathawa<\/title>/);
  assert.match(
    catHtml,
    /<link rel="canonical" href="https:\/\/www\.walkathawa\.site\/\?category=Drama&amp;page=2" \/>/
  );
});

test('escapeJsonForHtmlScript escapes script-breaking characters', () => {
  const escaped = escapeJsonForHtmlScript({ text: '</script><script>alert(1)</script>' });
  assert.doesNotMatch(escaped, /<\/script>/i);
  assert.match(escaped, /\\u003c\/script\\u003e/);
});

test('Firestore REST document mappers safely decode story, chapter, category, and SEO docs', () => {
  const story = mapRestDocumentToStory({
    name: 'projects/p/databases/d/documents/stories/st_123',
    createTime: '2026-01-01T00:00:00.000Z',
    updateTime: '2026-01-02T00:00:00.000Z',
    fields: {
      title: { stringValue: 'Night Train' },
      excerpt: { stringValue: 'Leaving Colombo.' },
      category: { stringValue: 'Drama' },
      coverImageURL: { stringValue: 'javascript:alert(1)' },
      authorId: { stringValue: 'u1' },
      authorName: { stringValue: 'Amara' },
      views: { integerValue: '15' },
      chapterCount: { integerValue: '3' },
      status: { stringValue: 'published' },
    },
  });
  assert.ok(story);
  assert.equal(story.id, 'st_123');
  assert.equal(story.coverImageURL, '');
  assert.equal(story.views, 15);
  assert.equal(story.chapterCount, 3);

  const chapter = mapRestDocumentToChapter(
    {
      name: 'projects/p/databases/d/documents/stories/st_123/chapters/ch_1',
      fields: {
        chapterNumber: { integerValue: '2' },
        title: { stringValue: 'Kandy Station' },
        content: { stringValue: 'Rain on the platform.' },
        status: { stringValue: 'published' },
      },
    },
    'st_123'
  );
  assert.ok(chapter);
  assert.equal(chapter.chapterNumber, 2);
  assert.equal(chapter.storyId, 'st_123');

  const category = mapRestDocumentToCategory({
    name: 'projects/p/databases/d/documents/categories/cat_sci_fi',
    fields: {
      name: { stringValue: 'Sci-Fi' },
      slug: { stringValue: 'sci-fi' },
    },
  });
  assert.ok(category);
  assert.equal(category.name, 'Sci-Fi');

  const seo = mapRestDocumentToSeo({
    fields: {
      siteTitle: { stringValue: 'Custom Title' },
      metaDescription: { stringValue: 'Custom Desc' },
      keywords: { stringValue: 'a, b' },
    },
  });
  assert.equal(seo.siteTitle, 'Custom Title');
  assert.equal(seo.metaDescription, 'Custom Desc');
});

test('Cloudflare Worker falls back to PUBLIC_FIREBASE_CONFIG and handles /api/health, /robots.txt, and /admin SSR', async () => {
  const { PUBLIC_FIREBASE_CONFIG } = await import('../firebase/publicConfig.ts');
  const { handleWorkerRequest, loadWorkerFirebaseConfig } = await import('../../worker.ts');

  const cfg = loadWorkerFirebaseConfig({});
  assert.equal(cfg.projectId, PUBLIC_FIREBASE_CONFIG.projectId);
  assert.equal(cfg.firestoreDatabaseId, PUBLIC_FIREBASE_CONFIG.firestoreDatabaseId);

  const envCfg = loadWorkerFirebaseConfig({
    FIREBASE_PROJECT_ID: 'example-project-id',
    FIREBASE_API_KEY: 'example-api-key',
    FIREBASE_FIRESTORE_DATABASE_ID: '(default)',
  });
  assert.equal(envCfg.projectId, 'example-project-id');
  assert.equal(envCfg.apiKey, 'example-api-key');
  assert.equal(envCfg.firestoreDatabaseId, '(default)');

  const mockEnv = {
    ASSETS: {
      fetch: async (input: Request | string) => {
        const reqUrl = typeof input === 'string' ? input : input.url;
        if (reqUrl.endsWith('/index.html') || reqUrl.endsWith('/')) {
          return new Response(BASE_TEMPLATE, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
        return new Response('asset', { status: 200 });
      },
    },
  };

  const healthRes = await handleWorkerRequest(
    new Request('https://www.walkathawa.site/api/health'),
    mockEnv
  );
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as { ok: boolean; runtime: string };
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.runtime, 'cloudflare-worker');

  const robotsRes = await handleWorkerRequest(
    new Request('https://www.walkathawa.site/robots.txt'),
    mockEnv
  );
  assert.equal(robotsRes.status, 200);
  assert.match(await robotsRes.text(), /Sitemap: https:\/\/www\.walkathawa\.site\/sitemap\.xml/);

  const adminRes = await handleWorkerRequest(
    new Request('https://www.walkathawa.site/admin'),
    mockEnv
  );
  assert.equal(adminRes.status, 200);
  const adminHtml = await adminRes.text();
  assert.match(adminHtml, /<meta name="robots" content="noindex, nofollow" \/>/);
  assert.match(adminHtml, /<title>Admin — walkathawa<\/title>/);
});

test('renderDynamicHtml preserves the body PopMagic script on home, story, sitemap, and admin routes', async () => {
  const { readFileSync } = await import('node:fs');
  const realIndexHtml = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

  const routes = ['/', '/story/story_moon_hill', '/sitemap', '/admin'];
  for (const path of routes) {
    const html = renderDynamicHtml({
      templateHtml: realIndexHtml,
      origin: 'https://www.walkathawa.site',
      route: parseAppRoute(path, ''),
      seoSettings: SAMPLE_SEO,
      story: path.startsWith('/story/') ? SAMPLE_STORY : null,
      chapters: path.startsWith('/story/') ? SAMPLE_CHAPTERS : [],
      stories: [SAMPLE_STORY],
      categories: [],
    });

    const bodyStart = html.indexOf('<body');
    assert.ok(bodyStart > -1);
    const bodyHtml = html.slice(bodyStart);
    assert.match(bodyHtml, /<script type="application\/javascript">/);
    assert.match(bodyHtml, /"idzone": 6124048/);
    assert.match(bodyHtml, /popMagic\.init\(adConfig\);/);
  }
});


