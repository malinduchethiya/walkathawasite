import { PUBLIC_FIREBASE_CONFIG } from './src/firebase/publicConfig.ts';
import {
  fetchLiveActiveCategories,
  fetchLivePublishedStories,
  fetchLivePublishedStoryWithChapters,
  fetchLiveSiteSeoSettings,
} from './src/utils/firestoreDynamic.ts';
import {
  fetchSitemapDataFromFirestore,
  type FirestoreAppletConfig,
} from './src/utils/firestoreSitemap.ts';
import {
  DEFAULT_PUBLIC_SITE_URL,
  DEFAULT_SITEMAP_CATEGORIES,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  normalizeOrigin,
  parseAppRoute,
} from './src/utils/seoFiles.ts';
import { renderDynamicHtml } from './src/utils/ssrHtml.ts';

export interface CloudflareAssetsBinding {
  fetch(input: Request | string): Promise<Response>;
}

export interface CloudflareWorkerEnv {
  ASSETS?: CloudflareAssetsBinding;
  SITE_URL?: string;
  FIREBASE_PROJECT_ID?: string;
  FIREBASE_API_KEY?: string;
  FIREBASE_FIRESTORE_DATABASE_ID?: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

function isAssetFileRequest(reqPath: string): boolean {
  return /\.(?:js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|json|txt|xml)$/i.test(
    reqPath
  );
}

export function loadWorkerFirebaseConfig(env: CloudflareWorkerEnv): FirestoreAppletConfig {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  const apiKey = env.FIREBASE_API_KEY?.trim();
  if (projectId && apiKey) {
    return {
      projectId,
      apiKey,
      firestoreDatabaseId:
        env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() || PUBLIC_FIREBASE_CONFIG.firestoreDatabaseId,
    };
  }
  return PUBLIC_FIREBASE_CONFIG;
}

async function fetchTemplateHtml(
  assets: CloudflareAssetsBinding | undefined,
  origin: string
): Promise<string | null> {
  if (!assets) return null;
  const candidatePaths = ['/index.html', '/'];
  for (const candidate of candidatePaths) {
    const res = await assets.fetch(new Request(new URL(candidate, origin)));
    if (res.ok) {
      return res.text();
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (location) {
        const redirected = await assets.fetch(new Request(new URL(location, origin)));
        if (redirected.ok) {
          return redirected.text();
        }
      }
    }
  }
  return null;
}

export async function handleWorkerRequest(
  request: Request,
  env: CloudflareWorkerEnv
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Method Not Allowed', { status: 405 });
  }

  const url = new URL(request.url);
  const origin = normalizeOrigin(env.SITE_URL) ?? DEFAULT_PUBLIC_SITE_URL;
  const firebaseConfig = loadWorkerFirebaseConfig(env);

  if (url.pathname === '/api/health') {
    return jsonResponse({
      ok: true,
      dynamic: true,
      runtime: 'cloudflare-worker',
      timestamp: Date.now(),
    });
  }

  if (url.pathname === '/api/seo') {
    const seo = await fetchLiveSiteSeoSettings(firebaseConfig);
    return jsonResponse({ seo });
  }

  if (url.pathname === '/api/categories') {
    const categories = await fetchLiveActiveCategories(firebaseConfig);
    if (!categories) {
      return jsonResponse({ error: 'Unable to fetch categories from Firestore.' }, 503);
    }
    return jsonResponse({ categories });
  }

  if (url.pathname === '/api/stories') {
    const stories = await fetchLivePublishedStories(firebaseConfig);
    if (!stories) {
      return jsonResponse({ error: 'Unable to fetch stories from Firestore.' }, 503);
    }
    const categoryFilter = (url.searchParams.get('category') ?? '').trim();
    const filtered =
      categoryFilter && categoryFilter.toLowerCase() !== 'all'
        ? stories.filter((s) => s.category.toLowerCase() === categoryFilter.toLowerCase())
        : stories;
    return jsonResponse({ total: filtered.length, stories: filtered });
  }

  if (url.pathname.startsWith('/api/stories/')) {
    const storyId = decodeURIComponent(url.pathname.slice('/api/stories/'.length));
    const result = await fetchLivePublishedStoryWithChapters(firebaseConfig, storyId);
    if (!result) {
      return jsonResponse({ error: 'Story not found.' }, 404);
    }
    return jsonResponse(result);
  }

  if (url.pathname.startsWith('/api/')) {
    return jsonResponse({ error: 'API endpoint not found.' }, 404);
  }

  if (url.pathname === '/robots.txt') {
    return new Response(buildRobotsTxt(origin), {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (url.pathname === '/sitemap.xml') {
    const liveData = await fetchSitemapDataFromFirestore(firebaseConfig);
    if (liveData) {
      const entries = buildSitemapEntries({
        origin,
        stories: liveData.stories,
        categories: liveData.categories,
      });
      return new Response(buildSitemapXml(entries), {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'no-cache',
          ...SECURITY_HEADERS,
        },
      });
    }

    if (env.ASSETS) {
      const staticSitemap = await env.ASSETS.fetch(new Request(new URL('/sitemap.xml', url.origin)));
      if (staticSitemap.ok) {
        return new Response(await staticSitemap.text(), {
          status: 200,
          headers: {
            'Content-Type': 'application/xml; charset=utf-8',
            'Cache-Control': 'no-cache',
            ...SECURITY_HEADERS,
          },
        });
      }
    }

    const fallbackEntries = buildSitemapEntries({
      origin,
      stories: [],
      categories: [...DEFAULT_SITEMAP_CATEGORIES],
    });
    return new Response(buildSitemapXml(fallbackEntries), {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'no-cache',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (url.pathname.startsWith('/assets/') || isAssetFileRequest(url.pathname)) {
    return env.ASSETS
      ? env.ASSETS.fetch(request)
      : new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  }

  const rawTemplate = await fetchTemplateHtml(env.ASSETS, url.origin);
  if (!rawTemplate) {
    return new Response('Application template not found.', {
      status: 500,
      headers: SECURITY_HEADERS,
    });
  }

  const route = parseAppRoute(url.pathname, url.search);
  const [seoSettings, storyPayload, storiesPayload, categoriesPayload] = await Promise.all([
    fetchLiveSiteSeoSettings(firebaseConfig, 2000),
    route.storyId
      ? fetchLivePublishedStoryWithChapters(firebaseConfig, route.storyId, 2500)
      : Promise.resolve(null),
    !route.storyId && !route.isAdmin
      ? fetchLivePublishedStories(firebaseConfig, 2500)
      : Promise.resolve(null),
    route.isSitemap ? fetchLiveActiveCategories(firebaseConfig, 2000) : Promise.resolve(null),
  ]);

  const categoryNames = Array.from(
    new Set([
      ...(categoriesPayload ?? []).map((c) => c.name),
      ...(storiesPayload ?? []).map((s) => s.category),
    ])
  );

  const html = renderDynamicHtml({
    templateHtml: rawTemplate,
    origin,
    route,
    seoSettings,
    story: storyPayload?.story ?? null,
    chapters: storyPayload?.chapters ?? [],
    stories: storiesPayload ?? [],
    categories: categoryNames,
  });

  const statusCode = route.storyId && !storyPayload ? 404 : 200;
  return new Response(html, {
    status: statusCode,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
    },
  });
}

export default {
  fetch(request: Request, env: CloudflareWorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  },
};
