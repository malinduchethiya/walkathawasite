import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AuthProvider } from './context/AuthContext';
import { AdminPanel } from './components/AdminPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Header, type AppView } from './components/Header';
import { SidebarDrawer } from './components/SidebarDrawer';
import { SitemapView } from './components/SitemapView';
import { StoryGrid } from './components/StoryGrid';
import { StoryReader } from './components/StoryReader';
import {
  subscribeCategories,
  subscribePublishedStories,
  subscribeSiteSeoSettings,
} from './firebase/repository';
import type {
  CategoryRecord,
  SiteSeoSettings,
  SortOption,
  Story,
  StoryCategory,
} from './types/story';
import {
  DEFAULT_SEO_SETTINGS,
  applySeoSettingsToDocument,
  filterAndSortStories,
  mergeCategories,
} from './utils/storyUtils';
import {
  DEFAULT_PUBLIC_SITE_URL,
  buildCategoryPath,
  buildSitemapPath,
  buildStoryPath,
  parseAppRoute,
} from './utils/seoFiles';
import {
  fetchApiCategories,
  fetchApiPublishedStories,
  fetchApiSiteSeoSettings,
  readSsrBootstrapData,
} from './utils/ssrData';

function WalkathawaApp() {
  const initialRoute = useMemo(
    () => parseAppRoute(window.location.pathname, window.location.search),
    []
  );
  const ssrBootstrap = useMemo(() => readSsrBootstrapData(), []);

  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(initialRoute.isAdmin);
  const [activeView, setActiveView] = useState<AppView>(
    initialRoute.isSitemap ? 'sitemap' : initialRoute.storyId ? 'read' : 'stories'
  );
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [stories, setStories] = useState<Story[]>(() =>
    ssrBootstrap?.story && ssrBootstrap.story.id === initialRoute.storyId
      ? [ssrBootstrap.story]
      : []
  );
  const [customCategories, setCustomCategories] = useState<CategoryRecord[]>([]);
  const [seoSettings, setSeoSettings] = useState<SiteSeoSettings>(
    () => ssrBootstrap?.seoSettings ?? DEFAULT_SEO_SETTINGS
  );
  const [storiesLoading, setStoriesLoading] = useState<boolean>(
    !(ssrBootstrap?.story && ssrBootstrap.story.id === initialRoute.storyId)
  );
  const [syncError, setSyncError] = useState<string | null>(null);

  const firestoreStoriesDeliveredRef = useRef(false);
  const apiStoriesDeliveredRef = useRef(false);
  const apiStoriesSettledRef = useRef(false);
  const pendingFirestoreErrorRef = useRef<string | null>(null);
  const firestoreCategoriesDeliveredRef = useRef(false);
  const firestoreSeoDeliveredRef = useRef(false);

  const [selectedCategory, setSelectedCategory] = useState<StoryCategory | 'All'>(
    initialRoute.category ?? 'All'
  );
  const [currentPage, setCurrentPage] = useState<number>(initialRoute.page);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(initialRoute.storyId);

  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseAppRoute(window.location.pathname, window.location.search);
      setIsAdminRoute(parsed.isAdmin);
      if (parsed.isAdmin) return;
      if (parsed.isSitemap) {
        setSelectedStoryId(null);
        setActiveView('sitemap');
        return;
      }
      if (parsed.storyId) {
        setSelectedStoryId(parsed.storyId);
        setActiveView('read');
      } else {
        setSelectedStoryId(null);
        setSelectedCategory(parsed.category ?? 'All');
        setCurrentPage(parsed.page);
        setActiveView('stories');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const exitAdminRoute = useCallback(() => {
    window.history.pushState({}, '', '/');
    setIsAdminRoute(false);
    setSelectedStoryId(null);
    setSelectedCategory('All');
    setCurrentPage(1);
    setActiveView('stories');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  // Fast dynamic server API hydration + live Firestore subscription for published stories
  useEffect(() => {
    const controller = new AbortController();

    void fetchApiPublishedStories(controller.signal).then((apiStories) => {
      apiStoriesSettledRef.current = true;
      if (controller.signal.aborted) return;
      if (apiStories) {
        apiStoriesDeliveredRef.current = true;
        if (!firestoreStoriesDeliveredRef.current) {
          setStories(apiStories);
        }
        setStoriesLoading(false);
        setSyncError(null);
      } else if (
        pendingFirestoreErrorRef.current &&
        !firestoreStoriesDeliveredRef.current &&
        !(ssrBootstrap?.story && initialRoute.storyId)
      ) {
        setStoriesLoading(false);
        setSyncError(pendingFirestoreErrorRef.current);
      }
    });

    const unsubscribe = subscribePublishedStories(
      (items) => {
        firestoreStoriesDeliveredRef.current = true;
        setStories(items);
        setStoriesLoading(false);
        setSyncError(null);
      },
      (err) => {
        if (apiStoriesDeliveredRef.current || (ssrBootstrap?.story && initialRoute.storyId)) {
          setStoriesLoading(false);
          return;
        }
        pendingFirestoreErrorRef.current = err.message;
        if (apiStoriesSettledRef.current) {
          setStoriesLoading(false);
          setSyncError(err.message);
        }
      }
    );

    return () => {
      controller.abort();
      unsubscribe();
    };
  }, [ssrBootstrap, initialRoute.storyId]);

  // Dynamic server API hydration + live subscription to categories
  useEffect(() => {
    const controller = new AbortController();

    void fetchApiCategories(controller.signal).then((apiCategories) => {
      if (!controller.signal.aborted && apiCategories && !firestoreCategoriesDeliveredRef.current) {
        setCustomCategories(apiCategories);
      }
    });

    const unsubscribe = subscribeCategories(
      (items) => {
        firestoreCategoriesDeliveredRef.current = true;
        setCustomCategories(items);
      },
      () => {
        // Non-blocking fallback to API/default categories
      }
    );

    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);

  // Dynamic server API hydration + live subscription to site SEO settings
  useEffect(() => {
    const controller = new AbortController();

    void fetchApiSiteSeoSettings(controller.signal).then((apiSeo) => {
      if (!controller.signal.aborted && apiSeo && !firestoreSeoDeliveredRef.current) {
        setSeoSettings(apiSeo);
      }
    });

    const unsubscribe = subscribeSiteSeoSettings((settings) => {
      firestoreSeoDeliveredRef.current = true;
      setSeoSettings(settings);
    });

    return () => {
      controller.abort();
      unsubscribe();
    };
  }, []);

  const allCategories = useMemo(
    () => mergeCategories(customCategories, stories),
    [customCategories, stories]
  );

  const visibleStories = useMemo(
    () =>
      filterAndSortStories(stories, {
        category: selectedCategory,
        query: searchQuery,
        sortBy,
      }),
    [stories, selectedCategory, searchQuery, sortBy]
  );

  const selectedStory = useMemo(() => {
    if (!selectedStoryId) return null;
    return stories.find((s) => s.id === selectedStoryId) ?? null;
  }, [selectedStoryId, stories]);

  useEffect(() => {
    const origin = DEFAULT_PUBLIC_SITE_URL;
    if (isAdminRoute) {
      applySeoSettingsToDocument(seoSettings, {
        title: 'Admin — walkathawa',
        canonicalUrl: `${origin}/admin`,
        robots: 'noindex, nofollow',
      });
      return;
    }

    if (activeView === 'sitemap') {
      applySeoSettingsToDocument(seoSettings, {
        title: 'Site Map — walkathawa',
        canonicalUrl: `${origin}${buildSitemapPath()}`,
        robots: 'index, follow',
      });
      return;
    }

    if (activeView === 'read' && selectedStory) {
      applySeoSettingsToDocument(seoSettings, {
        title: `${selectedStory.title} — walkathawa`,
        description: selectedStory.excerpt,
        canonicalUrl: `${origin}${buildStoryPath(selectedStory.id)}`,
        robots: 'index, follow',
      });
      return;
    }

    if (activeView === 'read' && selectedStoryId) {
      applySeoSettingsToDocument(seoSettings, {
        canonicalUrl: `${origin}${buildStoryPath(selectedStoryId)}`,
        robots: 'index, follow',
      });
      return;
    }

    if (activeView === 'stories' && selectedCategory !== 'All') {
      const pageLabel = currentPage > 1 ? ` (Page ${currentPage})` : '';
      applySeoSettingsToDocument(seoSettings, {
        title: `${selectedCategory} Stories${pageLabel} — walkathawa`,
        canonicalUrl: `${origin}${buildCategoryPath(selectedCategory, currentPage)}`,
        robots: 'index, follow',
      });
      return;
    }

    if (activeView === 'stories' && currentPage > 1) {
      applySeoSettingsToDocument(seoSettings, {
        title: `Stories (Page ${currentPage}) — walkathawa`,
        canonicalUrl: `${origin}${buildCategoryPath('All', currentPage)}`,
        robots: 'index, follow',
      });
      return;
    }

    applySeoSettingsToDocument(seoSettings, {
      canonicalUrl: `${origin}/`,
      robots: 'index, follow',
    });
  }, [
    seoSettings,
    isAdminRoute,
    activeView,
    selectedStory,
    selectedStoryId,
    selectedCategory,
    currentPage,
  ]);

  const handleCategoryChange = useCallback((cat: StoryCategory | 'All') => {
    setSelectedCategory(cat);
    setCurrentPage(1);
    const nextPath = buildCategoryPath(cat, 1);
    if (`${window.location.pathname}${window.location.search}` !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const safePage = Math.max(1, Math.floor(nextPage));
      setCurrentPage(safePage);
      const nextPath = buildCategoryPath(selectedCategory, safePage);
      if (`${window.location.pathname}${window.location.search}` !== nextPath) {
        window.history.pushState({}, '', nextPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [selectedCategory]
  );

  const handleSearchChange = useCallback((q: string) => {
    setSearchQuery(q);
    setCurrentPage(1);
  }, []);

  const handleOpenGalleryPage = useCallback((cat: StoryCategory | 'All', page: number) => {
    const safePage = Math.max(1, Math.floor(page));
    setSelectedStoryId(null);
    setSelectedCategory(cat);
    setSearchQuery('');
    setCurrentPage(safePage);
    setActiveView('stories');
    const nextPath = buildCategoryPath(cat, safePage);
    if (`${window.location.pathname}${window.location.search}` !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  const handleNavigate = useCallback(
    (view: AppView) => {
      if (view === 'stories') {
        setSelectedStoryId(null);
        const nextPath = buildCategoryPath(selectedCategory, currentPage);
        if (`${window.location.pathname}${window.location.search}` !== nextPath) {
          window.history.pushState({}, '', nextPath);
        }
      } else if (view === 'sitemap') {
        setSelectedStoryId(null);
        const nextPath = buildSitemapPath();
        if (window.location.pathname !== nextPath) {
          window.history.pushState({}, '', nextPath);
        }
      }
      setActiveView(view);
      window.scrollTo({ top: 0, behavior: 'instant' });
    },
    [selectedCategory, currentPage]
  );

  const handleOpenStory = useCallback((story: Story) => {
    setSelectedStoryId(story.id);
    setActiveView('read');
    const nextPath = buildStoryPath(story.id);
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, []);

  if (isAdminRoute) {
    return (
      <AdminPanel
        customCategories={customCategories}
        seoSettings={seoSettings}
        onExitAdmin={exitAdminRoute}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#141621] text-[#eef0f6]">
      <Header
        sidebarOpen={sidebarOpen}
        onNavigate={handleNavigate}
        onToggleSidebar={() => setSidebarOpen((open) => !open)}
      />

      <SidebarDrawer
        open={sidebarOpen}
        activeView={activeView}
        categories={allCategories}
        selectedCategory={selectedCategory}
        searchQuery={searchQuery}
        sortBy={sortBy}
        onClose={() => setSidebarOpen(false)}
        onNavigate={handleNavigate}
        onCategoryChange={handleCategoryChange}
        onSearchChange={handleSearchChange}
        onSortChange={setSortBy}
      />

      {syncError && (
        <div role="alert" className="max-w-[1380px] mx-auto px-4 sm:px-6 pt-5">
          <div className="bg-[#2a1922] border border-[#5a293a] rounded-xl px-4 py-3 text-xs text-[#f7a8b6] flex items-center justify-between gap-3">
            <span className="break-all">Unable to load stories: {syncError}</span>
            <button
              type="button"
              onClick={() => setSyncError(null)}
              className="text-white hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main>
        {activeView === 'stories' && (
          <StoryGrid
            stories={visibleStories}
            loading={storiesLoading}
            page={currentPage}
            selectedCategory={selectedCategory}
            searchQuery={searchQuery}
            emptyTitle={stories.length === 0 ? 'No stories yet' : 'No matching stories'}
            emptyDescription={
              stories.length === 0
                ? 'Published stories will appear here as soon as they are available.'
                : 'Try adjusting your search query or selecting another category.'
            }
            onPageChange={handlePageChange}
            onClearFilters={() => {
              handleCategoryChange('All');
              setSearchQuery('');
            }}
            onOpenStory={handleOpenStory}
          />
        )}

        {activeView === 'sitemap' && (
          <SitemapView
            stories={stories}
            categories={allCategories}
            loading={storiesLoading}
            onBack={() => handleNavigate('stories')}
            onOpenPage={handleOpenGalleryPage}
            onOpenStory={handleOpenStory}
          />
        )}

        {activeView === 'read' && selectedStory && (
          <StoryReader
            story={selectedStory}
            initialChapters={
              ssrBootstrap?.story?.id === selectedStory.id ? ssrBootstrap.chapters : undefined
            }
            onBack={() => handleNavigate('stories')}
          />
        )}

        {activeView === 'read' && !selectedStory && storiesLoading && (
          <div className="max-w-md mx-auto px-6 py-20 text-center">
            <p className="text-sm text-[#9ea4b8]">Loading story...</p>
          </div>
        )}

        {activeView === 'read' && !selectedStory && !storiesLoading && (
          <div className="max-w-md mx-auto px-6 py-20 text-center">
            <p className="text-base font-medium text-white">Story not found</p>
            <button
              type="button"
              onClick={() => handleNavigate('stories')}
              className="mt-4 px-4 py-2 text-xs font-medium bg-[#8d64cc] hover:bg-[#7d54be] text-white rounded-lg cursor-pointer"
            >
              Back to Stories
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WalkathawaApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
