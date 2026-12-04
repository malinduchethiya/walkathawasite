import type {
  CategoryRecord,
  SiteSeoSettings,
  Story,
  StoryChapter,
} from '../types/story.ts';
import {
  extractDocIdFromResourceName,
  type FirestoreAppletConfig,
} from './firestoreSitemap.ts';

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
}

interface FirestoreDocument {
  name?: string;
  createTime?: string;
  updateTime?: string;
  fields?: Record<string, FirestoreValue>;
}

interface FirestoreRunQueryItem {
  document?: FirestoreDocument;
}

const DEFAULT_SEO: SiteSeoSettings = {
  siteTitle: 'walkathawa — Sinhala & English Stories',
  metaDescription:
    'walkathawa — Read and publish original Sinhala and English serial stories, drama, mystery, and folklore from Sri Lanka.',
  keywords:
    'walkathawa, sinhala katha, සිංහල කතා, sri lanka stories, sinhala short stories, serial fiction, drama, mystery, folklore',
};

function readString(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = ''): string {
  const val = fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : fallback;
}

function readNumber(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = 0): number {
  const field = fields?.[key];
  if (!field) return fallback;
  if (typeof field.integerValue === 'string') {
    const parsed = Number(field.integerValue);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  if (typeof field.doubleValue === 'number' && Number.isFinite(field.doubleValue)) {
    return field.doubleValue;
  }
  return fallback;
}

function readBoolean(fields: Record<string, FirestoreValue> | undefined, key: string, fallback = false): boolean {
  const val = fields?.[key]?.booleanValue;
  return typeof val === 'boolean' ? val : fallback;
}

function readMillis(
  fields: Record<string, FirestoreValue> | undefined,
  key: string,
  fallbackIso?: string
): number {
  const iso = fields?.[key]?.timestampValue || fallbackIso;
  if (!iso) return Date.now();
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : Date.now();
}

function sanitizeImageUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
}

export function mapRestDocumentToStory(doc: FirestoreDocument): Story | null {
  const id = extractDocIdFromResourceName(doc.name);
  if (!id) return null;
  const fields = doc.fields;
  const status = readString(fields, 'status', 'published') === 'draft' ? 'draft' : 'published';
  return {
    id,
    title: readString(fields, 'title'),
    excerpt: readString(fields, 'excerpt'),
    category: readString(fields, 'category', 'Drama'),
    coverImageURL: sanitizeImageUrl(readString(fields, 'coverImageURL')),
    authorId: readString(fields, 'authorId'),
    authorName: readString(fields, 'authorName', 'walkathawa'),
    authorPhotoURL: readString(fields, 'authorPhotoURL'),
    authorVerified: readBoolean(fields, 'authorVerified', false),
    views: Math.max(0, Math.floor(readNumber(fields, 'views', 0))),
    chapterCount: Math.max(1, Math.floor(readNumber(fields, 'chapterCount', 1))),
    status,
    createdAtMs: readMillis(fields, 'createdAt', doc.createTime),
    updatedAtMs: readMillis(fields, 'updatedAt', doc.updateTime),
    source: 'firebase',
  };
}

export function mapRestDocumentToChapter(
  doc: FirestoreDocument,
  storyId: string
): StoryChapter | null {
  const id = extractDocIdFromResourceName(doc.name);
  if (!id) return null;
  const fields = doc.fields;
  const status = readString(fields, 'status', 'published') === 'draft' ? 'draft' : 'published';
  return {
    id,
    storyId: readString(fields, 'storyId', storyId),
    authorId: readString(fields, 'authorId'),
    status,
    chapterNumber: Math.max(1, Math.floor(readNumber(fields, 'chapterNumber', 1))),
    title: readString(fields, 'title'),
    content: readString(fields, 'content'),
    imageURL: sanitizeImageUrl(readString(fields, 'imageURL')),
    createdAtMs: readMillis(fields, 'createdAt', doc.createTime),
    updatedAtMs: readMillis(fields, 'updatedAt', doc.updateTime),
  };
}

export function mapRestDocumentToCategory(doc: FirestoreDocument): CategoryRecord | null {
  const id = extractDocIdFromResourceName(doc.name);
  if (!id) return null;
  const fields = doc.fields;
  const name = readString(fields, 'name').trim();
  if (!name) return null;
  return {
    id,
    name,
    slug: readString(fields, 'slug', id),
    createdBy: readString(fields, 'createdBy'),
    createdAtMs: readMillis(fields, 'createdAt', doc.createTime),
    updatedAtMs: readMillis(fields, 'updatedAt', doc.updateTime),
  };
}

export function mapRestDocumentToSeo(doc: FirestoreDocument): SiteSeoSettings {
  const fields = doc.fields;
  const siteTitle = readString(fields, 'siteTitle', DEFAULT_SEO.siteTitle).trim();
  const metaDescription = readString(fields, 'metaDescription', DEFAULT_SEO.metaDescription).trim();
  const keywords = readString(fields, 'keywords', DEFAULT_SEO.keywords).trim();
  return {
    siteTitle: siteTitle || DEFAULT_SEO.siteTitle,
    metaDescription: metaDescription || DEFAULT_SEO.metaDescription,
    keywords: keywords || DEFAULT_SEO.keywords,
    updatedBy: readString(fields, 'updatedBy') || undefined,
    updatedAtMs: readMillis(fields, 'updatedAt', doc.updateTime),
  };
}

function getFirestoreBaseUrl(config: FirestoreAppletConfig): { baseUrl: string; apiKey: string } | null {
  const projectId = config.projectId?.trim();
  const apiKey = config.apiKey?.trim();
  const databaseId = config.firestoreDatabaseId?.trim() || '(default)';
  if (!projectId || !apiKey) return null;
  return {
    baseUrl: `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents`,
    apiKey,
  };
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Firestore REST request failed (${response.status})`);
    }
    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveSiteSeoSettings(
  config: FirestoreAppletConfig,
  timeoutMs: number = 2500
): Promise<SiteSeoSettings> {
  const conn = getFirestoreBaseUrl(config);
  if (!conn) return DEFAULT_SEO;

  try {
    const url = `${conn.baseUrl}/siteSettings/seo?key=${encodeURIComponent(conn.apiKey)}`;
    const doc = (await fetchJsonWithTimeout(url, { method: 'GET' }, timeoutMs)) as FirestoreDocument;
    return mapRestDocumentToSeo(doc);
  } catch {
    return DEFAULT_SEO;
  }
}

export async function fetchLiveActiveCategories(
  config: FirestoreAppletConfig,
  timeoutMs: number = 3000
): Promise<CategoryRecord[] | null> {
  const conn = getFirestoreBaseUrl(config);
  if (!conn) return null;

  try {
    const url = `${conn.baseUrl}:runQuery?key=${encodeURIComponent(conn.apiKey)}`;
    const rows = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'categories' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'active' },
              },
            },
          },
        }),
      },
      timeoutMs
    );
    if (!Array.isArray(rows)) return [];
    return (rows as FirestoreRunQueryItem[])
      .map((row) => (row.document ? mapRestDocumentToCategory(row.document) : null))
      .filter((item): item is CategoryRecord => item !== null)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return null;
  }
}

export async function fetchLivePublishedStories(
  config: FirestoreAppletConfig,
  timeoutMs: number = 5000
): Promise<Story[] | null> {
  const conn = getFirestoreBaseUrl(config);
  if (!conn) return null;

  try {
    const url = `${conn.baseUrl}:runQuery?key=${encodeURIComponent(conn.apiKey)}`;
    const rows = await fetchJsonWithTimeout(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'stories' }],
            where: {
              fieldFilter: {
                field: { fieldPath: 'status' },
                op: 'EQUAL',
                value: { stringValue: 'published' },
              },
            },
          },
        }),
      },
      timeoutMs
    );
    if (!Array.isArray(rows)) return [];
    return (rows as FirestoreRunQueryItem[])
      .map((row) => (row.document ? mapRestDocumentToStory(row.document) : null))
      .filter((item): item is Story => item !== null && item.status === 'published')
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch {
    return null;
  }
}

export async function fetchLivePublishedStoryWithChapters(
  config: FirestoreAppletConfig,
  storyId: string,
  timeoutMs: number = 3000
): Promise<{ story: Story; chapters: StoryChapter[] } | null> {
  const conn = getFirestoreBaseUrl(config);
  const cleanId = storyId.trim();
  if (!conn || !cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return null;

  try {
    const storyUrl = `${conn.baseUrl}/stories/${encodeURIComponent(cleanId)}?key=${encodeURIComponent(
      conn.apiKey
    )}`;
    const chaptersUrl = `${conn.baseUrl}/stories/${encodeURIComponent(
      cleanId
    )}:runQuery?key=${encodeURIComponent(conn.apiKey)}`;

    const [storyDoc, chapterRows] = await Promise.all([
      fetchJsonWithTimeout(storyUrl, { method: 'GET' }, timeoutMs) as Promise<FirestoreDocument>,
      fetchJsonWithTimeout(
        chaptersUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'chapters' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: 'published' },
                },
              },
            },
          }),
        },
        timeoutMs
      ),
    ]);

    const story = mapRestDocumentToStory(storyDoc);
    if (!story || story.status !== 'published') return null;

    const chapters = Array.isArray(chapterRows)
      ? (chapterRows as FirestoreRunQueryItem[])
          .map((row) => (row.document ? mapRestDocumentToChapter(row.document, story.id) : null))
          .filter((ch): ch is StoryChapter => ch !== null && ch.status === 'published')
          .sort((a, b) => a.chapterNumber - b.chapterNumber)
      : [];

    return { story, chapters };
  } catch {
    return null;
  }
}
