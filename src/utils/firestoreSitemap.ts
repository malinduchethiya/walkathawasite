import { DEFAULT_SITEMAP_CATEGORIES, type SitemapStoryInput } from './seoFiles.ts';

export interface FirestoreAppletConfig {
  projectId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

interface FirestoreRunQueryRow {
  document?: {
    name?: string;
    updateTime?: string;
    fields?: Record<
      string,
      {
        stringValue?: string;
        timestampValue?: string;
      }
    >;
  };
}

export function extractDocIdFromResourceName(name: string | undefined): string {
  if (!name) return '';
  const parts = name.split('/');
  return (parts[parts.length - 1] ?? '').trim();
}

export function parsePublishedStoriesFromRunQuery(rows: unknown): {
  stories: SitemapStoryInput[];
  categories: string[];
} {
  const stories: SitemapStoryInput[] = [];
  const categories: string[] = [];
  if (!Array.isArray(rows)) {
    return { stories, categories };
  }

  for (const row of rows as FirestoreRunQueryRow[]) {
    const doc = row?.document;
    if (!doc) continue;
    const id = extractDocIdFromResourceName(doc.name);
    if (!id) continue;
    const fields = doc.fields ?? {};
    const category = fields.category?.stringValue?.trim();
    if (category) {
      categories.push(category);
    }
    const updatedAt = fields.updatedAt?.timestampValue || doc.updateTime;
    stories.push({
      id,
      ...(category ? { category } : {}),
      updatedAt,
    });
  }

  return { stories, categories };
}

export function parseCategoriesFromRunQuery(rows: unknown): string[] {
  const categories: string[] = [];
  if (!Array.isArray(rows)) {
    return categories;
  }

  for (const row of rows as FirestoreRunQueryRow[]) {
    const name = row?.document?.fields?.name?.stringValue?.trim();
    if (name) {
      categories.push(name);
    }
  }

  return categories;
}

async function runFirestoreQuery(
  endpoint: string,
  structuredQuery: Record<string, unknown>,
  signal: AbortSignal
): Promise<unknown> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery }),
    signal,
  });
  if (!response.ok) {
    throw new Error(`Firestore runQuery failed with status ${response.status}`);
  }
  return response.json();
}

export async function fetchSitemapDataFromFirestore(
  config: FirestoreAppletConfig,
  timeoutMs: number = 2500
): Promise<{ stories: SitemapStoryInput[]; categories: string[] } | null> {
  const projectId = config.projectId?.trim();
  const apiKey = config.apiKey?.trim();
  const databaseId = config.firestoreDatabaseId?.trim() || '(default)';
  if (!projectId || !apiKey) {
    return null;
  }

  const endpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${encodeURIComponent(databaseId)}/documents:runQuery?key=${encodeURIComponent(
    apiKey
  )}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const [storyRows, categoryRows] = await Promise.all([
      runFirestoreQuery(
        endpoint,
        {
          from: [{ collectionId: 'stories' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'published' },
            },
          },
          select: {
            fields: [{ fieldPath: 'category' }, { fieldPath: 'updatedAt' }],
          },
        },
        controller.signal
      ),
      runFirestoreQuery(
        endpoint,
        {
          from: [{ collectionId: 'categories' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'status' },
              op: 'EQUAL',
              value: { stringValue: 'active' },
            },
          },
          select: {
            fields: [{ fieldPath: 'name' }],
          },
        },
        controller.signal
      ),
    ]);

    const parsedStories = parsePublishedStoriesFromRunQuery(storyRows);
    const parsedCategories = parseCategoriesFromRunQuery(categoryRows);

    const categoryMap = new Map<string, string>();
    for (const baseCat of DEFAULT_SITEMAP_CATEGORIES) {
      categoryMap.set(baseCat.toLowerCase(), baseCat);
    }
    for (const cat of [...parsedCategories, ...parsedStories.categories]) {
      if (!categoryMap.has(cat.toLowerCase())) {
        categoryMap.set(cat.toLowerCase(), cat);
      }
    }

    return {
      stories: parsedStories.stories,
      categories: Array.from(categoryMap.values()),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
