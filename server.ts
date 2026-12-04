import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
} from './src/utils/seoFiles.ts';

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
    // Fallback to empty config if unreadable
  }
  return {};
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
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).send(buildSitemapXml(entries));
      return;
    }

    const staticSitemapPath = path.resolve(__dirname, 'public', 'sitemap.xml');
    if (fs.existsSync(staticSitemapPath)) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.status(200).send(fs.readFileSync(staticSitemapPath, 'utf8'));
      return;
    }

    const fallbackEntries = buildSitemapEntries({
      origin,
      stories: [],
      categories: [...DEFAULT_SITEMAP_CATEGORIES],
    });
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.status(200).send(buildSitemapXml(fallbackEntries));
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

void startServer();
