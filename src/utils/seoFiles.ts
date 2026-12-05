export const DEFAULT_PUBLIC_SITE_URL = 'https://www.walkathawa.site';

export const DEFAULT_SITEMAP_CATEGORIES = [
  'Drama',
  'Mystery',
  'Romance',
  'Sci-Fi',
  'Folklore',
  'Adventure',
  'Poetry',
  'Slice of Life',
] as const;

export const DEFAULT_GALLERY_PAGE_SIZE = 40;

export const MAX_SITEMAP_URLS = 50_000;

export interface SitemapUrlEntry {
  loc: string;
  lastmod?: string;
  changefreq?: 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';
  priority?: string;
}

export interface SitemapStoryInput {
  id: string;
  category?: string;
  updatedAt?: string | number | Date;
}

export interface ParsedAppRoute {
  isAdmin: boolean;
  isSitemap: boolean;
  storyId: string | null;
  category: string | null;
  page: number;
}

export function normalizeOrigin(raw: string | undefined | null): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function resolveSiteOrigin(options: {
  envUrl?: string | null;
  forwardedProto?: string | string[] | null;
  forwardedHost?: string | string[] | null;
  host?: string | string[] | null;
  protocol?: string | null;
  fallbackUrl?: string;
}): string {
  const firstHeader = (val: string | string[] | null | undefined): string => {
    if (Array.isArray(val)) return (val[0] ?? '').split(',')[0].trim();
    return (val ?? '').split(',')[0].trim();
  };

  const hostHeader = firstHeader(options.forwardedHost) || firstHeader(options.host);
  const protoHeader =
    firstHeader(options.forwardedProto) ||
    (options.protocol ? options.protocol.replace(/:$/, '').trim() : '');

  if (hostHeader) {
    const isLocalHost =
      /^localhost(?::\d+)?$/i.test(hostHeader) || /^127\.0\.0\.1(?::\d+)?$/.test(hostHeader);
    const scheme = protoHeader === 'http' || protoHeader === 'https'
      ? protoHeader
      : isLocalHost
        ? 'http'
        : 'https';
    const fromHeaders = normalizeOrigin(`${scheme}://${hostHeader}`);
    if (fromHeaders) {
      return fromHeaders;
    }
  }

  const fromEnv = normalizeOrigin(options.envUrl);
  if (fromEnv) {
    return fromEnv;
  }

  return normalizeOrigin(options.fallbackUrl) ?? DEFAULT_PUBLIC_SITE_URL;
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatSitemapLastMod(value: string | number | Date | undefined): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

export function buildRobotsTxt(origin: string): string {
  const safeOrigin = normalizeOrigin(origin) ?? DEFAULT_PUBLIC_SITE_URL;
  return [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /admin/',
    '',
    `Sitemap: ${safeOrigin}/sitemap.xml`,
    '',
  ].join('\n');
}

export function buildSitemapEntries(options: {
  origin: string;
  stories: SitemapStoryInput[];
  categories?: readonly string[];
  pageSize?: number;
  now?: Date;
}): SitemapUrlEntry[] {
  const safeOrigin = normalizeOrigin(options.origin) ?? DEFAULT_PUBLIC_SITE_URL;
  const today = formatSitemapLastMod(options.now ?? new Date());
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? DEFAULT_GALLERY_PAGE_SIZE));
  const seen = new Set<string>();
  const entries: SitemapUrlEntry[] = [];

  const pushEntry = (entry: SitemapUrlEntry) => {
    if (entries.length >= MAX_SITEMAP_URLS) return;
    if (seen.has(entry.loc)) return;
    seen.add(entry.loc);
    entries.push(entry);
  };

  // Deduplicate stories and count stories per category
  const seenStoryIds = new Set<string>();
  const uniqueStories: SitemapStoryInput[] = [];
  const categoryCounts = new Map<string, number>();

  for (const story of options.stories) {
    const cleanId = story.id.trim();
    if (!cleanId || seenStoryIds.has(cleanId)) continue;
    seenStoryIds.add(cleanId);
    uniqueStories.push({ ...story, id: cleanId });

    const catKey = story.category?.trim().toLowerCase();
    if (catKey) {
      categoryCounts.set(catKey, (categoryCounts.get(catKey) ?? 0) + 1);
    }
  }

  // 1. Main page
  pushEntry({
    loc: `${safeOrigin}/`,
    lastmod: today,
    changefreq: 'daily',
    priority: '1.0',
  });

  // 2. HTML Site Map page
  pushEntry({
    loc: `${safeOrigin}/sitemap`,
    lastmod: today,
    changefreq: 'daily',
    priority: '0.7',
  });

  // 3. Paginated gallery pages (/?page=2 .. N)
  const totalGalleryPages = Math.ceil(uniqueStories.length / pageSize);
  for (let page = 2; page <= totalGalleryPages; page += 1) {
    pushEntry({
      loc: `${safeOrigin}/?page=${page}`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.8',
    });
  }

  // 4. All published story pages (/story/:id)
  for (const story of uniqueStories) {
    pushEntry({
      loc: `${safeOrigin}/story/${encodeURIComponent(story.id)}`,
      lastmod: formatSitemapLastMod(story.updatedAt) ?? today,
      changefreq: 'weekly',
      priority: '0.9',
    });
  }

  // 5. Category filter pages (+ paginated category pages when a category exceeds pageSize)
  const categories = options.categories ?? DEFAULT_SITEMAP_CATEGORIES;
  for (const rawCategory of categories) {
    const cleanCategory = rawCategory.trim();
    if (!cleanCategory) continue;
    pushEntry({
      loc: `${safeOrigin}/?category=${encodeURIComponent(cleanCategory)}`,
      lastmod: today,
      changefreq: 'daily',
      priority: '0.8',
    });

    const catCount = categoryCounts.get(cleanCategory.toLowerCase()) ?? 0;
    const catPages = Math.ceil(catCount / pageSize);
    for (let page = 2; page <= catPages; page += 1) {
      pushEntry({
        loc: `${safeOrigin}/?category=${encodeURIComponent(cleanCategory)}&page=${page}`,
        lastmod: today,
        changefreq: 'daily',
        priority: '0.7',
      });
    }
  }

  return entries;
}

export function buildSitemapXml(entries: readonly SitemapUrlEntry[]): string {
  const limited = entries.slice(0, MAX_SITEMAP_URLS);
  const urlNodes = limited.map((entry) => {
    const lines = [`  <url>`, `    <loc>${escapeXml(entry.loc)}</loc>`];
    if (entry.lastmod) {
      lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    }
    if (entry.changefreq) {
      lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
    }
    if (entry.priority) {
      lines.push(`    <priority>${escapeXml(entry.priority)}</priority>`);
    }
    lines.push(`  </url>`);
    return lines.join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urlNodes,
    '</urlset>',
    '',
  ].join('\n');
}

export function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function refreshExistingSitemapXml(
  existingXml: string,
  origin: string,
  now: Date = new Date()
): string {
  const safeOrigin = normalizeOrigin(origin) ?? DEFAULT_PUBLIC_SITE_URL;
  const today = formatSitemapLastMod(now);
  const seen = new Set<string>();
  const entries: SitemapUrlEntry[] = [];

  const readTag = (block: string, tag: string): string | undefined => {
    const match = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return match ? unescapeXml(match[1].trim()) : undefined;
  };

  for (const urlMatch of existingXml.matchAll(/<url>([\s\S]*?)<\/url>/gi)) {
    const block = urlMatch[1];
    const rawLoc = readTag(block, 'loc');
    if (!rawLoc) continue;

    let normalizedLoc: string;
    try {
      const parsed = new URL(rawLoc, safeOrigin);
      normalizedLoc = `${safeOrigin}${parsed.pathname}${parsed.search}`;
    } catch {
      continue;
    }

    if (seen.has(normalizedLoc) || entries.length >= MAX_SITEMAP_URLS) continue;
    seen.add(normalizedLoc);

    const existingLastMod = readTag(block, 'lastmod');
    const isStoryUrl = /^\/story\/[^/]+\/?$/i.test(new URL(normalizedLoc).pathname);
    const changefreq = readTag(block, 'changefreq') as SitemapUrlEntry['changefreq'] | undefined;
    const priority = readTag(block, 'priority');

    entries.push({
      loc: normalizedLoc,
      lastmod: isStoryUrl ? (existingLastMod ?? today) : (today ?? existingLastMod),
      ...(changefreq ? { changefreq } : {}),
      ...(priority ? { priority } : {}),
    });
  }

  return buildSitemapXml(entries);
}

export function parseAppRoute(pathname: string, search: string = ''): ParsedAppRoute {
  if (/^\/admin(\/|$)/i.test(pathname)) {
    return { isAdmin: true, isSitemap: false, storyId: null, category: null, page: 1 };
  }

  if (/^\/sitemap(\.html)?\/?$/i.test(pathname)) {
    return { isAdmin: false, isSitemap: true, storyId: null, category: null, page: 1 };
  }

  const storyMatch = pathname.match(/^\/story\/([^/]+)\/?$/i);
  if (storyMatch && storyMatch[1]) {
    try {
      const decoded = decodeURIComponent(storyMatch[1]).trim();
      if (decoded) {
        return { isAdmin: false, isSitemap: false, storyId: decoded, category: null, page: 1 };
      }
    } catch {
      // Fall through if malformed URI component
    }
  }

  const params = new URLSearchParams(search);
  const rawCategory = params.get('category')?.trim() || null;
  const rawPage = Number(params.get('page'));
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  return {
    isAdmin: false,
    isSitemap: false,
    storyId: null,
    category: rawCategory && rawCategory.toLowerCase() !== 'all' ? rawCategory : null,
    page,
  };
}

export function buildStoryPath(storyId: string): string {
  return `/story/${encodeURIComponent(storyId.trim())}`;
}

export function buildSitemapPath(): string {
  return '/sitemap';
}

export function buildCategoryPath(category: string, page: number = 1): string {
  const clean = category.trim();
  const safePage = Number.isFinite(page) && page >= 1 ? Math.floor(page) : 1;
  if (!clean || clean.toLowerCase() === 'all') {
    return safePage > 1 ? `/?page=${safePage}` : '/';
  }
  const base = `/?category=${encodeURIComponent(clean)}`;
  return safePage > 1 ? `${base}&page=${safePage}` : base;
}
