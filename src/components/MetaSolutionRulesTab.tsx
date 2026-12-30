/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  Sparkles,
  Check,
  ChevronDown,
  ChevronUp,
  Tag,
  Folder,
  ArrowUpDown,
  Search,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { MathProblem, ProblemFolder } from '../types';
import { extractEffectiveMetaSolutionRule, extractEffectiveStrategyAndBreakthrough, isLegacyFallbackMetaRule } from '../lib/problemUtils';
import { parseProblemFields } from '../lib/tagUtils';
import { getProblemFolderIds, problemMatchesFolder } from '../lib/folderUtils';
import { SearchInputBar } from './SearchInputBar';
import { MetaRuleCardItem, MetaRuleItem } from './MetaRuleCardItem';

interface MetaSolutionRulesTabProps {
  problems: MathProblem[];
  folders?: ProblemFolder[];
  tags?: string[];
  onSelectProblem: (problemId: string) => void;
  onSaveToCrossNotes?: (problem: MathProblem) => void;
  onAddToProblemMemo?: (quotedText: string, problemId: string) => void;
  onSaveToSolutionDict?: (problem: MathProblem) => void;
  onOpenCrossNotes?: () => void;
  onOpenSolutionDict?: () => void;
  isActive?: boolean;
}

type SortOrder = 'newest' | 'oldest' | 'university' | 'index';

const CHUNK_SIZE = 8; // Step size for progressive loading buttons

const META_FOLDER_KEY = 'science_meta_selected_folder_id';
const META_FOLDERS_KEY = 'science_meta_selected_folder_ids';
const META_FOLDER_MATCH_MODE_KEY = 'science_meta_folder_match_mode';
const META_FIELDS_KEY = 'science_meta_selected_fields';
const META_SEARCH_KEY = 'science_meta_search_term';
const META_SORT_KEY = 'science_meta_sort_order';
const META_SCROLL_POS_KEY = 'science_meta_scroll_pos';
const META_LAST_PROBLEM_KEY = 'science_meta_last_problem_id';

// Module-level memoization cache to prevent running heavy regexes on every render
interface ExtractedMetaRuleData {
  rule: string;
  strat?: string;
  fields: string[];
}
const metaExtractionCache = new Map<string, ExtractedMetaRuleData>();

function getCachedExtraction(p: MathProblem): ExtractedMetaRuleData {
  const cacheKey = `${p.id}:${p.updatedAt || p.createdAt || ''}:${(p.analysisResult || '').length}:${(p.strategyAndBreakthrough || '').length}`;
  const hit = metaExtractionCache.get(cacheKey);
  if (hit) return hit;

  const rule = extractEffectiveMetaSolutionRule(p);
  const fields = parseProblemFields(p.field);
  let strat: string | undefined = undefined;
  if (typeof p.strategyAndBreakthrough === 'string' && p.strategyAndBreakthrough.trim().length > 0) {
    strat = p.strategyAndBreakthrough.trim();
  } else {
    strat = extractEffectiveStrategyAndBreakthrough(p);
  }

  const data: ExtractedMetaRuleData = {
    rule: (rule && !isLegacyFallbackMetaRule(rule)) ? rule : '',
    strat: strat || undefined,
    fields,
  };

  metaExtractionCache.set(cacheKey, data);
  return data;
}

export const MetaSolutionRulesTab: React.FC<MetaSolutionRulesTabProps> = ({
  problems,
  folders = [],
  tags = [],
  onSelectProblem,
  onSaveToCrossNotes,
  onAddToProblemMemo,
  onSaveToSolutionDict,
  onOpenCrossNotes,
  onOpenSolutionDict,
  isActive = true,
}) => {
  const [appliedSearchTerm, setAppliedSearchTerm] = useState<string>(() => {
    try {
      return sessionStorage.getItem(META_SEARCH_KEY) || '';
    } catch {
      return '';
    }
  });

  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(META_FOLDERS_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacySingle = sessionStorage.getItem(META_FOLDER_KEY);
      if (legacySingle && legacySingle !== 'all') {
        return [legacySingle];
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [folderMatchMode, setFolderMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem(META_FOLDER_MATCH_MODE_KEY);
      return saved === 'all' ? 'all' : 'any'; // Default to 'any' (OR)
    } catch {
      return 'any';
    }
  });

  const [selectedFields, setSelectedFields] = useState<string[]>(() => {
    try {
      const saved = sessionStorage.getItem(META_FIELDS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {}
    return [];
  });

  const [fieldMatchMode, setFieldMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem('science_meta_field_match_mode');
      return saved === 'any' ? 'any' : 'all'; // Default to 'all' (AND)
    } catch {
      return 'all';
    }
  });

  useEffect(() => {
    try {
      sessionStorage.setItem('science_meta_field_match_mode', fieldMatchMode);
    } catch (_) {}
  }, [fieldMatchMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem(META_FOLDER_MATCH_MODE_KEY, folderMatchMode);
    } catch (_) {}
  }, [folderMatchMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem(META_FOLDERS_KEY, JSON.stringify(selectedFolderIds));
      sessionStorage.setItem(
        META_FOLDER_KEY,
        selectedFolderIds.length === 1
          ? selectedFolderIds[0]
          : selectedFolderIds.length === 0
          ? 'all'
          : selectedFolderIds[0]
      );
    } catch (_) {}
  }, [selectedFolderIds]);

  useEffect(() => {
    try {
      sessionStorage.setItem(META_FIELDS_KEY, JSON.stringify(selectedFields));
    } catch (_) {}
  }, [selectedFields]);

  useEffect(() => {
    try {
      if (appliedSearchTerm) {
        sessionStorage.setItem(META_SEARCH_KEY, appliedSearchTerm);
      } else {
        sessionStorage.removeItem(META_SEARCH_KEY);
      }
    } catch (_) {}
  }, [appliedSearchTerm]);

  const [sortOrder, setSortOrder] = useState<SortOrder>(() => {
    try {
      const saved = sessionStorage.getItem(META_SORT_KEY);
      if (saved) return saved as SortOrder;
    } catch {}
    return 'newest';
  });

  useEffect(() => {
    try {
      sessionStorage.setItem(META_SORT_KEY, sortOrder);
    } catch (_) {}
  }, [sortOrder]);

  const [savedCrossNoteId, setSavedCrossNoteId] = useState<string | null>(null);
  const [savedMemoId, setSavedMemoId] = useState<string | null>(null);
  const [savedSolutionDictId, setSavedSolutionDictId] = useState<string | null>(null);
  const [highlightedProblemId, setHighlightedProblemId] = useState<string | null>(null);
  // 絞り込み欄そのものの開閉（最初は閉じた1行だけ。タップ1回で全体が開く）
  const [filterOpen, setFilterOpen] = useState(false);

  const [toastMessage, setToastMessage] = useState<{
    id: number;
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);

  const showToast = (text: string, actionLabel?: string, onAction?: () => void) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage({ id: Date.now(), text, actionLabel, onAction });
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  };

  const saveCurrentPosition = useCallback((targetProblemId?: string) => {
    const top = window.scrollY || document.documentElement.scrollTop || 0;
    if (top > 0) {
      try {
        sessionStorage.setItem(META_SCROLL_POS_KEY, String(top));
        localStorage.setItem(META_SCROLL_POS_KEY, String(top));
      } catch {}
    }
    if (targetProblemId) {
      try {
        sessionStorage.setItem(META_LAST_PROBLEM_KEY, targetProblemId);
        localStorage.setItem(META_LAST_PROBLEM_KEY, targetProblemId);
      } catch {}
    }
  }, []);

  const handleSelectProblem = useCallback((problemId: string) => {
    saveCurrentPosition(problemId);
    onSelectProblem(problemId);
  }, [onSelectProblem, saveCurrentPosition]);

  const handleSaveToCrossNotes = useCallback((item: MetaRuleItem) => {
    if (!onSaveToCrossNotes) return;
    saveCurrentPosition(item.problemId);
    onSaveToCrossNotes(item.problem);
    setSavedCrossNoteId(item.problemId);
    showToast(
      '✅ 経験則ノートに保存しました！',
      onOpenCrossNotes ? 'ノートを開く' : undefined,
      () => {
        saveCurrentPosition(item.problemId);
        onOpenCrossNotes?.();
      }
    );
    setTimeout(() => setSavedCrossNoteId(null), 2500);
  }, [onSaveToCrossNotes, onOpenCrossNotes, saveCurrentPosition]);

  const handleAddToProblemMemo = useCallback((item: MetaRuleItem) => {
    if (!onAddToProblemMemo) return;
    saveCurrentPosition(item.problemId);
    onAddToProblemMemo(item.metaRule, item.problemId);
    setSavedMemoId(item.problemId);
    showToast(
      '✅ この問題の気づきメモに貼り付けました！',
      '問題の解説を開く',
      () => handleSelectProblem(item.problemId)
    );
    setTimeout(() => setSavedMemoId(null), 2500);
  }, [onAddToProblemMemo, handleSelectProblem, saveCurrentPosition]);

  const handleSaveToSolutionDict = useCallback((item: MetaRuleItem) => {
    if (!onSaveToSolutionDict) return;
    saveCurrentPosition(item.problemId);
    onSaveToSolutionDict(item.problem);
    setSavedSolutionDictId(item.problemId);
    showToast(
      '✅ 解法辞典に登録しました！',
      onOpenSolutionDict ? '辞典を開く' : undefined,
      () => {
        saveCurrentPosition(item.problemId);
        onOpenSolutionDict?.();
      }
    );
    setTimeout(() => setSavedSolutionDictId(null), 2500);
  }, [onSaveToSolutionDict, onOpenSolutionDict, saveCurrentPosition]);

  // Extract all meta rules from problems with zero-overhead cached lookup
  const allRuleItems = useMemo<MetaRuleItem[]>(() => {
    const list: MetaRuleItem[] = [];

    problems.forEach((p, idx) => {
      const cached = getCachedExtraction(p);
      if (!cached.rule) return;

      list.push({
        problemId: p.id,
        problemTitle: p.title || (p.university ? `${p.university}の問題` : `問題 #${idx + 1}`),
        problemText: p.problemText || '',
        university: p.university || '出典未登録',
        field: p.field || 'その他',
        fields: cached.fields,
        metaRule: cached.rule,
        strategyAndBreakthrough: cached.strat,
        createdAt: p.createdAt,
        index: idx + 1,
        folderIds: getProblemFolderIds(p),
        problem: p,
      });
    });

    return list;
  }, [problems]);

  // Folder map for fast lookup
  const folderMap = useMemo(() => {
    const map = new Map<string, ProblemFolder>();
    for (const f of folders) {
      map.set(f.id, f);
    }
    return map;
  }, [folders]);

  // Counts per folder among rule items
  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: allRuleItems.length,
      uncategorized: 0,
    };
    for (const f of folders) {
      counts[f.id] = 0;
    }
    const validFolderIdSet = new Set(folders.map((f) => f.id));
    for (const item of allRuleItems) {
      const assigned = item.folderIds.filter((id) => validFolderIdSet.has(id));
      if (assigned.length === 0) {
        counts.uncategorized = (counts.uncategorized || 0) + 1;
      } else {
        for (const fId of assigned) {
          counts[fId] = (counts[fId] || 0) + 1;
        }
      }
    }
    return counts;
  }, [allRuleItems, folders]);

  // Available tag counts
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = { すべて: allRuleItems.length };
    allRuleItems.forEach((item) => {
      item.fields.forEach((f) => {
        counts[f] = (counts[f] || 0) + 1;
      });
    });
    return counts;
  }, [allRuleItems]);

  // Available field tags matching problem tags exactly
  const availableTags = useMemo(() => {
    const baseList = tags.length > 0
      ? tags
      : ['確率', '微積分', '整数', '数列', '極限', '極限・微積分', 'ベクトル', '二次曲線', '複素数平面', 'その他'];

    const extraTags = new Set<string>();
    allRuleItems.forEach((item) => {
      item.fields.forEach((f) => {
        if (!baseList.includes(f) && f !== 'すべて') {
          extraTags.add(f);
        }
      });
    });

    return [...baseList, ...Array.from(extraTags)];
  }, [tags, allRuleItems]);

  // 開いた状態ではタグは全部見せる（折り畳みは絞り込み欄全体でやる）
  const visibleFolders = folders;
  const visibleTags = availableTags;

  // Search tokens derived from appliedSearchTerm
  const searchTokens = useMemo(() => {
    return appliedSearchTerm
      .normalize('NFKC')
      .toLowerCase()
      .trim()
      .split(/\s+/)
      .filter((t) => t.length > 0);
  }, [appliedSearchTerm]);

  // Filtered items
  const filteredItems = useMemo(() => {
    return allRuleItems.filter((item) => {
      // 1. Folder filter
      if (selectedFolderIds.length > 0) {
        const validFolderIdSet = new Set(folders.map((f) => f.id));
        const matchesFolder = folderMatchMode === 'all'
          ? selectedFolderIds.every((fId) =>
              problemMatchesFolder(item.problem, fId, validFolderIdSet)
            )
          : selectedFolderIds.some((fId) =>
              problemMatchesFolder(item.problem, fId, validFolderIdSet)
            );
        if (!matchesFolder) return false;
      }

      // 2. Tag / Field filter
      if (selectedFields.length > 0) {
        const matchesField = fieldMatchMode === 'all'
          ? selectedFields.every((selectedTag) =>
              item.fields.some((f) => f.toLowerCase() === selectedTag.toLowerCase())
            )
          : selectedFields.some((selectedTag) =>
              item.fields.some((f) => f.toLowerCase() === selectedTag.toLowerCase())
            );
        if (!matchesField) return false;
      }

      // 3. Search query filter
      if (searchTokens.length > 0) {
        const titleStr = item.problemTitle.toLowerCase();
        const uniStr = item.university.toLowerCase();
        const fieldStr = item.fields.join(' ').toLowerCase();
        const textStr = (item.problemText || '').toLowerCase();
        const ruleStr = item.metaRule.toLowerCase();
        const stratStr = (item.strategyAndBreakthrough || '').toLowerCase();

        const haystack = `${titleStr} ${uniStr} ${fieldStr} ${textStr} ${ruleStr} ${stratStr}`;
        const allMatch = searchTokens.every((token) => haystack.includes(token));
        if (!allMatch) return false;
      }

      return true;
    });
  }, [allRuleItems, selectedFolderIds, folderMatchMode, folders, selectedFields, fieldMatchMode, searchTokens]);

  // Sorted items
  const sortedItems = useMemo(() => {
    return [...filteredItems].sort((a, b) => {
      switch (sortOrder) {
        case 'newest': {
          const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (dateA !== dateB) return dateB - dateA;
          return b.index - a.index;
        }
        case 'oldest': {
          const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (dateA !== dateB) return dateA - dateB;
          return a.index - b.index;
        }
        case 'university': {
          const uniA = a.university || '';
          const uniB = b.university || '';
          const cmp = uniA.localeCompare(uniB, 'ja');
          if (cmp !== 0) return cmp;
          return a.index - b.index;
        }
        case 'index':
        default:
          return a.index - b.index;
      }
    });
  }, [filteredItems, sortOrder]);

  // Window Range State for Bidirectional On-Demand Expansion:
  // - Restores target card + 5 cards before & 5 cards after (approx 11 cards initial)
  // - If no target, shows first 16 cards
  const [windowRange, setWindowRange] = useState<{ startIndex: number; endIndex: number }>(() => {
    return { startIndex: 0, endIndex: 16 };
  });

  // Track if initial position restoration has completed for this active cycle
  const hasRestoredRef = useRef(false);
  const restoreRunRef = useRef(0);

  // Store previous filter and sort configuration to detect user-initiated changes
  const prevFilterConfigRef = useRef({
    selectedFolderIds,
    folderMatchMode,
    selectedFields,
    fieldMatchMode,
    appliedSearchTerm,
    sortOrder,
  });

  // 1. Initial position restoration: Runs ONLY on tab activation (when entering this tab)
  useEffect(() => {
    if (!isActive) {
      hasRestoredRef.current = false;
      return;
    }

    // If already restored for this active tab session, do not restore/jump again
    if (hasRestoredRef.current) return;

    if (sortedItems.length === 0) {
      // 同一内容なら setState しない（v95）。新しいオブジェクトを毎回渡すと、
      // この effect が再実行されるたびに再描画が連鎖しうるため、範囲が既に
      // {0,0} のときは前の値をそのまま返す。
      setWindowRange((prev) =>
        prev.startIndex === 0 && prev.endIndex === 0 ? prev : { startIndex: 0, endIndex: 0 }
      );
      return;
    }

    const lastId = sessionStorage.getItem(META_LAST_PROBLEM_KEY) || localStorage.getItem(META_LAST_PROBLEM_KEY);
    let targetIdx = -1;
    if (lastId) {
      targetIdx = sortedItems.findIndex((it) => it.problemId === lastId);
    }

    if (targetIdx >= 0) {
      // 該当カードの前後5枚をまず復元 (合計最大11枚)
      const start = Math.max(0, targetIdx - 5);
      const end = Math.min(sortedItems.length, targetIdx + 6);
      setWindowRange({ startIndex: start, endIndex: end });

      // スクロール復元をレイアウト完了後にピンポイントで実行。
      // ウィンドウ範囲の再描画が終わるまでは対象カードが DOM に無いことがあるため、
      // 見つかるまで短い間隔でリトライする。タイマーは effect のクリーンアップでは
      // 止めない（関係ない再描画で打ち切られると復元が空振りするため）。
      // 代わりに実行トークンで、古い復元処理だけを無効化する。
      const runId = ++restoreRunRef.current;
      let attempts = 0;
      const tryScroll = () => {
        if (restoreRunRef.current !== runId) return;
        const el = document.getElementById(`meta-rule-card-${lastId}`);
        if (el) {
          el.scrollIntoView({ behavior: 'instant', block: 'center' });
          setHighlightedProblemId(lastId);
          setTimeout(() => setHighlightedProblemId(null), 2500);
          return;
        }
        attempts += 1;
        if (attempts < 15) {
          setTimeout(tryScroll, 100);
        }
      };
      setTimeout(tryScroll, 50);

      hasRestoredRef.current = true;
    } else {
      // 先頭から16枚を表示
      setWindowRange({ startIndex: 0, endIndex: Math.min(sortedItems.length, 16) });
      hasRestoredRef.current = true;
    }
  }, [isActive, sortedItems]);

  // 2. Filter & Sort change handler: When user changes any filter or sort while tab is active,
  // do NOT jump back to previous problem; instead reset to the top of the newly filtered/sorted list
  useEffect(() => {
    if (!isActive) return;

    const prev = prevFilterConfigRef.current;
    const hasFilterOrSortChanged =
      prev.sortOrder !== sortOrder ||
      prev.folderMatchMode !== folderMatchMode ||
      prev.fieldMatchMode !== fieldMatchMode ||
      prev.appliedSearchTerm !== appliedSearchTerm ||
      prev.selectedFolderIds !== selectedFolderIds ||
      prev.selectedFields !== selectedFields;

    prevFilterConfigRef.current = {
      selectedFolderIds,
      folderMatchMode,
      selectedFields,
      fieldMatchMode,
      appliedSearchTerm,
      sortOrder,
    };

    if (hasFilterOrSortChanged && hasRestoredRef.current) {
      // Clear the old problem anchor so subsequent changes do not anchor to an irrelevant card
      try {
        sessionStorage.removeItem(META_LAST_PROBLEM_KEY);
        localStorage.removeItem(META_LAST_PROBLEM_KEY);
        sessionStorage.setItem(META_SCROLL_POS_KEY, '0');
      } catch {}

      // Reset window to the beginning of the newly filtered/sorted results
      setWindowRange({ startIndex: 0, endIndex: Math.min(sortedItems.length, 16) });

      // Scroll cleanly to the top of the page
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [
    isActive,
    sortOrder,
    folderMatchMode,
    fieldMatchMode,
    appliedSearchTerm,
    selectedFolderIds,
    selectedFields,
    sortedItems.length,
  ]);

  // Visible items sliced by windowRange
  const visibleItems = useMemo(() => {
    return sortedItems.slice(windowRange.startIndex, windowRange.endIndex);
  }, [sortedItems, windowRange]);

  const hasPrevious = windowRange.startIndex > 0;
  const hasMoreNext = windowRange.endIndex < sortedItems.length;

  // Handlers for expanding bidirectional windows (+8 items each step)
  const handleLoadPrevious = useCallback(() => {
    setWindowRange((prev) => ({
      ...prev,
      startIndex: Math.max(0, prev.startIndex - CHUNK_SIZE),
    }));
  }, []);

  const handleLoadNext = useCallback(() => {
    setWindowRange((prev) => ({
      ...prev,
      endIndex: Math.min(sortedItems.length, prev.endIndex + CHUNK_SIZE),
    }));
  }, [sortedItems.length]);

  // Toggle filter handlers
  const handleToggleFolder = useCallback((folderId: string) => {
    if (folderId === 'all') {
      setSelectedFolderIds([]);
      return;
    }
    setSelectedFolderIds((prev) => {
      if (prev.includes(folderId)) {
        return prev.filter((id) => id !== folderId);
      } else {
        return [...prev, folderId];
      }
    });
  }, []);

  const handleToggleField = useCallback((tag: string) => {
    if (tag === 'すべて') {
      setSelectedFields([]);
      return;
    }
    setSelectedFields((prev) => {
      if (prev.includes(tag)) {
        return prev.filter((t) => t !== tag);
      } else {
        return [...prev, tag];
      }
    });
  }, []);

  const handleExecuteSearch = useCallback((val: string) => {
    setAppliedSearchTerm(val.trim());
  }, []);

  const handleClearSearch = useCallback(() => {
    setAppliedSearchTerm('');
  }, []);

  const handleResetAllFilters = useCallback(() => {
    setSelectedFolderIds([]);
    setSelectedFields([]);
    setAppliedSearchTerm('');
  }, []);

  // Lightweight debounced scroll listener (avoids synchronous disk IO and massive DOM queries)
  useEffect(() => {
    if (!isActive) return;
    let debounceTimer: NodeJS.Timeout | null = null;

    const onScroll = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        // このタブが隠れている間（display:none）は保存しない。
        // InactiveTabFreeze の内側では isActive の変化が見えないためリスナーが
        // 残り続け、他タブのスクロールで位置とアンカーを上書きしてしまうのを防ぐ。
        const anyCard = document.querySelector<HTMLElement>('[data-meta-rule-card="true"]');
        if (anyCard && anyCard.getClientRects().length === 0) return;
        const top = window.scrollY || document.documentElement.scrollTop || 0;
        try {
          sessionStorage.setItem(META_SCROLL_POS_KEY, String(top));
        } catch {}

        // Identify current visible problem card near upper third of viewport
        const cards = document.querySelectorAll<HTMLElement>('[data-meta-rule-card="true"]');
        if (cards.length === 0) return;
        let closestId: string | null = null;
        let minDiff = Infinity;
        cards.forEach((card) => {
          const rect = card.getBoundingClientRect();
          const diff = Math.abs(rect.top - 120);
          if (diff < minDiff) {
            minDiff = diff;
            closestId = card.getAttribute('data-problem-id');
          }
        });
        if (closestId) {
          try {
            sessionStorage.setItem(META_LAST_PROBLEM_KEY, closestId);
            localStorage.setItem(META_LAST_PROBLEM_KEY, closestId);
          } catch {}
        }
      }, 200);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [isActive]);

  // 閉じた状態の1行に出す、選んでいる条件の要約
  const filterSummaryParts: string[] = [];
  if (appliedSearchTerm) filterSummaryParts.push(`「${appliedSearchTerm}」`);
  if (selectedFolderIds.length > 0) {
    filterSummaryParts.push(
      selectedFolderIds.map((id) => id === 'uncategorized' ? '未分類' : (folderMap.get(id)?.name || id)).join(folderMatchMode === 'all' ? ' & ' : ' / ')
    );
  }
  if (selectedFields.length > 0) {
    filterSummaryParts.push(selectedFields.join(fieldMatchMode === 'all' ? ' & ' : ' / '));
  }
  if (sortOrder !== 'newest') {
    filterSummaryParts.push({ oldest: '古い順', university: '大学・模試名順', index: '問題番号順' }[sortOrder]);
  }
  const filterSummary = filterSummaryParts.length > 0 ? filterSummaryParts.join(' · ') : '条件なし';

  return (
    <div className="flex-1 w-full p-3 sm:p-5 md:p-6 space-y-5 animate-in fade-in duration-200">
      {/* Hero Header */}
      <div className="bg-slate-900 rounded-2xl px-3.5 py-2.5 text-white shadow-md border border-slate-800 flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
        <span className="bg-white/90 rounded-xl p-1 shrink-0"><PixelIcon name="metaRules" size={24} /></span>
        <h2 className="text-base font-black tracking-tight min-w-0">抽象化メタ解法ルール一覧</h2>
        <span className="ml-auto text-xs font-bold text-slate-300">
          集約ルール <span className="text-amber-300 font-black">{allRuleItems.length}件</span>
          <span className="text-slate-500"> ・ </span>登録問題 {problems.length}問
        </span>
      </div>

      {/* Search and Filter Toolbar: 絞り込み欄そのものを開閉する */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs">
        <button
          type="button"
          id="meta-rules-filter-toggle-btn"
          aria-expanded={filterOpen}
          onClick={() => setFilterOpen((v) => !v)}
          className="w-full min-h-[44px] px-4 py-2.5 flex items-center gap-2 text-left cursor-pointer rounded-2xl hover:bg-slate-50 transition-colors"
        >
          <Search className="w-4 h-4 text-slate-500 shrink-0" />
          <span className="text-sm font-extrabold text-slate-800 shrink-0">絞り込み</span>
          <span className="flex-1 min-w-0 truncate text-xs font-bold text-slate-500">{filterSummary}</span>
          <span className="text-xs font-bold text-slate-500 shrink-0">全{sortedItems.length}件</span>
          {filterOpen ? <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />}
        </button>
        {filterOpen && (
        <div className="px-4 pb-4 space-y-3.5">
        {/* Row 1: SearchInputBar */}
        <div>
          <SearchInputBar
            id="meta-rules-search-input"
            value={appliedSearchTerm}
            placeholder="メタ解法ルール・問題文・大学名・キーワードを検索 (Enterで確定)..."
            size="md"
            onSearch={handleExecuteSearch}
            onClear={handleClearSearch}
          />
        </div>

        {/* Row 2: Sort order & Reset Filter Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-slate-100">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-extrabold text-slate-500 flex items-center gap-1 shrink-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
              <span>並び替え:</span>
            </span>
            <select
              id="meta-rules-sort-select"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="newest">新しい順</option>
              <option value="oldest">古い順</option>
              <option value="university">大学・模試名順</option>
              <option value="index">問題番号順</option>
            </select>
          </div>

          {/* Active Filter Reset button if any filter is active */}
          {(selectedFolderIds.length > 0 || selectedFields.length > 0 || appliedSearchTerm) && (
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
            >
              フィルター全解除
            </button>
          )}
        </div>

        {/* Row 3: Folder Filter */}
        <div className="flex items-center justify-start gap-1.5 flex-wrap pt-2 border-t border-slate-100 min-w-0" data-testid="meta-folder-filter-row">
          <span className="text-xs font-extrabold text-slate-500 flex items-center gap-1 mr-0.5 shrink-0">
            <Folder className="w-3.5 h-3.5 text-amber-500" />
            <span>フォルダ:</span>
          </span>

          <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 shrink-0 text-[10.5px] font-bold border border-slate-300/60 mr-1">
            <button
              type="button"
              onClick={() => setFolderMatchMode('all')}
              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                folderMatchMode === 'all'
                  ? 'bg-amber-600 text-white font-black shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="AND絞り込み: 選択したすべてのフォルダに属する問題のルールを表示"
            >
              AND
            </button>
            <button
              type="button"
              onClick={() => setFolderMatchMode('any')}
              className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                folderMatchMode === 'any'
                  ? 'bg-amber-600 text-white font-black shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="OR絞り込み: 選択したフォルダのいずれかに属する問題のルールを表示"
            >
              OR
            </button>
          </div>

          <button
            type="button"
            id="meta-rules-folder-all-btn"
            onClick={() => handleToggleFolder('all')}
            className={`min-h-[40px] max-w-full px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
              selectedFolderIds.length === 0
                ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <span>すべて</span>
            <span className={`text-[10.5px] font-mono ${selectedFolderIds.length === 0 ? 'text-amber-200' : 'text-slate-500'}`}>
              {folderCounts.all || 0}
            </span>
          </button>

          <button
            type="button"
            id="meta-rules-folder-uncategorized-btn"
            onClick={() => handleToggleFolder('uncategorized')}
            className={`min-h-[40px] max-w-full min-h-[40px] max-w-full px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border ${
              selectedFolderIds.includes('uncategorized')
                ? 'bg-amber-600 text-white border-amber-600 shadow-2xs font-extrabold ring-1 ring-amber-400'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-transparent'
            }`}
          >
            <span>未分類</span>
            {selectedFolderIds.includes('uncategorized') && <Check className="w-3 h-3 stroke-[2.5]" />}
            <span className={`text-[10.5px] font-mono ${selectedFolderIds.includes('uncategorized') ? 'text-amber-200' : 'text-slate-500'}`}>
              {folderCounts.uncategorized || 0}
            </span>
          </button>

          {visibleFolders.map((f) => {
            const isSelected = selectedFolderIds.includes(f.id);
            const count = folderCounts[f.id] || 0;
            return (
              <button
                key={f.id}
                type="button"
                id={`meta-rules-folder-${f.id}`}
                onClick={() => handleToggleFolder(f.id)}
                className={`min-h-[40px] max-w-full min-h-[40px] max-w-full px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border ${
                  isSelected
                    ? 'bg-amber-600 text-white border-amber-600 shadow-2xs font-extrabold ring-1 ring-amber-400'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: isSelected ? '#ffffff' : (f.color || '#f59e0b') }}
                />
                <span className="min-w-0 break-all text-left">{f.name}</span>
                {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                <span className={`text-[10.5px] font-mono ${isSelected ? 'text-amber-200' : 'text-slate-500'}`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 4: Field Tag Filter */}
        <div className="flex items-center justify-start gap-1.5 flex-wrap pt-2 border-t border-slate-100 min-w-0" data-testid="meta-field-filter-row">
          <span className="text-xs font-extrabold text-slate-500 flex items-center gap-1 mr-0.5 shrink-0">
            <Tag className="w-3.5 h-3.5 text-indigo-500" />
            <span>分野:</span>
          </span>
          <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 shrink-0 text-[10.5px] font-bold border border-slate-300/60 mr-1">
            <button type="button" onClick={() => setFieldMatchMode('all')} className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${fieldMatchMode === 'all' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'}`} title="AND絞り込み: 選択したすべてのタグを含むルールを表示">AND</button>
            <button type="button" onClick={() => setFieldMatchMode('any')} className={`px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${fieldMatchMode === 'any' ? 'bg-indigo-600 text-white font-black shadow-xs' : 'text-slate-600 hover:text-slate-900'}`} title="OR絞り込み: 選択したタグのいずれかを含むルールを表示">OR</button>
          </div>
          <button type="button" id="meta-rules-field-all-btn" onClick={() => handleToggleField('すべて')} className={`min-h-[40px] max-w-full px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${selectedFields.length === 0 ? 'bg-indigo-600 text-white shadow-2xs font-extrabold' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}>
            <span>すべて</span>
            <span className={`text-[10.5px] font-mono ${selectedFields.length === 0 ? 'text-indigo-200' : 'text-slate-500'}`}>{allRuleItems.length}</span>
          </button>
          {visibleTags.map((tag) => {
            const count = tagCounts[tag] || 0;
            const isSelected = selectedFields.includes(tag);
            return (
              <button key={tag} type="button" id={`meta-rules-field-tag-${tag}`} onClick={() => handleToggleField(tag)} className={`min-h-[40px] max-w-full px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${isSelected ? 'bg-indigo-600 text-white shadow-2xs font-extrabold ring-1 ring-indigo-400' : 'bg-slate-100 hover:bg-slate-200 text-slate-600'}`}>
                <span className="min-w-0 break-all text-left">{tag}</span>
                {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                <span className={`text-[10.5px] font-mono ${isSelected ? 'text-indigo-200' : 'text-slate-500'}`}>{count}</span>
              </button>
            );
          })}
        </div>

        {/* Result Count and Active Filter Indicator */}
        <div className="flex items-center justify-between text-xs text-slate-500 pt-1 border-t border-slate-100 flex-wrap gap-2">
          <span>
            全 <strong className="text-slate-900 font-mono">{sortedItems.length}</strong> 件中、
            {sortedItems.length > 0 ? (
              <span className="font-mono text-indigo-700 font-bold ml-1">
                {windowRange.startIndex + 1}〜{Math.min(windowRange.endIndex, sortedItems.length)} 件目を表示
              </span>
            ) : (
              '0件'
            )}
            {appliedSearchTerm && `（"${appliedSearchTerm}" で検索）`}
            {selectedFolderIds.length > 0 && (
              ` · フォルダ(${folderMatchMode === 'all' ? 'AND' : 'OR'}): ${
                selectedFolderIds.map((id) => id === 'uncategorized' ? '未分類' : (folderMap.get(id)?.name || id)).join(folderMatchMode === 'all' ? ' & ' : ' / ')
              }`
            )}
            {selectedFields.length > 0 && ` · 分野(${fieldMatchMode === 'all' ? 'AND' : 'OR'}): ${selectedFields.join(fieldMatchMode === 'all' ? ' & ' : ' / ')}`}
          </span>
          <div className="flex items-center gap-2">
            {appliedSearchTerm && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-indigo-600 hover:text-indigo-800 font-bold cursor-pointer text-[11px]"
              >
                検索語をクリア
              </button>
            )}
          </div>
        </div>
        </div>
        )}
      </div>

      {/* Rules Card Grid */}
      <div className="space-y-3.5">
        {/* Top Button: さらに8件の定石を表示（前方向・上方向） */}
        {hasPrevious && (
          <div className="pb-1 text-center">
            <button
              type="button"
              id="meta-rules-load-prev-btn"
              onClick={handleLoadPrevious}
              className="w-full sm:w-auto px-6 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-extrabold text-xs rounded-xl shadow-2xs hover:shadow transition-all cursor-pointer active:scale-95 inline-flex items-center justify-center gap-2"
            >
              <ChevronUp className="w-4 h-4 text-indigo-600" />
              <span>前の定石をさらに8件表示（上部に残り {windowRange.startIndex} 件）</span>
            </button>
          </div>
        )}

        {/* Visible Rendered Cards */}
        {visibleItems.map((item) => (
          <MetaRuleCardItem
            key={item.problemId}
            item={item}
            folderMap={folderMap}
            isHighlighted={highlightedProblemId === item.problemId}
            isSavedCrossNote={savedCrossNoteId === item.problemId}
            isSavedMemo={savedMemoId === item.problemId}
            isSavedSolutionDict={savedSolutionDictId === item.problemId}
            onSelectProblem={handleSelectProblem}
            onSaveToCrossNotes={onSaveToCrossNotes ? handleSaveToCrossNotes : undefined}
            onAddToProblemMemo={onAddToProblemMemo ? handleAddToProblemMemo : undefined}
            onSaveToSolutionDict={onSaveToSolutionDict ? handleSaveToSolutionDict : undefined}
          />
        ))}

        {/* Bottom Button: さらに8件の定石を表示（次方向・下方向） */}
        {hasMoreNext && (
          <div className="pt-2 text-center">
            <button
              type="button"
              id="meta-rules-load-next-btn"
              onClick={handleLoadNext}
              className="w-full sm:w-auto px-6 py-2.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-800 font-extrabold text-xs rounded-xl shadow-2xs hover:shadow transition-all cursor-pointer active:scale-95 inline-flex items-center justify-center gap-2"
            >
              <ChevronDown className="w-4 h-4 text-indigo-600" />
              <span>次の定石をさらに8件表示（下部に残り {sortedItems.length - windowRange.endIndex} 件）</span>
            </button>
          </div>
        )}

        {/* Empty State */}
        {sortedItems.length === 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500 mx-auto">
              <Search className="w-6 h-6" />
            </div>
            <h4 className="font-extrabold text-slate-800 text-sm">該当するメタ解法ルールが見つかりませんでした</h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              別のキーワードで検索するか、フォルダまたは分野フィルターを切り替えてお試しください。
            </p>
            {(appliedSearchTerm || selectedFolderIds.length > 0 || selectedFields.length > 0) && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="px-4 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
              >
                フィルター条件をすべてリセット
              </button>
            )}
          </div>
        )}
      </div>

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-6 z-50 bg-slate-900/95 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-3 border border-slate-700 animate-in fade-in slide-in-from-bottom-2 duration-200">
          <span className="text-xs font-bold">{toastMessage.text}</span>
          {toastMessage.actionLabel && toastMessage.onAction && (
            <button
              type="button"
              onClick={toastMessage.onAction}
              className="text-xs font-black text-amber-300 hover:text-amber-200 underline cursor-pointer"
            >
              {toastMessage.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
};
