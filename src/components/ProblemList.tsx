/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express governing permissions and
 * limitations under the License.
 */

import React, { 
  useState, 
  useMemo, 
  useCallback,
  useEffect,
  useDeferredValue,
  useRef,
  memo
} from 'react';
import { countRender } from '../lib/diagnostics';
import { 
  Search, 
  Filter, 
  AlertTriangle, 
  Calendar, 
  Tag, 
  Plus, 
  X, 
  Check,
  CheckSquare,
  Square,
  Sparkles,
  SlidersHorizontal,
  Database,
  Dices,
  PanelLeftClose,
  ChevronRight,
  ChevronDown,
  BookOpen,
  Lightbulb,
  MessageSquare,
  FileText,
  ArrowUpDown,
  Folder,
  School,
  Heart,
  Timer
} from 'lucide-react';
import { MathProblem, ProblemFolder, MasteryStatus } from '../types';
import { parseProblemFields } from '../lib/tagUtils';
import { extractEffectiveProblemText, extractMathSnippet } from '../lib/problemUtils';
import { QuizFilterOptions } from '../lib/quizUtils';
import { MemoExerciseFilterOptions } from '../lib/memoExerciseUtils';
import { getProblemFolderIds, problemMatchesFolder } from '../lib/folderUtils';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ProblemCardItem } from './ProblemCardItem';
import { downloadFilteredProblemsMarkdown, FilterExportInfo } from '../lib/geminiExportUtils';
import { getMasteryStatus, MasteryFilter } from '../lib/masteryUtils';

import { SearchInputBar } from './SearchInputBar';
import { SearchHistoryChips } from './SearchHistoryChips';
import { recordSearchTerm } from '../lib/searchHistory';
import { getStoredDecisionApiKey } from '../lib/decisionClient';
import { suggestSearchTerms, pickAiSearchCandidates, runAiSearch } from '../lib/aiSearch';
import {
  searchMiniSearchSupplement,
  mergeSupplementIntoTierMap,
  subscribeMiniSearchReady,
  getMiniSearchReadyVersion,
  isMiniSearchBuilding,
  type MiniSearchField,
} from '../lib/miniSearchIndex';
import {
  normalizeSearchText as normalizeString,
  stripLightChars,
  tokenMatchTier,
  compareSearchTier,
} from '../lib/searchTier';

interface ProblemListProps {
  problems: MathProblem[];
  folders?: ProblemFolder[];
  activeProblemId: string | null;
  onSelectProblem: (id: string) => void;
  onToggleWeak: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onAddToReview?: (id: string) => void;
  /** 「次にどうする？」窓を開く（v140） */
  onNextAction?: (id: string) => void;
  onStartSingleExercise?: (id: string) => void;
  /** 予約ボックス・復習ボックスのどれかに登録済みの問題ID（カードの印用） */
  nextActionRegisteredIds?: Set<string>;
  /** 内部AI「ミスりそう」判定のバッジ用ラベル（問題ID → パターン名） */
  mistakeRiskLabels?: Map<string, string>;
  onDeleteProblem: (id: string) => void;
  onStartQuiz: (problem: MathProblem) => void;
  onSetMasteryStatus?: (id: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (id: string) => void;
  onStartRandomQuiz?: () => void;
  onOpenRandomQuizConfig?: (currentFilter?: QuizFilterOptions) => void;
  onStartMemoExerciseWithFilter?: (filter: MemoExerciseFilterOptions) => void;
  tags: string[];
  onUpdateTags: (tags: string[]) => void;
  sources?: string[];
  onOpenSourceManagement?: () => void;
  onOpenDataManagement?: () => void;
  onToggleCollapse?: () => void;
  isCollapsed?: boolean;
  /** 検索専用モード（問題解説画面の大きい検索画面で使う）: 演習・出題・管理系のボタンを出さない */
  pickerMode?: boolean;
}

export type SearchScope = 'all' | 'problem' | 'explanation' | 'memo';

export type SortOrder = 'newest' | 'oldest' | 'university' | 'weak' | 'memo';

const SORT_ORDER_STORAGE_KEY = 'science_math_sort_order';
export const PROBLEMLIST_SEARCH_STORAGE_KEY = 'science_problemlist_search';
export const PROBLEMLIST_SCOPE_STORAGE_KEY = 'science_problemlist_scope';
export const PROBLEMLIST_FIELD_STORAGE_KEY = 'science_problemlist_field';
export const PROBLEMLIST_FOLDER_STORAGE_KEY = 'science_problemlist_folder';
export const PROBLEMLIST_WEAK_STORAGE_KEY = 'science_problemlist_weak';
export const PROBLEMLIST_FAVORITE_STORAGE_KEY = 'science_problemlist_favorite';
export const PROBLEMLIST_MASTERY_STORAGE_KEY = 'science_problemlist_mastery';

function getStoredSortOrder(): SortOrder {
  if (typeof window === 'undefined' || !window.localStorage) return 'newest';
  try {
    const saved = localStorage.getItem(SORT_ORDER_STORAGE_KEY);
    if (saved && ['newest', 'oldest', 'university', 'weak', 'memo'].includes(saved)) {
      return saved as SortOrder;
    }
  } catch {
    // Ignore storage errors
  }
  return 'newest';
}

export default memo(function ProblemList({
  problems,
  folders,
  activeProblemId,
  onSelectProblem,
  onToggleWeak,
  onToggleFavorite,
  onAddToReview,
  onNextAction,
  onStartSingleExercise,
  nextActionRegisteredIds,
  mistakeRiskLabels,
  onDeleteProblem,
  onStartQuiz,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  onStartRandomQuiz,
  onOpenRandomQuizConfig,
  onStartMemoExerciseWithFilter,
  tags,
  onUpdateTags,
  sources,
  onOpenSourceManagement,
  onOpenDataManagement,
  onToggleCollapse,
  pickerMode,
}: ProblemListProps) {
  countRender('ProblemList');

  // 1. Confirmed Search State (zero lag typing, triggers only on Enter or Search Button, persisted across sessions)
  const [appliedSearchTerm, setAppliedSearchTerm] = useState(() => {
    try {
      return sessionStorage.getItem(PROBLEMLIST_SEARCH_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Search is executed ONLY when the search button is clicked or Enter is pressed
  // Priority optimization: defer heavy filtering so keystrokes remain instantaneous
  const deferredSearchTerm = useDeferredValue(appliedSearchTerm);

  // Filter by university (one-tap)
  const handleFilterByUniversity = useCallback((univ: string) => {
    const trimmed = univ.trim();
    if (!trimmed) return;
    setAppliedSearchTerm(trimmed);
    try {
      sessionStorage.setItem(PROBLEMLIST_SEARCH_STORAGE_KEY, trimmed);
    } catch (err) {
      console.warn('Failed to save search term:', err);
    }
  }, []);

  const [searchScope, setSearchScope] = useState<SearchScope>(() => {
    try {
      const saved = sessionStorage.getItem(PROBLEMLIST_SCOPE_STORAGE_KEY);
      if (saved && ['all', 'problem', 'explanation', 'memo'].includes(saved)) {
        return saved as SearchScope;
      }
    } catch {
      // ignore
    }
    return 'all';
  });

  const [filterFolders, setFilterFolders] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(PROBLEMLIST_FOLDER_STORAGE_KEY);
      if (!saved || saved === 'すべて') return [];
      if (saved.startsWith('[')) {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      }
      return [saved];
    } catch {
      return [];
    }
  });

  const [filterFields, setFilterFields] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(PROBLEMLIST_FIELD_STORAGE_KEY);
      if (!saved || saved === 'すべて') return [];
      if (saved.startsWith('[')) {
        const parsed = JSON.parse(saved);
        return Array.isArray(parsed) ? parsed : [];
      }
      return [saved];
    } catch {
      return [];
    }
  });

  const [fieldMatchMode, setFieldMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem('science_problemlist_field_match_mode');
      return saved === 'any' ? 'any' : 'all'; // Default to 'all' (AND)
    } catch {
      return 'all';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('science_problemlist_field_match_mode', fieldMatchMode);
    } catch (_) {}
  }, [fieldMatchMode]);

  // Open/close states for multi-select popovers
  const [isFolderPickerOpen, setIsFolderPickerOpen] = useState(false);
  const [isFieldPickerOpen, setIsFieldPickerOpen] = useState(false);
  const folderPickerRef = useRef<HTMLDivElement>(null);
  const fieldPickerRef = useRef<HTMLDivElement>(null);

  // Close popovers on click outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (folderPickerRef.current && !folderPickerRef.current.contains(event.target as Node)) {
        setIsFolderPickerOpen(false);
      }
      if (fieldPickerRef.current && !fieldPickerRef.current.contains(event.target as Node)) {
        setIsFieldPickerOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const [filterMastery, setFilterMastery] = useState<MasteryFilter>(() => {
    try {
      const saved = sessionStorage.getItem(PROBLEMLIST_MASTERY_STORAGE_KEY);
      if (saved && ['all', 'unattempted', 'failed', 'mastered'].includes(saved)) {
        return saved as MasteryFilter;
      }
    } catch {}
    return 'all';
  });

  const handleSelectMasteryFilter = useCallback((val: MasteryFilter) => {
    setFilterMastery(val);
    try {
      if (val !== 'all') {
        sessionStorage.setItem(PROBLEMLIST_MASTERY_STORAGE_KEY, val);
      } else {
        sessionStorage.removeItem(PROBLEMLIST_MASTERY_STORAGE_KEY);
      }
    } catch {}
  }, []);

  const { unattemptedCount, failedCount, masteredCount } = useMemo(() => {
    let unattempted = 0;
    let failed = 0;
    let mastered = 0;
    for (const p of problems) {
      const st = getMasteryStatus(p);
      if (st === 'mastered') mastered++;
      else if (st === 'failed') failed++;
      else unattempted++;
    }
    return { unattemptedCount: unattempted, failedCount: failed, masteredCount: mastered };
  }, [problems]);

  const [showOnlyWeak, setShowOnlyWeak] = useState(() => {
    try {
      return sessionStorage.getItem(PROBLEMLIST_WEAK_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [showOnlyFavorite, setShowOnlyFavorite] = useState(() => {
    try {
      return sessionStorage.getItem(PROBLEMLIST_FAVORITE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const handleToggleFavoriteFilter = useCallback(() => {
    setShowOnlyFavorite(prev => {
      const next = !prev;
      try {
        if (next) {
          sessionStorage.setItem(PROBLEMLIST_FAVORITE_STORAGE_KEY, 'true');
        } else {
          sessionStorage.removeItem(PROBLEMLIST_FAVORITE_STORAGE_KEY);
        }
      } catch {}
      return next;
    });
  }, []);

  const favoriteCount = useMemo(() => {
    return problems.filter(p => Boolean(p.isFavorite)).length;
  }, [problems]);

  const [showFiltersOnMobile, setShowFiltersOnMobile] = useState(false);

  // Fast folder map for quick badge lookup on cards
  const folderMap = useMemo(() => {
    const map = new Map<string, string>();
    if (folders) {
      for (const f of folders) {
        map.set(f.id, f.name);
      }
    }
    return map;
  }, [folders]);

  // Compute counts per folder for the dropdown options
  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {
      すべて: problems.length,
      uncategorized: 0,
    };
    const validFolderIdSet = new Set(folders ? folders.map(f => f.id) : []);
    if (folders) {
      for (const f of folders) {
        counts[f.id] = 0;
      }
    }
    for (const p of problems) {
      const assignedIds = getProblemFolderIds(p);
      const validAssigned = assignedIds.filter(id => validFolderIdSet.has(id));
      if (validAssigned.length === 0) {
        counts.uncategorized = (counts.uncategorized || 0) + 1;
      } else {
        for (const fId of validAssigned) {
          if (counts[fId] !== undefined) {
            counts[fId] += 1;
          }
        }
      }
    }
    return counts;
  }, [problems, folders]);

  // Tag problem counts
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of problems) {
      const flds = parseProblemFields(p.field);
      for (const f of flds) {
        counts[f] = (counts[f] || 0) + 1;
      }
    }
    return counts;
  }, [problems]);

  const handleScopeChange = (scope: SearchScope) => {
    setSearchScope(scope);
    try {
      sessionStorage.setItem(PROBLEMLIST_SCOPE_STORAGE_KEY, scope);
    } catch (err) {
      console.warn('Failed to save searchScope:', err);
    }
  };

  const handleToggleFilterFolder = (folderId: string) => {
    if (folderId === 'すべて') {
      setFilterFolders([]);
      try {
        sessionStorage.setItem(PROBLEMLIST_FOLDER_STORAGE_KEY, JSON.stringify([]));
      } catch (_) {}
      return;
    }
    setFilterFolders((prev) => {
      const updated = prev.includes(folderId) ? prev.filter((id) => id !== folderId) : [...prev, folderId];
      try {
        sessionStorage.setItem(PROBLEMLIST_FOLDER_STORAGE_KEY, JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
  };

  const handleToggleFilterField = (field: string) => {
    if (field === 'すべて') {
      setFilterFields([]);
      try {
        sessionStorage.setItem(PROBLEMLIST_FIELD_STORAGE_KEY, JSON.stringify([]));
      } catch (_) {}
      return;
    }
    setFilterFields((prev) => {
      const updated = prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field];
      try {
        sessionStorage.setItem(PROBLEMLIST_FIELD_STORAGE_KEY, JSON.stringify(updated));
      } catch (_) {}
      return updated;
    });
  };

  const handleToggleWeak = () => {
    setShowOnlyWeak((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem(PROBLEMLIST_WEAK_STORAGE_KEY, String(next));
      } catch (err) {
        console.warn('Failed to save showOnlyWeak:', err);
      }
      return next;
    });
  };

  // Sort Order State (persisted to localStorage)
  const [sortOrder, setSortOrder] = useState<SortOrder>(getStoredSortOrder);

  const handleSortChange = (newOrder: SortOrder) => {
    setSortOrder(newOrder);
    try {
      localStorage.setItem(SORT_ORDER_STORAGE_KEY, newOrder);
    } catch (err) {
      console.warn('Failed to save sortOrder to localStorage:', err);
    }
  };

  // Tag Management Modal State
  const [isEditTagsModalOpen, setIsEditTagsModalOpen] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');

  // AIで探す（ふわふわ検索）の状態
  const [aiSearchState, setAiSearchState] = useState<'idle' | 'loading' | 'done' | 'error'>('idle');
  const [aiPicks, setAiPicks] = useState<{ problem: MathProblem; reason: string }[]>([]);
  const [aiSearchError, setAiSearchError] = useState('');

  const handleAiSearch = async (term: string) => {
    const apiKey = getStoredDecisionApiKey();
    if (!apiKey) {
      setAiSearchState('error');
      setAiSearchError('APIキーが未設定です。どれか問題を開いて、AI精査のところでキーを入れてください（同じキーを使います）。');
      return;
    }
    const candidates = pickAiSearchCandidates(term, problems, 40);
    if (candidates.length === 0) {
      setAiSearchState('error');
      setAiSearchError('手がかりになる言葉が見つからず、候補を絞れませんでした。言葉を少し変えてみてください。');
      return;
    }
    setAiSearchState('loading');
    setAiSearchError('');
    try {
      const picks = await runAiSearch(apiKey, term, candidates);
      const byId = new Map(problems.map((p) => [p.id, p]));
      setAiPicks(
        picks
          .map((pk) => ({ problem: byId.get(pk.problemId), reason: pk.reason }))
          .filter((x): x is { problem: MathProblem; reason: string } => !!x.problem)
      );
      setAiSearchState('done');
    } catch (e) {
      setAiSearchState('error');
      setAiSearchError(e instanceof Error ? e.message : 'AI検索に失敗しました。');
    }
  };

  // Handle Search Submission
  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    if (trimmed) recordSearchTerm(trimmed);
    setAppliedSearchTerm(trimmed);
    setAiSearchState('idle');
    setAiPicks([]);
    setAiSearchError('');
    try {
      if (trimmed) {
        sessionStorage.setItem(PROBLEMLIST_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(PROBLEMLIST_SEARCH_STORAGE_KEY);
      }
    } catch (err) {
      console.warn('Failed to save search term:', err);
    }
  };

  // Handle Search Clear
  const handleClearSearch = () => {
    setAppliedSearchTerm('');
    setAiSearchState('idle');
    setAiPicks([]);
    setAiSearchError('');
    try {
      sessionStorage.removeItem(PROBLEMLIST_SEARCH_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to remove search term:', err);
    }
  };

  // Add a new tag
  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (!trimmed) return;
    if (tags.includes(trimmed)) {
      setNewTagInput('');
      return;
    }
    const updated = [...tags, trimmed];
    onUpdateTags(updated);
    setNewTagInput('');
  };

  // Delete a tag
  const handleDeleteTag = (tagToDelete: string) => {
    const updated = tags.filter(t => t !== tagToDelete);
    onUpdateTags(updated);
    if (filterFields.includes(tagToDelete)) {
      setFilterFields(prev => prev.filter(t => t !== tagToDelete));
    }
  };

  // Combined Fields list for dropdown
  const fieldsList = useMemo(() => {
    return ['すべて', ...tags];
  }, [tags]);

interface CachedIndexedProblemEntry {
  cacheKey: string;
  indexed: {
    prob: MathProblem;
    universityNorm: string;
    parsedFields: string[];
    fieldNorms: string[];
    textPreview: string;
    createdAtTime: number;
    hasMemo: boolean;
    memoUpdatedAtTime: number;
    problemTextsNorm: string[];
    explanationTextsNorm: string[];
    breakthroughNorm: string;
    memoNorm: string;
    chatTextsNorm: string[];
    universityStripped: string;
    fieldStripped: string[];
    problemTextsStripped: string[];
    explanationTextsStripped: string[];
    breakthroughStripped: string;
    memoStripped: string;
    chatTextsStripped: string[];
  };
}

const indexedProblemCache = new Map<string, CachedIndexedProblemEntry>();

  // Pre-index problems once when problems array changes, with instant O(1) cache reuse
  const indexedProblems = useMemo(() => {
    return problems.map(prob => {
      const cacheKey = `${prob.id}_${prob.updatedAt || prob.createdAt || ''}_${prob.title || ''}_${prob.university || ''}_${prob.field || ''}_${prob.problemText?.length || 0}_${prob.analysisResult?.length || 0}_${prob.breakthroughPoint || ''}_${prob.insightMemo || ''}_${prob.memoUpdatedAt || ''}_${prob.chatHistory?.length || 0}`;

      const cached = indexedProblemCache.get(prob.id);
      if (cached && cached.cacheKey === cacheKey) {
        if (cached.indexed.prob === prob) {
          return cached.indexed;
        }
        // Metadata changed (e.g. isFavorite, isWeak, masteryStatus) without altering text or fields
        const updated = { ...cached.indexed, prob };
        cached.indexed = updated;
        return updated;
      }

      const universityNorm = normalizeString(prob.university);
      const parsedFields = parseProblemFields(prob.field);
      const fieldNorms = parsedFields.map(f => normalizeString(f));
      
      const effectiveProblemText = extractEffectiveProblemText(prob);
      const textPreview = effectiveProblemText || prob.problemText || (prob.title || '問題文');

      // Pre-parse timestamp and memo flags for instant sorting
      const createdAtTime = prob.createdAt ? (new Date(prob.createdAt).getTime() || 0) : 0;
      const hasMemo = Boolean(
        prob.insightMemo && prob.insightMemo.trim().length > 0
      );
      const memoUpdatedAtTime = hasMemo
        ? (prob.memoUpdatedAt ? (new Date(prob.memoUpdatedAt).getTime() || 0) : (prob.updatedAt ? (new Date(prob.updatedAt).getTime() || 0) : createdAtTime))
        : 0;

      const problemTextsNorm = [prob.problemText, effectiveProblemText].filter(Boolean).map(t => normalizeString(t));
      const explanationTextsNorm = [prob.analysisResult].filter(Boolean).map(t => normalizeString(t));
      const breakthroughNorm = normalizeString(prob.breakthroughPoint);
      const memoNorm = normalizeString(prob.insightMemo);
      
      const chatTextsNorm = (prob.chatHistory || [])
        .map(c => normalizeString(c.text))
        .filter(Boolean);

      // 「する」などを落とした形も用意しておく（検索の2段目で使う）
      const universityStripped = stripLightChars(universityNorm);
      const fieldStripped = fieldNorms.map(f => stripLightChars(f));
      const problemTextsStripped = problemTextsNorm.map(t => stripLightChars(t));
      const explanationTextsStripped = explanationTextsNorm.map(t => stripLightChars(t));
      const breakthroughStripped = stripLightChars(breakthroughNorm);
      const memoStripped = stripLightChars(memoNorm);
      const chatTextsStripped = chatTextsNorm.map(t => stripLightChars(t));

      const newIndexed = {
        prob,
        universityNorm,
        parsedFields,
        fieldNorms,
        textPreview,
        createdAtTime,
        hasMemo,
        memoUpdatedAtTime,
        problemTextsNorm,
        explanationTextsNorm,
        breakthroughNorm,
        memoNorm,
        chatTextsNorm,
        universityStripped,
        fieldStripped,
        problemTextsStripped,
        explanationTextsStripped,
        breakthroughStripped,
        memoStripped,
        chatTextsStripped,
      };

      indexedProblemCache.set(prob.id, { cacheKey, indexed: newIndexed });
      return newIndexed;
    });
  }, [problems]);

  // Space-separated search tokens using deferredSearchTerm for priority optimization
  const searchTokens = useMemo(() => {
    return deferredSearchTerm
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .map(t => t.trim())
      .filter(t => t.length > 0);
  }, [deferredSearchTerm]);

  // 検索の当たり具合を問題ごとに計算する
  // 全ての検索語が当たった問題だけが表に残り、段は一番弱い当たりに合わせる
  // 1 = そのまま一致 / 2 = 略称・「する」落としで一致 / 3 = 2文字の片の近い一致
  // MiniSearch 索引の完成で4段目を足し直す（v270）
  const [miniSearchReadyTick, setMiniSearchReadyTick] = useState(getMiniSearchReadyVersion);
  useEffect(() => subscribeMiniSearchReady(() => setMiniSearchReadyTick(getMiniSearchReadyVersion())), []);
  const searchTierMap = useMemo(() => {
    const map = new Map<string, number>();
    if (searchTokens.length === 0) return map;
    for (const indexed of indexedProblems) {
      let worst = 1;
      let allMatched = true;
      for (const token of searchTokens) {
        let normTexts: string[];
        let strippedTexts: string[];
        if (searchScope === 'problem') {
          normTexts = [indexed.universityNorm, ...indexed.problemTextsNorm];
          strippedTexts = [indexed.universityStripped, ...indexed.problemTextsStripped];
        } else if (searchScope === 'explanation') {
          normTexts = [...indexed.explanationTextsNorm, indexed.breakthroughNorm];
          strippedTexts = [...indexed.explanationTextsStripped, indexed.breakthroughStripped];
        } else if (searchScope === 'memo') {
          normTexts = [indexed.memoNorm];
          strippedTexts = [indexed.memoStripped];
        } else {
          normTexts = [
            indexed.universityNorm,
            ...indexed.fieldNorms,
            ...indexed.problemTextsNorm,
            ...indexed.explanationTextsNorm,
            indexed.breakthroughNorm,
            indexed.memoNorm,
            ...indexed.chatTextsNorm,
          ];
          strippedTexts = [
            indexed.universityStripped,
            ...indexed.fieldStripped,
            ...indexed.problemTextsStripped,
            ...indexed.explanationTextsStripped,
            indexed.breakthroughStripped,
            indexed.memoStripped,
            ...indexed.chatTextsStripped,
          ];
        }
        const tier = tokenMatchTier(token, normTexts, strippedTexts);
        if (tier === 0) {
          allMatched = false;
          break;
        }
        if (tier > worst) worst = tier;
      }
      if (allMatched) {
        map.set(indexed.prob.id, worst);
      }
    }
    // 4段目: MiniSearch（日本語の語区切り＋軽いタイポ）の補助。
    // 1〜3段目で付いた段は絶対に上書きせず、拾えなかった問題だけを
    // 最下段として足すので、完全一致が最優先の約束は変わらない。
    // 失敗しても従来の検索結果だけで動き続ける。
    try {
      const fields: MiniSearchField[] =
        searchScope === 'problem'
          ? ['university', 'problemText']
          : searchScope === 'explanation'
            ? ['breakthrough', 'strategy', 'meta']
            : searchScope === 'memo'
              ? ['memo']
              : [...['title', 'university', 'field', 'problemText', 'breakthrough', 'strategy', 'meta', 'memo', 'chat'] as MiniSearchField[]];
      const supplement = searchMiniSearchSupplement(problems, searchTokens, fields);
      mergeSupplementIntoTierMap(map, supplement);
    } catch (err) {
      console.warn('MiniSearch supplement failed; continuing with tier search only:', err);
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexedProblems, searchTokens, searchScope, problems, miniSearchReadyTick]);

  // Fast Filter Logic: determines isVisible ONLY, without computing expensive matchBadges or matchSnippet
  const filteredData = useMemo(() => {
    return indexedProblems.filter((indexed) => {
      const { prob } = indexed;

      // 1. Mastery & Weak & Favorite filter
      if (showOnlyFavorite && !prob.isFavorite) {
        return false;
      }

      if (filterMastery !== 'all') {
        const probStatus = getMasteryStatus(prob);
        if (probStatus !== filterMastery) {
          return false;
        }
      } else if (showOnlyWeak && !prob.isWeak) {
        return false;
      }

      // 2. Folder filter (multi-select)
      if (filterFolders.length > 0) {
        const validFolderIds = folders ? new Set(folders.map(f => f.id)) : undefined;
        const matchesFolder = filterFolders.some((fId) => problemMatchesFolder(prob, fId, validFolderIds));
        if (!matchesFolder) {
          return false;
        }
      }

      // 3. Field filter (multi-select: AND / OR matching)
      if (filterFields.length > 0) {
        const matchesField = fieldMatchMode === 'all'
          ? filterFields.every((f) => indexed.parsedFields.includes(f))
          : filterFields.some((f) => indexed.parsedFields.includes(f));
        if (!matchesField) {
          return false;
        }
      }

      // 4. Search query check: 当たり具合の表に載っている問題だけ残す
      if (searchTokens.length === 0) {
        return true;
      }
      return searchTierMap.has(prob.id);
    });
  }, [indexedProblems, searchTokens, searchTierMap, filterFields, fieldMatchMode, filterFolders, folders, showOnlyWeak, showOnlyFavorite, filterMastery]);

  // High-performance memoized sort
  const sortedData = useMemo(() => {
    if (filteredData.length <= 1) return filteredData;

    const list = [...filteredData];
    list.sort((a, b) => {
      // 検索中は当たりの良さが先（そのまま一致→近い一致の順）、同段なら今までの並び順
      if (searchTokens.length > 0) {
        const tierDiff = compareSearchTier(searchTierMap, a.prob.id, b.prob.id);
        if (tierDiff !== 0) return tierDiff;
      }
      switch (sortOrder) {
        case 'oldest': {
          if (a.createdAtTime !== b.createdAtTime) {
            return a.createdAtTime - b.createdAtTime;
          }
          return a.prob.id.localeCompare(b.prob.id);
        }
        case 'university': {
          const univA = (a.prob.university || '').trim();
          const univB = (b.prob.university || '').trim();
          if (!univA && univB) return 1;
          if (univA && !univB) return -1;
          const cmp = univA.localeCompare(univB, 'ja', { numeric: true });
          if (cmp !== 0) return cmp;
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.prob.id.localeCompare(b.prob.id);
        }
        case 'weak': {
          const weakA = a.prob.isWeak ? 1 : 0;
          const weakB = b.prob.isWeak ? 1 : 0;
          if (weakA !== weakB) {
            return weakB - weakA; // weak first
          }
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.prob.id.localeCompare(b.prob.id);
        }
        case 'memo': {
          const memoA = a.hasMemo ? 1 : 0;
          const memoB = b.hasMemo ? 1 : 0;
          if (memoA !== memoB) {
            return memoB - memoA; // memo first
          }
          // Primary: sort by memo update timestamp (newest memo first)
          if (b.memoUpdatedAtTime !== a.memoUpdatedAtTime) {
            return b.memoUpdatedAtTime - a.memoUpdatedAtTime;
          }
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.prob.id.localeCompare(b.prob.id);
        }
        case 'newest':
        default: {
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.prob.id.localeCompare(b.prob.id);
        }
      }
    });

    return list;
  }, [filteredData, sortOrder, searchTokens, searchTierMap]);

  // もしかして: 検索結果が薄いときだけ、君の問題の中にある近い言葉を提案する
  const searchSuggestions = useMemo(() => {
    if (!appliedSearchTerm || filteredData.length >= 5) return [];
    return suggestSearchTerms(appliedSearchTerm, problems);
  }, [appliedSearchTerm, filteredData.length, problems]);

  const hasActiveFilters = filterFields.length > 0 || filterFolders.length > 0 || filterMastery !== 'all' || showOnlyWeak || showOnlyFavorite || searchScope !== 'all' || !!appliedSearchTerm;

  const handleResetAllFilters = () => {
    setFilterFields([]);
    setFilterFolders([]);
    setFilterMastery('all');
    setShowOnlyWeak(false);
    setShowOnlyFavorite(false);
    setSearchScope('all');
    setAppliedSearchTerm('');
    try {
      sessionStorage.removeItem(PROBLEMLIST_SEARCH_STORAGE_KEY);
      sessionStorage.removeItem(PROBLEMLIST_MASTERY_STORAGE_KEY);
      sessionStorage.removeItem(PROBLEMLIST_FAVORITE_STORAGE_KEY);
      sessionStorage.setItem(PROBLEMLIST_FIELD_STORAGE_KEY, JSON.stringify([]));
      sessionStorage.setItem(PROBLEMLIST_FOLDER_STORAGE_KEY, JSON.stringify([]));
      sessionStorage.setItem(PROBLEMLIST_WEAK_STORAGE_KEY, 'false');
      sessionStorage.setItem(PROBLEMLIST_SCOPE_STORAGE_KEY, 'all');
    } catch (err) {
      console.warn('Failed to reset filters in storage:', err);
    }
  };

  // Stable callbacks for memoized ProblemCardItem
  const handleSelectProblemCb = useCallback((id: string) => {
    onSelectProblem(id);
  }, [onSelectProblem]);

  const handleToggleWeakCb = useCallback((id: string) => {
    onToggleWeak(id);
  }, [onToggleWeak]);

  const handleToggleFavoriteCb = useCallback((id: string) => {
    onToggleFavorite?.(id);
  }, [onToggleFavorite]);

  const handleAddToReviewCb = useCallback((id: string) => {
    onAddToReview?.(id);
  }, [onAddToReview]);

  const handleNextActionCb = useCallback((id: string) => {
    onNextAction?.(id);
  }, [onNextAction]);

  const handleStartSingleExerciseCb = useCallback((id: string) => {
    onStartSingleExercise?.(id);
  }, [onStartSingleExercise]);

  const handleDeleteProblemCb = useCallback((id: string) => {
    onDeleteProblem(id);
  }, [onDeleteProblem]);

  const handleStartQuizCb = useCallback((prob: MathProblem) => {
    onStartQuiz(prob);
  }, [onStartQuiz]);

  // Current list filter snapshot for quiz config modal
  const currentListFilterSnapshot: QuizFilterOptions = useMemo(() => ({
    tag: filterFields.length > 0 ? filterFields.join(fieldMatchMode === 'all' ? ' & ' : ' / ') : 'すべて',
    tags: filterFields,
    tagMatchMode: fieldMatchMode,
    keyword: appliedSearchTerm,
    onlyWeak: showOnlyWeak,
    onlyFavorites: showOnlyFavorite,
    folderId: filterFolders.length > 0 ? filterFolders[0] : undefined,
    folderIds: filterFolders,
    masteryFilter: filterMastery,
  }), [filterFields, fieldMatchMode, appliedSearchTerm, showOnlyWeak, showOnlyFavorite, filterFolders, filterMastery]);

  // Current filter snapshot for 15/20 min memo exercise
  const currentMemoFilterSnapshot: MemoExerciseFilterOptions = useMemo(() => ({
    keyword: appliedSearchTerm,
    tags: filterFields,
    tagMatchMode: fieldMatchMode,
    folderIds: filterFolders,
    masteryFilter: filterMastery,
    onlyWeak: showOnlyWeak,
    onlyFavorites: showOnlyFavorite,
    memoFilter: 'all',
    excludeMemoDone: false,
  }), [appliedSearchTerm, filterFields, fieldMatchMode, filterFolders, filterMastery, showOnlyWeak, showOnlyFavorite]);

  // List of currently filtered MathProblem objects
  const filteredProblemsList = useMemo(() => {
    return sortedData.map((item) => item.prob);
  }, [sortedData]);

  // Export currently filtered problems as Markdown
  const handleExportFilteredProblems = useCallback(() => {
    if (filteredProblemsList.length === 0) return;

    let filterInfo: FilterExportInfo;
    if (appliedSearchTerm) {
      filterInfo = { type: 'search', name: appliedSearchTerm, count: filteredProblemsList.length };
    } else if (filterFields.length > 0) {
      const modeSep = fieldMatchMode === 'all' ? ' & ' : ' / ';
      const name = filterFields.join(modeSep);
      filterInfo = { type: 'tag', name, count: filteredProblemsList.length };
    } else if (filterFolders.length > 0) {
      const fName = filterFolders
        .map((fId) => (fId === 'uncategorized' ? '未分類' : folders?.find((f) => f.id === fId)?.name || 'フォルダ'))
        .join('・');
      filterInfo = { type: 'folder', name: fName, count: filteredProblemsList.length };
    } else {
      filterInfo = { type: 'all', count: filteredProblemsList.length };
    }

    downloadFilteredProblemsMarkdown(filteredProblemsList, folders || [], filterInfo);
  }, [filteredProblemsList, appliedSearchTerm, filterFields, fieldMatchMode, filterFolders, folders]);

  // Match badges and snippet LRU cache to avoid re-evaluating displayed items when displayLimit increases
  const MATCH_DETAILS_CACHE_MAX = 1000;
  const matchDetailsCacheRef = useRef<Map<string, {
    matchBadges: { label: string; icon: React.ReactNode; color: string }[];
    matchSnippet: { source: string; text: string; icon: React.ReactNode } | null;
  }>>(new Map());

  const getMatchDetails = useCallback((indexed: (typeof sortedData)[number]) => {
    const searchKey = searchTokens.join('|');
    const cache = matchDetailsCacheRef.current;

    {
      const { prob, textPreview } = indexed;

      if (searchTokens.length === 0) {
        return {
          prob,
          textPreview,
          matchBadges: [],
          matchSnippet: null,
        };
      }

      // Check item cache: Key includes prob.id, updatedAt/text length, and search tokens
      const cacheKey = `${prob.id}:${prob.updatedAt || prob.createdAt || ''}:${searchKey}`;
      const cached = cache.get(cacheKey);
      if (cached) {
        return {
          prob,
          textPreview,
          matchBadges: cached.matchBadges,
          matchSnippet: cached.matchSnippet,
        };
      }

      // Match Badges & Snippet calculation: computed ONLY for newly revealed items
      const matchBadges: { label: string; icon: React.ReactNode; color: string }[] = [];
      let matchSnippet: { source: string; text: string; icon: React.ReactNode } | null = null;

      const groupMatch = (normTexts: string[], strippedTexts: string[]) =>
        searchTokens.some(t => tokenMatchTier(t, normTexts, strippedTexts) > 0);
      const hasUnivMatch = groupMatch([indexed.universityNorm], [indexed.universityStripped]);
      const hasFieldMatch = groupMatch(indexed.fieldNorms, indexed.fieldStripped);
      const hasProbMatch = groupMatch(indexed.problemTextsNorm, indexed.problemTextsStripped);
      const hasExpMatch = groupMatch(
        [...indexed.explanationTextsNorm, indexed.breakthroughNorm],
        [...indexed.explanationTextsStripped, indexed.breakthroughStripped]
      );
      const hasMemoMatch = groupMatch([indexed.memoNorm], [indexed.memoStripped]);
      const hasChatMatch = groupMatch(indexed.chatTextsNorm, indexed.chatTextsStripped);

      if (hasUnivMatch) matchBadges.push({ label: '大学名', icon: <BookOpen className="w-2.5 h-2.5" />, color: 'text-blue-700 bg-blue-50 border-blue-200' });
      if (hasFieldMatch) matchBadges.push({ label: '分野', icon: <Tag className="w-2.5 h-2.5" />, color: 'text-indigo-700 bg-indigo-50 border-indigo-200' });
      if (hasProbMatch) matchBadges.push({ label: '問題文', icon: <FileText className="w-2.5 h-2.5" />, color: 'text-emerald-700 bg-emerald-50 border-emerald-200' });
      if (hasExpMatch) matchBadges.push({ label: '解説・突破口', icon: <Sparkles className="w-2.5 h-2.5" />, color: 'text-purple-700 bg-purple-50 border-purple-200' });
      if (hasMemoMatch) matchBadges.push({ label: '気づきメモ', icon: <Lightbulb className="w-2.5 h-2.5" />, color: 'text-amber-700 bg-amber-50 border-amber-200' });
      if (hasChatMatch) matchBadges.push({ label: 'AI対話', icon: <MessageSquare className="w-2.5 h-2.5" />, color: 'text-cyan-700 bg-cyan-50 border-cyan-200' });

      if (hasProbMatch) {
        const snippet = extractMathSnippet(prob.problemText, searchTokens);
        if (snippet) matchSnippet = { source: '問題文', text: snippet, icon: <FileText className="w-2.5 h-2.5" /> };
      } else if (hasExpMatch) {
        const snippet = extractMathSnippet(prob.breakthroughPoint || prob.analysisResult, searchTokens);
        if (snippet) matchSnippet = { source: '解説・突破口', text: snippet, icon: <Sparkles className="w-2.5 h-2.5" /> };
      } else if (hasMemoMatch) {
        const snippet = extractMathSnippet(prob.insightMemo, searchTokens);
        if (snippet) matchSnippet = { source: '気づきメモ', text: snippet, icon: <Lightbulb className="w-2.5 h-2.5" /> };
      } else if (hasChatMatch && prob.chatHistory) {
        const matchedChat = prob.chatHistory.find(c => {
          const norm = normalizeString(c.text);
          return searchTokens.some(t => tokenMatchTier(t, [norm], [stripLightChars(norm)]) > 0);
        });
        const snippet = extractMathSnippet(matchedChat?.text, searchTokens);
        if (snippet) matchSnippet = { source: 'AI対話', text: snippet, icon: <MessageSquare className="w-2.5 h-2.5" /> };
      } else {
        const snippet = extractMathSnippet(prob.problemText || prob.analysisResult, searchTokens);
        if (snippet) matchSnippet = { source: '一致', text: snippet, icon: <Search className="w-2.5 h-2.5" /> };
      }

      // Evict oldest if exceeding maximum cache limit
      if (cache.size >= MATCH_DETAILS_CACHE_MAX) {
        const firstKey = cache.keys().next().value;
        if (firstKey) cache.delete(firstKey);
      }
      cache.set(cacheKey, { matchBadges, matchSnippet });

      return {
        prob,
        textPreview,
        matchBadges,
        matchSnippet,
      };
    }
  }, [searchTokens]);

  // Virtualized list (TanStack Virtual): only the cards on screen are mounted,
  // so scrolling through all problems stays light no matter how many there are.
  // Card heights vary, so each rendered card is measured for real.
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const rowVirtualizer = useVirtualizer({
    count: sortedData.length,
    getScrollElement: () => scrollAreaRef.current,
    estimateSize: () => 96,
    overscan: 8,
    getItemKey: (index) => sortedData[index].prob.id,
    // ProblemCatalogTab と同じ理由（#185 対策）: 通知を flushSync にしない
    useFlushSync: false,
  });

  // When the search or filters change, jump back to the top of the list
  useEffect(() => {
    scrollAreaRef.current?.scrollTo({ top: 0 });
  }, [appliedSearchTerm, filterFields, fieldMatchMode, filterFolders, showOnlyWeak, searchScope, sortOrder, filterMastery]);

  // Bring the currently open problem into view (e.g. when the search overlay opens)
  useEffect(() => {
    if (!activeProblemId || sortedData.length === 0) return;
    const idx = sortedData.findIndex((item) => item.prob.id === activeProblemId);
    if (idx < 0) return;
    const t = setTimeout(() => rowVirtualizer.scrollToIndex(idx, { align: 'center' }), 60);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProblemId]);

  const handleOpenConfigModal = () => {
    if (onOpenRandomQuizConfig) {
      onOpenRandomQuizConfig(currentListFilterSnapshot);
    } else if (onStartRandomQuiz) {
      onStartRandomQuiz();
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-blue-100 shadow-sm p-3 sm:p-4 flex flex-col h-full overflow-hidden">
      {/* Compact Top Header */}
      <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100 flex-shrink-0">
        <div className="flex items-center space-x-1.5 min-w-0">
          <h3 className="font-extrabold text-slate-800 text-xs sm:text-sm truncate">
            🧠 脳内問題集
          </h3>
          <span className="text-[10px] bg-blue-100 text-blue-800 px-1.5 py-0.2 rounded font-bold">
            {filteredData.length}/{problems.length}問
          </span>
        </div>

        <div className="flex items-center space-x-1.5 flex-shrink-0">
          {/* Memo Exercise Button (Entry B) */}
          {onStartMemoExerciseWithFilter && (
            <button
              type="button"
              id="list-memo-exercise-header-btn"
              onClick={() => onStartMemoExerciseWithFilter(currentMemoFilterSnapshot)}
              className="text-[10px] px-2.5 py-0.8 rounded-lg font-extrabold bg-amber-600 hover:bg-amber-700 text-white shadow-2xs transition-all flex items-center gap-1 active:scale-95 cursor-pointer"
              title="現在の検索・絞り込み条件を引き継いで15分・20分メモ演習を開始"
            >
              <Timer className="w-3 h-3 text-amber-200" />
              <span>⏱️ この条件でメモ演習</span>
            </button>
          )}

          {/* Main Random Quiz Button (Opens Config & Setup) */}
          <button
            type="button"
            id="list-random-quiz-header-btn"
            onClick={handleOpenConfigModal}
            className={`text-[10px] px-2.5 py-0.8 rounded-lg font-extrabold bg-blue-600 hover:bg-blue-700 text-white shadow-2xs transition-all flex items-center gap-1 active:scale-95 cursor-pointer ${pickerMode ? 'hidden' : ''}`}
            title="条件を指定してランダムに10秒初手クイズを出題"
          >
            <Dices className="w-3 h-3 text-amber-300" />
            <span>🎲 ランダム出題</span>
          </button>

          <button
            type="button"
            onClick={handleToggleWeak}
            className={`text-[10px] px-2 py-0.8 rounded-lg font-bold border transition-colors flex items-center gap-0.5 cursor-pointer ${
              showOnlyWeak
                ? 'bg-amber-100 text-amber-800 border-amber-300 ring-1 ring-amber-400'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            title="弱点問題のみ表示"
          >
            <AlertTriangle className="w-2.5 h-2.5 text-amber-500" />
            <span>弱点 ({problems.filter(p => p.isWeak).length})</span>
          </button>

          <button
            type="button"
            id="favorite-filter-btn"
            onClick={handleToggleFavoriteFilter}
            className={`text-[10px] px-2 py-0.8 rounded-lg font-bold border transition-colors flex items-center gap-0.5 cursor-pointer ${
              showOnlyFavorite
                ? 'bg-rose-100 text-rose-800 border-rose-300 ring-1 ring-rose-400 font-black'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            title="お気に入り（復習重点）問題のみ表示"
          >
            <Heart className={`w-2.5 h-2.5 ${showOnlyFavorite ? 'text-rose-600 fill-rose-600' : 'text-slate-500'}`} />
            <span>お気に入り ({favoriteCount})</span>
          </button>

          <button
            type="button"
            onClick={() => setShowFiltersOnMobile(!showFiltersOnMobile)}
            className={`p-1 rounded-lg border transition-colors md:hidden cursor-pointer ${
              showFiltersOnMobile || hasActiveFilters
                ? 'bg-blue-50 text-blue-700 border-blue-200'
                : 'bg-slate-50 text-slate-500 border-slate-200'
            }`}
            title="フィルター切替" aria-label="フィルター切替"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>

          {onToggleCollapse && (
            <button
              type="button"
              id="sidebar-collapse-btn"
              onClick={onToggleCollapse}
              className="p-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors hidden md:flex items-center justify-center cursor-pointer"
              title="問題リストを折りたたむ（解説を全画面表示）" aria-label="問題リストを折りたたむ（解説を全画面表示）"
            >
              <PanelLeftClose className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Confirmed Search Input Bar with "🔍 検索" Button (Fully Isolated from Parent Re-renders) */}
      <div className="space-y-1.5 mb-2.5 flex-shrink-0">
        <SearchInputBar
          id="list-search-input"
          value={appliedSearchTerm}
          placeholder="大学名・分野・キーワードで検索 (Enterで確定)..."
          size="md"
          inputClassName="shadow-2xs focus:bg-white"
          buttonClassName="shadow-xs font-black"
          onSearch={handleExecuteSearch}
          onClear={handleClearSearch}
        />

        {/* 最近の検索: 検索していない時だけ、タップで再検索できるチップを出す */}
        {!appliedSearchTerm && <SearchHistoryChips onSelect={handleExecuteSearch} />}

        {/* Shortcut Buttons: Launch Random Quiz or Export Markdown from Current Filter Conditions */}
        {hasActiveFilters && filteredProblemsList.length > 0 && (
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-1 animate-fadeIn ${pickerMode ? 'hidden' : ''}`}>
            <button
              type="button"
              id="list-random-quiz-from-filter-btn"
              onClick={handleOpenConfigModal}
              className="w-full py-1 px-2 bg-gradient-to-r from-indigo-50 to-blue-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg text-[10.5px] font-extrabold flex items-center justify-between transition-all cursor-pointer shadow-2xs active:scale-98"
              title="現在の検索・絞り込み結果からランダム出題"
            >
              <div className="flex items-center gap-1 min-w-0">
                <Dices className="w-3 h-3 text-indigo-600 shrink-0" />
                <span className="truncate">🎯 絞込から出題</span>
              </div>
              <ChevronRight className="w-3 h-3 text-indigo-500 shrink-0" />
            </button>

            <button
              type="button"
              id="list-export-filtered-btn"
              onClick={handleExportFilteredProblems}
              className="w-full py-1 px-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[10.5px] font-extrabold flex items-center justify-between transition-all cursor-pointer shadow-2xs active:scale-98"
              title="現在の絞り込み条件（検索・分野タグ・フォルダ等）の全問題をMarkdownファイルとして出力"
            >
              <div className="flex items-center gap-1 min-w-0">
                <FileText className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="truncate">📄 絞込結果({filteredProblemsList.length}問)を出力</span>
              </div>
              <span className="text-[9.5px] font-bold text-emerald-700 shrink-0">.md</span>
            </button>
          </div>
        )}

        {/* Applied Search Badge Indicator */}
        {appliedSearchTerm && (
          <div className="flex items-center justify-between text-[10px] bg-blue-50/80 border border-blue-200/80 rounded-md px-2 py-0.5 text-blue-900">
            <span className="truncate">
              検索適用中: <strong className="font-bold">「{appliedSearchTerm}」</strong> ({filteredData.length}件ヒット)
            </span>
            <div className="flex items-center gap-1.5 shrink-0 ml-1">
              <button
                type="button"
                onClick={handleExportFilteredProblems}
                className="text-emerald-700 hover:text-emerald-900 font-bold cursor-pointer hover:underline flex items-center gap-0.5"
                title="この検索結果をMarkdownファイルとして出力"
              >
                <FileText className="w-2.5 h-2.5" />
                <span>出力</span>
              </button>
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-blue-600 hover:text-blue-800 font-bold cursor-pointer"
              >
                解除
              </button>
            </div>
          </div>
        )}

        {/* もしかして: 結果が薄いとき、君の問題の中にある近い言葉を提案 */}
        {appliedSearchTerm && filteredData.length < 5 && searchSuggestions.length > 0 && (
          <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] bg-amber-50/80 border border-amber-200/80 rounded-md px-2 py-1 text-amber-900">
            <span className="font-bold shrink-0">もしかして:</span>
            {searchSuggestions.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => handleExecuteSearch(term)}
                className="px-1.5 py-0.5 bg-white border border-amber-300 rounded-full font-bold text-amber-800 cursor-pointer hover:bg-amber-100"
              >
                {term}
              </button>
            ))}
          </div>
        )}

        {/* AIで探す: ふわふわした説明からAIに候補を選ばせる */}
        {appliedSearchTerm && (
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => handleAiSearch(appliedSearchTerm)}
              disabled={aiSearchState === 'loading'}
              className="w-full py-1.5 px-2 bg-violet-600 hover:bg-violet-700 text-white rounded-lg text-[11px] font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-98 disabled:opacity-50"
              title="検索語をイメージとしてAIに渡し、候補の中から合いそうな問題を選ばせます（AI精査と同じキー・無料枠）"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {aiSearchState === 'loading' ? 'AIが探しています…' : `AIで探す（「${appliedSearchTerm}」のイメージで）`}
            </button>
            {aiSearchState === 'error' && (
              <div className="text-[10.5px] text-red-700 bg-red-50 border border-red-200 rounded-md px-2 py-1">{aiSearchError}</div>
            )}
            {aiSearchState === 'done' && aiPicks.length === 0 && (
              <div className="text-[10.5px] text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-1">
                候補の中に合いそうな問題は見つかりませんでした。言葉を変えてもう一度どうぞ。
              </div>
            )}
          </div>
        )}

        {/* Mastery Status Segmented Control (すべて / 未挑戦 / 要復習 / できた) */}
        <div className="grid grid-cols-4 gap-1 p-0.5 bg-slate-100/90 rounded-xl border border-slate-200/90 text-[10px]">
          <button
            type="button"
            onClick={() => handleSelectMasteryFilter('all')}
            className={`py-1 px-0.5 rounded-lg font-bold flex flex-col items-center justify-center transition-all cursor-pointer ${
              filterMastery === 'all'
                ? 'bg-white text-slate-900 shadow-2xs font-extrabold border border-slate-200'
                : 'text-slate-500 hover:text-slate-800'
            }`}
            title="全問題を表示"
          >
            <span className="leading-none">すべて</span>
            <span className="text-[9px] font-mono opacity-80 mt-0.5">{problems.length}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMasteryFilter('unattempted')}
            className={`py-1 px-0.5 rounded-lg font-bold flex flex-col items-center justify-center transition-all cursor-pointer ${
              filterMastery === 'unattempted'
                ? 'bg-slate-700 text-white shadow-2xs font-extrabold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
            title="まだ挑んでない（未挑戦）問題を表示"
          >
            <span className="leading-none flex items-center gap-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
              <span>未挑戦</span>
            </span>
            <span className="text-[9px] font-mono opacity-80 mt-0.5">{unattemptedCount}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMasteryFilter('failed')}
            className={`py-1 px-0.5 rounded-lg font-bold flex flex-col items-center justify-center transition-all cursor-pointer ${
              filterMastery === 'failed'
                ? 'bg-rose-600 text-white shadow-2xs font-extrabold'
                : 'text-rose-700 hover:text-rose-900'
            }`}
            title="出来なかった（要復習・苦手）問題を表示"
          >
            <span className="leading-none flex items-center gap-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
              <span>要復習</span>
            </span>
            <span className="text-[9px] font-mono opacity-80 mt-0.5">{failedCount}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSelectMasteryFilter('mastered')}
            className={`py-1 px-0.5 rounded-lg font-bold flex flex-col items-center justify-center transition-all cursor-pointer ${
              filterMastery === 'mastered'
                ? 'bg-emerald-600 text-white shadow-2xs font-extrabold'
                : 'text-emerald-700 hover:text-emerald-900'
            }`}
            title="できるようになった（習得済）問題を表示"
          >
            <span className="leading-none flex items-center gap-0.5">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
              <span>できた</span>
            </span>
            <span className="text-[9px] font-mono opacity-80 mt-0.5">{masteredCount}</span>
          </button>
        </div>

        {/* Row 1: Folder Filter & Field Filter (Multi-select popovers) */}
        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          {/* Folder Multi-select Popover */}
          <div ref={folderPickerRef} className="relative min-w-0">
            <button
              type="button"
              id="folder-filter-container"
              onClick={() => {
                setIsFolderPickerOpen(!isFolderPickerOpen);
                setIsFieldPickerOpen(false);
              }}
              className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg border text-[10.5px] shadow-2xs transition-all cursor-pointer text-left ${
                filterFolders.length > 0
                  ? 'border-amber-300 bg-amber-50/80 text-amber-950 font-extrabold ring-1 ring-amber-300/40'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
              title="フォルダで絞り込み（複数選択可）"
            >
              <div className="flex items-center space-x-1 min-w-0 truncate">
                <Folder className={`w-3 h-3 shrink-0 ${filterFolders.length > 0 ? 'text-amber-600' : 'text-slate-500'}`} />
                <span className="truncate">
                  {filterFolders.length === 0
                    ? 'フォルダ: すべて'
                    : filterFolders.length === 1
                    ? (filterFolders[0] === 'uncategorized' ? '未分類' : folderMap.get(filterFolders[0]) || 'フォルダ')
                    : `フォルダ: ${filterFolders.length}件`}
                </span>
              </div>
              <ChevronDown className={`w-3 h-3 text-slate-500 shrink-0 transition-transform ${isFolderPickerOpen ? 'rotate-180' : ''}`} />
            </button>

            {isFolderPickerOpen && (
              <div className="absolute left-0 top-full mt-1 z-50 w-56 max-h-64 overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl p-1.5 space-y-0.5 text-xs animate-fadeIn custom-scrollbar">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-500 border-b border-slate-100 flex items-center justify-between">
                  <span>フォルダ（複数選択可）</span>
                  {filterFolders.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleToggleFilterFolder('すべて')}
                      className="text-blue-600 hover:underline cursor-pointer"
                    >
                      リセット
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleFilterFolder('すべて')}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all text-left cursor-pointer ${
                    filterFolders.length === 0
                      ? 'bg-blue-50 text-blue-800 font-extrabold'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span className={`w-4 h-4 rounded flex items-center justify-center border ${filterFolders.length === 0 ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
                      {filterFolders.length === 0 && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="truncate">すべてのフォルダ</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">{problems.length}</span>
                </button>

                {folders && folders.map((f) => {
                  const isChecked = filterFolders.includes(f.id);
                  const count = folderCounts[f.id] || 0;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleToggleFilterFolder(f.id)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all text-left cursor-pointer ${
                        isChecked
                          ? 'bg-amber-50 text-amber-950 font-extrabold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 truncate min-w-0 pr-1">
                        <span className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${isChecked ? 'bg-amber-600 border-amber-600 text-white' : 'border-slate-300 bg-white'}`}>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                        <span className="truncate">{f.name}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">{count}</span>
                    </button>
                  );
                })}

                {/* Uncategorized */}
                <button
                  type="button"
                  onClick={() => handleToggleFilterFolder('uncategorized')}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all text-left cursor-pointer ${
                    filterFolders.includes('uncategorized')
                      ? 'bg-slate-100 text-slate-900 font-extrabold'
                      : 'hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${filterFolders.includes('uncategorized') ? 'bg-slate-800 border-slate-800 text-white' : 'border-slate-300 bg-white'}`}>
                      {filterFolders.includes('uncategorized') && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="truncate">未分類</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">{folderCounts.uncategorized || 0}</span>
                </button>
              </div>
            )}
          </div>

          {/* Field Multi-select Popover */}
          <div ref={fieldPickerRef} className="relative min-w-0">
            <button
              type="button"
              id="field-filter-container"
              onClick={() => {
                setIsFieldPickerOpen(!isFieldPickerOpen);
                setIsFolderPickerOpen(false);
              }}
              className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg border text-[10.5px] shadow-2xs transition-all cursor-pointer text-left ${
                filterFields.length > 0
                  ? 'border-blue-300 bg-blue-50/80 text-blue-950 font-extrabold ring-1 ring-blue-300/40'
                  : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
              }`}
              title="分野・タグで絞り込み（複数選択可）"
            >
              <div className="flex items-center space-x-1 min-w-0 truncate">
                <Filter className={`w-3 h-3 shrink-0 ${filterFields.length > 0 ? 'text-blue-600' : 'text-slate-500'}`} />
                <span className="truncate">
                  {filterFields.length === 0
                    ? '分野: すべて'
                    : filterFields.length === 1
                    ? `分野: ${filterFields[0]}`
                    : `分野: ${filterFields.length}件 (${fieldMatchMode === 'all' ? 'AND' : 'OR'})`}
                </span>
              </div>
              <ChevronDown className={`w-3 h-3 text-slate-500 shrink-0 transition-transform ${isFieldPickerOpen ? 'rotate-180' : ''}`} />
            </button>

            {isFieldPickerOpen && (
              <div className="absolute right-0 top-full mt-1 z-50 w-56 max-h-64 overflow-y-auto bg-white rounded-xl border border-slate-200 shadow-xl p-1.5 space-y-0.5 text-xs animate-fadeIn custom-scrollbar">
                <div className="px-2 py-1 text-[10px] font-bold text-slate-500 border-b border-slate-100 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5">
                    <span>分野・タグ</span>
                    {/* AND / OR Match Mode Toggle Button */}
                    <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 text-[9.5px] font-bold border border-slate-300/60 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFieldMatchMode('all');
                        }}
                        className={`px-1.5 py-0.2 rounded-md transition-all cursor-pointer ${
                          fieldMatchMode === 'all'
                            ? 'bg-blue-600 text-white font-black shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="AND絞り込み: 選択したすべてのタグを含む問題を表示"
                      >
                        AND
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFieldMatchMode('any');
                        }}
                        className={`px-1.5 py-0.2 rounded-md transition-all cursor-pointer ${
                          fieldMatchMode === 'any'
                            ? 'bg-blue-600 text-white font-black shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                        title="OR絞り込み: 選択したタグのいずれかを含む問題を表示"
                      >
                        OR
                      </button>
                    </div>
                  </div>
                  {filterFields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleToggleFilterField('すべて')}
                      className="text-blue-600 hover:underline cursor-pointer"
                    >
                      リセット
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleToggleFilterField('すべて')}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all text-left cursor-pointer ${
                    filterFields.length === 0
                      ? 'bg-blue-50 text-blue-800 font-extrabold'
                      : 'hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-1.5 truncate">
                    <span className={`w-4 h-4 rounded flex items-center justify-center border ${filterFields.length === 0 ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
                      {filterFields.length === 0 && <Check className="w-3 h-3 stroke-[3]" />}
                    </span>
                    <span className="truncate">すべての分野</span>
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">{problems.length}</span>
                </button>

                {tags.map((tag) => {
                  const isChecked = filterFields.includes(tag);
                  const count = tagCounts[tag] || 0;
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleFilterField(tag)}
                      className={`w-full flex items-center justify-between px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all text-left cursor-pointer ${
                        isChecked
                          ? 'bg-blue-50 text-blue-900 font-extrabold'
                          : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 truncate min-w-0 pr-1">
                        <span className={`w-4 h-4 rounded shrink-0 flex items-center justify-center border ${isChecked ? 'bg-blue-600 border-blue-600 text-white' : 'border-slate-300 bg-white'}`}>
                          {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                        </span>
                        <Tag className="w-3 h-3 text-blue-500 shrink-0" />
                        <span className="truncate">{tag}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">{count}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Selected Filter Chips with quick remove */}
        {(filterFolders.length > 0 || filterFields.length > 0 || showOnlyFavorite) && (
          <div className="flex flex-wrap gap-1 items-center pt-1 text-[10px]">
            {showOnlyFavorite && (
              <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-800 border border-rose-200 px-1.5 py-0.5 rounded-md font-bold">
                <Heart className="w-2.5 h-2.5 fill-rose-500 text-rose-500" />
                <span>お気に入りのみ</span>
                <button
                  type="button"
                  onClick={() => setShowOnlyFavorite(false)}
                  className="hover:text-rose-900 cursor-pointer"
                  title="解除" aria-label="解除"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            )}
            {filterFolders.map((fId) => (
              <span
                key={fId}
                className="inline-flex items-center gap-1 bg-amber-50 text-amber-900 border border-amber-200 px-1.5 py-0.5 rounded-md font-bold"
              >
                <Folder className="w-2.5 h-2.5 text-amber-600" />
                <span className="truncate max-w-[80px]">
                  {fId === 'uncategorized' ? '未分類' : folderMap.get(fId) || 'フォルダ'}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleFilterFolder(fId)}
                  className="hover:text-amber-700 cursor-pointer"
                  title="解除" aria-label="解除"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
            {filterFields.length > 1 && (
              <span className="inline-flex rounded-md p-0.5 bg-slate-200/90 text-[9.5px] font-bold border border-slate-300/60 items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setFieldMatchMode('all')}
                  className={`px-1.5 py-0.2 rounded transition-all cursor-pointer ${
                    fieldMatchMode === 'all'
                      ? 'bg-blue-600 text-white font-black shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="AND絞り込み: すべてのタグを含む"
                >
                  AND
                </button>
                <button
                  type="button"
                  onClick={() => setFieldMatchMode('any')}
                  className={`px-1.5 py-0.2 rounded transition-all cursor-pointer ${
                    fieldMatchMode === 'any'
                      ? 'bg-blue-600 text-white font-black shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="OR絞り込み: いずれかのタグを含む"
                >
                  OR
                </button>
              </span>
            )}
            {filterFields.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 bg-blue-50 text-blue-900 border border-blue-200 px-1.5 py-0.5 rounded-md font-bold"
              >
                <Tag className="w-2.5 h-2.5 text-blue-600" />
                <span className="truncate max-w-[80px]">{tag}</span>
                <button
                  type="button"
                  onClick={() => handleToggleFilterField(tag)}
                  className="hover:text-blue-700 cursor-pointer"
                  title="解除" aria-label="解除"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={() => {
                setFilterFolders([]);
                setFilterFields([]);
              }}
              className="text-slate-500 hover:text-slate-700 underline cursor-pointer ml-0.5"
            >
              クリア
            </button>
          </div>
        )}

        {/* Row 2: Sort Order Selector & Active Filter Reset */}
        <div className="flex items-center justify-between gap-1.5 pt-0.5">
          {/* Sort Order Dropdown */}
          <div 
            id="list-sort-container"
            className={`flex-1 flex items-center space-x-1 border rounded-lg px-2 py-1 text-[10.5px] shadow-2xs min-w-0 transition-all ${
              sortOrder !== 'newest'
                ? 'border-blue-300 bg-blue-50/70 text-blue-900 focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-300'
                : 'border-slate-200 bg-white text-slate-800 focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-200'
            }`}
          >
            <ArrowUpDown className={`w-3 h-3 shrink-0 ${sortOrder !== 'newest' ? 'text-blue-600' : 'text-slate-500'}`} />
            <span className={`font-bold shrink-0 ${sortOrder !== 'newest' ? 'text-blue-700' : 'text-slate-500'}`}>順序:</span>
            <select
              id="list-sort-select"
              value={sortOrder}
              onChange={(e) => handleSortChange(e.target.value as SortOrder)}
              className={`bg-transparent border-none outline-none cursor-pointer font-bold w-full truncate text-[10.5px] ${
                sortOrder !== 'newest' ? 'text-blue-900 font-extrabold' : 'text-slate-800'
              }`}
              title="リストの並べ替え順"
            >
              <option value="newest">🕒 新しい順</option>
              <option value="oldest">⏳ 古い順</option>
              <option value="university">🏛️ 大学・出典順</option>
              <option value="weak">⭐ 弱点優先</option>
              <option value="memo">📝 メモした順 (更新が新しい順)</option>
            </select>
          </div>

          {/* Favorite Filter Toggle Button */}
          <button
            type="button"
            id="problemlist-favorite-toggle-btn"
            onClick={handleToggleFavoriteFilter}
            className={`px-2 py-1 rounded-lg border text-[10.5px] font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0 active:scale-95 shadow-2xs ${
              showOnlyFavorite
                ? 'bg-rose-500 text-white border-rose-500 font-extrabold ring-1 ring-rose-300'
                : 'bg-white hover:bg-rose-50/50 hover:text-rose-600 text-slate-700 border-slate-200'
            }`}
            title={showOnlyFavorite ? "お気に入り絞り込みを解除" : "お気に入り問題のみ表示"}
          >
            <Heart className={`w-3 h-3 ${showOnlyFavorite ? 'fill-white text-white' : 'text-rose-500'}`} />
            <span>お気に入り</span>
            {favoriteCount > 0 && (
              <span className={`text-[9.5px] px-1 rounded-full ${showOnlyFavorite ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'}`}>
                {favoriteCount}
              </span>
            )}
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="text-[10px] px-2 py-1 text-slate-500 hover:text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg font-bold shrink-0 flex items-center gap-1 transition-colors cursor-pointer"
              title="すべての絞り込み条件をクリア"
            >
              <X className="w-3 h-3" />
              <span>絞込解除</span>
            </button>
          )}
        </div>

        {/* Row 2: Search Scope Selector & Tag Edit Button */}
        <div className={`space-y-1.5 ${showFiltersOnMobile ? 'block' : 'hidden md:block'}`}>
          <div className="flex items-center space-x-1 overflow-x-auto pb-0.5">
            <span className="text-[10px] text-slate-500 font-bold shrink-0">対象:</span>
            {(['all', 'problem', 'explanation', 'memo'] as SearchScope[]).map((scope) => (
              <button
                key={scope}
                type="button"
                onClick={() => handleScopeChange(scope)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-colors shrink-0 cursor-pointer ${
                  searchScope === scope
                    ? 'bg-slate-700 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {scope === 'all' && '全対象'}
                {scope === 'problem' && '問題文'}
                {scope === 'explanation' && '解説・突破口'}
                {scope === 'memo' && '気づきメモ'}
              </button>
            ))}

            <div className="flex-1" />

            {/* Source management trigger */}
            {onOpenSourceManagement && (
              <button
                type="button"
                id="manage-sources-btn"
                onClick={onOpenSourceManagement}
                className={`flex items-center space-x-0.5 px-1.5 py-0.8 rounded-lg text-[10px] font-bold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-800 border border-slate-200 hover:border-blue-200 transition-colors shrink-0 cursor-pointer ${pickerMode ? 'hidden' : ''}`}
                title="大学・出典マスターの管理と一括置換"
              >
                <School className="w-2.5 h-2.5 text-blue-600" />
                <span>出典管理</span>
              </button>
            )}

            {/* Tag edit trigger */}
            <button
              type="button"
              id="edit-tags-btn"
              onClick={() => setIsEditTagsModalOpen(true)}
              className={`flex items-center space-x-0.5 px-1.5 py-0.8 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 transition-colors shrink-0 cursor-pointer ${pickerMode ? 'hidden' : ''}`}
            >
              <Tag className="w-2.5 h-2.5" />
              <span>タグ編集</span>
            </button>
          </div>
        </div>
      </div>

      {/* Edit Tags Modal Popup */}
      {isEditTagsModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-xs w-full max-h-[80vh] flex flex-col p-4 animate-fadeIn text-slate-800">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3 flex-shrink-0">
              <div className="flex items-center space-x-1.5">
                <Tag className="w-4 h-4 text-blue-600" />
                <h4 className="font-extrabold text-slate-800 text-xs">🏷️ 分野タグ編集</h4>
              </div>
              <button
                type="button"
                onClick={() => setIsEditTagsModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-full cursor-pointer"
               aria-label="閉じる">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-1 mb-3 bg-slate-50 rounded-xl p-2 max-h-[35vh]">
              {tags.map((tag) => (
                <div 
                  key={tag} 
                  className="flex items-center justify-between bg-white px-2.5 py-1 text-xs text-slate-800 font-bold rounded-lg border border-slate-200/70"
                >
                  <span>{tag}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteTag(tag)}
                    className="p-0.5 text-red-500 hover:text-red-700 rounded cursor-pointer"
                    title={`${tag}を削除`} aria-label={`${tag}を削除`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center space-x-1.5 pt-2 border-t border-slate-100 flex-shrink-0">
              <input
                type="text"
                value={newTagInput}
                onChange={(e) => setNewTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTag();
                  }
                }}
                placeholder="新タグ (例: 空間図形)"
                className="flex-1 text-xs px-2.5 py-1.5 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
              />
              <button
                type="button"
                onClick={handleAddTag}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg flex items-center cursor-pointer"
              >
                <Plus className="w-3 h-3 mr-0.5" />
                <span>追加</span>
              </button>
            </div>
            
            <button
              type="button"
              onClick={() => setIsEditTagsModalOpen(false)}
              className="mt-3 w-full py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all cursor-pointer"
            >
              完了
            </button>
          </div>
        </div>
      )}

      {/* Problem Scroll Area with Memoized ProblemCardItems (chunk-loaded) */}
      <div
        id="problem-scroll-area"
        ref={scrollAreaRef}
        className="flex-1 min-h-0 overflow-y-auto pr-0.5 scrollbar-thin"
      >
        {/* AIで探すの候補: 固定の操作エリアではなくスクロール領域の先頭に置く。
            ここに置かないと候補の分だけ操作エリア（flex-shrink-0）が伸びて、
            元の検索結果リストの表示領域が潰れてスクロールできなくなる */}
        {aiSearchState === 'done' && aiPicks.length > 0 && (
          <div
            id="ai-search-picks"
            className="border border-violet-200 bg-violet-50/60 rounded-lg overflow-hidden mb-1.5"
          >
            <div className="px-2 py-1 text-[10px] font-black text-violet-800 bg-violet-100/70">
              AIの候補（{aiPicks.length}件）— この下に今まで通りの検索結果が続きます
            </div>
            {/* v192: 候補も通常の検索結果と同じ ProblemCardItem で出す（本人の希望）。
                AI固有の情報は「AIの理由」の帯だけカードの上に付ける */}
            <div className="p-1.5 space-y-2">
              {aiPicks.map((pick) => (
                <div key={pick.problem.id}>
                  <div
                    className="mb-1 flex items-start gap-1 rounded-md border border-violet-200 bg-violet-100/70 px-2 py-1 text-[10.5px] leading-relaxed text-violet-900"
                    data-testid={`ai-pick-reason-${pick.problem.id}`}
                  >
                    <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-violet-600" />
                    <span>
                      <span className="font-black">AIの理由：</span>
                      {pick.reason}
                    </span>
                  </div>
                  <ProblemCardItem
                    prob={pick.problem}
                    isSelected={activeProblemId === pick.problem.id}
                    searchTokens={searchTokens}
                    folderNames={getProblemFolderIds(pick.problem).map(id => folderMap.get(id)).filter((name): name is string => Boolean(name))}
                    onSelect={handleSelectProblemCb}
                    onToggleWeak={handleToggleWeakCb}
                    onToggleFavorite={handleToggleFavoriteCb}
                    onAddToReview={onAddToReview ? handleAddToReviewCb : undefined}
                    onNextAction={onNextAction ? handleNextActionCb : undefined}
                    onStartSingleExercise={onStartSingleExercise ? handleStartSingleExerciseCb : undefined}
                    nextActionRegistered={nextActionRegisteredIds?.has(pick.problem.id) ?? false}
                    onSetMasteryStatus={onSetMasteryStatus}
                    onCycleMasteryStatus={onCycleMasteryStatus}
                    onDelete={handleDeleteProblemCb}
                    onStartQuiz={handleStartQuizCb}
                    onFilterByUniversity={handleFilterByUniversity}
                  />
                </div>
              ))}
            </div>
          </div>
        )}
        {sortedData.length === 0 ? (
          <div className="text-center py-8 text-slate-500">
            <Calendar className="w-8 h-8 mx-auto stroke-1 mb-1 text-slate-300" />
            <p className="text-xs font-bold">
              {appliedSearchTerm && isMiniSearchBuilding() ? '検索の準備中です…' : '問題が見つかりません'}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              {appliedSearchTerm && isMiniSearchBuilding()
                ? 'あいまい検索の索引を作っています。完成すると結果が表示されます。'
                : appliedSearchTerm ? '検索ワードを変えてお試しください' : '新規問題を登録してください'}
            </p>
          </div>
        ) : (
          <>
            <div
              style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}
            >
              {rowVirtualizer.getVirtualItems().map((vItem) => {
                const indexed = sortedData[vItem.index];
                const { prob, textPreview, matchBadges, matchSnippet } = getMatchDetails(indexed);
                const isSelected = activeProblemId === prob.id;
                return (
                  <div
                    key={vItem.key}
                    data-index={vItem.index}
                    ref={rowVirtualizer.measureElement}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vItem.start}px)`,
                      paddingBottom: '6px',
                    }}
                  >
                    <ProblemCardItem
                  key={prob.id}
                  prob={prob}
                  isSelected={isSelected}
                  textPreview={textPreview}
                  searchTokens={searchTokens}
                  matchBadges={matchBadges}
                  riskBadgeLabel={mistakeRiskLabels?.get(prob.id)}
                  matchSnippet={matchSnippet}
                  folderNames={getProblemFolderIds(prob).map(id => folderMap.get(id)).filter((name): name is string => Boolean(name))}
                  onSelect={handleSelectProblemCb}
                  onToggleWeak={handleToggleWeakCb}
                  onToggleFavorite={handleToggleFavoriteCb}
                  onAddToReview={onAddToReview ? handleAddToReviewCb : undefined}
                  onNextAction={onNextAction ? handleNextActionCb : undefined}
                  onStartSingleExercise={onStartSingleExercise ? handleStartSingleExerciseCb : undefined}
                  nextActionRegistered={nextActionRegisteredIds?.has(prob.id) ?? false}
                  onSetMasteryStatus={onSetMasteryStatus}
                  onCycleMasteryStatus={onCycleMasteryStatus}
                  onDelete={handleDeleteProblemCb}
                  onStartQuiz={handleStartQuizCb}
                  onFilterByUniversity={handleFilterByUniversity}
                />
                  </div>
                );
              })}
            </div>
            <div className="pt-1 pb-1.5 px-0.5 text-[10px] text-slate-500 font-medium text-right">
              全 {sortedData.length} 問
            </div>
          </>
        )}
      </div>

      {/* Persistent Bottom Bar: Backup / Data Management */}
      {onOpenDataManagement && (
        <div className="pt-2 mt-2 border-t border-slate-100 flex-shrink-0">
          <button
            type="button"
            id="open-data-management-btn"
            onClick={onOpenDataManagement}
            className="w-full py-2 px-3 bg-slate-50 hover:bg-emerald-50/70 text-slate-700 hover:text-emerald-800 border border-slate-200 hover:border-emerald-300 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 shadow-2xs"
            title="問題データのバックアップ・Googleドライブ/Gemini/NotebookLM検索用出力・復元"
          >
            <Database className="w-3.5 h-3.5 text-emerald-600" />
            <span>📦 データ管理 / Googleドライブ・Gemini出力</span>
          </button>
        </div>
      )}
    </div>
  );
});
