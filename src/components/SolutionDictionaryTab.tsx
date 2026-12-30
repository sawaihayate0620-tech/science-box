/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * 📖 典型解法インデックス辞典 (Solution Dictionary Tab)
 * 「マイ経験則ノート」と機能的に完全同一（カタログ一覧＆フォーカス2ペイン、ピン留め、
 * 検索・単元フィルター、Markdown＋KaTeX数式編集、写真・答案添付、関連過去問リンク、
 * 外部AI対話・検証ログ）、ただしデータと用途は完全に分離して使い分ける専用タブ。
 */

import { recordRemovedRelatedLink, recordAddedRelatedLink } from '../lib/deletedIds';
import React, { useState, useMemo, useRef, useEffect, useCallback, useDeferredValue, memo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  Plus, 
  Search, 
  BookOpen, 
  Sparkles, 
  Trash2, 
  Camera, 
  ExternalLink, 
  Check, 
  CheckCircle2, 
  X, 
  Link2, 
  Tag, 
  Calendar, 
  Edit3, 
  Eye, 
  Columns, 
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Maximize2,
  FileText,
  Pin,
  Bookmark,
  Layers,
  CheckSquare,
  Target,
  AlertTriangle,
  Lightbulb,
  LayoutGrid,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { SolutionTheme, MathProblem, ProblemFolder, FilePayload } from '../types';
import { RenderMarkdown } from '../lib/math';
import { compressAndResizeImage } from '../lib/imageUtils';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import { composeSolutionMarkdown, extractSolutionFromMarkdown } from '../lib/solutionMarkdownUtils';
import { ProblemPickerModal } from './ProblemPickerModal';
import { SolutionDictChatSection } from './SolutionDictChatSection';
import { SearchInputBar } from './SearchInputBar';

interface SolutionDictionaryTabProps {
  themes: SolutionTheme[];
  problems: MathProblem[];
  folders?: ProblemFolder[];
  activeThemeId?: string | null;
  onSelectTheme?: (id: string | null) => void;
  onSaveTheme?: (theme: SolutionTheme) => void;
  onDeleteTheme?: (id: string) => void;
  onCreateNewTheme?: (prefilledProblemId?: string) => void;
  onOpenProblem?: (problemId: string) => void;
  onSelectProblem?: (problemId: string) => void; // alias for onOpenProblem
  onOpenLightbox?: (imageUrl: string, title: string) => void;
  tags?: string[];
  onAddThemeExchange?: (
    themeId: string,
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: any,
    questionType?: any
  ) => void;
  onDeleteThemeMessage?: (themeId: string, messageId: string) => void;
  onEditThemeMessage?: (themeId: string, messageId: string, newText: string) => void;
  onClearThemeHistory?: (themeId: string) => void;
  onMigrateToCrossNote?: (theme: SolutionTheme, action: 'copy' | 'move') => void;

  // Backward compatibility
  onAddTheme?: (theme: Omit<SolutionTheme, 'id' | 'createdAt' | 'updatedAt'>) => SolutionTheme;
  onUpdateTheme?: (theme: SolutionTheme) => void;
}

export const SOLUTION_DICT_SEARCH_STORAGE_KEY = 'science_solution_dict_search';
export const SOLUTION_DICT_CAT_STORAGE_KEY = 'science_solution_dict_category';
export const SOLUTION_DICT_CATS_STORAGE_KEY = 'science_solution_dict_categories';
export const SOLUTION_DICT_PINNED_STORAGE_KEY = 'science_solution_dict_pinned_ids';
export const SOLUTION_DICT_DISPLAY_MODE_STORAGE_KEY = 'science_solution_dict_display_mode';
export const SOLUTION_DICT_SIDEBAR_COLLAPSED_KEY = 'science_solution_dict_sidebar_collapsed';

/**
 * Extracts up to 3 tags safely from a SolutionTheme
 */
export function getSolutionThemeTags(theme?: SolutionTheme | null): string[] {
  if (!theme) return [];
  if (Array.isArray(theme.categories) && theme.categories.length > 0) {
    const valid = theme.categories.filter((t) => typeof t === 'string' && t.trim().length > 0);
    if (valid.length > 0) return valid.slice(0, 3);
  }
  if (theme.category) {
    const parsed = parseProblemFields(theme.category);
    if (parsed.length > 0) return parsed.slice(0, 3);
  }
  return ['全般'];
}

const CORE_CATEGORIES = [
  'すべて',
  '全般',
  '微積分',
  '確率',
  '整数',
  '数列',
  '極限',
  'ベクトル',
  '不等式・証明',
  '二次曲線',
  '複素数平面',
  'その他'
];

export default memo(function SolutionDictionaryTab({
  themes = [],
  problems = [],
  folders = [],
  activeThemeId,
  onSelectTheme,
  onSaveTheme,
  onDeleteTheme,
  onCreateNewTheme,
  onOpenProblem,
  onSelectProblem,
  onOpenLightbox,
  tags = [],
  onAddThemeExchange,
  onDeleteThemeMessage,
  onEditThemeMessage,
  onClearThemeHistory,
  onMigrateToCrossNote,
  onAddTheme,
  onUpdateTheme,
}: SolutionDictionaryTabProps) {
  // Migration state to convert Solution Theme to Cross Note
  const [migratingTheme, setMigratingTheme] = useState<SolutionTheme | null>(null);

  // Effective problem open handler
  const handleOpenProblem = useCallback((problemId: string) => {
    if (onOpenProblem) {
      onOpenProblem(problemId);
    } else if (onSelectProblem) {
      onSelectProblem(problemId);
    }
  }, [onOpenProblem, onSelectProblem]);

  // Search query state
  const [searchQuery, setSearchQuery] = useState(() => {
    try {
      return sessionStorage.getItem(SOLUTION_DICT_SEARCH_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  const deferredSearchQuery = useDeferredValue(searchQuery);

  // Selected Unit / Category filter
  const [selectedCategory, setSelectedCategory] = useState<string>(() => {
    try {
      const saved = sessionStorage.getItem(SOLUTION_DICT_CAT_STORAGE_KEY);
      if (saved && CORE_CATEGORIES.includes(saved)) return saved;
      const savedList = sessionStorage.getItem(SOLUTION_DICT_CATS_STORAGE_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed[0];
      }
    } catch (_) {}
    return 'すべて';
  });

  // Display Mode: 'catalog' (All-in-one Cards Grid) vs 'focus' (2-pane split view)
  const [displayMode, setDisplayMode] = useState<'catalog' | 'focus'>(() => {
    try {
      const saved = sessionStorage.getItem(SOLUTION_DICT_DISPLAY_MODE_STORAGE_KEY);
      if (saved === 'catalog' || saved === 'focus') return saved;
    } catch (_) {}
    return 'focus';
  });

  // 解法一覧ドロワーの開閉（v153: 常時表示の左列をやめ、右端のボタンで開く画面にした）
  const [isListOpen, setIsListOpen] = useState(false);
  const handleOpenList = () => setIsListOpen(true);
  const handleCloseList = () => setIsListOpen(false);

  // Pinned Theme IDs
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(SOLUTION_DICT_PINNED_STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });

  // Internal active theme id if uncontrolled
  const [internalActiveId, setInternalActiveId] = useState<string | null>(null);
  const currentActiveId = activeThemeId !== undefined ? activeThemeId : internalActiveId;

  const handleSelectTheme = useCallback((id: string | null) => {
    if (onSelectTheme) {
      onSelectTheme(id);
    } else {
      setInternalActiveId(id);
    }
  }, [onSelectTheme]);

  // Editing state for active theme
  const [isEditing, setIsEditing] = useState(false);
  const [editingDraft, setEditingDraft] = useState<SolutionTheme | null>(null);

  // Editor sub-mode ('edit' | 'split' | 'preview')
  const [editorViewMode, setEditorViewMode] = useState<'edit' | 'split' | 'preview'>('split');
  // Editor input type: 'structured' (slots) vs 'free' (Markdown textarea)
  const [editorInputType, setEditorInputType] = useState<'structured' | 'free'>('structured');
  const [saveToast, setSaveToast] = useState(false);
  const [tagWarning, setTagWarning] = useState<string | null>(null);
  const [customTagInput, setCustomTagInput] = useState('');

  // Structured slots state for active editing
  const [slotOverview, setSlotOverview] = useState('');
  const [slotAlgorithm, setSlotAlgorithm] = useState('');
  const [slotBranches, setSlotBranches] = useState('');
  const [slotTraps, setSlotTraps] = useState('');

  // Problem Picker Modal state
  const [isProblemPickerOpen, setIsProblemPickerOpen] = useState(false);

  // Mobile navigation state
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Active theme lookup
  const activeTheme = useMemo(() => {
    return themes.find((t) => t.id === currentActiveId) || null;
  }, [themes, currentActiveId]);

  // Auto-select first theme if none selected on desktop
  useEffect(() => {
    if (!currentActiveId && themes.length > 0) {
      const firstPinned = themes.find((t) => pinnedIds.includes(t.id));
      const target = firstPinned || themes[0];
      if (target) {
        handleSelectTheme(target.id);
      }
    }
  }, [currentActiveId, themes, pinnedIds, handleSelectTheme]);

  // When switching themes, reset to Reader View
  const handleSelectThemeWithReset = useCallback((id: string) => {
    handleSelectTheme(id);
    setIsEditing(false);
    setMobileView('detail');
    setIsListOpen(false);
  }, [handleSelectTheme]);

  // Toggle pin
  const handleTogglePin = useCallback((id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((p) => p !== id) : [id, ...prev];
      try {
        localStorage.setItem(SOLUTION_DICT_PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  }, []);

  // Category filter handler
  const handleSelectCategory = (cat: string) => {
    setSelectedCategory(cat);
    try {
      if (cat === 'すべて') {
        sessionStorage.removeItem(SOLUTION_DICT_CAT_STORAGE_KEY);
        sessionStorage.removeItem(SOLUTION_DICT_CATS_STORAGE_KEY);
      } else {
        sessionStorage.setItem(SOLUTION_DICT_CAT_STORAGE_KEY, cat);
        sessionStorage.setItem(SOLUTION_DICT_CATS_STORAGE_KEY, JSON.stringify([cat]));
      }
    } catch (_) {}
  };

  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    setSearchQuery(trimmed);
    try {
      if (trimmed) {
        sessionStorage.setItem(SOLUTION_DICT_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(SOLUTION_DICT_SEARCH_STORAGE_KEY);
      }
    } catch (_) {}
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    try {
      sessionStorage.removeItem(SOLUTION_DICT_SEARCH_STORAGE_KEY);
    } catch (_) {}
  };

  // Category counts
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { すべて: themes.length };
    CORE_CATEGORIES.forEach((cat) => {
      if (cat !== 'すべて') counts[cat] = 0;
    });

    themes.forEach((theme) => {
      const themeTags = getSolutionThemeTags(theme);
      let matchedAny = false;
      themeTags.forEach((tag) => {
        if (counts[tag] !== undefined) {
          counts[tag]++;
          matchedAny = true;
        }
      });
      if (!matchedAny && counts['その他'] !== undefined) {
        counts['その他']++;
      }
    });

    return counts;
  }, [themes]);

  // Combined categories from problem tags + existing theme categories
  const allCategoryOptions = useMemo(() => {
    const set = new Set<string>(CORE_CATEGORIES.filter((c) => c !== 'すべて'));
    tags.forEach((t) => set.add(t));
    problems.forEach((p) => {
      parseProblemFields(p.field).forEach((t) => set.add(t));
    });
    themes.forEach((t) => {
      getSolutionThemeTags(t).forEach((tag) => set.add(tag));
    });
    return Array.from(set);
  }, [tags, problems, themes]);

  // Filter themes based on Category & Search Query
  const filteredThemes = useMemo(() => {
    return themes.filter((theme) => {
      // 1. Category check
      if (selectedCategory !== 'すべて') {
        const themeTags = getSolutionThemeTags(theme);
        if (selectedCategory === 'その他') {
          const isStandard = themeTags.some((t) => CORE_CATEGORIES.includes(t) && t !== 'その他');
          if (isStandard && !themeTags.includes('その他')) return false;
        } else if (!themeTags.includes(selectedCategory)) {
          return false;
        }
      }

      // 2. Search Query check
      if (deferredSearchQuery.trim()) {
        const q = deferredSearchQuery.toLowerCase();
        const titleStr = (theme.title || theme.themeTitle || '').toLowerCase();
        const contentStr = (theme.content || '').toLowerCase();
        const tagsStr = getSolutionThemeTags(theme).join(' ').toLowerCase();
        const overviewStr = (theme.questionOverview || '').toLowerCase();
        const algoStr = (theme.algorithmFlow || '').toLowerCase();

        return (
          titleStr.includes(q) ||
          contentStr.includes(q) ||
          tagsStr.includes(q) ||
          overviewStr.includes(q) ||
          algoStr.includes(q)
        );
      }

      return true;
    });
  }, [themes, selectedCategory, deferredSearchQuery]);

  // Separate Pinned and Unpinned for Focus list
  const { pinnedThemes, unpinnedThemes } = useMemo(() => {
    const pinned: SolutionTheme[] = [];
    const unpinned: SolutionTheme[] = [];

    filteredThemes.forEach((t) => {
      if (pinnedIds.includes(t.id)) {
        pinned.push(t);
      } else {
        unpinned.push(t);
      }
    });

    return { pinnedThemes: pinned, unpinnedThemes: unpinned };
  }, [filteredThemes, pinnedIds]);

  // Initialize editing draft when entering edit mode
  const handleStartEdit = useCallback(() => {
    if (!activeTheme) return;
    setEditingDraft({ ...activeTheme });

    // Extract structured slots
    const slots = extractSolutionFromMarkdown(activeTheme.content || '');
    setSlotOverview(slots.questionOverview || activeTheme.questionOverview || '');
    setSlotAlgorithm(slots.algorithmFlow || activeTheme.algorithmFlow || '');
    setSlotBranches(slots.typeBranches || activeTheme.typeBranches || '');
    setSlotTraps(slots.pointAndTraps || activeTheme.pointAndTraps || '');

    setIsEditing(true);
    setMobileView('detail');
  }, [activeTheme]);

  // Create new theme and enter edit mode
  const handleCreateNew = useCallback(() => {
    if (onCreateNewTheme) {
      onCreateNewTheme();
      setIsEditing(true);
      setMobileView('detail');
    } else {
      const newTheme: SolutionTheme = {
        id: `st_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: '',
        content: '',
        category: '全般',
        categories: ['全般'],
        attachedFile: null,
        relatedProblemIds: [],
        chatHistory: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      if (onSaveTheme) {
        onSaveTheme(newTheme);
      } else if (onAddTheme) {
        onAddTheme(newTheme);
      }
      handleSelectTheme(newTheme.id);
      setEditingDraft(newTheme);
      setSlotOverview('');
      setSlotAlgorithm('');
      setSlotBranches('');
      setSlotTraps('');
      setIsEditing(true);
      setMobileView('detail');
    }
  }, [onCreateNewTheme, onSaveTheme, onAddTheme, handleSelectTheme]);

  // Update draft field helper
  const handleUpdateDraft = useCallback((patch: Partial<SolutionTheme>) => {
    setEditingDraft((prev) => (prev ? { ...prev, ...patch } : null));
  }, []);

  // Tag toggle / add / remove handlers (up to 3 tags)
  const handleToggleTag = useCallback(
    (tag: string) => {
      if (!editingDraft) return;
      setTagWarning(null);
      const trimmed = tag.trim();
      if (!trimmed) return;
      const currentTags = getSolutionThemeTags(editingDraft);
      if (currentTags.includes(trimmed)) {
        const updated = currentTags.filter((t) => t !== trimmed);
        const finalTags = updated.length > 0 ? updated : ['全般'];
        handleUpdateDraft({
          category: serializeProblemFields(finalTags),
          categories: finalTags,
        });
      } else {
        if (currentTags.length >= 3) {
          setTagWarning('分野タグは最大3つまで選択できます。別のタグを解除してください。');
          return;
        }
        const updated = [...currentTags.filter((t) => t !== '全般' || trimmed === '全般'), trimmed];
        handleUpdateDraft({
          category: serializeProblemFields(updated),
          categories: updated,
        });
      }
    },
    [editingDraft, handleUpdateDraft]
  );

  const handleRemoveTag = useCallback(
    (tagToRemove: string) => {
      if (!editingDraft) return;
      setTagWarning(null);
      const currentTags = getSolutionThemeTags(editingDraft);
      const updated = currentTags.filter((t) => t !== tagToRemove);
      const finalTags = updated.length > 0 ? updated : ['全般'];
      handleUpdateDraft({
        category: serializeProblemFields(finalTags),
        categories: finalTags,
      });
    },
    [editingDraft, handleUpdateDraft]
  );

  const handleAddCustomTag = useCallback(() => {
    if (!editingDraft || !customTagInput.trim()) return;
    const trimmed = customTagInput.trim();
    const currentTags = getSolutionThemeTags(editingDraft);
    if (currentTags.includes(trimmed)) {
      setCustomTagInput('');
      return;
    }
    if (currentTags.length >= 3) {
      setTagWarning('分野タグは最大3つまで選択できます。別のタグを解除してください。');
      return;
    }
    const updated = [...currentTags.filter((t) => t !== '全般' || trimmed === '全般'), trimmed];
    handleUpdateDraft({
      category: serializeProblemFields(updated),
      categories: updated,
    });
    setCustomTagInput('');
  }, [editingDraft, customTagInput, handleUpdateDraft]);

  // Insert LaTeX formula snippet into content textarea
  const handleInsertMathSnippet = useCallback((snippet: string) => {
    if (editorInputType === 'structured') {
      setSlotAlgorithm((prev) => prev ? `${prev}\n${snippet}` : snippet);
      return;
    }

    const textarea = contentTextareaRef.current;
    if (!textarea || !editingDraft) {
      handleUpdateDraft({ content: editingDraft?.content ? `${editingDraft.content}\n${snippet}` : snippet });
      return;
    }

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const currentText = editingDraft.content || '';
    const newText = currentText.substring(0, start) + snippet + currentText.substring(end);
    handleUpdateDraft({ content: newText });

    setTimeout(() => {
      textarea.focus();
      const cursor = start + snippet.length;
      textarea.setSelectionRange(cursor, cursor);
    }, 0);
  }, [editorInputType, editingDraft, handleUpdateDraft]);

  // Handle Photo / Image Upload
  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingDraft) return;

    try {
      const payload = await compressAndResizeImage(file, file.name || 'solution_note.jpg', 1200, 0.8);
      handleUpdateDraft({ attachedFile: payload });
    } catch (err) {
      console.error('Failed to process image attachment:', err);
      alert('画像の読み込みに失敗しました。');
    } finally {
      if (e.target) e.target.value = '';
    }
  };

  // Remove photo
  const handleRemovePhoto = () => {
    if (!editingDraft) return;
    handleUpdateDraft({ attachedFile: null });
  };

  // Save changes
  const handleSaveDraft = () => {
    if (!editingDraft) return;

    let finalContent = editingDraft.content || '';
    if (editorInputType === 'structured') {
      finalContent = composeSolutionMarkdown({
        questionOverview: slotOverview,
        algorithmFlow: slotAlgorithm,
        typeBranches: slotBranches,
        pointAndTraps: slotTraps,
      });
    }

    const title = (editingDraft.title || editingDraft.themeTitle || '無題の解法').trim();
    const finalTags = getSolutionThemeTags(editingDraft);

    const savedTheme: SolutionTheme = {
      ...editingDraft,
      title,
      themeTitle: title,
      content: finalContent,
      categories: finalTags,
      category: serializeProblemFields(finalTags),
      updatedAt: new Date().toISOString(),
      questionOverview: slotOverview,
      algorithmFlow: slotAlgorithm,
      typeBranches: slotBranches,
      pointAndTraps: slotTraps,
    };

    // 関連問題の付け外しを墓標に残す（解除が他端末から復活しない。v290）
    if (activeTheme && activeTheme.id === savedTheme.id) {
      const prevLinks = new Set(activeTheme.relatedProblemIds || []);
      const nextLinks = new Set(savedTheme.relatedProblemIds || []);
      for (const pid of prevLinks) {
        if (!nextLinks.has(pid)) recordRemovedRelatedLink(savedTheme.id, pid);
      }
      for (const pid of nextLinks) {
        if (!prevLinks.has(pid)) recordAddedRelatedLink(savedTheme.id, pid);
      }
    }

    if (onSaveTheme) {
      onSaveTheme(savedTheme);
    } else if (onUpdateTheme) {
      onUpdateTheme(savedTheme);
    }

    setSaveToast(true);
    setTimeout(() => {
      setSaveToast(false);
      setIsEditing(false);
    }, 600);
  };

  // Cancel edit
  const handleCancelEdit = () => {
    setIsEditing(false);
    setEditingDraft(null);
  };

  // Delete theme with confirmation
  const handleDeleteActiveTheme = async () => {
    if (!activeTheme) return;
    const title = activeTheme.title || activeTheme.themeTitle || 'この解法';
    if (!await confirmDialog({ message: `「${title}」を解法辞典から削除してもよろしいですか？`, confirmText: '削除する', danger: true })) return;

    if (onDeleteTheme) {
      onDeleteTheme(activeTheme.id);
    }
    setIsEditing(false);
    setEditingDraft(null);
  };

  // Linked problems for active theme
  const linkedProblems = useMemo(() => {
    if (!activeTheme || !activeTheme.relatedProblemIds) return [];
    return problems.filter((p) => activeTheme.relatedProblemIds.includes(p.id));
  }, [activeTheme, problems]);

  // AI Chat Handlers
  const handleChatAddExchange = useCallback((
    question: string,
    aiResponse: string,
    aiModelName?: string,
    attachedFile?: any,
    questionType?: any
  ) => {
    if (!activeTheme || !onAddThemeExchange) return;
    onAddThemeExchange(activeTheme.id, question, aiResponse, aiModelName, attachedFile, questionType);
  }, [activeTheme, onAddThemeExchange]);

  const handleChatDeleteMessage = useCallback((messageId: string) => {
    if (!activeTheme || !onDeleteThemeMessage) return;
    onDeleteThemeMessage(activeTheme.id, messageId);
  }, [activeTheme, onDeleteThemeMessage]);

  const handleChatEditMessage = useCallback((messageId: string, newText: string) => {
    if (!activeTheme || !onEditThemeMessage) return;
    onEditThemeMessage(activeTheme.id, messageId, newText);
  }, [activeTheme, onEditThemeMessage]);

  const handleChatClearHistory = useCallback(() => {
    if (!activeTheme || !onClearThemeHistory) return;
    onClearThemeHistory(activeTheme.id);
  }, [activeTheme, onClearThemeHistory]);

  const activeThemeTags = useMemo(() => {
    return isEditing && editingDraft
      ? getSolutionThemeTags(editingDraft)
      : getSolutionThemeTags(activeTheme);
  }, [isEditing, editingDraft, activeTheme]);

  const livePreviewContent = useMemo(() => {
    if (editorInputType === 'structured') {
      return composeSolutionMarkdown({
        questionOverview: slotOverview,
        algorithmFlow: slotAlgorithm,
        typeBranches: slotBranches,
        pointAndTraps: slotTraps,
      });
    }
    return editingDraft?.content || '';
  }, [editorInputType, slotOverview, slotAlgorithm, slotBranches, slotTraps, editingDraft?.content]);

  return (
    <div className="flex-1 w-full p-2 sm:p-4 lg:px-6 flex flex-col h-full min-h-[calc(100vh-65px)]">
      
      {/* 1. Top Header with Mode Switcher & Actions */}
      <div className="mb-3 bg-white border border-slate-200/90 rounded-xl px-3.5 py-2 shadow-2xs flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <PixelIcon name="solutionDict" size={24} tile />
          <div className="flex items-baseline gap-2 min-w-0">
            <h2 className="text-base font-black text-slate-900 tracking-tight shrink-0">解法インデックス辞典</h2>
            <span className="text-xs font-bold text-slate-500">
              全{themes.length}件の定石
            </span>
          </div>
        </div>

        {/* Display Mode Toggle & New Theme Button */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setDisplayMode('catalog');
                try {
                  sessionStorage.setItem(SOLUTION_DICT_DISPLAY_MODE_STORAGE_KEY, 'catalog');
                } catch (_) {}
              }}
              className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                displayMode === 'catalog'
                  ? 'bg-white text-amber-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>📑 全件カタログ一覧</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setDisplayMode('focus');
                try {
                  sessionStorage.setItem(SOLUTION_DICT_DISPLAY_MODE_STORAGE_KEY, 'focus');
                } catch (_) {}
              }}
              className={`px-3 py-1.5 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                displayMode === 'focus'
                  ? 'bg-white text-amber-700 shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Columns className="w-3.5 h-3.5" />
              <span>🗂️ 単元別フォーカス</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleCreateNew}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 active:scale-95 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>新規解法を登録</span>
          </button>
        </div>
      </div>

      {/* ================= MODE 1: ALL-IN-ONE CATALOG VIEW (全件カタログ一覧) ================= */}
      {displayMode === 'catalog' && (
        <div className="space-y-3.5 flex-1 flex flex-col min-h-0">
          {/* Top Filter & Search Bar */}
          <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-700">
                <Layers className="w-4 h-4 text-amber-600" />
                <span>単元フィルター:</span>
              </div>
              <span className="text-xs font-bold text-slate-500">
                表示中: <strong className="text-amber-600 font-black">{filteredThemes.length}</strong> / 全{themes.length}件
              </span>
            </div>

            {/* Category Pills Strip */}
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
              {CORE_CATEGORIES.map((cat) => {
                const count = categoryCounts[cat] || 0;
                if (cat !== 'すべて' && count === 0) return null;
                const isSelected = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelectCategory(cat)}
                    className={`px-3 py-1.5 rounded-lg font-bold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                      isSelected
                        ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                    }`}
                  >
                    <span>{cat}</span>
                    <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                      isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input Bar */}
            <SearchInputBar
              value={searchQuery}
              placeholder="解法のタイトル、定石、式、タグで検索 (Enterで確定)..."
              size="md"
              onSearch={handleExecuteSearch}
              onClear={handleClearSearch}
            />
          </div>

          {/* Catalog Cards Grid */}
          <div className="flex-1 overflow-y-auto custom-scrollbar pr-0.5">
            {filteredThemes.length === 0 ? (
              <div className="bg-white rounded-xl border border-slate-200/90 shadow-2xs p-12 text-center text-slate-500 space-y-3 my-4">
                <BookOpen className="w-10 h-10 mx-auto text-slate-300" />
                <p className="text-sm font-bold text-slate-600">該当する解法が見つかりませんでした</p>
                <p className="text-xs text-slate-500">検索キーワードを変更するか、フィルターを「すべて」に切り替えてください。</p>
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-xl shadow-2xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>新しい解法を登録する</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pb-12">
                {filteredThemes.map((theme) => {
                  const isPinned = pinnedIds.includes(theme.id);
                  const relatedCount = (theme.relatedProblemIds || []).length;
                  const dateStr = theme.updatedAt
                    ? new Date(theme.updatedAt).toLocaleDateString('ja-JP', { year: 'numeric', month: 'short', day: 'numeric' })
                    : '';
                  const themeTags = getSolutionThemeTags(theme);

                  return (
                    <div
                      key={theme.id}
                      onClick={() => {
                        handleSelectTheme(theme.id);
                        setDisplayMode('focus');
                        setIsEditing(false);
                        setMobileView('detail');
                      }}
                      className={`bg-white hover:bg-amber-50/20 border transition-all duration-200 rounded-2xl p-4 sm:p-5 shadow-2xs hover:shadow-md cursor-pointer flex flex-col justify-between group relative ${
                        isPinned ? 'border-amber-300 bg-amber-50/10' : 'border-slate-200/90 hover:border-amber-300'
                      }`}
                    >
                      <div>
                        {/* 1. Independent Top Row: Tags & Pin / Date (100% separated from title) */}
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                          {/* Tags Strip (up to 3) */}
                          <div className="flex flex-wrap items-center gap-1 min-w-0">
                            {themeTags.map((tag, tIdx) => (
                              <span
                                key={tIdx}
                                className="text-[10px] sm:text-[11px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200/60 px-2 py-0.5 rounded-full flex items-center gap-0.5 shadow-2xs"
                              >
                                <Tag className="w-2.5 h-2.5 text-amber-600" />
                                <span>{tag}</span>
                              </span>
                            ))}
                          </div>

                          {/* Date & Pin Button */}
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] text-slate-500 font-mono flex items-center gap-0.5">
                              <Calendar className="w-3 h-3 text-slate-500" />
                              <span>{dateStr}</span>
                            </span>
                            <button
                              type="button"
                              onClick={(e) => handleTogglePin(theme.id, e)}
                              className={`p-1 rounded-lg hover:bg-slate-100 transition-colors ${
                                isPinned ? 'text-amber-500' : 'text-slate-300 group-hover:text-slate-500'
                              }`}
                              title={isPinned ? 'ピン留めを解除' : '最上部にピン留め'} aria-label={isPinned ? 'ピン留めを解除' : '最上部にピン留め'}
                            >
                              <Pin className={`w-3.5 h-3.5 ${isPinned ? 'fill-amber-400 text-amber-500' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {/* 2. 100% Full-Text Title (NO truncate, NO line-clamp, break-words whitespace-normal) */}
                        <h3 className="text-sm sm:text-base font-black text-slate-900 leading-snug break-words whitespace-normal group-hover:text-amber-600 transition-colors mb-2">
                          {theme.title || theme.themeTitle || '（無題の解法）'}
                        </h3>
                      </div>

                      {/* 3. Card Bottom Footer: Badges & Action Link */}
                      <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 mt-auto">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {relatedCount > 0 && (
                            <span className="flex items-center gap-0.5 text-amber-800 font-extrabold bg-amber-50 text-[10px] px-2 py-0.5 rounded-md border border-amber-200/60 shadow-2xs">
                              <Link2 className="w-3 h-3 text-amber-600" />
                              <span>{relatedCount}問リンク</span>
                            </span>
                          )}
                          {theme.attachedFile && (
                            <span className="flex items-center gap-0.5 text-emerald-800 font-extrabold bg-emerald-50 text-[10px] px-2 py-0.5 rounded-md border border-emerald-200/60 shadow-2xs">
                              <Camera className="w-2.5 h-2.5 text-emerald-600" />
                              <span>写真</span>
                            </span>
                          )}
                          {theme.chatHistory && theme.chatHistory.length > 0 && (
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">
                              💬 {theme.chatHistory.length}件
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 ml-auto">
                          {onMigrateToCrossNote && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setMigratingTheme(theme);
                              }}
                              className="px-2 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold rounded-lg text-[11px] flex items-center gap-1 transition-colors border border-amber-200/60 cursor-pointer"
                              title="経験則ノートへ移行（移動/複製）"
                            >
                              <FileText className="w-3 h-3 text-amber-600" />
                              <span>ノートへ</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSelectTheme(theme.id);
                              setDisplayMode('focus');
                              setIsEditing(false);
                              setMobileView('detail');
                            }}
                            className="px-2.5 py-1 bg-amber-50 hover:bg-amber-600 hover:text-white text-amber-800 font-black rounded-lg text-xs flex items-center gap-1 transition-all cursor-pointer group-hover:bg-amber-600 group-hover:text-white shadow-2xs"
                          >
                            <span>詳細・学習</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 解法一覧を開く浮きボタン（右端、v153） */}
      {displayMode === 'focus' && !isListOpen && (
        <button
          type="button"
          id="solutiondict-list-open-btn"
          onClick={handleOpenList}
          className="fixed right-4 sm:right-6 md:right-8 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-30 w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-amber-600 hover:bg-amber-700 text-white border border-amber-400 shadow-md hover:shadow-lg flex flex-col items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer no-print animate-fadeIn"
          title="解法一覧を開く"
          aria-label="解法一覧を開く"
        >
          <PanelLeftOpen className="w-5 h-5 sm:w-6 sm:h-6" />
          <span className="text-[8px] font-black leading-none mt-0.5">一覧</span>
        </button>
      )}

      {/* ================= MODE 2: 2-PANE FOCUS VIEW (単元別フォーカス) ================= */}
      {displayMode === 'focus' && (
        <div className="flex-1 flex flex-col md:flex-row gap-3.5 items-start min-h-0 w-full">
          
          {/* Left Pane: Category Navigation & Note Cards List (Expanded) */}
          {isListOpen && (
            <>
              <div
                className="fixed inset-0 bg-slate-900/40 z-40 animate-fadeIn"
                onClick={handleCloseList}
                aria-hidden="true"
              />
              <div
                id="solutiondict-list-drawer"
                className="fixed inset-y-0 left-0 z-50 w-[380px] max-w-[92vw] bg-white shadow-2xl border-r border-slate-200 p-3 flex flex-col gap-2.5 overflow-hidden animate-in slide-in-from-left duration-200"
              >
              {/* Category Filter Strip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-extrabold text-slate-700 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-amber-600" />
                    <span>単元・カテゴリ別</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500">
                      表示中: {filteredThemes.length}件
                    </span>
                    <button
                      type="button"
                      onClick={handleCloseList}
                      className="flex p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      title="一覧を閉じる" aria-label="一覧を閉じる"
                    >
                      <PanelLeftClose className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Category Pills with Count Badges */}
                <div className="flex items-center gap-1 overflow-x-auto pb-1 no-scrollbar text-xs">
                  {CORE_CATEGORIES.map((cat) => {
                    const count = categoryCounts[cat] || 0;
                    if (cat !== 'すべて' && count === 0) return null;
                    const isSelected = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleSelectCategory(cat)}
                        className={`px-2.5 py-1 rounded-lg font-bold shrink-0 transition-all flex items-center gap-1.5 cursor-pointer text-[11px] ${
                          isSelected
                            ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 hover:text-slate-900'
                        }`}
                      >
                        <span>{cat}</span>
                        <span className={`text-[10px] px-1 py-0.2 rounded-full font-mono font-bold ${
                          isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Quick Search Bar */}
                <SearchInputBar
                  value={searchQuery}
                  placeholder="キーワードで探す (Enterで確定)..."
                  size="sm"
                  onSearch={handleExecuteSearch}
                  onClear={handleClearSearch}
                />
              </div>

              {/* Filtered Theme Cards List (100% Full-Text Title) */}
              <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 custom-scrollbar">
                {filteredThemes.length === 0 ? (
                  <div className="text-center py-12 text-slate-500 space-y-2">
                    <BookOpen className="w-8 h-8 mx-auto text-slate-300" />
                    <p className="text-xs font-bold">該当する解法がありません</p>
                    <button
                      type="button"
                      onClick={handleCreateNew}
                      className="text-xs text-amber-600 hover:underline font-bold cursor-pointer"
                    >
                      新しい解法を登録する
                    </button>
                  </div>
                ) : (
                  filteredThemes.map((theme) => {
                    const isActive = theme.id === currentActiveId;
                    const isPinned = pinnedIds.includes(theme.id);
                    const relatedCount = (theme.relatedProblemIds || []).length;
                    const dateStr = theme.updatedAt ? new Date(theme.updatedAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '';
                    const themeTags = getSolutionThemeTags(theme);

                    return (
                      <div
                        key={theme.id}
                        onClick={() => handleSelectThemeWithReset(theme.id)}
                        className={`p-3 rounded-xl border transition-all cursor-pointer text-left relative group ${
                          isActive
                            ? 'border-amber-400 bg-amber-50/70 shadow-xs'
                            : isPinned
                            ? 'border-amber-200 bg-amber-50/20 hover:border-amber-300'
                            : 'border-slate-200/80 bg-white hover:border-amber-300 hover:bg-slate-50/60'
                        }`}
                      >
                        {/* Top: Tags & Pin / Date */}
                        <div className="flex items-center justify-between gap-1.5 mb-1.5">
                          <div className="flex items-center gap-1 min-w-0 flex-wrap">
                            {themeTags.slice(0, 2).map((t, idx) => (
                              <span
                                key={idx}
                                className="text-[10px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200/60 px-1.5 py-0.2 rounded"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[10px] text-slate-500 font-mono">{dateStr}</span>
                            <button
                              type="button"
                              onClick={(e) => handleTogglePin(theme.id, e)}
                              className={`p-0.5 rounded hover:bg-slate-100 ${
                                isPinned ? 'text-amber-500' : 'text-slate-300 group-hover:text-slate-500'
                              }`}
                              title={isPinned ? 'ピン留め解除' : '最上部にピン留め'} aria-label={isPinned ? 'ピン留め解除' : '最上部にピン留め'}
                            >
                              <Pin className={`w-3 h-3 ${isPinned ? 'fill-amber-400 text-amber-500' : ''}`} />
                            </button>
                          </div>
                        </div>

                        {/* Title: 100% Full text display (no truncate, no line-clamp) */}
                        <h3 className={`text-xs sm:text-sm font-black leading-snug break-words whitespace-normal mb-2 ${
                          isActive ? 'text-amber-950' : 'text-slate-800'
                        }`}>
                          {theme.title || theme.themeTitle || '（無題の解法）'}
                        </h3>

                        {/* Bottom line: Attachment badges */}
                        <div className="flex items-center justify-between text-[10px] text-slate-500 pt-1.5 border-t border-slate-100">
                          <div className="flex items-center gap-1.5">
                            {relatedCount > 0 && (
                              <span className="flex items-center gap-0.5 text-amber-800 font-bold bg-amber-50 px-1.5 py-0.2 rounded" title="関連問題">
                                <Link2 className="w-2.5 h-2.5 text-amber-600" />
                                <span>{relatedCount}問</span>
                              </span>
                            )}
                            {theme.attachedFile && (
                              <span className="flex items-center gap-0.5 text-emerald-800 font-bold bg-emerald-50 px-1.5 py-0.2 rounded" title="添付写真">
                                <Camera className="w-2.5 h-2.5 text-emerald-600" />
                                <span>写真</span>
                              </span>
                            )}
                            {theme.chatHistory && theme.chatHistory.length > 0 && (
                              <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                                💬 {theme.chatHistory.length}
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] font-bold text-amber-700 group-hover:translate-x-0.5 transition-transform flex items-center">
                            開く →
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Sidebar Bottom Action */}
              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="w-full py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-all shadow-2xs active:scale-95 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>新規解法を登録</span>
                </button>
              </div>
              </div>
            </>)}

          {/* Right Detail / Edit Pane */}
          <div 
            className="flex-1 min-w-0 w-full bg-white rounded-xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 flex flex-col gap-4 min-h-[520px]"
          >
            {activeTheme ? (
              <>
                {/* Header Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    {/* Mobile Back Button */}
                    <button
                      type="button"
                      onClick={handleOpenList}
                      className="md:hidden p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center gap-1 text-xs font-bold cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>一覧</span>
                    </button>

                    {/* Category Pills in Header (up to 3) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      {activeThemeTags.map((tag, tIdx) => (
                        <span
                          key={tIdx}
                          className="text-xs font-extrabold bg-amber-50 text-amber-800 border border-amber-200/60 px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-2xs"
                        >
                          <Tag className="w-3 h-3 text-amber-600" />
                          <span>{tag}</span>
                        </span>
                      ))}
                    </div>

                    {pinnedIds.includes(activeTheme.id) && (
                      <span className="text-[11px] font-extrabold bg-amber-50 text-amber-700 border border-amber-200/60 px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Pin className="w-3 h-3 fill-amber-400" />
                        <span>重要ピン留め</span>
                      </span>
                    )}
                  </div>

                  {/* Right Action Controls */}
                  <div className="flex items-center gap-1.5">
                    {isEditing ? (
                      /* Editor Controls */
                      <>
                        {/* Editor Sub-view Mode */}
                        <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold mr-1">
                          <button
                            type="button"
                            onClick={() => setEditorViewMode('edit')}
                            className={`px-2 py-0.5 rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                              editorViewMode === 'edit' ? 'bg-white text-amber-700 shadow-2xs font-extrabold' : 'text-slate-600'
                            }`}
                          >
                            <Edit3 className="w-3 h-3" />
                            <span className="hidden sm:inline">入力</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditorViewMode('split')}
                            className={`px-2 py-0.5 rounded-md transition-all hidden lg:flex items-center gap-1 cursor-pointer ${
                              editorViewMode === 'split' ? 'bg-white text-amber-700 shadow-2xs font-extrabold' : 'text-slate-600'
                            }`}
                          >
                            <Columns className="w-3 h-3" />
                            <span>分割</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditorViewMode('preview')}
                            className={`px-2 py-0.5 rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                              editorViewMode === 'preview' ? 'bg-white text-amber-700 shadow-2xs font-extrabold' : 'text-slate-600'
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            <span className="hidden sm:inline">プレビュー</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={handleCancelEdit}
                          className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition-all cursor-pointer"
                        >
                          キャンセル
                        </button>

                        <button
                          type="button"
                          onClick={handleSaveDraft}
                          className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                        >
                          {saveToast ? (
                            <>
                              <Check className="w-3.5 h-3.5 stroke-[3]" />
                              <span>保存完了</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>保存して完了</span>
                            </>
                          )}
                        </button>
                      </>
                    ) : (
                      /* Reader View Controls */
                      <>
                        <button
                          type="button"
                          onClick={(e) => handleTogglePin(activeTheme.id, e)}
                          className={`p-1.5 rounded-lg border text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                            pinnedIds.includes(activeTheme.id)
                              ? 'bg-amber-50 border-amber-300 text-amber-700'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                          title={pinnedIds.includes(activeTheme.id) ? 'ピン留め解除' : '最上部に固定'}
                        >
                          <Pin className={`w-3.5 h-3.5 ${pinnedIds.includes(activeTheme.id) ? 'fill-amber-400 text-amber-500' : ''}`} />
                          <span className="hidden sm:inline">{pinnedIds.includes(activeTheme.id) ? '固定中' : 'ピン留め'}</span>
                        </button>

                        {onMigrateToCrossNote && (
                          <button
                            type="button"
                            onClick={() => setMigratingTheme(activeTheme)}
                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                            title="この解法を経験則ノートへ移行（移動/複製）"
                          >
                            <FileText className="w-3.5 h-3.5 text-amber-600" />
                            <span className="hidden sm:inline">⇄ 経験則ノートへ移行</span>
                            <span className="sm:hidden">経験則へ</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={handleStartEdit}
                          className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>✏️ 編集する</span>
                        </button>

                        <button
                          type="button"
                          onClick={handleDeleteActiveTheme}
                          className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                          title="解法を削除" aria-label="解法を削除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* ================= READING MODE (Default) ================= */}
                {!isEditing && (
                  <div className="space-y-4 flex-1 flex flex-col">
                    {/* Header Banner & Metadata Card (Matching CrossNote Style) */}
                    <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black bg-amber-600 text-white px-2.5 py-0.5 rounded-full shadow-2xs">
                            {activeThemeTags[0] || '分野: 全般'}
                          </span>
                          {activeThemeTags.slice(1).map((t) => (
                            <span key={t} className="text-xs font-bold bg-white/10 text-amber-200 px-2 py-0.5 rounded-full">
                              {t}
                            </span>
                          ))}
                        </div>
                        <span className="text-[11px] text-slate-500 font-mono">
                          更新: {activeTheme.updatedAt ? new Date(activeTheme.updatedAt).toLocaleDateString('ja-JP') : '-'}
                        </span>
                      </div>

                      <h1 className="text-lg sm:text-2xl font-black text-white leading-tight break-words whitespace-normal tracking-tight">
                        {activeTheme.title || activeTheme.themeTitle || '（無題の解法）'}
                      </h1>

                      {/* Action Bar inside Banner */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                        <div className="flex items-center gap-2 text-xs text-amber-200/90 font-medium">
                          <span>作成日: {new Date(activeTheme.createdAt).toLocaleDateString('ja-JP')}</span>
                          {linkedProblems.length > 0 && (
                            <>
                              <span className="text-white/30">|</span>
                              <span>関連過去問: {linkedProblems.length}問</span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleStartEdit}
                            className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                            title="解法を編集"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>解法を編集</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Attached Photo Display */}
                    {activeTheme.attachedFile && (
                      <div className="bg-slate-50 p-3 rounded-2xl border border-slate-200/80 inline-block shadow-2xs">
                        <div className="text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5 text-amber-600" />
                          <span>添付写真・手書き解法メモ:</span>
                        </div>
                        <img
                          src={activeTheme.attachedFile.data}
                          alt="解法写真"
                          onClick={() => onOpenLightbox?.(activeTheme.attachedFile!.data, activeTheme.title || '解法写真')}
                          className="max-h-64 rounded-xl object-contain cursor-pointer hover:opacity-95 transition-opacity bg-white border border-slate-200"
                        />
                      </div>
                    )}

                    {/* Markdown Content (KaTeX & Diagram Responsive Card) */}
                    <div className="bg-white rounded-2xl border border-slate-200/90 p-4 sm:p-6 shadow-2xs">
                      <div className="prose prose-slate max-w-none text-xs sm:text-sm leading-relaxed overflow-x-auto">
                        {activeTheme.content ? (
                          <RenderMarkdown text={activeTheme.content} />
                        ) : (
                          <div className="p-4 bg-slate-50 rounded-xl text-slate-500 italic text-xs">
                            本文が入力されていません。「✏️ 編集する」から解法定石の手順やアルゴリズムを記録してください。
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Linked Problems Section */}
                    <div className="pt-2 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                          <Link2 className="w-3.5 h-3.5 text-amber-600" />
                          <span>この解法を適用する関連過去問（{linkedProblems.length}問）</span>
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDraft({ ...activeTheme });
                            setIsProblemPickerOpen(true);
                          }}
                          className="text-xs font-bold text-amber-700 hover:text-amber-900 cursor-pointer"
                        >
                          ＋ 関連問題を追加・紐付ける
                        </button>
                      </div>

                      {linkedProblems.length === 0 ? (
                        <p className="text-xs text-slate-500 italic">
                          まだ関連問題が登録されていません。「＋ 関連問題を追加」から登録済みの過去問を紐付けると、ここから直接ワンタップで問題解説へ移動できます。
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {linkedProblems.map((prob) => (
                            <div
                              key={prob.id}
                              onClick={() => handleOpenProblem(prob.id)}
                              className="p-2.5 rounded-xl border border-slate-200/90 hover:border-amber-400 hover:bg-amber-50/40 transition-all cursor-pointer flex items-center justify-between gap-2 group shadow-2xs"
                            >
                              <div className="min-w-0">
                                <div className="text-[10px] font-bold text-slate-500">
                                  {prob.university ? `【${prob.university}】` : ''} {prob.field || ''}
                                </div>
                                <div className="text-xs font-bold text-slate-850 truncate group-hover:text-amber-800">
                                  {prob.title || '無題の問題'}
                                </div>
                              </div>
                              <ExternalLink className="w-3.5 h-3.5 text-slate-500 group-hover:text-amber-600 shrink-0" />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* AI Chat / Discussion Section */}
                    <SolutionDictChatSection
                      theme={activeTheme}
                      relatedProblems={linkedProblems}
                      onAddExchange={handleChatAddExchange}
                      onDeleteMessage={handleChatDeleteMessage}
                      onEditMessage={handleChatEditMessage}
                      onClearHistory={handleChatClearHistory}
                      onOpenLightbox={onOpenLightbox}
                      defaultOpen={true}
                    />
                  </div>
                )}

                {/* ================= EDIT MODE ================= */}
                {isEditing && editingDraft && (
                  <div className="space-y-4 flex-1 flex flex-col">
                    {/* Title Input */}
                    <div className="space-y-1">
                      <label className="text-xs font-extrabold text-slate-700">解法タイトル / テーマ:</label>
                      <input
                        type="text"
                        value={editingDraft.title || editingDraft.themeTitle || ''}
                        onChange={(e) => handleUpdateDraft({ title: e.target.value, themeTitle: e.target.value })}
                        placeholder="例: 積分方程式の3大解法パターン、微分可能であることを示す"
                        className="w-full text-sm font-black text-slate-900 p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                      />
                    </div>

                    {/* Tag selector */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-extrabold text-slate-700 flex items-center gap-1">
                          <Tag className="w-3.5 h-3.5 text-amber-600" />
                          <span>分野タグ（最大3つ）:</span>
                        </label>
                        {tagWarning && <span className="text-[11px] font-bold text-rose-600">{tagWarning}</span>}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {activeThemeTags.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white rounded-lg text-xs font-bold"
                          >
                            <span>{t}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveTag(t)}
                              className="hover:bg-amber-700 rounded-full p-0.5 cursor-pointer"
                             aria-label={`${t}を削除`}>
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-1 pt-1">
                        <span className="text-[11px] text-slate-500">クイック選択:</span>
                        {CORE_CATEGORIES.filter((c) => c !== 'すべて').map((cat) => {
                          const isSel = activeThemeTags.includes(cat);
                          return (
                            <button
                              key={cat}
                              type="button"
                              onClick={() => handleToggleTag(cat)}
                              className={`px-2 py-0.5 rounded text-[11px] font-bold border transition-colors cursor-pointer ${
                                isSel
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {cat}
                            </button>
                          );
                        })}
                        <div className="flex items-center gap-1 ml-2">
                          <input
                            type="text"
                            value={customTagInput}
                            onChange={(e) => setCustomTagInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddCustomTag();
                              }
                            }}
                            placeholder="独自タグ..."
                            className="text-xs p-1 rounded border border-slate-200 w-24 focus:outline-none focus:border-amber-500"
                          />
                          {customTagInput.trim() && (
                            <button
                              type="button"
                              onClick={handleAddCustomTag}
                              className="px-2 py-1 bg-slate-800 text-white text-[11px] font-bold rounded cursor-pointer"
                            >
                              追加
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Photo Attachment Section */}
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <label className="font-extrabold text-slate-700 flex items-center gap-1.5">
                          <Camera className="w-3.5 h-3.5 text-amber-600" />
                          <span>📷 手書き答案・解法メモ・図表の写真添付</span>
                        </label>
                        {editingDraft.attachedFile ? (
                          <button
                            type="button"
                            onClick={handleRemovePhoto}
                            className="text-rose-600 hover:text-rose-800 text-[11px] font-bold cursor-pointer"
                          >
                            写真を削除
                          </button>
                        ) : null}
                      </div>

                      {editingDraft.attachedFile ? (
                        <div className="relative inline-block border rounded-lg overflow-hidden max-w-xs shadow-2xs">
                          <img
                            src={editingDraft.attachedFile.data}
                            alt="添付写真"
                            className="max-h-48 object-contain bg-slate-100 cursor-pointer"
                            onClick={() => onOpenLightbox?.(editingDraft.attachedFile!.data, editingDraft.title || '解法メモ写真')}
                          />
                        </div>
                      ) : (
                        <div>
                          <input
                            type="file"
                            accept="image/*"
                            ref={fileInputRef}
                            onChange={handleUploadImage}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg text-xs font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer shadow-2xs"
                          >
                            <Camera className="w-3.5 h-3.5 text-amber-600" />
                            <span>写真・答案画像をアップロード</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Editor Input Type Switch & Math Snippets */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
                        <button
                          type="button"
                          onClick={() => setEditorInputType('structured')}
                          className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                            editorInputType === 'structured'
                              ? 'bg-amber-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          📐 定石4枠ステップ入力
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editorInputType === 'structured') {
                              const md = composeSolutionMarkdown({
                                questionOverview: slotOverview,
                                algorithmFlow: slotAlgorithm,
                                typeBranches: slotBranches,
                                pointAndTraps: slotTraps,
                              });
                              handleUpdateDraft({ content: md });
                            }
                            setEditorInputType('free');
                          }}
                          className={`px-3 py-1 rounded-md transition-all cursor-pointer ${
                            editorInputType === 'free'
                              ? 'bg-amber-600 text-white shadow-2xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          📝 自由Markdown編集
                        </button>
                      </div>

                      {/* LaTeX Snippet Quick Insert Bar */}
                      <div className="flex items-center gap-1 overflow-x-auto text-xs">
                        <span className="text-[10px] font-bold text-slate-500">数式挿入:</span>
                        {[
                          { label: '分数', code: '$\\frac{a}{b}$' },
                          { label: '√', code: '$\\sqrt{x}$' },
                          { label: 'Σ', code: '$\\sum_{k=1}^{n}$' },
                          { label: '∫', code: '$\\int_{a}^{b} f(x)\\,dx$' },
                          { label: 'lim', code: '$\\lim_{x \\to \\infty}$' },
                          { label: 'ベクトル', code: '$\\vec{v}$' },
                          { label: '数式行', code: '\n$$\n\\begin{aligned}\n  f(x) &= ...\n\\end{aligned}\n$$\n' },
                        ].map((s) => (
                          <button
                            key={s.label}
                            type="button"
                            onClick={() => handleInsertMathSnippet(s.code)}
                            className="px-1.5 py-0.5 bg-slate-100 hover:bg-amber-50 hover:text-amber-700 text-slate-600 rounded text-[10px] font-mono font-bold cursor-pointer transition-colors"
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Editor Form with Split / Live Preview Support */}
                    {editorInputType === 'structured' ? (
                      /* Structured 4-Slot Form with Live Split Preview */
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-[300px]">
                        {/* Left: Input Slots */}
                        <div
                          className={`${
                            editorViewMode === 'preview'
                              ? 'hidden'
                              : editorViewMode === 'split'
                              ? 'lg:col-span-6'
                              : 'lg:col-span-12'
                          } space-y-3 flex flex-col`}
                        >
                          <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                              <span>📝 1. 典型的な問題文・式の形（数式KaTeX対応）:</span>
                            </label>
                            <textarea
                              value={slotOverview}
                              onChange={(e) => setSlotOverview(e.target.value)}
                              rows={3}
                              placeholder="例: $f(x) = x^2 + \int_{0}^{1} f(t)\,dt$ のように積分区間に変数を含まない定数型方程式"
                              className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                              <span>💎 2. 解法定石・ステップ手順（アルゴリズム）:</span>
                            </label>
                            <textarea
                              value={slotAlgorithm}
                              onChange={(e) => setSlotAlgorithm(e.target.value)}
                              rows={5}
                              placeholder="例: 1. 定積分部分を $k = \int_{0}^{1} f(t)\,dt$ とおく&#10;2. 元の式に代入して $f(x) = x^2 + k$ と表す&#10;3. これを $k$ の定義式に代入して $k$ についての方程式を解く"
                              className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                              <span>🌿 3. 出題タイプの分岐・場合分け（任意）:</span>
                            </label>
                            <textarea
                              value={slotBranches}
                              onChange={(e) => setSlotBranches(e.target.value)}
                              rows={2}
                              placeholder="例: 区間に $x$ を含む変数型なら両辺を $x$ で微分し、下端を代入して初期値を求める"
                              className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                              <span>⚠️ 4. 答案の減点防止チェック・落とし穴（任意）:</span>
                            </label>
                            <textarea
                              value={slotTraps}
                              onChange={(e) => setSlotTraps(e.target.value)}
                              rows={2}
                              placeholder="例: 積分変数は $t$ であり、$x$ は積分の外に出さなければならない点に注意"
                              className="w-full text-xs p-2.5 rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-amber-500/20 font-mono"
                            />
                          </div>
                        </div>

                        {/* Right: Live Preview in Split / Preview mode */}
                        {(editorViewMode === 'preview' || editorViewMode === 'split') && (
                          <div
                            className={`${
                              editorViewMode === 'preview' ? 'lg:col-span-12' : 'lg:col-span-6'
                            } flex flex-col`}
                          >
                            <div className="w-full h-full min-h-[300px] p-4 bg-slate-50/70 border border-slate-200 rounded-xl overflow-y-auto custom-scrollbar flex flex-col gap-2">
                              <div className="text-[10px] font-extrabold text-amber-700 uppercase tracking-wider flex items-center gap-1 pb-1 border-b border-slate-200">
                                <Eye className="w-3 h-3" />
                                <span>リアルタイム解法プレビュー（KaTeX数式・図表対応）</span>
                              </div>
                              {livePreviewContent ? (
                                <div className="prose prose-slate max-w-none text-slate-800 text-xs sm:text-sm font-sans leading-relaxed overflow-x-auto">
                                  <RenderMarkdown text={livePreviewContent} />
                                </div>
                              ) : (
                                <p className="text-xs text-slate-500 italic">
                                  4つの枠に入力するとリアルタイムでMarkdownとKaTeX数式がプレビュー表示されます
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Free Markdown Editor with Live Split Preview */
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-[260px]">
                        {(editorViewMode === 'edit' || editorViewMode === 'split') && (
                          <div
                            className={`${
                              editorViewMode === 'split' ? 'lg:col-span-6' : 'lg:col-span-12'
                            } flex flex-col`}
                          >
                            <textarea
                              ref={contentTextareaRef}
                              value={editingDraft.content || ''}
                              onChange={(e) => handleUpdateDraft({ content: e.target.value })}
                              rows={14}
                              placeholder="解法の定石、アルゴリズム、場合分け、答案作成の注意点をMarkdownとLaTeX数式（$...$, $$...$$）で記述してください"
                              className="w-full h-full min-h-[260px] p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all leading-relaxed custom-scrollbar resize-y"
                            />
                          </div>
                        )}

                        {(editorViewMode === 'preview' || editorViewMode === 'split') && (
                          <div
                            className={`${
                              editorViewMode === 'preview' ? 'lg:col-span-12' : 'lg:col-span-6'
                            } flex flex-col`}
                          >
                            <div className="w-full h-full min-h-[260px] p-4 bg-slate-50/70 border border-slate-200 rounded-xl overflow-y-auto custom-scrollbar flex flex-col gap-2">
                              <div className="text-[10px] font-extrabold text-amber-700 uppercase tracking-wider flex items-center gap-1 pb-1 border-b border-slate-200">
                                <Eye className="w-3 h-3" />
                                <span>リアルタイムMarkdownプレビュー（KaTeX数式・図表対応）</span>
                              </div>
                              {editingDraft.content ? (
                                <div className="prose prose-slate max-w-none text-slate-800 text-xs sm:text-sm font-sans leading-relaxed overflow-x-auto">
                                  <RenderMarkdown text={editingDraft.content} />
                                </div>
                              ) : (
                                <p className="text-xs text-slate-500 italic">
                                  Markdownを入力するとリアルタイムでレンダリングされます
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Related Problems in Edit Mode */}
                    <div className="pt-3 border-t border-slate-100 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1">
                          <Link2 className="w-3.5 h-3.5 text-amber-600" />
                          <span>紐付ける関連過去問（{editingDraft.relatedProblemIds.length}問）:</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => setIsProblemPickerOpen(true)}
                          className="px-2.5 py-1 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold rounded-lg border border-amber-200/60 cursor-pointer"
                        >
                          ＋ 問題を選択
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </>
            ) : (
              /* No Theme Selected State */
              <div className="flex-1 flex flex-col items-center justify-center p-12 text-center text-slate-500 space-y-3">
                <BookOpen className="w-12 h-12 text-slate-300" />
                <h3 className="text-sm font-bold text-slate-800">解法が選択されていません</h3>
                <p className="text-xs text-slate-500 max-w-sm">
                  右下の一覧ボタンから解法を選択するか、新規作成ボタンを押して新しい典型解法パターンを登録してください。
                </p>
                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white font-black text-xs rounded-xl shadow-2xs transition-all inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>＋ 新規解法を登録する</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Problem Picker Modal */}
      {isProblemPickerOpen && (
        <ProblemPickerModal
          isOpen={isProblemPickerOpen}
          onClose={() => setIsProblemPickerOpen(false)}
          problems={problems}
          folders={folders}
          tags={tags}
          activeNoteTitle={
            isEditing && editingDraft
              ? editingDraft.title || editingDraft.themeTitle || '解法メモ'
              : activeTheme
              ? activeTheme.title || activeTheme.themeTitle || '解法メモ'
              : '解法メモ'
          }
          relatedProblemIds={
            isEditing && editingDraft
              ? editingDraft.relatedProblemIds || []
              : activeTheme
              ? activeTheme.relatedProblemIds || []
              : []
          }
          onToggleProblemLink={(problemId) => {
            if (isEditing && editingDraft) {
              const current = new Set(editingDraft.relatedProblemIds || []);
              if (current.has(problemId)) {
                current.delete(problemId);
              } else {
                current.add(problemId);
              }
              handleUpdateDraft({ relatedProblemIds: Array.from(current) });
            } else if (activeTheme) {
              const current = new Set(activeTheme.relatedProblemIds || []);
              if (current.has(problemId)) {
                current.delete(problemId);
                recordRemovedRelatedLink(activeTheme.id, problemId);
              } else {
                current.add(problemId);
                recordAddedRelatedLink(activeTheme.id, problemId);
              }
              const updated: SolutionTheme = {
                ...activeTheme,
                relatedProblemIds: Array.from(current),
                updatedAt: new Date().toISOString(),
              };
              if (onSaveTheme) {
                onSaveTheme(updated);
              } else if (onUpdateTheme) {
                onUpdateTheme(updated);
              }
            }
          }}
          onClearAllLinks={() => {
            if (isEditing && editingDraft) {
              handleUpdateDraft({ relatedProblemIds: [] });
            } else if (activeTheme) {
              for (const pid of activeTheme.relatedProblemIds || []) {
                recordRemovedRelatedLink(activeTheme.id, pid);
              }
              const updated: SolutionTheme = {
                ...activeTheme,
                relatedProblemIds: [],
                updatedAt: new Date().toISOString(),
              };
              if (onSaveTheme) {
                onSaveTheme(updated);
              } else if (onUpdateTheme) {
                onUpdateTheme(updated);
              }
            }
          }}
          onBatchAddLinks={(problemIds) => {
            if (isEditing && editingDraft) {
              const current = new Set(editingDraft.relatedProblemIds || []);
              problemIds.forEach((id) => current.add(id));
              handleUpdateDraft({ relatedProblemIds: Array.from(current) });
            } else if (activeTheme) {
              const current = new Set(activeTheme.relatedProblemIds || []);
              problemIds.forEach((id) => {
                if (!current.has(id)) recordAddedRelatedLink(activeTheme.id, id);
                current.add(id);
              });
              const updated: SolutionTheme = {
                ...activeTheme,
                relatedProblemIds: Array.from(current),
                updatedAt: new Date().toISOString(),
              };
              if (onSaveTheme) {
                onSaveTheme(updated);
              } else if (onUpdateTheme) {
                onUpdateTheme(updated);
              }
            }
          }}
          onBatchRemoveLinks={(problemIds) => {
            const removeSet = new Set(problemIds);
            if (isEditing && editingDraft) {
              const filtered = (editingDraft.relatedProblemIds || []).filter((id) => !removeSet.has(id));
              handleUpdateDraft({ relatedProblemIds: filtered });
            } else if (activeTheme) {
              for (const pid of activeTheme.relatedProblemIds || []) {
                if (removeSet.has(pid)) recordRemovedRelatedLink(activeTheme.id, pid);
              }
              const filtered = (activeTheme.relatedProblemIds || []).filter((id) => !removeSet.has(id));
              const updated: SolutionTheme = {
                ...activeTheme,
                relatedProblemIds: filtered,
                updatedAt: new Date().toISOString(),
              };
              if (onSaveTheme) {
                onSaveTheme(updated);
              } else if (onUpdateTheme) {
                onUpdateTheme(updated);
              }
            }
          }}
        />
      )}

      {/* Migration to Cross Problem Note Modal */}
      {migratingTheme && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 sm:p-6 space-y-4 border border-slate-200 animate-in fade-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-amber-900 font-black text-base">
                <FileText className="w-5 h-5 text-amber-600" />
                <span>📓 経験則ノートへ移行</span>
              </div>
              <button
                type="button"
                onClick={() => setMigratingTheme(null)}
                className="text-slate-500 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
               aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs text-slate-500 font-bold">移行対象の解法テーマ:</p>
              <div className="p-3 bg-amber-50/60 rounded-xl border border-amber-200 text-xs font-bold text-amber-950">
                {migratingTheme.title || migratingTheme.themeTitle || '無題の解法'}
              </div>
              <p className="text-xs text-slate-500">
                この典型解法を「マイ経験則ノート」に移行します。移行方法を選択してください：
              </p>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  const target = migratingTheme;
                  setMigratingTheme(null);
                  onMigrateToCrossNote?.(target, 'move');
                }}
                className="w-full p-3 text-left rounded-xl border border-amber-300 hover:border-amber-500 bg-amber-50/50 hover:bg-amber-50 transition-all flex items-center justify-between group cursor-pointer"
              >
                <div>
                  <div className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                    <span>🚚 経験則ノートへ移動（推奨）</span>
                    <span className="text-[10px] bg-amber-200 text-amber-900 px-1.5 py-0.2 rounded font-bold">解法辞典から削除</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    解法辞典から削除し、経験則ノートへ移行して開きます（使い分けを綺麗に保ちます）。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-amber-600 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = migratingTheme;
                  setMigratingTheme(null);
                  onMigrateToCrossNote?.(target, 'copy');
                }}
                className="w-full p-3 text-left rounded-xl border border-slate-200 hover:border-slate-300 bg-white hover:bg-slate-50 transition-all flex items-center justify-between group cursor-pointer"
              >
                <div>
                  <div className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                    <span>📋 経験則ノートへ複製</span>
                    <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded font-bold">両方に保持</span>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    現在の解法辞典にも残したまま、経験則ノートに新しいメモとしてコピーを作成します。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-500 group-hover:translate-x-0.5 transition-transform shrink-0" />
              </button>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setMigratingTheme(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              >
                キャンセル
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
