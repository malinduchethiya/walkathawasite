import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
    // Fallback to empty config
  }
  return {};
}

async function main() {
  const origin = normalizeOrigin(process.env.SITE_URL) ?? DEFAULT_PUBLIC_SITE_URL;
  const firebaseConfig = loadFirebaseConfig();
  const liveData = await fetchSitemapDataFromFirestore(firebaseConfig, 5000);

  const stories = liveData?.stories ?? [];
  const categories = liveData?.categories ?? [...DEFAULT_SITEMAP_CATEGORIES];
  const entries = buildSitemapEntries({ origin, stories, categories });
  const xml = buildSitemapXml(entries);

  const sitemapOutPath = path.join(rootDir, 'public', 'sitemap.xml');
  const robotsOutPath = path.join(rootDir, 'public', 'robots.txt');
  fs.writeFileSync(sitemapOutPath, xml, 'utf8');
  fs.writeFileSync(robotsOutPath, buildRobotsTxt(origin), 'utf8');

  console.log(
    `Updated public/sitemap.xml (${entries.length} total URLs: 1 homepage, ${stories.length} stories, ${categories.length} categories).`
  );
}

void main();
