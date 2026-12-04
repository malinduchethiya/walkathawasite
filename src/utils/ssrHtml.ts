import type { SiteSeoSettings, Story, StoryChapter } from '../types/story.ts';
import {
  DEFAULT_PUBLIC_SITE_URL,
  buildCategoryPath,
  buildSitemapPath,
  buildStoryPath,
  normalizeOrigin,
  type ParsedAppRoute,
} from './seoFiles.ts';

export interface SsrBootstrapData {
  seoSettings: SiteSeoSettings;
  story?: Story | null;
  chapters?: StoryChapter[];
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function resolveAbsoluteImageUrl(origin: string, imageUrl: string | undefined): string | null {
  const clean = (imageUrl ?? '').trim();
  if (!clean) return null;
  if (clean.startsWith('/') && !clean.startsWith('//')) {
    return `${origin}${clean}`;
  }
  try {
    const parsed = new URL(clean);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function buildSsrBodyMarkup(options: {
  route: ParsedAppRoute;
  seoSettings: SiteSeoSettings;
  story?: Story | null;
  chapters?: StoryChapter[];
  stories?: Story[];
  categories?: string[];
}): string {
  const { route, seoSettings, story, chapters = [], stories = [], categories = [] } = options;

  if (route.isAdmin) {
    return `<main><section><h1>walkathawa Admin</h1><p>Sign in with an authorized account to continue.</p></section></main>`;
  }

  if (route.storyId && story) {
    const chapterHtml = chapters
      .map(
        (ch) =>
          `<article><h2>${escapeHtml(ch.title)}</h2><p>${escapeHtml(ch.content.slice(0, 600))}</p></article>`
      )
      .join('');
    return [
      '<main>',
      `<article>`,
      `<p><a href="/">Back to Stories</a> · <a href="${buildCategoryPath(story.category)}">${escapeHtml(story.category)}</a></p>`,
      `<h1>${escapeHtml(story.title)}</h1>`,
      `<p>${escapeHtml(story.excerpt)}</p>`,
      chapterHtml,
      `</article>`,
      '</main>',
    ].join('');
  }

  if (route.isSitemap) {
    const categoryLinks = categories
      .map(
        (cat) =>
          `<li><a href="${buildCategoryPath(cat)}">${escapeHtml(cat)}</a></li>`
      )
      .join('');
    const storyLinks = stories
      .slice(0, 120)
      .map(
        (item) =>
          `<li><a href="${buildStoryPath(item.id)}">${escapeHtml(item.title)}</a></li>`
      )
      .join('');
    return `<main><h1>Site Map — walkathawa</h1><ul>${categoryLinks}</ul><ul>${storyLinks}</ul></main>`;
  }

  const heading = route.category
    ? `${route.category} Stories${route.page > 1 ? ` — Page ${route.page}` : ''}`
    : seoSettings.siteTitle;
  const previewLinks = stories
    .filter((s) => !route.category || s.category.toLowerCase() === route.category.toLowerCase())
    .slice((route.page - 1) * 40, route.page * 40)
    .map(
      (item) =>
        `<article><h2><a href="${buildStoryPath(item.id)}">${escapeHtml(item.title)}</a></h2><p>${escapeHtml(item.excerpt)}</p></article>`
    )
    .join('');

  return `<main><h1>${escapeHtml(heading)}</h1><p>${escapeHtml(seoSettings.metaDescription)}</p><nav><a href="/sitemap">Site Map</a></nav>${previewLinks}</main>`;
}

export function renderDynamicHtml(options: {
  templateHtml: string;
  origin: string;
  route: ParsedAppRoute;
  seoSettings: SiteSeoSettings;
  story?: Story | null;
  chapters?: StoryChapter[];
  stories?: Story[];
  categories?: string[];
}): string {
  const safeOrigin = normalizeOrigin(options.origin) ?? DEFAULT_PUBLIC_SITE_URL;
  const { route, seoSettings, story, chapters = [], stories = [], categories = [] } = options;

  let pageTitle = seoSettings.siteTitle;
  let pageDescription = seoSettings.metaDescription;
  let canonicalUrl = `${safeOrigin}/`;
  let robotsContent = 'index, follow';
  let ogType = 'website';
  let ogImageUrl: string | null = null;
  let jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'walkathawa',
    url: `${safeOrigin}/`,
    description: seoSettings.metaDescription,
  };

  if (route.isAdmin) {
    pageTitle = 'Admin — walkathawa';
    canonicalUrl = `${safeOrigin}/admin`;
    robotsContent = 'noindex, nofollow';
  } else if (route.isSitemap) {
    pageTitle = 'Site Map — walkathawa';
    pageDescription = 'Browse all gallery pages, categories, and published stories on walkathawa.';
    canonicalUrl = `${safeOrigin}${buildSitemapPath()}`;
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: pageTitle,
      url: canonicalUrl,
      description: pageDescription,
    };
  } else if (route.storyId && story) {
    pageTitle = `${story.title} — walkathawa`;
    pageDescription = story.excerpt || seoSettings.metaDescription;
    canonicalUrl = `${safeOrigin}${buildStoryPath(story.id)}`;
    ogType = 'article';
    ogImageUrl = resolveAbsoluteImageUrl(safeOrigin, story.coverImageURL);
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Article',
      headline: story.title,
      description: pageDescription,
      url: canonicalUrl,
      articleSection: story.category,
      author: {
        '@type': 'Person',
        name: story.authorName || 'walkathawa',
      },
      datePublished: new Date(story.createdAtMs).toISOString(),
      dateModified: new Date(story.updatedAtMs).toISOString(),
      ...(ogImageUrl ? { image: ogImageUrl } : {}),
    };
  } else if (route.storyId) {
    canonicalUrl = `${safeOrigin}${buildStoryPath(route.storyId)}`;
  } else if (route.category) {
    const pageSuffix = route.page > 1 ? ` (Page ${route.page})` : '';
    pageTitle = `${route.category} Stories${pageSuffix} — walkathawa`;
    canonicalUrl = `${safeOrigin}${buildCategoryPath(route.category, route.page)}`;
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: pageTitle,
      url: canonicalUrl,
      description: pageDescription,
    };
  } else if (route.page > 1) {
    pageTitle = `Stories (Page ${route.page}) — walkathawa`;
    canonicalUrl = `${safeOrigin}${buildCategoryPath('All', route.page)}`;
  }

  const bootstrapData: SsrBootstrapData = {
    seoSettings,
    ...(story ? { story, chapters } : {}),
  };

  const headInjections = [
    `<title>${escapeHtml(pageTitle)}</title>`,
    `<meta name="description" content="${escapeHtml(pageDescription)}" />`,
    `<meta name="keywords" content="${escapeHtml(seoSettings.keywords)}" />`,
    `<meta name="robots" content="${escapeHtml(robotsContent)}" />`,
    `<meta property="og:title" content="${escapeHtml(pageTitle)}" />`,
    `<meta property="og:description" content="${escapeHtml(pageDescription)}" />`,
    `<meta property="og:site_name" content="walkathawa" />`,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonicalUrl)}" />`,
    ...(ogImageUrl ? [`<meta property="og:image" content="${escapeHtml(ogImageUrl)}" />`] : []),
    `<meta name="twitter:card" content="${ogImageUrl ? 'summary_large_image' : 'summary'}" />`,
    `<meta name="twitter:title" content="${escapeHtml(pageTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(pageDescription)}" />`,
    ...(ogImageUrl ? [`<meta name="twitter:image" content="${escapeHtml(ogImageUrl)}" />`] : []),
    `<link rel="canonical" href="${escapeHtml(canonicalUrl)}" />`,
    `<link rel="sitemap" type="application/xml" title="Sitemap" href="/sitemap.xml" />`,
    `<script type="application/ld+json">${escapeJsonForHtmlScript(jsonLd)}</script>`,
    `<script id="walkathawa-ssr-data" type="application/json">${escapeJsonForHtmlScript(
      bootstrapData
    )}</script>`,
  ].join('\n    ');

  let html = options.templateHtml;

  // Strip static head SEO tags so dynamic per-request tags replace them cleanly
  html = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta\s+name=["']description["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+name=["']keywords["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+name=["']robots["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+property=["']og:title["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+property=["']og:description["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+property=["']og:site_name["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+property=["']og:type["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+name=["']twitter:card["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+name=["']twitter:title["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<meta\s+name=["']twitter:description["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<link\s+rel=["']canonical["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<link\s+rel=["']sitemap["'][\s\S]*?\/?>\s*/i, '')
    .replace(/<script\s+type=["']application\/ld\+json["'][\s\S]*?<\/script>\s*/i, '');

  html = html.replace('</head>', `    ${headInjections}\n  </head>`);

  const ssrBody = buildSsrBodyMarkup({
    route,
    seoSettings,
    story,
    chapters,
    stories,
    categories,
  });
  html = html.replace('<div id="root"></div>', `<div id="root">${ssrBody}</div>`);

  return html;
}
