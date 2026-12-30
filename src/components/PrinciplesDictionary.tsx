/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback, useEffect, useDeferredValue, memo } from 'react';
import { 
  Sparkles, 
  Search, 
  Star, 
  Layers, 
  X, 
  Filter, 
  Database,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ArrowUpDown,
  Folder,
  Check
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { MathProblem, FilePayload, ProblemFolder } from '../types';
import { extractPrinciplesFromProblem, ExtractedPrinciple } from '../lib/principleExtractor';
import { parseProblemFields } from '../lib/tagUtils';
import { PrincipleCardItem, PrincipleFolderBadge } from './PrincipleCardItem';
import { getProblemFolderIds, problemMatchesFolder } from '../lib/folderUtils';
import { getFolderColorConfig } from '../lib/folderStorage';
import { SearchInputBar } from './SearchInputBar';

export type PrinciplesSortOrder = 'newest' | 'oldest' | 'university' | 'weak' | 'memo';

const PRINCIPLES_SORT_STORAGE_KEY = 'science_principles_sort_order';
export const PRINCIPLES_SEARCH_STORAGE_KEY = 'science_principles_search_term';
export const PRINCIPLES_TAG_STORAGE_KEY = 'science_principles_tag';
export const PRINCIPLES_TAGS_STORAGE_KEY = 'science_principles_tags';
export const PRINCIPLES_WEAK_STORAGE_KEY = 'science_principles_weak';
export const PRINCIPLES_FOLDER_STORAGE_KEY = 'science_principles_folder_filter';
export const PRINCIPLES_FOLDERS_STORAGE_KEY = 'science_principles_folders_filter';

function getStoredPrinciplesSortOrder(): PrinciplesSortOrder {
  if (typeof window === 'undefined' || !window.localStorage) return 'newest';
  try {
    const saved = localStorage.getItem(PRINCIPLES_SORT_STORAGE_KEY);
    if (saved && ['newest', 'oldest', 'university', 'weak', 'memo'].includes(saved)) {
      return saved as PrinciplesSortOrder;
    }
  } catch {
    // Ignore storage errors
  }
  return 'newest';
}

interface PrinciplesDictionaryProps {
  problems: MathProblem[];
  folders?: ProblemFolder[];
  onOpenProblem: (problemId: string) => void;
  tags: string[];
  onOpenDataManagement?: () => void;
  onOpenImageLightbox?: (imgData: string, title: string) => void;
  onUpdateProblemMemo?: (problemId: string, memoText: string, memoFile?: FilePayload | null) => void;
  onCycleMasteryStatus?: (problemId: string) => void;
  ownReviewProblemIds?: Set<string>;
  onRequestAddOwnReview?: (problem: { id: string }) => void;
  /** 予約ボックス・復習ボックスのどれかに登録済みの問題ID（カードの印用。v140） */
  nextActionRegisteredIds?: Set<string>;
}

const INITIAL_DISPLAY_COUNT = 8;
const PAGE_INCREMENT = 8;

export default memo(function PrinciplesDictionary({
  problems,
  folders,
  onOpenProblem,
  tags,
  onOpenDataManagement,
  onOpenImageLightbox,
  onUpdateProblemMemo,
  onCycleMasteryStatus,
  ownReviewProblemIds,
  onRequestAddOwnReview,
  nextActionRegisteredIds,
}: PrinciplesDictionaryProps) {
  // 1. Confirmed search state (persisted across tab switches and sessions)
  const [appliedSearchTerm, setAppliedSearchTerm] = useState(() => {
    try {
      return sessionStorage.getItem(PRINCIPLES_SEARCH_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Search is executed ONLY when the search button is clicked or Enter is pressed
  // Priority optimization: defer heavy dictionary filtering so keystrokes remain instantaneous
  const deferredSearchTerm = useDeferredValue(appliedSearchTerm);

  // Multi-select folder filter (empty means all)
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(PRINCIPLES_FOLDERS_STORAGE_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacy = sessionStorage.getItem(PRINCIPLES_FOLDER_STORAGE_KEY);
      if (legacy && legacy !== 'すべて') return [legacy];
    } catch {
      // ignore
    }
    return [];
  });

  const [selectedTags, setSelectedTags] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(PRINCIPLES_TAGS_STORAGE_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacy = sessionStorage.getItem(PRINCIPLES_TAG_STORAGE_KEY);
      if (legacy && legacy !== 'すべて') return [legacy];
    } catch {
      // ignore
    }
    return [];
  });

  const [tagMatchMode, setTagMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem('science_principles_tag_match_mode');
      return saved === 'any' ? 'any' : 'all'; // Default to 'all' (AND)
    } catch {
      return 'all';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('science_principles_tag_match_mode', tagMatchMode);
    } catch (_) {}
  }, [tagMatchMode]);

  const [showOnlyWeak, setShowOnlyWeak] = useState(() => {
    try {
      return sessionStorage.getItem(PRINCIPLES_WEAK_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Bulk expansion state for all cards' "他でも使える大原則・鉄則" (default: false = folded)
  const [bulkExpandAll, setBulkExpandAll] = useState<boolean>(false);

  const handleToggleFolder = useCallback((folderId: string) => {
    if (folderId === 'すべて' || folderId === 'all') {
      setSelectedFolderIds([]);
      try {
        sessionStorage.removeItem(PRINCIPLES_FOLDERS_STORAGE_KEY);
        sessionStorage.removeItem(PRINCIPLES_FOLDER_STORAGE_KEY);
      } catch (_) {}
      return;
    }

    setSelectedFolderIds((prev) => {
      let next: string[];
      if (prev.includes(folderId)) {
        next = prev.filter((id) => id !== folderId);
      } else {
        next = [...prev, folderId];
      }
      try {
        if (next.length > 0) {
          sessionStorage.setItem(PRINCIPLES_FOLDERS_STORAGE_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(PRINCIPLES_FOLDERS_STORAGE_KEY);
        }
      } catch (err) {
        console.warn('Failed to save principles folders to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  const handleToggleTag = useCallback((tag: string) => {
    if (tag === 'すべて') {
      setSelectedTags([]);
      try {
        sessionStorage.removeItem(PRINCIPLES_TAGS_STORAGE_KEY);
        sessionStorage.removeItem(PRINCIPLES_TAG_STORAGE_KEY);
      } catch (_) {}
      return;
    }

    setSelectedTags((prev) => {
      let next: string[];
      if (prev.includes(tag)) {
        next = prev.filter((t) => t !== tag);
      } else {
        next = [...prev, tag];
      }
      try {
        if (next.length > 0) {
          sessionStorage.setItem(PRINCIPLES_TAGS_STORAGE_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(PRINCIPLES_TAGS_STORAGE_KEY);
        }
      } catch (err) {
        console.warn('Failed to save principles tags to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  const handleToggleWeak = () => {
    setShowOnlyWeak((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem(PRINCIPLES_WEAK_STORAGE_KEY, String(next));
      } catch (err) {
        console.warn('Failed to save weak state to sessionStorage:', err);
      }
      return next;
    });
  };

  // Sort Order State (persisted to localStorage)
  const [sortOrder, setSortOrder] = useState<PrinciplesSortOrder>(getStoredPrinciplesSortOrder);

  const handleSortChange = (newOrder: PrinciplesSortOrder) => {
    setSortOrder(newOrder);
    setDisplayLimit(INITIAL_DISPLAY_COUNT);
    try {
      localStorage.setItem(PRINCIPLES_SORT_STORAGE_KEY, newOrder);
    } catch (err) {
      console.warn('Failed to save principles sortOrder to localStorage:', err);
    }
  };

  // 2. Pagination / Lazy Render Limit state (initial 8 items for 0s tab switch)
  const [displayLimit, setDisplayLimit] = useState(INITIAL_DISPLAY_COUNT);

  // Reset pagination limit when search, folder, tag, weak filter, or sort order changes
  useEffect(() => {
    setDisplayLimit(INITIAL_DISPLAY_COUNT);
  }, [appliedSearchTerm, selectedFolderIds, selectedTags, showOnlyWeak, sortOrder]);

  // Execute search upon clicking Search Button or pressing Enter
  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    setAppliedSearchTerm(trimmed);
    setDisplayLimit(INITIAL_DISPLAY_COUNT);
    try {
      if (trimmed) {
        sessionStorage.setItem(PRINCIPLES_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(PRINCIPLES_SEARCH_STORAGE_KEY);
      }
    } catch (err) {
      console.warn('Failed to save search term to sessionStorage:', err);
    }
  };

  // Clear search term and restore all items
  const handleClearSearch = () => {
    setAppliedSearchTerm('');
    setDisplayLimit(INITIAL_DISPLAY_COUNT);
    try {
      sessionStorage.removeItem(PRINCIPLES_SEARCH_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to remove search term from sessionStorage:', err);
    }
  };

  // Clear all filters
  const handleClearAllFilters = () => {
    handleClearSearch();
    setSelectedFolderIds([]);
    setSelectedTags([]);
    setShowOnlyWeak(false);
    try {
      sessionStorage.removeItem(PRINCIPLES_FOLDERS_STORAGE_KEY);
      sessionStorage.removeItem(PRINCIPLES_FOLDER_STORAGE_KEY);
      sessionStorage.removeItem(PRINCIPLES_TAGS_STORAGE_KEY);
      sessionStorage.removeItem(PRINCIPLES_TAG_STORAGE_KEY);
      sessionStorage.removeItem(PRINCIPLES_WEAK_STORAGE_KEY);
    } catch (_) {}
  };

  // Map of folders for fast lookup
  const folderMap = useMemo(() => {
    const map = new Map<string, ProblemFolder>();
    if (folders) {
      for (const f of folders) {
        map.set(f.id, f);
      }
    }
    return map;
  }, [folders]);

  const validFolderIdSet = useMemo(() => {
    return new Set(folders ? folders.map(f => f.id) : []);
  }, [folders]);

  // Folder counts across all problems
  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {
      すべて: problems.length,
      uncategorized: 0,
    };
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
  }, [problems, folders, validFolderIdSet]);

  // Extract principles from all registered problems (backed by in-memory cache)
  // Precompute createdAtTime, folderItems, and hasMemo for ultra-fast sorting and display
  const extractedList = useMemo(() => {
    return problems.map(prob => {
      const ep = extractPrinciplesFromProblem(prob);
      const createdAtTime = ep.createdAt ? (new Date(ep.createdAt).getTime() || 0) : 0;
      const hasMemo = Boolean(
        ep.insightMemo && ep.insightMemo.trim().length > 0
      );

      const assignedFolderIds = getProblemFolderIds(prob).filter(id => folderMap.has(id));
      const folderItems: PrincipleFolderBadge[] = [];
      for (const id of assignedFolderIds) {
        const f = folderMap.get(id);
        if (f) {
          folderItems.push({ id: f.id, name: f.name, color: f.color });
        }
      }

      return {
        ...ep,
        problem: prob,
        folderItems,
        createdAtTime,
        hasMemo,
      };
    });
  }, [problems, folderMap]);

  // Space-separated search tokens using deferredSearchTerm for priority optimization
  const searchTokens = useMemo(() => {
    return deferredSearchTerm
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .map(t => t.trim())
      .filter(t => t.length > 0);
  }, [deferredSearchTerm]);

  // Filter logic (OR matching for multi-folders and multi-tags)
  const filteredPrinciples = useMemo(() => {
    return extractedList.filter((item) => {
      // 0. Folder filter (OR matching)
      if (selectedFolderIds.length > 0) {
        const matchesFolder = selectedFolderIds.some((fId) =>
          problemMatchesFolder(item.problem, fId, validFolderIdSet)
        );
        if (!matchesFolder) return false;
      }

      // 1. Tag filter (AND / OR matching)
      if (selectedTags.length > 0) {
        const parsedFields = parseProblemFields(item.field);
        const matchesTag = tagMatchMode === 'all'
          ? selectedTags.every((tag) => parsedFields.includes(tag))
          : selectedTags.some((tag) => parsedFields.includes(tag));
        if (!matchesTag) return false;
      }

      // 2. Weak star filter
      if (showOnlyWeak && !item.isWeak) {
        return false;
      }

      // 3. Search query filter
      if (searchTokens.length === 0) return true;

      const searchableText = [
        item.university,
        item.field,
        item.problemTitle,
        item.problemText,
        item.principlesText,
        item.breakthroughText,
        item.insightMemo,
      ]
        .filter(Boolean)
        .join(' ')
        .normalize('NFKC')
        .toLowerCase();

      return searchTokens.every(token => searchableText.includes(token));
    });
  }, [extractedList, selectedFolderIds, validFolderIdSet, selectedTags, tagMatchMode, showOnlyWeak, searchTokens]);

  // High-performance memoized sort
  const sortedPrinciples = useMemo(() => {
    if (filteredPrinciples.length <= 1) return filteredPrinciples;

    const list = [...filteredPrinciples];
    list.sort((a, b) => {
      switch (sortOrder) {
        case 'oldest': {
          if (a.createdAtTime !== b.createdAtTime) {
            return a.createdAtTime - b.createdAtTime;
          }
          return a.problemId.localeCompare(b.problemId);
        }
        case 'university': {
          const univA = (a.university || '').trim();
          const univB = (b.university || '').trim();
          if (!univA && univB) return 1;
          if (univA && !univB) return -1;
          const cmp = univA.localeCompare(univB, 'ja', { numeric: true });
          if (cmp !== 0) return cmp;
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.problemId.localeCompare(b.problemId);
        }
        case 'weak': {
          const weakA = a.isWeak ? 1 : 0;
          const weakB = b.isWeak ? 1 : 0;
          if (weakA !== weakB) {
            return weakB - weakA; // weak first
          }
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.problemId.localeCompare(b.problemId);
        }
        case 'memo': {
          const memoA = a.hasMemo ? 1 : 0;
          const memoB = b.hasMemo ? 1 : 0;
          if (memoA !== memoB) {
            return memoB - memoA; // memo first
          }
          // secondary sort: newest first
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.problemId.localeCompare(b.problemId);
        }
        case 'newest':
        default: {
          if (b.createdAtTime !== a.createdAtTime) {
            return b.createdAtTime - a.createdAtTime;
          }
          return a.problemId.localeCompare(b.problemId);
        }
      }
    });

    return list;
  }, [filteredPrinciples, sortOrder]);

  // Limited visible subset for fast initial DOM rendering
  const visiblePrinciples = useMemo(() => {
    return sortedPrinciples.slice(0, displayLimit);
  }, [sortedPrinciples, displayLimit]);

  const remainingCount = Math.max(0, sortedPrinciples.length - displayLimit);

  const handleLoadMore = () => {
    setDisplayLimit(prev => prev + PAGE_INCREMENT);
  };

  const handleLoadAll = () => {
    setDisplayLimit(sortedPrinciples.length);
  };

  const availableTags = useMemo(() => ['すべて', ...tags], [tags]);

  const handleOpenProblemCb = useCallback((problemId: string) => {
    onOpenProblem(problemId);
  }, [onOpenProblem]);

  return (
    <div id="principles-dictionary-section" className="space-y-4">
      {/* Header Banner */}
      <div className="bg-blue-700 text-white rounded-2xl px-3.5 py-2.5 shadow-md flex items-center gap-2.5 min-w-0">
        <span className="bg-white/90 rounded-xl p-1 shrink-0"><PixelIcon name="principles" size={24} /></span>
        <h2 className="text-base font-extrabold tracking-tight truncate">用語・図の型</h2>
        <span className="ml-auto text-xs font-bold text-blue-100 shrink-0">
          蓄積された型 <span className="text-white font-black">{extractedList.length}項目</span>
        </span>
      </div>

      {/* Control / Filter Bar */}
      <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-3">
        {/* Confirmed Search row with "🔍 検索" button (Fully Isolated from Parent Re-renders) */}
        <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
          <div className="flex-1">
            <SearchInputBar
              id="principles-search-input"
              value={appliedSearchTerm}
              placeholder="用語・図の型・問題・キーワードで検索（例: 物質量、対照実験、保存量、図表の読み順）..."
              size="md"
              onSearch={handleExecuteSearch}
              onClear={handleClearSearch}
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            {/* Sort Order Selector */}
            <div 
              id="principles-sort-container"
              className={`flex items-center space-x-1 border rounded-xl px-2.5 py-1.5 text-xs shadow-2xs min-w-0 transition-all ${
                sortOrder !== 'newest'
                  ? 'border-blue-300 bg-blue-50/70 text-blue-900 focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-300'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 focus-within:border-blue-400 focus-within:ring-1 focus-within:ring-blue-200'
              }`}
            >
              <ArrowUpDown className={`w-3.5 h-3.5 shrink-0 ${sortOrder !== 'newest' ? 'text-blue-600' : 'text-slate-500'}`} />
              <span className={`font-bold shrink-0 ${sortOrder !== 'newest' ? 'text-blue-700' : 'text-slate-500'}`}>順序:</span>
              <select
                id="principles-sort-select"
                value={sortOrder}
                onChange={(e) => handleSortChange(e.target.value as PrinciplesSortOrder)}
                className={`bg-transparent border-none outline-none cursor-pointer font-bold text-xs ${
                  sortOrder !== 'newest' ? 'text-blue-900 font-extrabold' : 'text-slate-800'
                }`}
                title="定石カードの並べ替え順"
              >
                <option value="newest">🕒 新しい順</option>
                <option value="oldest">⏳ 古い順</option>
                <option value="university">🏛️ 大学・出典順</option>
                <option value="weak">⭐ 弱点優先</option>
                <option value="memo">📝 メモあり優先</option>
              </select>
            </div>

            <button
              type="button"
              onClick={handleToggleWeak}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1.5 shrink-0 active:scale-95 cursor-pointer ${
                showOnlyWeak
                  ? 'bg-amber-100 text-amber-900 border-amber-300 ring-2 ring-amber-300'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Star className={`w-3.5 h-3.5 ${showOnlyWeak ? 'fill-amber-500 text-amber-500' : 'text-slate-500'}`} />
              <span>弱点・要注意</span>
            </button>

            {onOpenDataManagement && (
              <button
                type="button"
                id="principles-open-backup-btn"
                onClick={onOpenDataManagement}
                className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 bg-slate-50 hover:bg-blue-50 text-slate-700 hover:text-blue-700 transition-all flex items-center justify-center gap-1.5 shrink-0 active:scale-95 cursor-pointer"
                title="バックアップ・データ管理を開く"
              >
                <Database className="w-3.5 h-3.5 text-blue-600" />
                <span>📦 バックアップ</span>
              </button>
            )}
          </div>
        </div>

        {/* Folder Pill Selector (Multi-select OR matching) */}
        {folders && folders.length > 0 && (
          <div id="principles-folder-pills" className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin text-xs">
            <span className="text-slate-500 text-[11px] font-bold shrink-0 flex items-center gap-1">
              <Folder className="w-3 h-3 text-blue-600" /> フォルダ:
            </span>
            <button
              type="button"
              id="principles-folder-pill-all"
              onClick={() => handleToggleFolder('すべて')}
              className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                selectedFolderIds.length === 0
                  ? 'bg-blue-600 text-white shadow-xs font-extrabold'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <span>すべて</span>
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                selectedFolderIds.length === 0 ? 'bg-blue-700 text-white' : 'bg-slate-200 text-slate-600'
              }`}>
                {extractedList.length}
              </span>
            </button>
            {folders.map((f) => {
              const isSelected = selectedFolderIds.includes(f.id);
              const colorCfg = getFolderColorConfig(f.color);
              const count = folderCounts[f.id] ?? 0;
              return (
                <button
                  key={f.id}
                  type="button"
                  id={`principles-folder-pill-${f.id}`}
                  onClick={() => handleToggleFolder(f.id)}
                  className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1.5 border ${
                    isSelected
                      ? `${colorCfg.badgeBg} ${colorCfg.badgeText} ${colorCfg.badgeBorder} ring-2 ring-blue-400 shadow-xs font-extrabold`
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                  title={`${f.name} (${count}件)`}
                >
                  <span className={`w-2 h-2 rounded-full shrink-0 ${colorCfg.dotColor}`} />
                  <span className="max-w-[130px] truncate">{f.name}</span>
                  {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isSelected ? 'bg-white/80 text-slate-800' : 'bg-slate-200/80 text-slate-600'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              id="principles-folder-pill-uncategorized"
              onClick={() => handleToggleFolder('uncategorized')}
              className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                selectedFolderIds.includes('uncategorized')
                  ? 'bg-slate-700 text-white shadow-xs font-extrabold ring-2 ring-slate-400'
                  : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
              }`}
            >
              <span>未分類</span>
              {selectedFolderIds.includes('uncategorized') && <Check className="w-3 h-3 stroke-[2.5]" />}
              <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                selectedFolderIds.includes('uncategorized') ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-600'
              }`}>
                {folderCounts.uncategorized ?? 0}
              </span>
            </button>
          </div>
        )}

        {/* Tag Pill Selector (Multi-select AND/OR matching) */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin text-xs">
          <span className="text-slate-500 text-[11px] font-bold shrink-0 flex items-center gap-1">
            <Filter className="w-3 h-3 text-blue-600" /> 分野:
          </span>

          {/* AND / OR Match Mode Toggle Button */}
          <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 shrink-0 text-[10.5px] font-bold border border-slate-300/60 mr-0.5">
            <button
              type="button"
              onClick={() => setTagMatchMode('all')}
              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                tagMatchMode === 'all'
                  ? 'bg-blue-600 text-white font-black shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="AND絞り込み: 選択したすべてのタグを含む定石を表示"
            >
              AND
            </button>
            <button
              type="button"
              onClick={() => setTagMatchMode('any')}
              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                tagMatchMode === 'any'
                  ? 'bg-blue-600 text-white font-black shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="OR絞り込み: 選択したタグのいずれかを含む定石を表示"
            >
              OR
            </button>
          </div>

          <button
            type="button"
            onClick={() => handleToggleTag('すべて')}
            className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer ${
              selectedTags.length === 0
                ? 'bg-blue-600 text-white shadow-xs font-extrabold'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            すべて
          </button>
          {availableTags.filter(t => t !== 'すべて').map((tag) => {
            const isSelected = selectedTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => handleToggleTag(tag)}
                className={`px-2.5 py-1 rounded-xl text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1 ${
                  isSelected
                    ? 'bg-blue-600 text-white shadow-xs font-extrabold ring-1 ring-blue-400'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <span>{tag}</span>
                {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
              </button>
            );
          })}
        </div>

        {/* Current Result Stats Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 pt-1 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              該当定石: <strong className="text-slate-800 font-bold">{sortedPrinciples.length}件</strong>
              {sortedPrinciples.length > INITIAL_DISPLAY_COUNT && (
                <span className="text-blue-600 ml-1">
                  （現在 {visiblePrinciples.length} 件を表示中）
                </span>
              )}
            </span>

            {/* Active filter badges indicator */}
            {(selectedFolderIds.length > 0 || selectedTags.length > 0 || showOnlyWeak || appliedSearchTerm) && (
              <div className="flex items-center gap-1 flex-wrap">
                {selectedFolderIds.length > 0 && (
                  <span className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md font-bold text-[10px]">
                    <Folder className="w-2.5 h-2.5" />
                    <span>
                      {selectedFolderIds
                        .map((id) => (id === 'uncategorized' ? '未分類' : folderMap.get(id)?.name || id))
                        .join(', ')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedFolderIds([])}
                      className="text-blue-500 hover:text-blue-800 ml-0.5 cursor-pointer"
                      title="フォルダ絞り込みを解除" aria-label="フォルダ絞り込みを解除"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {selectedTags.length > 0 && (
                  <span className="inline-flex items-center gap-1 bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded-md font-bold text-[10px]">
                    <span>分野({tagMatchMode === 'all' ? 'AND' : 'OR'}): {selectedTags.join(tagMatchMode === 'all' ? ' & ' : ' / ')}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedTags([])}
                      className="text-indigo-500 hover:text-indigo-800 ml-0.5 cursor-pointer"
                      title="分野絞り込みを解除" aria-label="分野絞り込みを解除"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                {showOnlyWeak && (
                  <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-700 border border-amber-200 px-2 py-0.5 rounded-md font-bold text-[10px]">
                    <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                    <span>弱点のみ</span>
                    <button
                      type="button"
                      onClick={() => setShowOnlyWeak(false)}
                      className="text-amber-500 hover:text-amber-800 ml-0.5 cursor-pointer"
                      title="弱点絞り込みを解除" aria-label="弱点絞り込みを解除"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleClearAllFilters}
                  className="text-slate-500 hover:text-slate-600 underline text-[10px] ml-1 cursor-pointer"
                >
                  すべて解除
                </button>
              </div>
            )}
          </div>

          {/* Bulk Expand / Collapse toggle for 手順・読み始め・メモ */}
          {sortedPrinciples.length > 0 && (
            <div className="flex items-center gap-1.5 shrink-0 ml-auto">
              <button
                type="button"
                id="principles-bulk-toggle-btn"
                onClick={() => setBulkExpandAll((prev) => !prev)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer active:scale-95 border ${
                  bulkExpandAll
                    ? 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100 shadow-2xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                }`}
                title={bulkExpandAll ? 'すべてのカードの手順・読み始め・メモを一括折りたたむ' : 'すべてのカードの手順・読み始め・メモを一括展開する'}
              >
                {bulkExpandAll ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5 text-blue-600" />
                    <span>手順・読み始め・メモを一括折りたたみ</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                    <span>手順・読み始め・メモを一括展開</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Principles Cards Grid / List */}
      {sortedPrinciples.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
            <Layers className="w-7 h-7 stroke-1" />
          </div>
          <h3 className="font-extrabold text-slate-800 text-base sm:text-lg">
            {problems.length === 0 
              ? '定石カードがまだありません'
              : '該当する定石が見つかりません'}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
            {problems.length === 0
              ? '問題一覧から問題（画像・PDF・テキスト）を登録して解き、解説と比べると、ここに手順と読み始めが蓄積されます。'
              : 'フォルダや分野フィルター、検索条件を変更してお試しください。'}
          </p>
          {(appliedSearchTerm || selectedTags.length > 0 || selectedFolderIds.length > 0 || showOnlyWeak) && (
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="mt-2 min-h-[44px] px-4 py-2 bg-blue-600 text-white font-bold text-xs rounded-xl hover:bg-blue-700 transition-all shadow-sm cursor-pointer active:scale-95"
            >
              すべての定石を表示
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4">
            {visiblePrinciples.map((item, idx) => (
              <PrincipleCardItem
                key={item.problemId || idx}
                item={item}
                onOpenProblem={handleOpenProblemCb}
                onOpenImageLightbox={onOpenImageLightbox}
                onUpdateMemo={onUpdateProblemMemo}
                onCycleMasteryStatus={onCycleMasteryStatus}
                isInOwnReview={
                  (nextActionRegisteredIds?.has(item.problemId) ?? false) ||
                  (ownReviewProblemIds?.has(item.problemId) ?? false)
                }
                onRequestAddOwnReview={
                  onRequestAddOwnReview ? (problemId) => onRequestAddOwnReview({ id: problemId }) : undefined
                }
                folderItems={item.folderItems}
                onFolderClick={handleToggleFolder}
                forceExpandAll={bulkExpandAll}
              />
            ))}
          </div>

          {/* Lazy Load More Buttons */}
          {remainingCount > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 pt-2 pb-6">
              <button
                type="button"
                id="principles-load-more-btn"
                onClick={handleLoadMore}
                className="w-full sm:w-auto px-6 py-3 bg-white hover:bg-blue-50 text-blue-700 font-extrabold text-xs sm:text-sm rounded-2xl border-2 border-blue-200 hover:border-blue-400 shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <ChevronDown className="w-4 h-4 text-blue-600 animate-bounce" />
                <span>さらに {Math.min(PAGE_INCREMENT, remainingCount)} 件の定石を表示（残り {remainingCount} 件）</span>
              </button>

              {remainingCount > PAGE_INCREMENT && (
                <button
                  type="button"
                  id="principles-load-all-btn"
                  onClick={handleLoadAll}
                  className="w-full sm:w-auto px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-2xl transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <ChevronsDown className="w-3.5 h-3.5 text-slate-500" />
                  <span>すべて表示 ({sortedPrinciples.length}件)</span>
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
