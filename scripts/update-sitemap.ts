import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PUBLIC_FIREBASE_CONFIG } from '../src/firebase/publicConfig.ts';
import {
  fetchSitemapDataFromFirestore,
  type FirestoreAppletConfig,
} from '../src/utils/firestoreSitemap.ts';
import {
  DEFAULT_PUBLIC_SITE_URL,
  DEFAULT_SITEMAP_CATEGORIES,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  normalizeOrigin,
  refreshExistingSitemapXml,
} from '../src/utils/seoFiles.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function loadFirebaseConfig(): FirestoreAppletConfig {
  try {
    const configPath = path.join(rootDir, 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirestoreAppletConfig;
    }
  } catch {
    // Fallback to environment variables or public config
  }
  const envProjectId =
    process.env.VITE_FIREBASE_PROJECT_ID?.trim() || process.env.FIREBASE_PROJECT_ID?.trim();
  const envApiKey =
    process.env.VITE_FIREBASE_API_KEY?.trim() || process.env.FIREBASE_API_KEY?.trim();
  if (envProjectId && envApiKey) {
    return {
      projectId: envProjectId,
      apiKey: envApiKey,
      firestoreDatabaseId:
        process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        process.env.FIREBASE_FIRESTORE_DATABASE_ID?.trim() ||
        PUBLIC_FIREBASE_CONFIG.firestoreDatabaseId,
    };
  }
  return PUBLIC_FIREBASE_CONFIG;
}

async function main() {
  const origin = normalizeOrigin(process.env.SITE_URL) ?? DEFAULT_PUBLIC_SITE_URL;
  const firebaseConfig = loadFirebaseConfig();
  const liveData = await fetchSitemapDataFromFirestore(firebaseConfig, 5000);

  const sitemapOutPath = path.join(rootDir, 'public', 'sitemap.xml');
  const robotsOutPath = path.join(rootDir, 'public', 'robots.txt');

  if (!liveData && fs.existsSync(sitemapOutPath)) {
    const existingXml = fs.readFileSync(sitemapOutPath, 'utf8');
    const refreshedXml = refreshExistingSitemapXml(existingXml, origin);
    const refreshedCount = (refreshedXml.match(/<url>/g) ?? []).length;
    fs.writeFileSync(sitemapOutPath, refreshedXml, 'utf8');
    fs.writeFileSync(robotsOutPath, buildRobotsTxt(origin), 'utf8');
    console.log(
      `Updated public/sitemap.xml from existing entries (${refreshedCount} URLs; live Firestore refresh unavailable).`
    );
    return;
  }

  const stories = liveData?.stories ?? [];
  const categories = liveData?.categories ?? [...DEFAULT_SITEMAP_CATEGORIES];
  const entries = buildSitemapEntries({ origin, stories, categories });
  const xml = buildSitemapXml(entries);

  fs.writeFileSync(sitemapOutPath, xml, 'utf8');
  fs.writeFileSync(robotsOutPath, buildRobotsTxt(origin), 'utf8');

  console.log(
    `Updated public/sitemap.xml (${entries.length} total URLs: 1 homepage, ${stories.length} stories, ${categories.length} categories).`
  );
}

void main();
