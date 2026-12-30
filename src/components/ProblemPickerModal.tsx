/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Search,
  X,
  Check,
  Star,
  Filter,
  ArrowUpDown,
  ChevronDown,
  ChevronsDown,
  CheckSquare,
  Square,
  Folder,
  Heart,
} from 'lucide-react';
import { MathProblem, ProblemFolder } from '../types';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { parseProblemFields } from '../lib/tagUtils';
import { renderBoldAndMathInline } from '../lib/math';
import { getSafeMathSnippet } from './ProblemCardItem';
import { getProblemFolderIds } from '../lib/folderUtils';
import { getFolderColorConfig } from '../lib/folderStorage';
import { PRINCIPLES_SEARCH_STORAGE_KEY } from './PrinciplesDictionary';

export type ProblemPickerSortOrder = 'newest' | 'oldest' | 'university' | 'weak' | 'memo';

const PICKER_SEARCH_KEY = 'science_picker_search';
const PICKER_FIELDS_KEY = 'science_picker_fields';
const PICKER_FOLDERS_KEY = 'science_picker_folders';
const PICKER_WEAK_KEY = 'science_picker_weak';
const PICKER_FAVORITE_KEY = 'science_picker_favorite';
const PICKER_SORT_KEY = 'science_picker_sort';

const PICKER_INITIAL_DISPLAY_COUNT = 15;
const PICKER_PAGE_INCREMENT = 15;

const DEFAULT_CATEGORIES = [
  '化学',
  '生物',
  '物理',
  '地学',
  '実験・考察',
  '図表・グラフ',
  '全般',
  'その他',
];

export interface IndexedPickerProblem {
  id: string;
  prob: MathProblem;
  title: string;
  university: string;
  parsedFields: string[];
  folderIds: string[];
  isWeak: boolean;
  hasMemo: boolean;
  createdAtTime: number;
  searchableText: string;
  effectivePreviewText: string;
}

// Memoized individual item row: clicking a checkbox re-renders ONLY this specific card (0ms)
const PickerProblemItem = React.memo(function PickerProblemItem({
  item,
  isLinked,
  onToggle,
  folders,
}: {
  item: IndexedPickerProblem;
  isLinked: boolean;
  onToggle: (id: string) => void;
  folders?: ProblemFolder[];
}) {
  const { prob, parsedFields, isWeak, hasMemo, effectivePreviewText, folderIds } = item;

  const folderBadges = useMemo(() => {
    if (!folders || folders.length === 0 || folderIds.length === 0) return [];
    return folderIds
      .map((fId) => {
        const found = folders.find((f) => f.id === fId);
        if (!found) return null;
        return {
          id: found.id,
          name: found.name,
          colorConfig: getFolderColorConfig(found.color),
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);
  }, [folders, folderIds]);

  return (
    <div
      onClick={() => onToggle(prob.id)}
      className={`pt-2.5 first:pt-0 p-3 rounded-xl cursor-pointer transition-all flex items-start justify-between gap-3 ${
        isLinked
          ? 'bg-blue-50/90 border border-blue-200 shadow-2xs'
          : 'bg-white hover:bg-slate-50 border border-slate-150'
      }`}
    >
      <div className="space-y-1.5 flex-1 min-w-0">
        {/* Header Badges */}
        <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-bold">
          {folderBadges.map((f) => (
            <span
              key={f.id}
              className={`px-1.5 py-0.5 rounded-md border flex items-center gap-0.5 font-bold ${f.colorConfig.badgeBg} ${f.colorConfig.badgeText} ${f.colorConfig.badgeBorder}`}
            >
              <Folder className="w-2.5 h-2.5" />
              <span>{f.name}</span>
            </span>
          ))}
          {prob.university && (
            <span className="bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md font-extrabold">
              {prob.university}
            </span>
          )}
          {parsedFields.map((tag, idx) => (
            <span
              key={idx}
              className="bg-blue-50 text-blue-700 border border-blue-100 px-1.5 py-0.5 rounded-md"
            >
              {tag}
            </span>
          ))}
          {isWeak && (
            <span className="bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-md flex items-center gap-0.5">
              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
              <span>弱点</span>
            </span>
          )}
          {prob.isFavorite && (
            <span className="bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded-md flex items-center gap-0.5 font-bold">
              <Heart className="w-2.5 h-2.5 fill-rose-500 text-rose-500" />
              <span>お気に入り</span>
            </span>
          )}
          {hasMemo && (
            <span className="bg-emerald-50 text-emerald-700 px-1.5 py-0.5 rounded-md">
              📝 メモあり
            </span>
          )}
        </div>

        {/* Problem Title */}
        <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 leading-snug">
          {prob.title || '無題の問題'}
        </h4>

        {/* Problem Preview with LaTeX inline math rendering */}
        <div className="problem-card-preview text-[11px] text-slate-600 line-clamp-2 font-sans leading-relaxed overflow-hidden break-words">
          {renderBoldAndMathInline(effectivePreviewText)}
        </div>
      </div>

      {/* Checkbox */}
      <div className="pt-0.5 shrink-0 flex items-center justify-center">
        <div
          className={`w-6 h-6 rounded-lg flex items-center justify-center border-2 transition-all ${
            isLinked
              ? 'bg-blue-600 border-blue-600 text-white shadow-xs'
              : 'border-slate-300 bg-white hover:border-blue-400'
          }`}
        >
          {isLinked && <Check className="w-4 h-4 stroke-[3]" />}
        </div>
      </div>
    </div>
  );
});

export interface ProblemPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: MathProblem[];
  tags: string[];
  folders?: ProblemFolder[];
  activeNoteTitle: string;
  relatedProblemIds: string[];
  onToggleProblemLink: (problemId: string) => void;
  onClearAllLinks: () => void;
  onBatchAddLinks?: (problemIds: string[]) => void;
  onBatchRemoveLinks?: (problemIds: string[]) => void;
  /** 単問演習など、1問だけ選ぶ用途。クリックで選択を確定する */
  singleSelect?: boolean;
  singleSelectTitle?: string;
  singleSelectSubtitle?: string;
  /** true を返したら閉じる。確認キャンセル時は false で開いたまま */
  onSelectSingleProblem?: (problemId: string) => Promise<boolean> | boolean;
}

export const ProblemPickerModal: React.FC<ProblemPickerModalProps> = ({
  isOpen,
  onClose,
  problems,
  tags,
  folders = [],
  activeNoteTitle,
  relatedProblemIds,
  onToggleProblemLink,
  onClearAllLinks,
  onBatchAddLinks,
  onBatchRemoveLinks,
  singleSelect = false,
  singleSelectTitle,
  singleSelectSubtitle,
  onSelectSingleProblem,
}) => {
  // Local input state - typing NEVER triggers re-filtering or parent re-renders!
  const [inputVal, setInputVal] = useState(() => {
    try {
      return sessionStorage.getItem(PICKER_SEARCH_KEY) || '';
    } catch {
      return '';
    }
  });
  // Applied search keyword - only updated when user clicks [🔍 検索] or presses Enter / mobile submit!
  const [appliedSearch, setAppliedSearch] = useState(() => {
    try {
      return sessionStorage.getItem(PICKER_SEARCH_KEY) || '';
    } catch {
      return '';
    }
  });

  const [selectedFields, setSelectedFields] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(PICKER_FIELDS_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacySingle = sessionStorage.getItem('science_picker_field');
      if (legacySingle && legacySingle !== 'すべて') {
        return [legacySingle];
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [fieldMatchMode, setFieldMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem('science_picker_field_match_mode');
      return saved === 'any' ? 'any' : 'all'; // Default to 'all' (AND)
    } catch {
      return 'all';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('science_picker_field_match_mode', fieldMatchMode);
    } catch (_) {}
  }, [fieldMatchMode]);

  // Multi-select folder filter (empty array means "すべて")
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(PICKER_FOLDERS_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [showOnlyWeak, setShowOnlyWeak] = useState(() => {
    try {
      return sessionStorage.getItem(PICKER_WEAK_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const [showOnlyFavorite, setShowOnlyFavorite] = useState(() => {
    try {
      return sessionStorage.getItem(PICKER_FAVORITE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(PICKER_FAVORITE_KEY, String(showOnlyFavorite));
    } catch (_) {}
  }, [showOnlyFavorite]);
  const [sortOrder, setSortOrder] = useState<ProblemPickerSortOrder>(() => {
    try {
      const saved = sessionStorage.getItem(PICKER_SORT_KEY);
      if (saved && ['newest', 'oldest', 'university', 'weak', 'memo'].includes(saved)) {
        return saved as ProblemPickerSortOrder;
      }
    } catch {
      // ignore
    }
    return 'newest';
  });
  const [displayLimit, setDisplayLimit] = useState(PICKER_INITIAL_DISPLAY_COUNT);

  // Active recent search from Principles dictionary to suggest quick-apply
  const [recentPrincipleSearch, setRecentPrincipleSearch] = useState<string>('');
  useEffect(() => {
    if (isOpen) {
      try {
        const savedPrincipleTerm = sessionStorage.getItem(PRINCIPLES_SEARCH_STORAGE_KEY) || '';
        setRecentPrincipleSearch(savedPrincipleTerm.trim());
      } catch {
        setRecentPrincipleSearch('');
      }
    }
  }, [isOpen]);

  const handleApplyRecentSearch = useCallback((term: string) => {
    setInputVal(term);
    setAppliedSearch(term);
    setDisplayLimit(PICKER_INITIAL_DISPLAY_COUNT);
    try {
      sessionStorage.setItem(PICKER_SEARCH_KEY, term);
    } catch (err) {
      console.warn('Failed to save search to sessionStorage:', err);
    }
  }, []);

  const handleToggleField = useCallback((field: string) => {
    if (field === 'すべて') {
      setSelectedFields([]);
      try {
        sessionStorage.removeItem(PICKER_FIELDS_KEY);
        sessionStorage.removeItem('science_picker_field');
      } catch (_) {}
      return;
    }

    setSelectedFields((prev) => {
      let next: string[];
      if (prev.includes(field)) {
        next = prev.filter((f) => f !== field);
      } else {
        next = [...prev, field];
      }
      try {
        if (next.length > 0) {
          sessionStorage.setItem(PICKER_FIELDS_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(PICKER_FIELDS_KEY);
        }
      } catch (err) {
        console.warn('Failed to save fields to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  const handleToggleFolder = useCallback((folderId: string) => {
    if (folderId === 'すべて' || folderId === 'all') {
      setSelectedFolderIds([]);
      try {
        sessionStorage.removeItem(PICKER_FOLDERS_KEY);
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
          sessionStorage.setItem(PICKER_FOLDERS_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(PICKER_FOLDERS_KEY);
        }
      } catch (err) {
        console.warn('Failed to save folders to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  const handleToggleWeak = useCallback(() => {
    setShowOnlyWeak((prev) => {
      const next = !prev;
      try {
        sessionStorage.setItem(PICKER_WEAK_KEY, String(next));
      } catch (err) {
        console.warn('Failed to save weak to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  const handleSortChange = useCallback((order: ProblemPickerSortOrder) => {
    setSortOrder(order);
    try {
      sessionStorage.setItem(PICKER_SORT_KEY, order);
    } catch (err) {
      console.warn('Failed to save sort to sessionStorage:', err);
    }
  }, []);

  // When modal is opened or filter/sort changes, reset pagination
  useEffect(() => {
    if (isOpen) {
      setDisplayLimit(PICKER_INITIAL_DISPLAY_COUNT);
    }
  }, [isOpen, appliedSearch, selectedFields, selectedFolderIds, showOnlyWeak, sortOrder]);

  // Pre-index all registered problems once (search text, parsed fields, folder IDs, timestamps)
  const indexedProblems = useMemo<IndexedPickerProblem[]>(() => {
    return problems.map((prob) => {
      const effectiveText = extractEffectiveProblemText(prob) || prob.title || '';
      const parsedFields = parseProblemFields(prob.field);
      const folderIds = getProblemFolderIds(prob);
      const createdAtTime = prob.createdAt ? new Date(prob.createdAt).getTime() || 0 : 0;
      const hasMemo = Boolean(
        prob.insightMemo && prob.insightMemo.trim().length > 0
      );

      const searchableText = [
        prob.university,
        prob.field,
        prob.title,
        prob.problemText,
        prob.breakthroughPoint,
        prob.analysisResult,
        prob.insightMemo,
      ]
        .filter(Boolean)
        .join(' ')
        .normalize('NFKC')
        .toLowerCase();

      return {
        id: prob.id,
        prob,
        title: prob.title || '無題の問題',
        university: prob.university || '',
        parsedFields,
        folderIds,
        isWeak: Boolean(prob.isWeak),
        hasMemo,
        createdAtTime,
        searchableText,
        effectivePreviewText: getSafeMathSnippet(effectiveText, 140),
      };
    });
  }, [problems]);

  // Available field tags
  const availableTags = useMemo(() => {
    const set = new Set<string>();
    tags.forEach((t) => {
      if (t && t.trim()) set.add(t.trim());
    });
    problems.forEach((p) => {
      const fields = parseProblemFields(p.field);
      fields.forEach((f) => {
        if (f && f.trim()) set.add(f.trim());
      });
    });

    const ordered: string[] = [];
    DEFAULT_CATEGORIES.forEach((c) => {
      if (set.has(c)) {
        ordered.push(c);
        set.delete(c);
      }
    });
    set.forEach((c) => ordered.push(c));
    return ordered;
  }, [tags, problems]);

  // Existing folder ID set for uncategorized detection
  const existingFolderIdSet = useMemo(() => {
    return new Set(folders.map((f) => f.id));
  }, [folders]);

  // Execute search ONLY when Search button is clicked or Enter is submitted
  const handleExecuteSearch = useCallback(() => {
    const trimmed = inputVal.trim();
    setAppliedSearch(trimmed);
    setDisplayLimit(PICKER_INITIAL_DISPLAY_COUNT);
    try {
      if (trimmed) {
        sessionStorage.setItem(PICKER_SEARCH_KEY, trimmed);
      } else {
        sessionStorage.removeItem(PICKER_SEARCH_KEY);
      }
    } catch (err) {
      console.warn('Failed to save search to sessionStorage:', err);
    }
  }, [inputVal]);

  // Clear search
  const handleClearSearch = useCallback(() => {
    setInputVal('');
    setAppliedSearch('');
    setDisplayLimit(PICKER_INITIAL_DISPLAY_COUNT);
    try {
      sessionStorage.removeItem(PICKER_SEARCH_KEY);
    } catch (err) {
      console.warn('Failed to remove search from sessionStorage:', err);
    }
  }, []);

  // Search tokens derived ONLY from appliedSearch
  const searchTokens = useMemo(() => {
    if (!appliedSearch) return [];
    return appliedSearch
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
  }, [appliedSearch]);

  // Filtered problems (evaluated in microseconds using pre-indexed fields)
  const filteredProblems = useMemo(() => {
    return indexedProblems.filter((item) => {
      // 1. Folder filter (OR matching)
      if (selectedFolderIds.length > 0) {
        const matchesFolder = selectedFolderIds.some((fId) => {
          if (fId === 'uncategorized') {
            if (item.folderIds.length === 0) return true;
            return !item.folderIds.some((id) => existingFolderIdSet.has(id));
          }
          return item.folderIds.includes(fId);
        });
        if (!matchesFolder) {
          return false;
        }
      }

      // 2. Tag / Field filter (AND / OR matching)
      if (selectedFields.length > 0) {
        const matchesField = fieldMatchMode === 'all'
          ? selectedFields.every((field) => item.parsedFields.includes(field))
          : selectedFields.some((field) => item.parsedFields.includes(field));
        if (!matchesField) {
          return false;
        }
      }

      // 3. Weak star filter
      if (showOnlyWeak && !item.isWeak) {
        return false;
      }

      // 4. Favorite filter
      if (showOnlyFavorite && !item.prob.isFavorite) {
        return false;
      }

      // 5. Search query filter (ONLY when appliedSearch is present)
      if (searchTokens.length === 0) return true;

      return searchTokens.every((token) => item.searchableText.includes(token));
    });
  }, [indexedProblems, selectedFolderIds, existingFolderIdSet, selectedFields, fieldMatchMode, showOnlyWeak, showOnlyFavorite, searchTokens]);

  // Sorted candidates
  const candidates = useMemo(() => {
    if (filteredProblems.length <= 1) return filteredProblems;

    const list = [...filteredProblems];
    list.sort((a, b) => {
      switch (sortOrder) {
        case 'oldest': {
          if (a.createdAtTime !== b.createdAtTime) return a.createdAtTime - b.createdAtTime;
          return a.id.localeCompare(b.id);
        }
        case 'university': {
          const univA = a.university.trim();
          const univB = b.university.trim();
          if (!univA && univB) return 1;
          if (univA && !univB) return -1;
          const cmp = univA.localeCompare(univB, 'ja', { numeric: true });
          if (cmp !== 0) return cmp;
          if (b.createdAtTime !== a.createdAtTime) return b.createdAtTime - a.createdAtTime;
          return a.id.localeCompare(b.id);
        }
        case 'weak': {
          const weakA = a.isWeak ? 1 : 0;
          const weakB = b.isWeak ? 1 : 0;
          if (weakA !== weakB) return weakB - weakA;
          if (b.createdAtTime !== a.createdAtTime) return b.createdAtTime - a.createdAtTime;
          return a.id.localeCompare(b.id);
        }
        case 'memo': {
          const memoA = a.hasMemo ? 1 : 0;
          const memoB = b.hasMemo ? 1 : 0;
          if (memoA !== memoB) return memoB - memoA;
          if (b.createdAtTime !== a.createdAtTime) return b.createdAtTime - a.createdAtTime;
          return a.id.localeCompare(b.id);
        }
        case 'newest':
        default: {
          if (b.createdAtTime !== a.createdAtTime) return b.createdAtTime - a.createdAtTime;
          return a.id.localeCompare(b.id);
        }
      }
    });

    return list;
  }, [filteredProblems, sortOrder]);

  // Visible windowed problems for ultra-fast opening
  const visibleProblems = useMemo(() => {
    return candidates.slice(0, displayLimit);
  }, [candidates, displayLimit]);

  const remainingCount = Math.max(0, candidates.length - displayLimit);

  const handleLoadMore = () => {
    setDisplayLimit((prev) => prev + PICKER_PAGE_INCREMENT);
  };

  const handleLoadAll = () => {
    setDisplayLimit(candidates.length);
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollHeight - scrollTop - clientHeight < 150) {
      if (remainingCount > 0) {
        setDisplayLimit((prev) => prev + PICKER_PAGE_INCREMENT);
      }
    }
  };

  // Batch selection actions for currently visible / filtered candidates
  const handleBatchSelectCandidates = useCallback(() => {
    if (candidates.length === 0) return;
    const targetIds = candidates.map((c) => c.id);
    if (onBatchAddLinks) {
      onBatchAddLinks(targetIds);
    } else {
      targetIds.forEach((id) => {
        if (!relatedProblemIds.includes(id)) {
          onToggleProblemLink(id);
        }
      });
    }
  }, [candidates, onBatchAddLinks, relatedProblemIds, onToggleProblemLink]);

  const handleBatchDeselectCandidates = useCallback(() => {
    if (candidates.length === 0) return;
    const targetIds = candidates.map((c) => c.id);
    if (onBatchRemoveLinks) {
      onBatchRemoveLinks(targetIds);
    } else {
      targetIds.forEach((id) => {
        if (relatedProblemIds.includes(id)) {
          onToggleProblemLink(id);
        }
      });
    }
  }, [candidates, onBatchRemoveLinks, relatedProblemIds, onToggleProblemLink]);

  const selectedCandidatesCount = useMemo(() => {
    const relatedSet = new Set(relatedProblemIds);
    return candidates.filter((c) => relatedSet.has(c.id)).length;
  }, [candidates, relatedProblemIds]);

  const handlePickProblem = async (problemId: string) => {
    if (!singleSelect) {
      onToggleProblemLink(problemId);
      return;
    }
    const ok = onSelectSingleProblem ? await onSelectSingleProblem(problemId) : true;
    if (ok) onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 animate-fade-in">
      <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        {/* Modal Header */}
        <div className="p-4 border-b border-slate-150 flex items-center justify-between bg-slate-50/70">
          <div>
            <h3 className="font-black text-slate-800 text-sm sm:text-base flex items-center gap-1.5">
              <span>{singleSelect ? singleSelectTitle || '問題を1問選ぶ' : '関連付ける問題を選択'}</span>
              <span className="text-xs font-bold text-slate-500">
                （{candidates.length}問 該当 / 全{problems.length}問）
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {singleSelect
                ? singleSelectSubtitle || 'タップした問題で始めます'
                : `「${activeNoteTitle || '現在のメモ'}」に該当する問題を選択してください`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-500 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            title="閉じる" aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter Bar */}
        <div className="p-3 bg-slate-50 border-b border-slate-200/80 space-y-2.5">
          {/* Confirmed Search Form: Submits ONLY on button click or Enter key */}
          <div className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleExecuteSearch();
              }}
              className="flex items-center gap-1.5 flex-1"
            >
              <div className="relative flex-1 flex items-center">
                <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                <input
                  type="text"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                  placeholder="キーワードを入力し「検索」を押してください..."
                  className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white font-sans placeholder:text-slate-500 text-slate-800"
                />
                {inputVal && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-slate-500 hover:text-slate-700 rounded-full hover:bg-slate-200 transition-colors cursor-pointer"
                    title="クリア" aria-label="クリア"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                className="min-h-[44px] px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-2xs transition-all flex items-center gap-1 shrink-0 cursor-pointer"
                title="検索を実行"
              >
                <Search className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>検索</span>
              </button>
            </form>

            <div className="flex items-center gap-2">
              {/* Sort Order Selector */}
              <div
                className={`flex items-center space-x-1 border rounded-xl px-2 py-1 text-xs shadow-2xs transition-all ${
                  sortOrder !== 'newest'
                    ? 'border-blue-300 bg-blue-50/80 text-blue-900'
                    : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                }`}
              >
                <ArrowUpDown
                  className={`w-3.5 h-3.5 shrink-0 ${
                    sortOrder !== 'newest' ? 'text-blue-600' : 'text-slate-500'
                  }`}
                />
                <span
                  className={`font-bold text-[11px] shrink-0 ${
                    sortOrder !== 'newest' ? 'text-blue-700' : 'text-slate-500'
                  }`}
                >
                  順序:
                </span>
                <select
                  value={sortOrder}
                  onChange={(e) => handleSortChange(e.target.value as ProblemPickerSortOrder)}
                  className={`bg-transparent border-none outline-none cursor-pointer font-bold text-xs ${
                    sortOrder !== 'newest' ? 'text-blue-900 font-extrabold' : 'text-slate-800'
                  }`}
                  title="問題の並べ替え順"
                >
                  <option value="newest">🕒 新しい順</option>
                  <option value="oldest">⏳ 古い順</option>
                  <option value="university">🏛️ 大学・出典順</option>
                  <option value="weak">⭐ 弱点優先</option>
                  <option value="memo">📝 メモあり優先</option>
                </select>
              </div>

              {/* Weak Filter Button */}
              <button
                type="button"
                onClick={handleToggleWeak}
                className={`min-h-[44px] px-2.5 py-1 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 shrink-0 active:scale-95 cursor-pointer ${
                  showOnlyWeak
                    ? 'bg-amber-100 text-amber-900 border-amber-300 ring-2 ring-amber-300'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
                title="弱点・要注意の問題のみに絞り込み"
              >
                <Star
                  className={`w-3 h-3 ${
                    showOnlyWeak ? 'fill-amber-500 text-amber-500' : 'text-slate-500'
                  }`}
                />
                <span>弱点</span>
              </button>

              {/* Favorite Filter Button */}
              <button
                type="button"
                onClick={() => setShowOnlyFavorite(prev => !prev)}
                className={`min-h-[44px] px-2.5 py-1 rounded-xl text-xs font-bold border transition-all flex items-center justify-center gap-1 shrink-0 active:scale-95 cursor-pointer ${
                  showOnlyFavorite
                    ? 'bg-rose-500 text-white border-rose-500 font-extrabold ring-2 ring-rose-200'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50/50 hover:text-rose-600'
                }`}
                title="お気に入り（復習重点）の問題のみに絞り込み"
              >
                <Heart
                  className={`w-3 h-3 ${
                    showOnlyFavorite ? 'fill-white text-white' : 'text-rose-500'
                  }`}
                />
                <span>お気に入り</span>
              </button>
            </div>
          </div>

          {/* Quick Principle Search Suggestion */}
          {recentPrincipleSearch && appliedSearch !== recentPrincipleSearch && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleApplyRecentSearch(recentPrincipleSearch)}
                className="text-[11px] bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 font-bold px-2 py-0.8 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                title="脳内定石で検索していたキーワードをこの問題検索にも適用します"
              >
                <span>💡 脳内定石の検索語「<strong className="underline">{recentPrincipleSearch}</strong>」を適用</span>
              </button>
            </div>
          )}

          {/* Active search filter feedback badge */}
          {appliedSearch && (
            <div className="flex items-center justify-between text-xs bg-blue-50/80 border border-blue-200/80 rounded-lg px-2.5 py-1 text-blue-800">
              <span className="font-bold flex items-center gap-1">
                <span>🔍 検索中:</span>
                <span className="font-extrabold bg-white px-1.5 py-0.5 rounded border border-blue-200">
                  {appliedSearch}
                </span>
                <span className="text-slate-500 font-normal">({candidates.length}件該当)</span>
              </span>
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-[11px] font-bold text-blue-600 hover:text-blue-800 underline cursor-pointer"
              >
                検索解除
              </button>
            </div>
          )}

          {/* Folder Filter Bar (Multi-select OR matching) */}
          {(folders.length > 0 || problems.some((p) => getProblemFolderIds(p).length === 0)) && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin text-xs">
              <span className="text-slate-500 text-[11px] font-bold shrink-0 flex items-center gap-1">
                <Folder className="w-3 h-3 text-blue-600" /> フォルダ:
              </span>
              <button
                type="button"
                onClick={() => handleToggleFolder('すべて')}
                className={`px-2.5 py-0.8 rounded-lg text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer ${
                  selectedFolderIds.length === 0
                    ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                すべて
              </button>
              {folders.map((folder) => {
                const isSelected = selectedFolderIds.includes(folder.id);
                const colorConfig = getFolderColorConfig(folder.color);
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => handleToggleFolder(folder.id)}
                    className={`px-2.5 py-0.8 rounded-lg text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? `${colorConfig.badgeBg} ${colorConfig.badgeText} border-2 ${colorConfig.badgeBorder} ring-1 ring-blue-400 font-extrabold shadow-2xs`
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${colorConfig.dotColor} shrink-0`} />
                    <span>{folder.name}</span>
                    {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => handleToggleFolder('uncategorized')}
                className={`px-2.5 py-0.8 rounded-lg text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1 ${
                  selectedFolderIds.includes('uncategorized')
                    ? 'bg-slate-700 text-white font-extrabold shadow-2xs ring-1 ring-slate-400'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <span>📁 未分類</span>
                {selectedFolderIds.includes('uncategorized') && <Check className="w-3 h-3 stroke-[2.5]" />}
              </button>
            </div>
          )}

          {/* Tag Pill Selector (Multi-select AND/OR matching) */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-thin text-xs">
            <span className="text-slate-500 text-[11px] font-bold shrink-0 flex items-center gap-1">
              <Filter className="w-3 h-3 text-blue-600" /> 分野:
            </span>

            {/* AND / OR Match Mode Toggle Button */}
            <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 shrink-0 text-[10px] font-bold border border-slate-300/60 mr-0.5">
              <button
                type="button"
                onClick={() => setFieldMatchMode('all')}
                className={`min-h-[44px] px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                  fieldMatchMode === 'all'
                    ? 'bg-blue-600 text-white font-black shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="AND絞り込み: 選択したすべてのタグを含む問題を表示"
              >
                AND
              </button>
              <button
                type="button"
                onClick={() => setFieldMatchMode('any')}
                className={`min-h-[44px] px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                  fieldMatchMode === 'any'
                    ? 'bg-blue-600 text-white font-black shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
                title="OR絞り込み: 選択したタグのいずれかを含む問題を表示"
              >
                OR
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleToggleField('すべて')}
              className={`px-2.5 py-0.8 rounded-lg text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer ${
                selectedFields.length === 0
                  ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              すべて
            </button>
            {availableTags.map((tag) => {
              const isSelected = selectedFields.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleToggleField(tag)}
                  className={`px-2.5 py-0.8 rounded-lg text-xs font-bold transition-all shrink-0 active:scale-95 cursor-pointer flex items-center gap-1 ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-2xs font-extrabold ring-1 ring-blue-400'
                      : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <span>{tag}</span>
                  {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Search Results Batch Operation Bar */}
        {!singleSelect && candidates.length > 0 && (
          <div className="px-3.5 py-2 bg-slate-100/90 border-b border-slate-200/90 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-600 font-bold">
                表示中: <strong className="text-slate-900">{candidates.length}</strong> 問
              </span>
              <span className="text-slate-300">|</span>
              <span className="text-blue-700 font-bold">
                内選択中: <strong className="text-blue-900 font-extrabold">{selectedCandidatesCount}</strong> 問
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                id="picker-batch-select-all-btn"
                onClick={handleBatchSelectCandidates}
                className="min-h-[44px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-2xs flex items-center gap-1.5 cursor-pointer transition-all"
                title="現在検索・絞り込み表示中のすべての問題を選択（一括追加）"
              >
                <CheckSquare className="w-4 h-4 shrink-0" />
                <span>☑️ 表示中の{candidates.length}問をすべて選択（一括追加）</span>
              </button>

              {selectedCandidatesCount > 0 && (
                <button
                  type="button"
                  id="picker-batch-deselect-all-btn"
                  onClick={handleBatchDeselectCandidates}
                  className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-slate-100 active:scale-95 text-slate-700 hover:text-slate-900 border border-slate-200 font-bold text-xs rounded-xl shadow-2xs flex items-center gap-1.5 cursor-pointer transition-all"
                  title="現在検索・絞り込み表示中の問題の選択を解除"
                >
                  <Square className="w-4 h-4 text-slate-500 shrink-0" />
                  <span>◻️ 表示中の選択を解除</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Candidates List with virtual paging */}
        <div
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto p-3 space-y-2 divide-y divide-slate-100 custom-scrollbar bg-slate-50/50"
        >
          {candidates.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-xs font-bold space-y-2">
              <p>条件に一致する問題がありません</p>
              {(appliedSearch || selectedFields.length > 0 || selectedFolderIds.length > 0 || showOnlyWeak) && (
                <button
                  type="button"
                  onClick={() => {
                    handleClearSearch();
                    setSelectedFields([]);
                    setSelectedFolderIds([]);
                    setShowOnlyWeak(false);
                  }}
                  className="text-blue-600 hover:underline cursor-pointer"
                >
                  すべての絞り込みをリセット
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-2">
                {visibleProblems.map((item) => {
                  const isLinked = relatedProblemIds.includes(item.id);
                  return (
                    <PickerProblemItem
                      key={item.id}
                      item={item}
                      isLinked={isLinked}
                      onToggle={(id) => void handlePickProblem(id)}
                      folders={folders}
                    />
                  );
                })}
              </div>

              {/* Lazy Load More Buttons */}
              {remainingCount > 0 && (
                <div className="flex flex-col sm:flex-row items-center justify-center gap-2 pt-3 pb-2">
                  <button
                    type="button"
                    onClick={handleLoadMore}
                    className="w-full sm:w-auto px-4 py-2 bg-white hover:bg-blue-50 text-blue-700 font-extrabold text-xs rounded-xl border border-blue-200 hover:border-blue-400 shadow-2xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                  >
                    <ChevronDown className="w-3.5 h-3.5 text-blue-600 animate-bounce" />
                    <span>
                      さらに {Math.min(PICKER_PAGE_INCREMENT, remainingCount)} 件の問題を表示（残り{' '}
                      {remainingCount} 件）
                    </span>
                  </button>

                  {remainingCount > PICKER_PAGE_INCREMENT && (
                    <button
                      type="button"
                      onClick={handleLoadAll}
                      className="w-full sm:w-auto px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1 cursor-pointer active:scale-95"
                    >
                      <ChevronsDown className="w-3.5 h-3.5 text-slate-500" />
                      <span>すべて表示 ({candidates.length}件)</span>
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-slate-150 bg-white flex items-center justify-between">
          <span className="text-xs text-slate-600 font-bold">
            {singleSelect ? (
              '問題をタップするとその問題で始めます'
            ) : (
              <>
                現在選択中:{' '}
                <span className="text-blue-600 font-extrabold">{relatedProblemIds.length}</span> 問
              </>
            )}
          </span>
          <div className="flex items-center gap-2">
            {!singleSelect && relatedProblemIds.length > 0 && (
              <button
                type="button"
                onClick={onClearAllLinks}
                className="min-h-[44px] text-xs text-slate-500 hover:text-red-600 font-bold px-2 py-1 rounded transition-colors cursor-pointer"
              >
                選択を全解除
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-1.5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white font-extrabold text-xs rounded-xl shadow-2xs transition-all cursor-pointer"
            >
              {singleSelect ? '閉じる' : '完了'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

