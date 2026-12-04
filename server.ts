import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
import { PUBLIC_FIREBASE_CONFIG } from './src/firebase/publicConfig.ts';
import { renderDynamicHtml } from './src/utils/ssrHtml.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getCanonicalOrigin(): string {
  return normalizeOrigin(process.env.SITE_URL) ?? DEFAULT_PUBLIC_SITE_URL;
}

function loadFirebaseConfig(): FirestoreAppletConfig {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirestoreAppletConfig;
    }
  } catch {
    // Fallback to environment variables or public config if file is unreadable
  }
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const envApiKey =
    process.env.FIREBASE_API_KEY?.trim() || process.env.VITE_FIREBASE_API_KEY?.trim();
  if (envProjectId && envApiKey) {
    return {
      projectId: envProjectId,
      apiKey: envApiKey,
      firestoreDatabaseId:
        process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        PUBLIC_FIREBASE_CONFIG.firestoreDatabaseId,
    };
  }
  return PUBLIC_FIREBASE_CONFIG;
}

function isAssetFileRequest(reqPath: string): boolean {
  return /\.(?:js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|json)$/i.test(reqPath);
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const firebaseConfig = loadFirebaseConfig();

  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: true, dynamic: true, timestamp: Date.now() });
  });

  app.get('/api/seo', async (_req, res) => {
    const seo = await fetchLiveSiteSeoSettings(firebaseConfig);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ seo });
  });

  app.get('/api/categories', async (_req, res) => {
    const categories = await fetchLiveActiveCategories(firebaseConfig);
    res.setHeader('Cache-Control', 'no-store');
    if (!categories) {
      res.status(503).json({ error: 'Unable to fetch categories from Firestore.' });
      return;
    }
    res.status(200).json({ categories });
  });

  app.get('/api/stories', async (req, res) => {
    const stories = await fetchLivePublishedStories(firebaseConfig);
    res.setHeader('Cache-Control', 'no-store');
    if (!stories) {
      res.status(503).json({ error: 'Unable to fetch stories from Firestore.' });
      return;
    }
    const categoryFilter = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const filtered =
      categoryFilter && categoryFilter.toLowerCase() !== 'all'
        ? stories.filter((s) => s.category.toLowerCase() === categoryFilter.toLowerCase())
        : stories;
    res.status(200).json({ total: filtered.length, stories: filtered });
  });

  app.get('/api/stories/:id', async (req, res) => {
    const result = await fetchLivePublishedStoryWithChapters(firebaseConfig, req.params.id);
    res.setHeader('Cache-Control', 'no-store');
    if (!result) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    res.status(200).json(result);
  });

  app.get('/robots.txt', (_req, res) => {
    const origin = getCanonicalOrigin();
    const body = buildRobotsTxt(origin);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(body);
  });

  app.get('/sitemap.xml', async (_req, res) => {
    const origin = getCanonicalOrigin();
    const liveData = await fetchSitemapDataFromFirestore(firebaseConfig);
    if (liveData) {
      const entries = buildSitemapEntries({
        origin,
        stories: liveData.stories,
        categories: liveData.categories,
      });
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.status(200).send(buildSitemapXml(entries));
      return;
    }

    const staticSitemapPath = path.resolve(__dirname, 'public', 'sitemap.xml');
    if (fs.existsSync(staticSitemapPath)) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.status(200).send(fs.readFileSync(staticSitemapPath, 'utf8'));
      return;
    }

    const fallbackEntries = buildSitemapEntries({
      origin,
      stories: [],
      categories: [...DEFAULT_SITEMAP_CATEGORIES],
    });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.status(200).send(buildSitemapXml(fallbackEntries));
  });

  let viteServer: import('vite').ViteDevServer | null = null;
  const distDir = path.resolve(__dirname, 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'custom',
    });
    app.use(viteServer.middlewares);
  } else {
    app.use(express.static(distDir, { index: false }));
  }

  app.get('*', async (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      res.status(404).json({ error: 'API endpoint not found.' });
      return;
    }
    if (isAssetFileRequest(req.path)) {
      res.status(404).end();
      return;
    }

    try {
      const origin = getCanonicalOrigin();
      const searchStart = req.originalUrl.indexOf('?');
      const search = searchStart >= 0 ? req.originalUrl.slice(searchStart) : '';
      const route = parseAppRoute(req.path, search);

      const templatePath = isProd
        ? path.join(distDir, 'index.html')
        : path.resolve(__dirname, 'index.html');
      const rawTemplate = fs.readFileSync(templatePath, 'utf8');

      const [seoSettings, storyPayload, storiesPayload, categoriesPayload] = await Promise.all([
        fetchLiveSiteSeoSettings(firebaseConfig, 2000),
        route.storyId
          ? fetchLivePublishedStoryWithChapters(firebaseConfig, route.storyId, 2500)
          : Promise.resolve(null),
        !route.storyId && !route.isAdmin
          ? fetchLivePublishedStories(firebaseConfig, 2500)
          : Promise.resolve(null),
        route.isSitemap
          ? fetchLiveActiveCategories(firebaseConfig, 2000)
          : Promise.resolve(null),
      ]);

      const categoryNames = Array.from(
        new Set([
          ...(categoriesPayload ?? []).map((c) => c.name),
          ...(storiesPayload ?? []).map((s) => s.category),
        ])
      );

      let html = renderDynamicHtml({
        templateHtml: rawTemplate,
        origin,
        route,
        seoSettings,
        story: storyPayload?.story ?? null,
        chapters: storyPayload?.chapters ?? [],
        stories: storiesPayload ?? [],
        categories: categoryNames,
      });

      if (viteServer) {
        html = await viteServer.transformIndexHtml(req.originalUrl, html);
      }

      const statusCode = route.storyId && !storyPayload ? 404 : 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(statusCode).send(html);
    } catch (err) {
      if (viteServer && err instanceof Error) {
        viteServer.ssrFixStacktrace(err);
      }
      next(err);
    }
  });

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
