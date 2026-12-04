import { useMemo, useState, type MouseEvent } from 'react';
import { ArrowLeft, Search } from 'lucide-react';
import type { Story, StoryCategory } from '../types/story';
import { STORIES_PER_PAGE, formatRelativeTime } from '../utils/storyUtils';
import { buildCategoryPath, buildStoryPath } from '../utils/seoFiles';

interface SitemapViewProps {
  stories: Story[];
  categories: string[];
  loading: boolean;
  onBack: () => void;
  onOpenPage: (category: StoryCategory | 'All', page: number) => void;
  onOpenStory: (story: Story) => void;
}

export function SitemapView({
  stories,
  categories,
  loading,
  onBack,
  onOpenPage,
  onOpenStory,
}: SitemapViewProps) {
  const [storyFilter, setStoryFilter] = useState('');

  const totalGalleryPages = Math.max(1, Math.ceil(stories.length / STORIES_PER_PAGE));

  const sortedStories = useMemo(
    () => [...stories].sort((a, b) => b.createdAtMs - a.createdAtMs),
    [stories]
  );

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const story of stories) {
      const key = story.category.trim().toLowerCase();
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [stories]);

  const filteredStories = useMemo(() => {
    const q = storyFilter.trim().toLowerCase();
    if (!q) return sortedStories;
    return sortedStories.filter((story) =>
      `${story.title} ${story.category} ${story.authorName}`.toLowerCase().includes(q)
    );
  }, [sortedStories, storyFilter]);

  const handleLinkClick = (e: MouseEvent<HTMLAnchorElement>, action: () => void) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    action();
  };

  return (
    <section className="max-w-[1380px] mx-auto px-4 sm:px-6 pt-8 pb-16 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm font-medium text-[#b2b6c7] hover:text-white transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Back to Stories</span>
        </button>

        <div className="flex items-center gap-4 text-xs">
          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#60a5fa] hover:underline"
          >
            sitemap.xml
          </a>
          <a
            href="/robots.txt"
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#60a5fa] hover:underline"
          >
            robots.txt
          </a>
        </div>
      </div>

      <header className="bg-[#1d202e] rounded-xl p-6">
        <h1 className="text-xl sm:text-2xl font-bold text-white">Site Map</h1>
        <p className="mt-1.5 text-xs text-[#9ea4b8] tabular-nums">
          {loading
            ? 'Loading site directory...'
            : `${stories.length} stories · ${categories.length} categories · ${totalGalleryPages} gallery ${totalGalleryPages === 1 ? 'page' : 'pages'}`}
        </p>
      </header>

      {/* Main & Gallery Pages */}
      <div className="bg-[#1d202e] rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">Main &amp; Gallery Pages</h2>
        <div className="flex flex-wrap gap-2">
          <a
            href="/"
            onClick={(e) => handleLinkClick(e, () => onOpenPage('All', 1))}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#141621] border border-[#2a2e42] text-[#e6e9f2] hover:border-[#8d64cc] hover:text-white transition-colors"
          >
            Main Page (Page 1)
          </a>
          {Array.from({ length: Math.max(0, totalGalleryPages - 1) }, (_, idx) => {
            const pageNum = idx + 2;
            const href = buildCategoryPath('All', pageNum);
            return (
              <a
                key={pageNum}
                href={href}
                onClick={(e) => handleLinkClick(e, () => onOpenPage('All', pageNum))}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#141621] border border-[#2a2e42] text-[#c2c6d4] hover:border-[#8d64cc] hover:text-white transition-colors tabular-nums"
              >
                Page {pageNum}
              </a>
            );
          })}
        </div>
      </div>

      {/* Categories */}
      <div className="bg-[#1d202e] rounded-xl p-6 space-y-4">
        <h2 className="text-sm font-semibold text-white">
          Categories ({categories.length})
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {categories.map((category) => {
            const count = categoryCounts.get(category.trim().toLowerCase()) ?? 0;
            const href = buildCategoryPath(category, 1);
            return (
              <a
                key={category}
                href={href}
                onClick={(e) => handleLinkClick(e, () => onOpenPage(category, 1))}
                className="flex items-center justify-between gap-2 bg-[#141621] border border-[#2a2e42] hover:border-[#8d64cc] rounded-lg px-3.5 py-2.5 text-xs transition-colors"
              >
                <span className="font-medium text-white truncate">{category}</span>
                <span className="text-[#9ea4b8] tabular-nums shrink-0">{count}</span>
              </a>
            );
          })}
        </div>
      </div>

      {/* All Story Pages */}
      <div className="bg-[#1d202e] rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-white tabular-nums">
            Story Pages ({filteredStories.length})
          </h2>

          <div className="relative w-full sm:w-72">
            <Search
              className="w-4 h-4 text-[#8c92a6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={storyFilter}
              onChange={(e) => setStoryFilter(e.target.value)}
              placeholder="Filter stories by title or category..."
              aria-label="Filter stories in site map"
              className="w-full bg-[#141621] text-xs text-white placeholder-[#7f859b] pl-9 pr-3 py-2 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#9ea4b8]">Loading stories...</p>
        ) : filteredStories.length === 0 ? (
          <p className="text-xs text-[#9ea4b8]">No matching stories found.</p>
        ) : (
          <ul className="divide-y divide-[#282c3f]">
            {filteredStories.map((story) => (
              <li key={story.id} className="py-2.5 flex items-center justify-between gap-4">
                <a
                  href={buildStoryPath(story.id)}
                  onClick={(e) => handleLinkClick(e, () => onOpenStory(story))}
                  className="text-sm text-[#e6e9f2] hover:text-[#c7b3ec] transition-colors truncate"
                >
                  {story.title}
                </a>
                <span className="text-xs text-[#8c92a6] whitespace-nowrap shrink-0">
                  {story.category} · {formatRelativeTime(story.createdAtMs)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
