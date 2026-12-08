import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUEPRINT_LIMITS,
  STORIES_PER_PAGE,
  estimateReadingMinutes,
  filterAndSortStories,
  formatChapterTabLabel,
  formatCompactViews,
  formatRelativeTime,
  generateSafeDocId,
  paginateStories,
  sanitizeHandle,
  validateStoryInput,
} from './storyUtils';
import type { Story } from '../types/story';

test('formatCompactViews formats counts cleanly like the reference grid', () => {
  assert.equal(formatCompactViews(0), '0');
  assert.equal(formatCompactViews(842), '842');
  assert.equal(formatCompactViews(1800), '1.8K');
  assert.equal(formatCompactViews(2400), '2.4K');
  assert.equal(formatCompactViews(10000), '10.0K');
  assert.equal(formatCompactViews(51600), '51.6K');
  assert.equal(formatCompactViews(1250000), '1.3M');
  assert.equal(formatCompactViews(-5), '0');
});

test('formatRelativeTime formats hours, days, months, and years', () => {
  const now = 1_800_000_000_000;
  assert.equal(formatRelativeTime(now - 20_000, now), 'just now');
  assert.equal(formatRelativeTime(now - 11 * 3600_000, now), '11 hours ago');
  assert.equal(formatRelativeTime(now - 24 * 3600_000, now), '1 day ago');
  assert.equal(formatRelativeTime(now - 2 * 24 * 3600_000, now), '2 days ago');
  assert.equal(formatRelativeTime(now - 7 * 30 * 24 * 3600_000, now), '7 months ago');
  assert.equal(formatRelativeTime(now - 2 * 365 * 24 * 3600_000, now), '2 years ago');
});

test('filterAndSortStories filters by category and search query and sorts correctly', () => {
  const stories: Story[] = [
    {
      id: 's1',
      title: 'The Lighthouse Keeper',
      excerpt: 'A coastal mystery unfolds over winter.',
      category: 'Mystery',
      authorId: 'u1',
      authorName: 'Nimal Perera',
      authorPhotoURL: '',
      authorVerified: true,
      views: 4800,
      chapterCount: 3,
      status: 'published',
      createdAtMs: 1000,
      updatedAtMs: 1000,
      source: 'firebase',
    },
    {
      id: 's2',
      title: 'Monsoon Letters',
      excerpt: 'Two siblings exchange postcards across Colombo.',
      category: 'Drama',
      authorId: 'u2',
      authorName: 'Kavindi Silva',
      authorPhotoURL: '',
      authorVerified: true,
      views: 11200,
      chapterCount: 2,
      status: 'published',
      createdAtMs: 3000,
      updatedAtMs: 3000,
      source: 'firebase',
    },
    {
      id: 's3',
      title: 'Orbital Drift',
      excerpt: 'An engineer repairs a lonely relay station.',
      category: 'Sci-Fi',
      authorId: 'u1',
      authorName: 'Nimal Perera',
      authorPhotoURL: '',
      authorVerified: true,
      views: 94200,
      chapterCount: 4,
      status: 'published',
      createdAtMs: 2000,
      updatedAtMs: 2000,
      source: 'firebase',
    },
  ];

  const byNewest = filterAndSortStories(stories, { category: 'All', query: '', sortBy: 'newest' });
  assert.deepEqual(
    byNewest.map((s) => s.id),
    ['s2', 's3', 's1']
  );

  const byPopular = filterAndSortStories(stories, { category: 'All', query: '', sortBy: 'popular' });
  assert.deepEqual(
    byPopular.map((s) => s.id),
    ['s3', 's2', 's1']
  );

  const mysteryOnly = filterAndSortStories(stories, { category: 'Mystery', query: '', sortBy: 'newest' });
  assert.deepEqual(
    mysteryOnly.map((s) => s.id),
    ['s1']
  );

  const searchResult = filterAndSortStories(stories, {
    category: 'All',
    query: 'colombo',
    sortBy: 'newest',
  });
  assert.deepEqual(
    searchResult.map((s) => s.id),
    ['s2']
  );
});

test('validateStoryInput enforces firebase-blueprint.json limits', () => {
  const invalidErrors = validateStoryInput({
    title: 'A',
    excerpt: 'Too short',
    category: 'Drama',
    status: 'published',
    chapters: [{ title: '', content: 'short' }],
  });
  assert.equal(invalidErrors.length, 4);

  const validErrors = validateStoryInput({
    title: 'The Quiet Harbour',
    excerpt: 'A thoughtful story about a town waking up after the storm.',
    category: 'Drama',
    status: 'published',
    chapters: [
      {
        title: 'Part 1: Early Tide',
        content: 'The fishing boats returned before dawn while lanterns still glowed along the stone jetty.',
      },
    ],
  });
  assert.deepEqual(validErrors, []);
});

test('sanitizeHandle and generateSafeDocId always satisfy Firestore ID regex', () => {
  const handle = sanitizeHandle('Jane Doe @ Story!');
  assert.match(handle, BLUEPRINT_LIMITS.HANDLE_PATTERN);

  const docId = generateSafeDocId('story');
  assert.match(docId, BLUEPRINT_LIMITS.ID_PATTERN);
  assert.ok(docId.length <= BLUEPRINT_LIMITS.ID_MAX);

  assert.equal(estimateReadingMinutes('word '.repeat(450)), 3);
});

test('formatChapterTabLabel avoids duplicating Part/Chapter/Verse prefixes', () => {
  assert.equal(formatChapterTabLabel(1, 'Part 1: The Stopped Pendulum'), 'Part 1: The Stopped Pendulum');
  assert.equal(formatChapterTabLabel(2, 'Verse II: Rain'), 'Verse II: Rain');
  assert.equal(formatChapterTabLabel(3, 'Harbour Dawn'), 'Part 3: Harbour Dawn');
  assert.equal(formatChapterTabLabel(4, '   '), 'Part 4');
});

test('paginateStories shows 40 stories per gallery page (10 rows x 4 columns)', () => {
  assert.equal(STORIES_PER_PAGE, 40);
  const items = Array.from({ length: 45 }, (_, i) => i + 1);
  const page1 = paginateStories(items, 1, STORIES_PER_PAGE);
  assert.equal(page1.items.length, 40);
  assert.equal(page1.currentPage, 1);
  assert.equal(page1.totalPages, 2);

  const page2 = paginateStories(items, 2, STORIES_PER_PAGE);
  assert.equal(page2.items.length, 5);
  assert.equal(page2.items[0], 41);

  const clamped = paginateStories(items, 99, STORIES_PER_PAGE);
  assert.equal(clamped.currentPage, 2);
});

test('isAdminAccount strictly requires matching email and verified status', async () => {
  const { isAdminAccount } = await import('./storyUtils');
  assert.equal(isAdminAccount('merlinfiverr0@gmail.com', true), true);
  assert.equal(isAdminAccount('MERLINFIVERR0@GMAIL.COM', true), true);
  assert.equal(isAdminAccount('merlinfiverr0@gmail.com', false), false);
  assert.equal(isAdminAccount('other@gmail.com', true), false);
  assert.equal(isAdminAccount(null, true), false);
});

test('isSafeImageUrl blocks unsafe schemes and allows https and root-relative paths', async () => {
  const { isSafeImageUrl } = await import('./storyUtils');
  assert.equal(isSafeImageUrl(''), true);
  assert.equal(isSafeImageUrl('https://example.com/photo.jpg'), true);
  assert.equal(isSafeImageUrl('/assets/cover.png'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:image/svg+xml,<svg/>'), false);
  assert.equal(isSafeImageUrl('http://insecure.example.com/a.jpg'), false);
  assert.equal(isSafeImageUrl('//evil.example.com/a.jpg'), false);
});

test('slugifyCategory and mergeCategories support custom and non-Latin categories', async () => {
  const { slugifyCategory, mergeCategories } = await import('./storyUtils');
  assert.equal(slugifyCategory('Historical Fiction'), 'historical-fiction');
  const sinhalaSlug = slugifyCategory('සිංහල කතා');
  assert.match(sinhalaSlug, BLUEPRINT_LIMITS.CATEGORY_SLUG_PATTERN);

  const merged = mergeCategories(
    [
      {
        id: 'cat_1',
        name: 'Historical Fiction',
        slug: 'historical-fiction',
        createdBy: 'u1',
        createdAtMs: 1,
        updatedAtMs: 1,
      },
      {
        id: 'cat_2',
        name: 'drama',
        slug: 'drama',
        createdBy: 'u1',
        createdAtMs: 2,
        updatedAtMs: 2,
      },
    ],
    []
  );
  assert.ok(merged.includes('Historical Fiction'));
  assert.equal(merged.filter((c) => c.toLowerCase() === 'drama').length, 1);
});

test('validateStoryInput accepts custom categories and rejects unsafe image URLs', () => {
  const ok = validateStoryInput({
    title: 'Harbour Tales',
    excerpt: 'Stories collected along the southern coast over five seasons.',
    category: 'Coastal Legends',
    coverImageURL: 'https://example.com/harbour.jpg',
    status: 'published',
    chapters: [
      {
        title: 'Part 1',
        content: 'Lanterns flickered above the breakwater as the night boat returned.',
        imageURL: 'https://example.com/lantern.jpg',
      },
    ],
  });
  assert.deepEqual(ok, []);

  const bad = validateStoryInput({
    title: 'Harbour Tales',
    excerpt: 'Stories collected along the southern coast over five seasons.',
    category: 'Coastal Legends',
    coverImageURL: 'javascript:alert(1)',
    status: 'published',
    chapters: [
      {
        title: 'Part 1',
        content: 'Lanterns flickered above the breakwater as the night boat returned.',
        imageURL: 'data:text/html,boom',
      },
    ],
  });
  assert.equal(bad.length, 2);
});

test('parseSeoKeywords, normalizeSeoKeywords, and validateSeoInput handle comma-separated keywords', async () => {
  const { parseSeoKeywords, normalizeSeoKeywords, validateSeoInput } = await import('./storyUtils');

  const list = parseSeoKeywords(' walkathawa , sinhala katha , සිංහල කතා, WALKATHAWA ,  , drama ');
  assert.deepEqual(list, ['walkathawa', 'sinhala katha', 'සිංහල කතා', 'drama']);

  const normalized = normalizeSeoKeywords('walkathawa,  sinhala katha , drama');
  assert.equal(normalized, 'walkathawa, sinhala katha, drama');

  const ok = validateSeoInput({
    siteTitle: 'walkathawa — Sinhala Stories',
    metaDescription: 'Read and publish Sinhala and English stories.',
    keywords: 'walkathawa, sinhala katha, drama',
  });
  assert.deepEqual(ok, []);

  const emptyKeywords = validateSeoInput({
    siteTitle: 'walkathawa',
    metaDescription: 'Description',
    keywords: ' , , ',
  });
  assert.equal(emptyKeywords.length, 1);
});

test('sanitizeBulkImageUrl upgrades http to https and drops unsafe URLs', async () => {
  const { sanitizeBulkImageUrl } = await import('./storyUtils');

  assert.equal(sanitizeBulkImageUrl('http://cdn.example.com/pic.jpg'), 'https://cdn.example.com/pic.jpg');
  assert.equal(sanitizeBulkImageUrl('https://cdn.example.com/pic.jpg'), 'https://cdn.example.com/pic.jpg');
  assert.equal(sanitizeBulkImageUrl('/uploads/cover.webp'), '/uploads/cover.webp');
  assert.equal(sanitizeBulkImageUrl(['', 'http://cdn.example.com/first.png']), 'https://cdn.example.com/first.png');
  assert.equal(sanitizeBulkImageUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeBulkImageUrl('data:text/html,xss'), '');
});

test('parseBulkStoriesPayload normalizes JSON arrays, wrapper objects, JSONL, and long/short chapters', async () => {
  const { parseBulkStoriesPayload } = await import('./storyUtils');

  const wrapperPayload = JSON.stringify({
    stories: [
      {
        id: 'custom_story_1',
        title: 'Hill Country Rain',
        category: 'Folklore',
        coverImage: 'http://img.example.com/cover.jpg',
        chapters: [
          { title: 'Arrival', content: 'Short text.' },
          {
            title: 'Long Part',
            content: 'A'.repeat(26000),
            imageURL: 'https://img.example.com/ch2.jpg',
          },
        ],
      },
      {
        title: 'Nested Branches Story',
        genre: 'Mystery',
        branches: [
          {
            heading: 'Branch 1',
            story: 'Lantern light flickered across the quiet tea estate path at dusk.',
          },
          {
            heading: 'Branch 2',
            branches: [
              {
                name: 'Deep Leaf',
                text: 'Footsteps echoed along the stone steps beside the old veranda.',
              },
            ],
          },
        ],
      },
    ],
  });

  const parsed = parseBulkStoriesPayload(wrapperPayload, {
    defaultCategory: 'Drama',
    defaultStatus: 'published',
  });

  assert.equal(parsed.stories.length, 2);
  assert.equal(parsed.stories[0].customId, 'custom_story_1');
  assert.equal(parsed.stories[0].coverImageURL, 'https://img.example.com/cover.jpg');
  assert.ok(parsed.stories[0].chapters[0].content.length >= BLUEPRINT_LIMITS.CHAPTER_CONTENT_MIN);
  assert.equal(parsed.stories[0].chapters.length, 3);
  assert.equal(parsed.stories[1].category, 'Mystery');
  assert.equal(parsed.stories[1].chapters.length, 2);
  assert.deepEqual(parsed.detectedCategories, ['Folklore', 'Mystery']);

  const jsonlPayload = [
    JSON.stringify({
      title: 'Line One Story',
      story: 'Rain fell over Colombo harbour as the midnight ferry prepared to sail.',
    }),
    JSON.stringify({
      title: 'Line Two Story',
      story: 'Morning mist lifted slowly from the paddy fields beyond the river.',
    }),
  ].join('\n');

  const jsonlParsed = parseBulkStoriesPayload(jsonlPayload, { defaultStatus: 'draft' });
  assert.equal(jsonlParsed.stories.length, 2);
  assert.equal(jsonlParsed.stories[0].status, 'draft');
  assert.equal(jsonlParsed.stories[1].status, 'draft');

  // Stress test 700 stories payload
  const largeBatch = Array.from({ length: 700 }, (_, i) => ({
    title: `Batch Story ${i + 1}`,
    category: i % 2 === 0 ? 'Drama' : 'Custom Batch',
    content: `Story body number ${i + 1} with enough characters to satisfy minimum validation rules.`,
  }));
  const largeParsed = parseBulkStoriesPayload(JSON.stringify(largeBatch));
  assert.equal(largeParsed.stories.length, 700);
  assert.equal(largeParsed.skippedCount, 0);
});

test('buildStoriesFromTextFiles splits --- sections into story chapters', async () => {
  const { buildStoriesFromTextFiles } = await import('./storyUtils');

  const parsed = buildStoriesFromTextFiles(
    [
      {
        name: 'my_first_story.txt',
        content:
          'Chapter one opens with quiet footsteps down the cobbled alley.\n---\nChapter two continues beneath the station clock tower at midnight.',
      },
    ],
    { defaultCategory: 'Romance', defaultStatus: 'published' }
  );

  assert.equal(parsed.stories.length, 1);
  assert.equal(parsed.stories[0].title, 'my first story');
  assert.equal(parsed.stories[0].category, 'Romance');
  assert.equal(parsed.stories[0].chapters.length, 2);
  assert.equal(parsed.stories[0].chapters[0].title, 'Part 1');
  assert.equal(parsed.stories[0].chapters[1].title, 'Part 2');
});

