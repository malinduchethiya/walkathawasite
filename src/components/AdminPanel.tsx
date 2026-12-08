import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Image as ImageIcon,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  adminBulkUploadStories,
  adminDeleteStoryWithChapters,
  adminQuickUpdateStoryCategory,
  adminSaveStoryWithChapters,
  createCategoryRecord,
  deleteCategoryRecord,
  fetchStoryChaptersForAdmin,
  saveSiteSeoSettings,
  subscribeAllStoriesForAdmin,
  updateCategoryRecord,
  type BulkUploadProgress,
  type BulkUploadSummary,
} from '../firebase/repository';
import {
  STORY_CATEGORIES,
  type CategoryRecord,
  type ChapterDraftInput,
  type SiteSeoSettings,
  type Story,
  type StoryStatus,
} from '../types/story';
import {
  ADMIN_EMAIL,
  BLUEPRINT_LIMITS,
  buildStoriesFromTextFiles,
  formatCompactViews,
  formatRelativeTime,
  isSafeImageUrl,
  mergeCategories,
  normalizeCategoryName,
  parseBulkStoriesPayload,
  parseSeoKeywords,
  SAMPLE_BULK_UPLOAD_JSON,
  validateSeoInput,
  validateStoryInput,
} from '../utils/storyUtils';
import {
  DEFAULT_PUBLIC_SITE_URL,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
} from '../utils/seoFiles';

interface AdminPanelProps {
  customCategories: CategoryRecord[];
  seoSettings: SiteSeoSettings;
  onExitAdmin: () => void;
}

type AdminTab = 'stories' | 'bulk' | 'categories' | 'seo';

const ADMIN_STORIES_PER_PAGE = 50;

export function AdminPanel({ customCategories, seoSettings, onExitAdmin }: AdminPanelProps) {
  const {
    user,
    isAdmin,
    authReady,
    authLoading,
    authError,
    signInWithGoogle,
    signOutUser,
  } = useAuth();

  // Admin workspace state
  const [activeTab, setActiveTab] = useState<AdminTab>('stories');
  const [allStories, setAllStories] = useState<Story[]>([]);
  const [loadingStories, setLoadingStories] = useState(true);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<string | null>(null);

  // Story list filters & pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<'all' | StoryStatus>('all');
  const [adminPage, setAdminPage] = useState(1);
  const [confirmDeleteStoryId, setConfirmDeleteStoryId] = useState<string | null>(null);
  const [busyStoryId, setBusyStoryId] = useState<string | null>(null);

  // Story editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingStory, setEditingStory] = useState<Story | null>(null);
  const [title, setTitle] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [categoryMode, setCategoryMode] = useState<'existing' | 'custom'>('existing');
  const [category, setCategory] = useState('Drama');
  const [customCategoryDraft, setCustomCategoryDraft] = useState('');
  const [coverImageURL, setCoverImageURL] = useState('');
  const [authorName, setAuthorName] = useState('walkathawa');
  const [authorVerified, setAuthorVerified] = useState(true);
  const [views, setViews] = useState(0);
  const [status, setStatus] = useState<StoryStatus>('published');
  const [chapters, setChapters] = useState<ChapterDraftInput[]>([
    { title: 'Part 1', content: '', imageURL: '' },
  ]);
  const [editorErrors, setEditorErrors] = useState<string[]>([]);
  const [savingStory, setSavingStory] = useState(false);

  // Categories manager state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState('');
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  // SEO manager state
  const [seoTitle, setSeoTitle] = useState(seoSettings.siteTitle);
  const [seoDescription, setSeoDescription] = useState(seoSettings.metaDescription);
  const [seoKeywordsInput, setSeoKeywordsInput] = useState(seoSettings.keywords);
  const [savingSeo, setSavingSeo] = useState(false);

  // Bulk upload state
  const [bulkInputText, setBulkInputText] = useState('');
  const [bulkTxtFiles, setBulkTxtFiles] = useState<Array<{ name: string; content: string }> | null>(null);
  const [bulkLargeFile, setBulkLargeFile] = useState<{ name: string; content: string } | null>(null);
  const [bulkFileLabel, setBulkFileLabel] = useState<string | null>(null);
  const [bulkDefaultCategory, setBulkDefaultCategory] = useState('Drama');
  const [bulkDefaultStatus, setBulkDefaultStatus] = useState<StoryStatus>('published');
  const [bulkSkipDuplicates, setBulkSkipDuplicates] = useState(true);
  const [bulkUploading, setBulkUploading] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<BulkUploadProgress | null>(null);
  const [bulkSummary, setBulkSummary] = useState<BulkUploadSummary | null>(null);
  const [bulkParseError, setBulkParseError] = useState<string | null>(null);
  const bulkCancelRef = useRef(false);
  const bulkFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSeoTitle(seoSettings.siteTitle);
    setSeoDescription(seoSettings.metaDescription);
    setSeoKeywordsInput(seoSettings.keywords);
  }, [seoSettings.siteTitle, seoSettings.metaDescription, seoSettings.keywords]);

  const parsedSeoKeywordList = useMemo(
    () => parseSeoKeywords(seoKeywordsInput),
    [seoKeywordsInput]
  );

  useEffect(() => {
    if (!authReady || !isAdmin) {
      setAllStories([]);
      setLoadingStories(false);
      return;
    }

    setLoadingStories(true);
    const unsub = subscribeAllStoriesForAdmin(
      (items) => {
        setAllStories(items);
        setLoadingStories(false);
        setAdminError(null);
      },
      (err) => {
        setLoadingStories(false);
        setAdminError(err.message);
      }
    );

    return () => unsub();
  }, [authReady, isAdmin]);

  const allCategories = useMemo(
    () => mergeCategories(customCategories, allStories),
    [customCategories, allStories]
  );

  const filteredStories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allStories.filter((story) => {
      if (categoryFilter !== 'All' && story.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && story.status !== statusFilter) return false;
      if (!q) return true;
      return `${story.title} ${story.excerpt} ${story.authorName} ${story.category}`
        .toLowerCase()
        .includes(q);
    });
  }, [allStories, searchQuery, categoryFilter, statusFilter]);

  useEffect(() => {
    setAdminPage(1);
  }, [searchQuery, categoryFilter, statusFilter]);

  const adminTotalPages = Math.max(1, Math.ceil(filteredStories.length / ADMIN_STORIES_PER_PAGE));
  const safeAdminPage = Math.min(adminPage, adminTotalPages);
  const visibleAdminStories = useMemo(() => {
    const start = (safeAdminPage - 1) * ADMIN_STORIES_PER_PAGE;
    return filteredStories.slice(start, start + ADMIN_STORIES_PER_PAGE);
  }, [filteredStories, safeAdminPage]);

  const openNewStoryEditor = () => {
    setEditingStory(null);
    setTitle('');
    setExcerpt('');
    setCategoryMode('existing');
    setCategory(allCategories[0] ?? 'Drama');
    setCustomCategoryDraft('');
    setCoverImageURL('');
    setAuthorName(user?.displayName || 'walkathawa');
    setAuthorVerified(true);
    setViews(0);
    setStatus('published');
    setChapters([{ title: 'Part 1', content: '', imageURL: '' }]);
    setEditorErrors([]);
    setEditorOpen(true);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const openEditStoryEditor = async (story: Story) => {
    setBusyStoryId(story.id);
    setAdminError(null);
    try {
      const loadedChapters = await fetchStoryChaptersForAdmin(story.id);
      setEditingStory(story);
      setTitle(story.title);
      setExcerpt(story.excerpt);
      setCategoryMode('existing');
      setCategory(story.category);
      setCustomCategoryDraft('');
      setCoverImageURL(story.coverImageURL ?? '');
      setAuthorName(story.authorName);
      setAuthorVerified(story.authorVerified);
      setViews(story.views);
      setStatus(story.status);
      setChapters(
        loadedChapters.length > 0
          ? loadedChapters.map((c) => ({
              id: c.id,
              title: c.title,
              content: c.content,
              imageURL: c.imageURL ?? '',
            }))
          : [{ title: 'Part 1', content: '', imageURL: '' }]
      );
      setEditorErrors([]);
      setEditorOpen(true);
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to load story chapters.');
    } finally {
      setBusyStoryId(null);
    }
  };

  const handleAddChapter = () => {
    setChapters((prev) => [...prev, { title: `Part ${prev.length + 1}`, content: '', imageURL: '' }]);
  };

  const handleRemoveChapter = (index: number) => {
    if (chapters.length <= 1) return;
    setChapters((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleMoveChapter = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= chapters.length) return;
    setChapters((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleChapterChange = (
    index: number,
    field: 'title' | 'content' | 'imageURL',
    value: string
  ) => {
    setChapters((prev) =>
      prev.map((ch, idx) => (idx === index ? { ...ch, [field]: value } : ch))
    );
  };

  const handleSaveStory = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const chosenCategory =
      categoryMode === 'custom'
        ? normalizeCategoryName(customCategoryDraft)
        : normalizeCategoryName(category);

    const draft = {
      title,
      excerpt,
      category: chosenCategory,
      coverImageURL,
      status,
      chapters,
      authorName,
      authorVerified,
      views,
    };

    const validationErrors = validateStoryInput(draft);
    if (validationErrors.length > 0) {
      setEditorErrors(validationErrors);
      return;
    }

    setEditorErrors([]);
    setSavingStory(true);
    setAdminNotice(null);
    setAdminError(null);
    try {
      // Save brand-new custom category automatically if not already present
      const existsAlready = allCategories.some(
        (c) => c.toLowerCase() === chosenCategory.toLowerCase()
      );
      if (categoryMode === 'custom' && chosenCategory && !existsAlready) {
        await createCategoryRecord(user, chosenCategory);
      }

      await adminSaveStoryWithChapters(user, draft, editingStory);
      setEditorOpen(false);
      setEditingStory(null);
      setAdminNotice(editingStory ? 'Story updated.' : 'Story published.');
    } catch (err) {
      setEditorErrors([err instanceof Error ? err.message : 'Unable to save story.']);
    } finally {
      setSavingStory(false);
    }
  };

  const handleQuickCategoryChange = async (storyId: string, nextCategory: string) => {
    setBusyStoryId(storyId);
    setAdminError(null);
    setAdminNotice(null);
    try {
      await adminQuickUpdateStoryCategory(storyId, nextCategory);
      setAdminNotice(`Category updated to "${nextCategory}".`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to update category.');
    } finally {
      setBusyStoryId(null);
    }
  };

  const handleConfirmDeleteStory = async (storyId: string) => {
    setBusyStoryId(storyId);
    setAdminError(null);
    setAdminNotice(null);
    try {
      await adminDeleteStoryWithChapters(storyId);
      setConfirmDeleteStoryId(null);
      setAdminNotice('Story deleted.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to delete story.');
    } finally {
      setBusyStoryId(null);
    }
  };

  const handleCreateCategory = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const clean = normalizeCategoryName(newCategoryName);
    if (!clean) {
      setAdminError('Enter a category name.');
      return;
    }
    if (allCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setAdminError('That category already exists.');
      return;
    }

    setCreatingCategory(true);
    setAdminError(null);
    setAdminNotice(null);
    try {
      await createCategoryRecord(user, clean);
      setNewCategoryName('');
      setAdminNotice(`Category "${clean}" added.`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to create category.');
    } finally {
      setCreatingCategory(false);
    }
  };

  const handleSaveCategoryRename = async (categoryId: string) => {
    const clean = normalizeCategoryName(editingCategoryName);
    if (!clean) {
      setAdminError('Category name cannot be empty.');
      return;
    }
    setAdminError(null);
    setAdminNotice(null);
    try {
      await updateCategoryRecord(categoryId, clean);
      setEditingCategoryId(null);
      setEditingCategoryName('');
      setAdminNotice(`Category renamed to "${clean}".`);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to rename category.');
    }
  };

  const handleDeleteCategory = async (categoryId: string) => {
    setAdminError(null);
    setAdminNotice(null);
    try {
      await deleteCategoryRecord(categoryId);
      setConfirmDeleteCatId(null);
      setAdminNotice('Custom category deleted.');
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to delete category.');
    }
  };

  const handleSaveSeo = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setAdminError(null);
    setAdminNotice(null);

    const validationErrors = validateSeoInput({
      siteTitle: seoTitle,
      metaDescription: seoDescription,
      keywords: seoKeywordsInput,
    });
    if (validationErrors.length > 0) {
      setAdminError(validationErrors[0]);
      return;
    }

    setSavingSeo(true);
    try {
      const saved = await saveSiteSeoSettings(user, {
        siteTitle: seoTitle,
        metaDescription: seoDescription,
        keywords: seoKeywordsInput,
      });
      setSeoKeywordsInput(saved.keywords);
      setAdminNotice(
        `SEO settings saved (${parseSeoKeywords(saved.keywords).length} keywords active across the site).`
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to save SEO settings.');
    } finally {
      setSavingSeo(false);
    }
  };

  const bulkParsed = useMemo(() => {
    const parseOptions = {
      defaultCategory: bulkDefaultCategory,
      defaultStatus: bulkDefaultStatus,
      defaultAuthorName: user?.displayName || 'walkathawa',
    };

    try {
      if (bulkTxtFiles && bulkTxtFiles.length > 0) {
        return {
          result: buildStoriesFromTextFiles(bulkTxtFiles, parseOptions),
          error: null as string | null,
        };
      }
      const rawText = bulkLargeFile ? bulkLargeFile.content : bulkInputText;
      if (!rawText.trim()) {
        return { result: null, error: null as string | null };
      }
      return {
        result: parseBulkStoriesPayload(rawText, parseOptions),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : 'Unable to parse bulk upload payload.',
      };
    }
  }, [bulkTxtFiles, bulkLargeFile, bulkInputText, bulkDefaultCategory, bulkDefaultStatus, user?.displayName]);

  useEffect(() => {
    setBulkParseError(bulkParsed.error);
  }, [bulkParsed.error]);

  const handleBulkFilesChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setAdminError(null);
    setAdminNotice(null);
    setBulkSummary(null);
    setBulkProgress(null);

    const files = Array.from(fileList);
    const txtFiles = files.filter((f) => f.name.toLowerCase().endsWith('.txt'));

    try {
      if (txtFiles.length > 0) {
        const loaded = await Promise.all(
          txtFiles.map(async (file) => ({
            name: file.name,
            content: await file.text(),
          }))
        );
        setBulkTxtFiles(loaded);
        setBulkLargeFile(null);
        setBulkInputText('');
        setBulkFileLabel(
          loaded.length === 1 ? loaded[0].name : `${loaded.length} text files selected`
        );
      } else {
        const primaryFile = files[0];
        const content = await primaryFile.text();
        setBulkTxtFiles(null);
        if (content.length > 150_000) {
          setBulkLargeFile({ name: primaryFile.name, content });
          setBulkInputText('');
        } else {
          setBulkLargeFile(null);
          setBulkInputText(content);
        }
        setBulkFileLabel(primaryFile.name);
      }
    } catch (err) {
      setBulkParseError(err instanceof Error ? err.message : 'Failed to read selected file.');
    } finally {
      if (bulkFileInputRef.current) {
        bulkFileInputRef.current.value = '';
      }
    }
  };

  const handleClearBulk = () => {
    setBulkInputText('');
    setBulkTxtFiles(null);
    setBulkLargeFile(null);
    setBulkFileLabel(null);
    setBulkProgress(null);
    setBulkSummary(null);
    setBulkParseError(null);
    if (bulkFileInputRef.current) {
      bulkFileInputRef.current.value = '';
    }
  };

  const handleLoadBulkSample = () => {
    setBulkTxtFiles(null);
    setBulkLargeFile(null);
    setBulkFileLabel('sample-stories.json');
    setBulkInputText(SAMPLE_BULK_UPLOAD_JSON);
    setBulkProgress(null);
    setBulkSummary(null);
    setBulkParseError(null);
  };

  const handleStartBulkUpload = async () => {
    if (!user || !bulkParsed.result || bulkParsed.result.stories.length === 0 || bulkUploading) {
      return;
    }

    setAdminError(null);
    setAdminNotice(null);
    setBulkSummary(null);
    bulkCancelRef.current = false;
    setBulkUploading(true);
    setBulkProgress({
      completed: 0,
      total: bulkParsed.result.stories.length,
      uploaded: 0,
      skipped: 0,
      failed: 0,
      createdCategories: [],
    });

    try {
      const existingTitles = new Set(allStories.map((s) => s.title.trim().toLowerCase()));
      const existingStoryIds = new Set(allStories.map((s) => s.id));
      const summary = await adminBulkUploadStories(user, bulkParsed.result.stories, {
        existingCategories: allCategories,
        existingTitles,
        existingStoryIds,
        skipDuplicates: bulkSkipDuplicates,
        concurrency: 3,
        shouldCancel: () => bulkCancelRef.current,
        onProgress: (progress) => setBulkProgress(progress),
      });

      setBulkSummary(summary);
      if (summary.uploaded > 0) {
        setAdminNotice(
          `Bulk upload complete: ${summary.uploaded} uploaded${
            summary.skipped > 0 ? `, ${summary.skipped} skipped` : ''
          }${summary.failed > 0 ? `, ${summary.failed} failed` : ''}.`
        );
      } else if (summary.failureMessages.length > 0) {
        setAdminError(summary.failureMessages[0]);
      } else if (summary.skipped > 0) {
        setAdminNotice(`All ${summary.skipped} stories were skipped (duplicates or invalid).`);
      }
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Bulk upload failed.');
    } finally {
      setBulkUploading(false);
    }
  };

  const handleStopBulkUpload = () => {
    bulkCancelRef.current = true;
  };

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#141621] text-[#eef0f6] flex items-center justify-center p-6">
        <p className="text-sm text-[#9ea4b8]">Checking admin session...</p>
      </div>
    );
  }

  // Admin Login Gate
  if (!isAdmin) {
    const isSignedInWrongEmail = Boolean(
      user && user.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase()
    );

    return (
      <div className="min-h-screen bg-[#141621] text-[#eef0f6] flex flex-col">
        <header className="border-b border-[#222638] bg-[#141621]">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-[16px] sm:text-[17px] font-bold tracking-tight text-white hover:text-[#c7b3ec] transition-colors cursor-pointer"
            >
              walkathawa
            </button>
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#b2b6c7] hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Back to Site</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md bg-[#1d202e] rounded-xl p-7 sm:p-8 border border-[#262a3d]">
            <h1 className="text-xl font-semibold text-white">walkathawa Admin</h1>
            <p className="mt-1.5 text-xs text-[#9ea4b8] leading-relaxed">
              Sign in with the verified administrator Google account ({ADMIN_EMAIL}) to manage
              stories, images, categories, and SEO.
            </p>

            {authError && (
              <div
                role="alert"
                className="mt-4 bg-[#2a1922] border border-[#5a293a] rounded-lg px-3.5 py-2.5 text-xs text-[#f7a8b6]"
              >
                {authError}
              </div>
            )}

            {isSignedInWrongEmail && (
              <div className="mt-5 space-y-4">
                <p className="text-xs text-[#d5d9e6] bg-[#141621] border border-[#2a2e42] rounded-lg p-3.5">
                  Currently signed in as <span className="font-medium text-white">{user?.email}</span>.
                  Sign out and sign in with <span className="font-medium text-white">{ADMIN_EMAIL}</span>.
                </p>
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void signOutUser()}
                  className="w-full px-4 py-2.5 text-sm font-medium bg-[#8d64cc] hover:bg-[#7d54be] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  Sign Out
                </button>
              </div>
            )}

            {!user && (
              <div className="mt-6">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void signInWithGoogle()}
                  className="w-full px-4 py-2.5 text-sm font-medium bg-[#8d64cc] hover:bg-[#7d54be] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {authLoading ? 'Signing in...' : 'Sign in with Google'}
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#141621] text-[#eef0f6]">
      {/* Minimal Admin Header */}
      <header className="border-b border-[#222638] bg-[#141621]">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onExitAdmin}
              className="text-[16px] sm:text-[17px] font-bold tracking-tight text-white hover:text-[#c7b3ec] transition-colors cursor-pointer"
            >
              walkathawa
            </button>
            <span className="text-xs font-medium text-[#b897ee]">Admin</span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden sm:inline text-xs text-[#9ea4b8]">{user?.email}</span>
            <button
              type="button"
              onClick={onExitAdmin}
              className="px-3 py-1.5 text-xs font-medium bg-[#1d202e] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer"
            >
              View Site
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="px-3 py-1.5 text-xs font-medium bg-[#1d202e] hover:bg-[#25293b] border border-[#2d3248] text-[#d5d9e6] rounded-lg transition-colors cursor-pointer"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1380px] mx-auto px-4 sm:px-6 py-8">
        {adminError && (
          <div
            role="alert"
            className="mb-6 bg-[#2a1922] border border-[#5a293a] rounded-xl px-4 py-3 text-xs text-[#f7a8b6] flex items-center justify-between gap-3"
          >
            <span className="break-all">{adminError}</span>
            <button
              type="button"
              onClick={() => setAdminError(null)}
              className="text-white hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {adminNotice && (
          <div
            role="status"
            className="mb-6 bg-[#172824] border border-[#275447] rounded-xl px-4 py-3 text-xs text-[#8de0b6] flex items-center justify-between gap-3"
          >
            <span>{adminNotice}</span>
            <button
              type="button"
              onClick={() => setAdminNotice(null)}
              className="text-white hover:underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {editorOpen ? (
          <section className="max-w-4xl mx-auto">
            <div className="flex items-center justify-between gap-4 mb-6">
              <h1 className="text-xl font-semibold text-white">
                {editingStory ? 'Edit Story' : 'Add New Story'}
              </h1>
              <button
                type="button"
                onClick={() => {
                  setEditorOpen(false);
                  setEditingStory(null);
                }}
                className="text-xs font-medium text-[#b2b6c7] hover:text-white cursor-pointer"
              >
                Back to List
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveStory(e)} noValidate className="space-y-6">
              {editorErrors.length > 0 && (
                <div
                  role="alert"
                  className="bg-[#2a1922] border border-[#5a293a] rounded-xl p-4 text-xs text-[#f7a8b6] space-y-1"
                >
                  {editorErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              )}

              <div className="bg-[#1d202e] rounded-xl p-6 space-y-5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="admin-story-title" className="text-xs font-medium text-[#c2c6d4]">
                      Story Title
                    </label>
                    <span className="text-xs text-[#8c92a6] tabular-nums">
                      {title.length}/{BLUEPRINT_LIMITS.STORY_TITLE_MAX}
                    </span>
                  </div>
                  <input
                    id="admin-story-title"
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.STORY_TITLE_MAX}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Enter story title"
                    className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="admin-story-excerpt" className="text-xs font-medium text-[#c2c6d4]">
                      Excerpt
                    </label>
                    <span className="text-xs text-[#8c92a6] tabular-nums">
                      {excerpt.length}/{BLUEPRINT_LIMITS.STORY_EXCERPT_MAX}
                    </span>
                  </div>
                  <textarea
                    id="admin-story-excerpt"
                    rows={2}
                    maxLength={BLUEPRINT_LIMITS.STORY_EXCERPT_MAX}
                    value={excerpt}
                    onChange={(e) => setExcerpt(e.target.value)}
                    placeholder="Short description shown on the story card (10–320 characters)"
                    className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none resize-y"
                  />
                </div>

                {/* Category: Existing or Custom */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="admin-story-category" className="text-xs font-medium text-[#c2c6d4]">
                        Category
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setCategoryMode((m) => (m === 'existing' ? 'custom' : 'existing'))
                        }
                        className="text-xs text-[#3b82f6] hover:text-[#60a5fa] cursor-pointer"
                      >
                        {categoryMode === 'existing' ? '+ Custom category' : 'Pick existing'}
                      </button>
                    </div>
                    {categoryMode === 'existing' ? (
                      <select
                        id="admin-story-category"
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="w-full bg-[#141621] text-sm text-white px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer"
                      >
                        {allCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id="admin-story-category"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.CATEGORY_MAX}
                        value={customCategoryDraft}
                        onChange={(e) => setCustomCategoryDraft(e.target.value)}
                        placeholder="Type new custom category name"
                        className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                      />
                    )}
                  </div>

                  <div>
                    <label htmlFor="admin-story-status" className="block text-xs font-medium text-[#c2c6d4] mb-1.5">
                      Visibility
                    </label>
                    <select
                      id="admin-story-status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as StoryStatus)}
                      className="w-full bg-[#141621] text-sm text-white px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer"
                    >
                      <option value="published">Published</option>
                      <option value="draft">Draft (Hidden from Public)</option>
                    </select>
                  </div>
                </div>

                {/* Author Name, Views, Verified */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
                  <div>
                    <label htmlFor="admin-author-name" className="block text-xs font-medium text-[#c2c6d4] mb-1.5">
                      Author Display Name
                    </label>
                    <input
                      id="admin-author-name"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.DISPLAY_NAME_MAX}
                      value={authorName}
                      onChange={(e) => setAuthorName(e.target.value)}
                      className="w-full bg-[#141621] text-sm text-white px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="admin-story-views" className="block text-xs font-medium text-[#c2c6d4] mb-1.5">
                      Views
                    </label>
                    <input
                      id="admin-story-views"
                      type="number"
                      min={0}
                      max={100000000}
                      value={views}
                      onChange={(e) => setViews(Math.max(0, Number(e.target.value) || 0))}
                      className="w-full bg-[#141621] text-sm text-white px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none tabular-nums"
                    />
                  </div>

                  <label className="flex items-center gap-2.5 h-[42px] px-3.5 bg-[#141621] rounded-lg border border-[#2a2e42] text-xs text-[#d5d9e6] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={authorVerified}
                      onChange={(e) => setAuthorVerified(e.target.checked)}
                      className="accent-[#8d64cc]"
                    />
                    <span>Verified author badge</span>
                  </label>
                </div>

                {/* Cover Image URL */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="admin-cover-image" className="text-xs font-medium text-[#c2c6d4]">
                      Story Cover Image URL (Optional)
                    </label>
                    {coverImageURL && (
                      <button
                        type="button"
                        onClick={() => setCoverImageURL('')}
                        className="text-xs text-[#f28b9c] hover:underline cursor-pointer"
                      >
                        Remove image
                      </button>
                    )}
                  </div>
                  <input
                    id="admin-cover-image"
                    type="url"
                    maxLength={BLUEPRINT_LIMITS.IMAGE_URL_MAX}
                    value={coverImageURL}
                    onChange={(e) => setCoverImageURL(e.target.value)}
                    placeholder="https://example.com/cover.jpg"
                    className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                  />
                  {coverImageURL.trim() && isSafeImageUrl(coverImageURL) && (
                    <div className="mt-3 rounded-lg overflow-hidden bg-[#141621] border border-[#2a2e42] max-w-sm">
                      <img
                        src={coverImageURL.trim()}
                        alt="Cover preview"
                        referrerPolicy="no-referrer"
                        className="w-full max-h-44 object-cover"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Chapters / Story Text & Per-Chapter Images */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-white">
                    Chapters &amp; Text ({chapters.length})
                  </h2>
                  <button
                    type="button"
                    onClick={handleAddChapter}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#1d202e] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add Part</span>
                  </button>
                </div>

                {chapters.map((chapter, idx) => (
                  <div key={chapter.id ?? idx} className="bg-[#1d202e] rounded-xl p-6 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[#b897ee]">Part {idx + 1}</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveChapter(idx, -1)}
                          aria-label={`Move Part ${idx + 1} up`}
                          className="p-1.5 text-[#9ea4b8] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === chapters.length - 1}
                          onClick={() => handleMoveChapter(idx, 1)}
                          aria-label={`Move Part ${idx + 1} down`}
                          className="p-1.5 text-[#9ea4b8] hover:text-white disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                        {chapters.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveChapter(idx)}
                            className="inline-flex items-center gap-1 text-xs text-[#9ea4b8] hover:text-[#f28b9c] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor={`admin-ch-title-${idx}`}
                        className="block text-xs font-medium text-[#c2c6d4] mb-1.5"
                      >
                        Part Heading
                      </label>
                      <input
                        id={`admin-ch-title-${idx}`}
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.CHAPTER_TITLE_MAX}
                        value={chapter.title}
                        onChange={(e) => handleChapterChange(idx, 'title', e.target.value)}
                        className="w-full bg-[#141621] text-sm text-white px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor={`admin-ch-image-${idx}`}
                          className="text-xs font-medium text-[#c2c6d4]"
                        >
                          Chapter Image URL (Optional)
                        </label>
                        {chapter.imageURL && (
                          <button
                            type="button"
                            onClick={() => handleChapterChange(idx, 'imageURL', '')}
                            className="text-xs text-[#f28b9c] hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <input
                        id={`admin-ch-image-${idx}`}
                        type="url"
                        maxLength={BLUEPRINT_LIMITS.IMAGE_URL_MAX}
                        value={chapter.imageURL ?? ''}
                        onChange={(e) => handleChapterChange(idx, 'imageURL', e.target.value)}
                        placeholder="https://example.com/chapter-image.jpg"
                        className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                      />
                      {chapter.imageURL?.trim() && isSafeImageUrl(chapter.imageURL) && (
                        <div className="mt-3 rounded-lg overflow-hidden bg-[#141621] border border-[#2a2e42] max-w-sm">
                          <img
                            src={chapter.imageURL.trim()}
                            alt={`Part ${idx + 1} preview`}
                            referrerPolicy="no-referrer"
                            className="w-full max-h-44 object-cover"
                          />
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor={`admin-ch-content-${idx}`}
                          className="text-xs font-medium text-[#c2c6d4]"
                        >
                          Story Text
                        </label>
                        <span className="text-xs text-[#8c92a6] tabular-nums">
                          {chapter.content.length}/{BLUEPRINT_LIMITS.CHAPTER_CONTENT_MAX}
                        </span>
                      </div>
                      <textarea
                        id={`admin-ch-content-${idx}`}
                        rows={7}
                        maxLength={BLUEPRINT_LIMITS.CHAPTER_CONTENT_MAX}
                        value={chapter.content}
                        onChange={(e) => handleChapterChange(idx, 'content', e.target.value)}
                        placeholder="Write or edit story text (minimum 20 characters)..."
                        className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-3 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none leading-relaxed resize-y"
                      />
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditorOpen(false);
                    setEditingStory(null);
                  }}
                  className="px-4 py-2.5 text-xs font-medium text-[#b2b6c7] hover:text-white bg-[#1d202e] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStory}
                  className="px-5 py-2.5 text-xs font-medium text-white bg-[#3b82f6] hover:bg-[#2563eb] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {savingStory ? 'Saving...' : editingStory ? 'Save Changes' : 'Publish Story'}
                </button>
              </div>
            </form>
          </section>
        ) : (
          <>
            {/* Top Tabs & Action */}
            <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
              <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="Admin sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'stories'}
                  onClick={() => setActiveTab('stories')}
                  className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    activeTab === 'stories'
                      ? 'bg-[#8d64cc] text-white'
                      : 'bg-[#1d202e] text-[#b2b6c7] hover:text-white'
                  }`}
                >
                  Stories ({allStories.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'bulk'}
                  onClick={() => setActiveTab('bulk')}
                  className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    activeTab === 'bulk'
                      ? 'bg-[#8d64cc] text-white'
                      : 'bg-[#1d202e] text-[#b2b6c7] hover:text-white'
                  }`}
                >
                  Bulk Upload
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'categories'}
                  onClick={() => setActiveTab('categories')}
                  className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    activeTab === 'categories'
                      ? 'bg-[#8d64cc] text-white'
                      : 'bg-[#1d202e] text-[#b2b6c7] hover:text-white'
                  }`}
                >
                  Categories ({allCategories.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'seo'}
                  onClick={() => setActiveTab('seo')}
                  className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer ${
                    activeTab === 'seo'
                      ? 'bg-[#8d64cc] text-white'
                      : 'bg-[#1d202e] text-[#b2b6c7] hover:text-white'
                  }`}
                >
                  SEO Keywords ({parsedSeoKeywordList.length})
                </button>
              </div>

              {activeTab === 'stories' && (
                <button
                  type="button"
                  onClick={openNewStoryEditor}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#3b82f6] hover:bg-[#2563eb] text-white rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New Story</span>
                </button>
              )}
            </div>

            {activeTab === 'stories' ? (
              <section className="space-y-5">
                {/* Filter Bar */}
                <div className="bg-[#1d202e] rounded-xl p-4 flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search
                      className="w-4 h-4 text-[#8c92a6] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search stories, authors, or categories..."
                      aria-label="Search stories"
                      className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] pl-9 pr-3 py-2 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                    />
                  </div>

                  <select
                    aria-label="Filter by category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="bg-[#141621] text-xs text-[#e6e9f2] px-3 py-2 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer"
                  >
                    <option value="All">All Categories</option>
                    {allCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter by status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as 'all' | StoryStatus)}
                    className="bg-[#141621] text-xs text-[#e6e9f2] px-3 py-2 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer"
                  >
                    <option value="all">All Statuses</option>
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </div>

                {/* Story Management List */}
                <div className="bg-[#1d202e] rounded-xl divide-y divide-[#282c3f]">
                  {loadingStories ? (
                    <div className="p-8 text-center text-sm text-[#9ea4b8]">
                      Loading stories...
                    </div>
                  ) : filteredStories.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[#9ea4b8]">
                      No stories match the current filters.
                    </div>
                  ) : (
                    visibleAdminStories.map((story) => (
                      <div
                        key={story.id}
                        className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                      >
                        <div className="flex items-start gap-3.5 min-w-0">
                          {story.coverImageURL ? (
                            <img
                              src={story.coverImageURL}
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-14 h-11 rounded-md object-cover bg-[#141621] shrink-0"
                            />
                          ) : (
                            <div
                              aria-hidden="true"
                              className="w-14 h-11 rounded-md bg-[#141621] border border-[#282c3f] flex items-center justify-center shrink-0"
                            >
                              <ImageIcon className="w-4 h-4 text-[#5f657c]" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {story.title}
                            </p>
                            <p className="mt-0.5 text-xs text-[#9ea4b8] line-clamp-1">
                              {story.excerpt}
                            </p>
                            <p className="mt-1 text-[11px] text-[#8c92a6] tabular-nums">
                              {story.status === 'draft' ? 'Draft' : 'Published'} · {story.authorName} ·{' '}
                              {story.chapterCount} {story.chapterCount === 1 ? 'part' : 'parts'} ·{' '}
                              {formatCompactViews(story.views)} views ·{' '}
                              {formatRelativeTime(story.updatedAtMs)}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            aria-label={`Change category for ${story.title}`}
                            disabled={busyStoryId === story.id}
                            value={story.category}
                            onChange={(e) =>
                              void handleQuickCategoryChange(story.id, e.target.value)
                            }
                            className="bg-[#141621] text-xs text-[#e6e9f2] px-2.5 py-1.5 rounded-lg border border-[#2d3248] focus:border-[#8d64cc] focus:outline-none cursor-pointer disabled:opacity-50"
                          >
                            {allCategories.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            disabled={busyStoryId === story.id}
                            onClick={() => void openEditStoryEditor(story)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Edit</span>
                          </button>

                          {confirmDeleteStoryId === story.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyStoryId === story.id}
                                onClick={() => void handleConfirmDeleteStory(story.id)}
                                className="px-2.5 py-1.5 text-xs font-medium bg-[#7f1d1d] hover:bg-[#991b1b] text-white rounded-lg cursor-pointer disabled:opacity-50"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStoryId(null)}
                                className="px-2.5 py-1.5 text-xs font-medium bg-[#141621] text-[#b2b6c7] rounded-lg cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyStoryId === story.id}
                              onClick={() => setConfirmDeleteStoryId(story.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#2e1b24] border border-[#4a2632] text-[#f28b9c] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Delete</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {adminTotalPages > 1 && (
                  <div className="flex items-center justify-between bg-[#1d202e] rounded-xl px-4 py-3 text-xs text-[#b2b6c7]">
                    <span className="tabular-nums">
                      Page {safeAdminPage} of {adminTotalPages} ({filteredStories.length} stories)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={safeAdminPage <= 1}
                        onClick={() => setAdminPage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1.5 bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-white rounded-lg disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        Previous
                      </button>
                      <button
                        type="button"
                        disabled={safeAdminPage >= adminTotalPages}
                        onClick={() => setAdminPage((p) => Math.min(adminTotalPages, p + 1))}
                        className="px-3 py-1.5 bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-white rounded-lg disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </section>
            ) : activeTab === 'bulk' ? (
              /* Bulk Upload Tab */
              <section className="max-w-4xl space-y-5">
                <div className="bg-[#1d202e] rounded-xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-semibold text-white">Bulk Story Upload</h2>
                      <p className="mt-1 text-xs text-[#9ea4b8]">
                        Upload JSON, JSONL, or multiple .txt story files (split parts inside a .txt file with ---).
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkUploading}
                        onClick={handleLoadBulkSample}
                        className="px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Load Sample
                      </button>
                      <button
                        type="button"
                        disabled={bulkUploading}
                        onClick={handleClearBulk}
                        className="px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-[#b2b6c7] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label
                        htmlFor="bulk-default-category"
                        className="block text-xs font-medium text-[#c2c6d4] mb-1.5"
                      >
                        Default Category
                      </label>
                      <select
                        id="bulk-default-category"
                        disabled={bulkUploading}
                        value={bulkDefaultCategory}
                        onChange={(e) => setBulkDefaultCategory(e.target.value)}
                        className="w-full bg-[#141621] text-xs text-white px-3 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer disabled:opacity-50"
                      >
                        {allCategories.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="bulk-default-status"
                        className="block text-xs font-medium text-[#c2c6d4] mb-1.5"
                      >
                        Default Status
                      </label>
                      <select
                        id="bulk-default-status"
                        disabled={bulkUploading}
                        value={bulkDefaultStatus}
                        onChange={(e) => setBulkDefaultStatus(e.target.value as StoryStatus)}
                        className="w-full bg-[#141621] text-xs text-white px-3 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none cursor-pointer disabled:opacity-50"
                      >
                        <option value="published">Published</option>
                        <option value="draft">Draft</option>
                      </select>
                    </div>

                    <div className="flex items-end pb-1">
                      <label className="inline-flex items-center gap-2 text-xs text-[#d5d9e6] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          disabled={bulkUploading}
                          checked={bulkSkipDuplicates}
                          onChange={(e) => setBulkSkipDuplicates(e.target.checked)}
                          className="rounded border-[#2a2e42] bg-[#141621] text-[#8d64cc]"
                        />
                        <span>Skip duplicate titles / IDs</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <input
                      ref={bulkFileInputRef}
                      id="bulk-file-input"
                      type="file"
                      accept=".json,.jsonl,.txt"
                      multiple
                      disabled={bulkUploading}
                      onChange={(e) => void handleBulkFilesChange(e)}
                      className="sr-only"
                    />
                    <label
                      htmlFor="bulk-file-input"
                      className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-white rounded-lg transition-colors ${
                        bulkUploading ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                      }`}
                    >
                      <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Choose Files (.json, .jsonl, .txt)</span>
                    </label>
                    {bulkFileLabel && (
                      <span className="text-xs text-[#9ea4b8]">{bulkFileLabel}</span>
                    )}
                  </div>

                  {bulkTxtFiles || bulkLargeFile ? (
                    <div className="bg-[#141621] border border-[#2a2e42] rounded-lg px-3.5 py-2.5 text-xs text-[#c2c6d4] flex items-center justify-between gap-3">
                      <span>
                        Loaded{' '}
                        <strong className="text-white">
                          {bulkTxtFiles
                            ? `${bulkTxtFiles.length} .txt files`
                            : bulkLargeFile?.name}
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={bulkUploading}
                        onClick={handleClearBulk}
                        className="text-[#9ea4b8] hover:text-white cursor-pointer disabled:opacity-50"
                      >
                        Remove file
                      </button>
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="bulk-json-input"
                        className="block text-xs font-medium text-[#c2c6d4] mb-1.5"
                      >
                        Paste JSON or JSONL
                      </label>
                      <textarea
                        id="bulk-json-input"
                        rows={8}
                        disabled={bulkUploading}
                        value={bulkInputText}
                        onChange={(e) => {
                          setBulkInputText(e.target.value);
                          setBulkSummary(null);
                        }}
                        placeholder='[{"title": "Story title", "category": "Drama", "chapters": [{"title": "Part 1", "content": "..."}]}]'
                        className="w-full bg-[#141621] text-xs font-mono text-white placeholder-[#6f758a] px-3.5 py-3 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none leading-relaxed resize-y disabled:opacity-50"
                      />
                    </div>
                  )}

                  {bulkParseError && (
                    <div
                      role="alert"
                      className="bg-[#2a1922] border border-[#5a293a] rounded-lg px-3.5 py-2.5 text-xs text-[#f7a8b6]"
                    >
                      {bulkParseError}
                    </div>
                  )}
                </div>

                {bulkParsed.result && (
                  <div className="bg-[#1d202e] rounded-xl p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs text-[#c2c6d4] tabular-nums space-y-1">
                        <p>
                          <strong className="text-white">{bulkParsed.result.stories.length}</strong> stories ready ·{' '}
                          <strong className="text-white">{bulkParsed.result.totalChapters}</strong> total parts
                          {bulkParsed.result.skippedCount > 0 && (
                            <>
                              {' '}
                              · <span className="text-[#f7a8b6]">{bulkParsed.result.skippedCount} skipped</span>
                            </>
                          )}
                        </p>
                        {bulkParsed.result.detectedCategories.length > 0 && (
                          <p className="text-[11px] text-[#8c92a6]">
                            Categories: {bulkParsed.result.detectedCategories.join(', ')}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        {bulkUploading ? (
                          <button
                            type="button"
                            onClick={handleStopBulkUpload}
                            className="px-4 py-2 text-xs font-medium bg-[#7f1d1d] hover:bg-[#991b1b] text-white rounded-lg cursor-pointer"
                          >
                            Stop Upload
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={bulkParsed.result.stories.length === 0}
                            onClick={() => void handleStartBulkUpload()}
                            className="px-4 py-2 text-xs font-medium bg-[#3b82f6] hover:bg-[#2563eb] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            Upload {bulkParsed.result.stories.length}{' '}
                            {bulkParsed.result.stories.length === 1 ? 'Story' : 'Stories'}
                          </button>
                        )}
                      </div>
                    </div>

                    {bulkProgress && (
                      <div className="space-y-2 bg-[#141621] border border-[#2a2e42] rounded-lg p-3.5">
                        <div className="flex items-center justify-between text-xs text-[#c2c6d4] tabular-nums">
                          <span>
                            {bulkProgress.completed} / {bulkProgress.total} processed
                            {bulkProgress.currentTitle ? ` · ${bulkProgress.currentTitle}` : ''}
                          </span>
                          <span>
                            {bulkProgress.total > 0
                              ? Math.round((bulkProgress.completed / bulkProgress.total) * 100)
                              : 0}
                            %
                          </span>
                        </div>
                        <progress
                          aria-label="Bulk upload progress"
                          value={bulkProgress.completed}
                          max={Math.max(1, bulkProgress.total)}
                          className="block w-full h-1.5 rounded-full overflow-hidden bg-[#23273a] [&::-webkit-progress-bar]:bg-[#23273a] [&::-webkit-progress-value]:bg-[#3b82f6] [&::-moz-progress-bar]:bg-[#3b82f6]"
                        />
                        <p className="text-[11px] text-[#8c92a6] tabular-nums">
                          Uploaded: {bulkProgress.uploaded} · Skipped: {bulkProgress.skipped} · Failed:{' '}
                          {bulkProgress.failed}
                          {bulkProgress.createdCategories.length > 0
                            ? ` · New categories: ${bulkProgress.createdCategories.join(', ')}`
                            : ''}
                        </p>
                      </div>
                    )}

                    {bulkParsed.result.skippedReasons.length > 0 && (
                      <div className="bg-[#141621] border border-[#2a2e42] rounded-lg p-3 space-y-1">
                        <p className="text-[11px] font-medium text-[#f7a8b6]">Skipped input items:</p>
                        {bulkParsed.result.skippedReasons.slice(0, 5).map((reason, idx) => (
                          <p key={idx} className="text-[11px] text-[#9ea4b8]">
                            {reason}
                          </p>
                        ))}
                      </div>
                    )}

                    {bulkParsed.result.stories.length > 0 && (
                      <div className="divide-y divide-[#282c3f] border border-[#282c3f] rounded-lg bg-[#141621]">
                        {bulkParsed.result.stories.slice(0, 8).map((item, idx) => (
                          <div
                            key={`${item.title}-${idx}`}
                            className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                          >
                            <span className="text-white truncate">{item.title}</span>
                            <span className="text-[11px] text-[#8c92a6] shrink-0 tabular-nums">
                              {item.category} · {item.status} · {item.chapters.length}{' '}
                              {item.chapters.length === 1 ? 'part' : 'parts'}
                            </span>
                          </div>
                        ))}
                        {bulkParsed.result.stories.length > 8 && (
                          <div className="px-3.5 py-2 text-[11px] text-[#8c92a6]">
                            + {bulkParsed.result.stories.length - 8} more stories
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {bulkSummary && bulkSummary.failureMessages.length > 0 && (
                  <div className="bg-[#2a1922] border border-[#5a293a] rounded-xl p-4 space-y-1.5">
                    <p className="text-xs font-medium text-[#f7a8b6]">
                      Upload issues ({bulkSummary.failureMessages.length}):
                    </p>
                    {bulkSummary.failureMessages.slice(0, 6).map((msg, idx) => (
                      <p key={idx} className="text-[11px] text-[#f7c8d0] break-words">
                        {msg}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            ) : activeTab === 'categories' ? (
              /* Categories Manager Tab */
              <section className="max-w-3xl space-y-6">
                <form
                  onSubmit={(e) => void handleCreateCategory(e)}
                  className="bg-[#1d202e] rounded-xl p-5 flex flex-col sm:flex-row gap-3"
                >
                  <label htmlFor="new-category-name" className="sr-only">
                    New custom category name
                  </label>
                  <input
                    id="new-category-name"
                    type="text"
                    maxLength={BLUEPRINT_LIMITS.CATEGORY_MAX}
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    placeholder="Add a custom category (e.g., Historical, Horror, Sinhala)..."
                    className="flex-1 bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={creatingCategory}
                    className="px-4 py-2.5 text-xs font-medium bg-[#8d64cc] hover:bg-[#7d54be] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    {creatingCategory ? 'Adding...' : 'Add Category'}
                  </button>
                </form>

                {/* Custom Categories */}
                <div className="bg-[#1d202e] rounded-xl p-5">
                  <h2 className="text-sm font-semibold text-white">
                    Custom Categories ({customCategories.length})
                  </h2>
                  {customCategories.length === 0 ? (
                    <p className="mt-3 text-xs text-[#9ea4b8]">
                      No custom categories added yet. Create one above to make it selectable across
                      all stories and the sidebar filter.
                    </p>
                  ) : (
                    <div className="mt-4 divide-y divide-[#282c3f]">
                      {customCategories.map((cat) => {
                        const storyCount = allStories.filter((s) => s.category === cat.name).length;
                        const isEditing = editingCategoryId === cat.id;
                        return (
                          <div
                            key={cat.id}
                            className="py-3 flex flex-wrap items-center justify-between gap-3"
                          >
                            {isEditing ? (
                              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                                <input
                                  type="text"
                                  maxLength={BLUEPRINT_LIMITS.CATEGORY_MAX}
                                  value={editingCategoryName}
                                  onChange={(e) => setEditingCategoryName(e.target.value)}
                                  className="flex-1 bg-[#141621] text-xs text-white px-3 py-1.5 rounded-lg border border-[#8d64cc] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleSaveCategoryRename(cat.id)}
                                  className="px-3 py-1.5 text-xs font-medium bg-[#3b82f6] text-white rounded-lg cursor-pointer"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCategoryId(null);
                                    setEditingCategoryName('');
                                  }}
                                  className="px-3 py-1.5 text-xs text-[#b2b6c7] bg-[#141621] rounded-lg cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <div>
                                <p className="text-sm font-medium text-white">{cat.name}</p>
                                <p className="text-[11px] text-[#8c92a6] tabular-nums">
                                  {storyCount} {storyCount === 1 ? 'story' : 'stories'}
                                </p>
                              </div>
                            )}

                            {!isEditing && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCategoryId(cat.id);
                                    setEditingCategoryName(cat.name);
                                  }}
                                  className="px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#25293b] text-[#e6e9f2] rounded-lg cursor-pointer"
                                >
                                  Rename
                                </button>
                                {confirmDeleteCatId === cat.id ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteCategory(cat.id)}
                                      className="px-2.5 py-1.5 text-xs font-medium bg-[#7f1d1d] text-white rounded-lg cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteCatId(null)}
                                      className="px-2.5 py-1.5 text-xs text-[#b2b6c7] bg-[#141621] rounded-lg cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCatId(cat.id)}
                                    className="px-3 py-1.5 text-xs font-medium bg-[#141621] hover:bg-[#2e1b24] text-[#f28b9c] rounded-lg cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Built-in Categories */}
                <div className="bg-[#1d202e] rounded-xl p-5">
                  <h2 className="text-sm font-semibold text-white">Default Categories</h2>
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {STORY_CATEGORIES.map((cat) => {
                      const count = allStories.filter((s) => s.category === cat).length;
                      return (
                        <div
                          key={cat}
                          className="bg-[#141621] border border-[#262a3d] rounded-lg px-3 py-2.5"
                        >
                          <p className="text-xs font-medium text-white truncate">{cat}</p>
                          <p className="mt-0.5 text-[11px] text-[#8c92a6] tabular-nums">
                            {count} {count === 1 ? 'story' : 'stories'}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            ) : (
              /* SEO Keywords & Metadata Slot */
              <section className="max-w-3xl">
                <form
                  onSubmit={(e) => void handleSaveSeo(e)}
                  noValidate
                  className="bg-[#1d202e] rounded-xl p-6 space-y-5"
                >
                  <div>
                    <h2 className="text-base font-semibold text-white">
                      Site SEO Keywords &amp; Meta Tags
                    </h2>
                    <p className="mt-1 text-xs text-[#9ea4b8]">
                      Enter your SEO keywords separated by commas. Saving updates Firestore settings
                      and applies the keywords live to the site&apos;s{' '}
                      <code className="text-[#d5d9e6]">&lt;meta name=&quot;keywords&quot;&gt;</code>,{' '}
                      <code className="text-[#d5d9e6]">&lt;title&gt;</code>, and description tags.
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="admin-seo-keywords" className="text-xs font-medium text-[#c2c6d4]">
                        SEO Keywords (Comma-Separated)
                      </label>
                      <span className="text-xs text-[#8c92a6] tabular-nums">
                        {parsedSeoKeywordList.length}{' '}
                        {parsedSeoKeywordList.length === 1 ? 'keyword' : 'keywords'} ·{' '}
                        {seoKeywordsInput.length}/{BLUEPRINT_LIMITS.SEO_KEYWORDS_MAX}
                      </span>
                    </div>
                    <textarea
                      id="admin-seo-keywords"
                      rows={5}
                      maxLength={BLUEPRINT_LIMITS.SEO_KEYWORDS_MAX}
                      value={seoKeywordsInput}
                      onChange={(e) => setSeoKeywordsInput(e.target.value)}
                      placeholder="walkathawa, sinhala katha, සිංහල කතා, new stories, ..."
                      className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-3 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none leading-relaxed resize-y"
                    />
                  </div>

                  {parsedSeoKeywordList.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-[#9ea4b8] mb-2">
                        Parsed Keywords Preview ({parsedSeoKeywordList.length})
                      </p>
                      <div className="bg-[#141621] border border-[#262a3d] rounded-lg p-3 flex flex-wrap gap-1.5 max-h-44 overflow-y-auto">
                        {parsedSeoKeywordList.map((kw) => (
                          <span
                            key={kw}
                            className="px-2.5 py-1 text-xs bg-[#1d202e] text-[#d5d9e6] border border-[#2d3248] rounded-md"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="admin-seo-title" className="text-xs font-medium text-[#c2c6d4]">
                        Site Title (&lt;title&gt; &amp; og:title)
                      </label>
                      <span className="text-xs text-[#8c92a6] tabular-nums">
                        {seoTitle.length}/{BLUEPRINT_LIMITS.SEO_TITLE_MAX}
                      </span>
                    </div>
                    <input
                      id="admin-seo-title"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.SEO_TITLE_MAX}
                      value={seoTitle}
                      onChange={(e) => setSeoTitle(e.target.value)}
                      placeholder="walkathawa — Sinhala & English Stories"
                      className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="admin-seo-description" className="text-xs font-medium text-[#c2c6d4]">
                        Meta Description (&lt;meta name=&quot;description&quot;&gt;)
                      </label>
                      <span className="text-xs text-[#8c92a6] tabular-nums">
                        {seoDescription.length}/{BLUEPRINT_LIMITS.SEO_DESCRIPTION_MAX}
                      </span>
                    </div>
                    <textarea
                      id="admin-seo-description"
                      rows={3}
                      maxLength={BLUEPRINT_LIMITS.SEO_DESCRIPTION_MAX}
                      value={seoDescription}
                      onChange={(e) => setSeoDescription(e.target.value)}
                      placeholder="Enter site meta description..."
                      className="w-full bg-[#141621] text-sm text-white placeholder-[#7f859b] px-3.5 py-2.5 rounded-lg border border-[#2a2e42] focus:border-[#8d64cc] focus:outline-none resize-y"
                    />
                  </div>

                  <div className="flex items-center justify-end pt-2">
                    <button
                      type="submit"
                      disabled={savingSeo}
                      className="px-5 py-2.5 text-xs font-medium bg-[#3b82f6] hover:bg-[#2563eb] text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {savingSeo ? 'Saving SEO...' : 'Save & Apply SEO Keywords'}
                    </button>
                  </div>
                </form>

                <div className="mt-6 bg-[#1d202e] rounded-xl p-6 space-y-3">
                  <h2 className="text-sm font-semibold text-white">
                    Google Search Console Indexing Files
                  </h2>
                  <p className="text-xs text-[#9ea4b8]">
                    Submit the sitemap URL below in Google Search Console under Indexing &gt;
                    Sitemaps. It updates automatically as stories are published.
                  </p>
                  <div className="space-y-2 pt-1 text-xs">
                    <div className="flex items-center justify-between gap-3 bg-[#141621] border border-[#262a3d] rounded-lg px-3.5 py-2.5">
                      <span className="text-[#9ea4b8]">Sitemap XML</span>
                      <a
                        href="/sitemap.xml"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#60a5fa] hover:underline break-all"
                      >
                        {`${DEFAULT_PUBLIC_SITE_URL}/sitemap.xml`}
                      </a>
                    </div>
                    <div className="flex items-center justify-between gap-3 bg-[#141621] border border-[#262a3d] rounded-lg px-3.5 py-2.5">
                      <span className="text-[#9ea4b8]">Site Map Page</span>
                      <a
                        href="/sitemap"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#60a5fa] hover:underline break-all"
                      >
                        {`${DEFAULT_PUBLIC_SITE_URL}/sitemap`}
                      </a>
                    </div>
                    <div className="flex items-center justify-between gap-3 bg-[#141621] border border-[#262a3d] rounded-lg px-3.5 py-2.5">
                      <span className="text-[#9ea4b8]">Robots.txt</span>
                      <a
                        href="/robots.txt"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[#60a5fa] hover:underline break-all"
                      >
                        {`${DEFAULT_PUBLIC_SITE_URL}/robots.txt`}
                      </a>
                    </div>
                  </div>
                  <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] text-[#8c92a6] tabular-nums">
                      {allStories.filter((s) => s.status === 'published').length} published stories
                      indexed
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const txt = buildRobotsTxt(DEFAULT_PUBLIC_SITE_URL);
                          const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = 'robots.txt';
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          URL.revokeObjectURL(url);
                          setAdminNotice('Downloaded robots.txt.');
                        }}
                        className="px-3.5 py-2 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer"
                      >
                        Download robots.txt
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const published = allStories
                            .filter((s) => s.status === 'published')
                            .map((s) => ({
                              id: s.id,
                              category: s.category,
                              updatedAt: s.updatedAtMs,
                            }));
                          const entries = buildSitemapEntries({
                            origin: DEFAULT_PUBLIC_SITE_URL,
                            stories: published,
                            categories: allCategories,
                          });
                          const xml = buildSitemapXml(entries);
                          const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = 'sitemap.xml';
                          document.body.appendChild(link);
                          link.click();
                          document.body.removeChild(link);
                          URL.revokeObjectURL(url);
                          setAdminNotice(
                            `Downloaded sitemap.xml (${entries.length} URLs including ${published.length} published stories).`
                          );
                        }}
                        className="px-3.5 py-2 text-xs font-medium bg-[#141621] hover:bg-[#25293b] border border-[#2d3248] text-[#e6e9f2] rounded-lg transition-colors cursor-pointer"
                      >
                        Download sitemap.xml
                      </button>
                    </div>
                  </div>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
