import type { CategoryRecord, SiteSeoSettings, Story, StoryChapter } from '../types/story';
import type { SsrBootstrapData } from './ssrHtml';

export function readSsrBootstrapData(): SsrBootstrapData | null {
  if (typeof document === 'undefined') return null;
  try {
    const el = document.getElementById('walkathawa-ssr-data');
    if (!el || !el.textContent) return null;
    return JSON.parse(el.textContent) as SsrBootstrapData;
  } catch {
    return null;
  }
}

async function parseJsonResponse<T>(res: Response): Promise<T | null> {
  const contentType = res.headers.get('content-type') ?? '';
  if (!res.ok || !contentType.toLowerCase().includes('application/json')) {
    return null;
  }
  return (await res.json()) as T;
}

export async function fetchApiPublishedStories(signal?: AbortSignal): Promise<Story[] | null> {
  try {
    const res = await fetch('/api/stories', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    const data = await parseJsonResponse<{ stories?: Story[] }>(res);
    return Array.isArray(data?.stories) ? data.stories : null;
  } catch {
    return null;
  }
}

export async function fetchApiCategories(signal?: AbortSignal): Promise<CategoryRecord[] | null> {
  try {
    const res = await fetch('/api/categories', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    const data = await parseJsonResponse<{ categories?: CategoryRecord[] }>(res);
    return Array.isArray(data?.categories) ? data.categories : null;
  } catch {
    return null;
  }
}

export async function fetchApiSiteSeoSettings(
  signal?: AbortSignal
): Promise<SiteSeoSettings | null> {
  try {
    const res = await fetch('/api/seo', {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    const data = await parseJsonResponse<{ seo?: SiteSeoSettings }>(res);
    return data?.seo ?? null;
  } catch {
    return null;
  }
}

export async function fetchApiStoryWithChapters(
  storyId: string,
  signal?: AbortSignal
): Promise<{ story: Story; chapters: StoryChapter[] } | null> {
  try {
    const res = await fetch(`/api/stories/${encodeURIComponent(storyId)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    });
    const data = await parseJsonResponse<{ story?: Story; chapters?: StoryChapter[] }>(res);
    if (!data?.story) return null;
    return {
      story: data.story,
      chapters: Array.isArray(data.chapters) ? data.chapters : [],
    };
  } catch {
    return null;
  }
}
