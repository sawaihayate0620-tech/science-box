/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useCallback, useEffect, useDeferredValue, useRef, memo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  Folder,
  FolderPlus,
  FolderOpen,
  Plus,
  Search,
  Filter,
  CheckSquare,
  Square,
  Check,
  Edit3,
  X,
  Edit2,
  Trash2,
  BookOpen,
  Zap,
  Tag,
  Grid,
  List,
  Layers,
  Sparkles,
  AlertTriangle,
  Flame,
  ArrowRight,
  MoreVertical,
  SlidersHorizontal,
  FolderCheck,
  FolderMinus,
  FolderSync,
  FileText,
  Lightbulb,
  MessageSquare,
  PanelLeftClose,
  ChevronDown,
  ChevronRight,
  Bot,
  Heart,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  GripVertical,
  RefreshCcw,
  School
} from 'lucide-react';
import { MathProblem, ProblemFolder, MasteryStatus, type ScienceSubject } from '../types';
import { problemSubject } from '../lib/smallUnits';
import { BIO_FIELDS, bioClassificationValues, isScienceSubject, problemMatchesBioClassification } from '../lib/subjectPayload';
import { getMasteryStatus, MasteryFilter } from '../lib/masteryUtils';
import { getFolderColorConfig, FOLDER_COLORS } from '../lib/folderStorage';
import { getProblemFolderIds, problemMatchesFolder } from '../lib/folderUtils';
import { parseProblemFields } from '../lib/tagUtils';
import { renderBoldAndMathInline, RenderMarkdown } from '../lib/math';
import { getProblemSearchCardMatch } from '../lib/problemUtils';
import {
  cardWindowAroundIndex,
  growCardWindow,
  initialCardWindow,
  scrollCardWindowTarget,
  type CardWindow,
} from '../lib/chunkedRender';
import { ProblemCardItem, FolderBadgeInfo } from './ProblemCardItem';
import { InsightMemoCardItem } from './InsightMemoCardItem';
import type { SubconsciousMemo } from '../hooks/useSubconsciousMemos';
import { SearchInputBar } from './SearchInputBar';
import { SearchHistoryChips } from './SearchHistoryChips';
import { recordSearchTerm } from '../lib/searchHistory';
import { downloadFilteredProblemsMarkdown, FilterExportInfo } from '../lib/geminiExportUtils';
import { suggestSearchTerms, pickAiSearchCandidates, runAiSearch } from '../lib/aiSearch';
import {
  searchMiniSearchSupplement,
  ensureProblemMiniSearchAsync,
  subscribeMiniSearchReady,
  getMiniSearchReadyVersion,
  isMiniSearchBuilding,
  type MiniSearchField,
} from '../lib/miniSearchIndex';
import {
  normalizeSearchText,
  problemSearchTier,
  compareSearchTier,
} from '../lib/searchTier';
import { getStoredDecisionApiKey } from '../lib/decisionClient';
import { AiStudioExportModal } from './AiStudioExportModal';
import { MemoExerciseFilterOptions } from '../lib/memoExerciseUtils';
import ExplanationInboxCard from './ExplanationInboxCard';
import {
  matchesRecordFilters,
  RECORD_FILTER_OPTIONS,
  ProblemRecordFlags,
  RecordFilterKey,
} from '../lib/catalogFilters';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';
import { APP_VERSION } from '../lib/appVersion';

export const CATALOG_SEARCH_STORAGE_KEY = 'science_catalog_search_term';
export const CATALOG_FIELD_STORAGE_KEY = 'science_catalog_field_filter';
export const CATALOG_FIELDS_STORAGE_KEY = 'science_catalog_field_filters';
export const CATALOG_FIELD_MATCH_MODE_STORAGE_KEY = 'science_catalog_field_match_mode';
export const CATALOG_WEAK_STORAGE_KEY = 'science_catalog_weak_filter';
export const CATALOG_FAVORITE_STORAGE_KEY = 'science_catalog_favorite_filter';
export const CATALOG_MASTERY_STORAGE_KEY = 'science_catalog_mastery_filter';
export const CATALOG_FOLDER_STORAGE_KEY = 'science_catalog_active_folder';
export const CATALOG_FOLDERS_STORAGE_KEY = 'science_catalog_active_folders';
export const CATALOG_VIEW_MODE_STORAGE_KEY = 'science_catalog_view_mode';
export const CATALOG_GRID_COLUMNS_STORAGE_KEY = 'science_catalog_grid_columns';
export const CATALOG_SUBVIEW_STORAGE_KEY = 'science_catalog_subview_mode';
export const CATALOG_FOLDERS_COLLAPSED_STORAGE_KEY = 'science_catalog_folders_collapsed';
export const CATALOG_CUSTOM_FOLDERS_FOLDED_STORAGE_KEY = 'science_catalog_custom_folders_folded';
export const CATALOG_RECORD_FILTERS_STORAGE_KEY = 'science_catalog_record_filters';
export const CATALOG_SUBJECT_SHELF_STORAGE_KEY = 'science_catalog_subject_shelf';

/**
 * 問題の棚（v14、v29で主役を問題に統一）。科目は絞り込みだけに使い、
 * 物理・地学も化学・生物と同じく問題を解く形で、科目で主役を変えない。
 * 科目は subjectPayload.subject → 分野タグから引く。
 */
export type SubjectShelf = 'all' | ScienceSubject | 'other';
export const SUBJECT_SHELVES: { value: SubjectShelf; label: string; sub: string }[] = [
  { value: 'all', label: '全部', sub: 'すべての問題' },
  { value: '化学', label: '化学', sub: '問題・反応・計算' },
  { value: '生物', label: '生物', sub: '問題・実験・論述' },
  { value: '物理', label: '物理', sub: '問題・法則・作図' },
  { value: '地学', label: '地学', sub: '問題・図表・軸' },
  { value: 'other', label: 'その他', sub: '科目未定' },
];

interface ProblemCatalogTabProps {
  problems: MathProblem[];
  folders: ProblemFolder[];
  tags: string[];
  onOpenProblem: (problemId: string) => void;
  onStartQuiz: (problem: MathProblem) => void;
  onToggleWeak: (problemId: string) => void;
  onToggleFavorite?: (problemId: string) => void;
  onAddToReview?: (problemId: string) => void;
  /** 「次にどうする？」窓を開く（v140） */
  onNextAction?: (problemId: string) => void;
  onStartSingleExercise?: (problemId: string) => void;
  /** 予約ボックス・復習ボックスのどれかに登録済みの問題ID（カードの印用） */
  nextActionRegisteredIds?: Set<string>;
  /** 内部AI「ミスりそう」判定のバッジ用ラベル（問題ID → パターン名） */
  mistakeRiskLabels?: Map<string, string>;
  /** 記録絞り込み用: 記録の種類ごとの問題ID集合（気づきメモは問題自体から判定） */
  recordProblemIds?: {
    mistake: Set<string>;
    realMistake: Set<string>;
    sideMemo: Set<string>;
    exercised: Set<string>;
  };
  onSetMasteryStatus?: (problemId: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (problemId: string) => void;
  onDeleteProblem: (problemId: string) => void;
  onBatchDeleteProblems: (problemIds: string[]) => void;
  onMoveProblemsToFolder: (problemIds: string[], targetFolderId: string | null) => void;
  onUpdateProblemsFolders?: (problemIds: string[], targetFolderIds: string[]) => void;
  onAddProblemsToFolders?: (problemIds: string[], folderIdsToAdd: string[]) => void;
  onCreateFolder: (name: string, color: string, description?: string) => Promise<ProblemFolder>;
  onUpdateFolder: (folderId: string, name: string, color: string, description?: string) => Promise<void>;
  onDeleteFolder: (folderId: string) => Promise<void>;
  onReorderFolders?: (folders: ProblemFolder[]) => Promise<void> | void;
  onOpenRandomQuiz?: (filter?: any) => void;
  onStartMemoExerciseWithFilter?: (filter: MemoExerciseFilterOptions) => void;
  onCreateNewProblem?: () => void;
  onOpenDataManagement?: () => void;
  onOpenExternalAiImport?: () => void;
  /** 問題を放り込む箱を開く（v296） */
  onOpenProblemIntake?: () => void;
  onOpenLightbox?: (data: string, title: string) => void;
  onUpdateMemo?: (problemId: string, memoText: string, memoFile?: any) => void;
  /** 分野タグの編集（問題解説の左リストから移行） */
  onUpdateTags?: (tags: string[]) => void;
  /** 出典管理を開く（問題解説の左リストから移行） */
  onOpenSourceManagement?: () => void;
  initialCatalogMode?: 'problems' | 'memos';
  /** ホームからの検索引き渡し（App レベルの初期検索 state）。受け取ったら検索を実行する */
  initialSearchTerm?: string | null;
  initialFieldFilter?: { field: string; nonce: number } | null;
  /** 検索引き渡しを受け取り済みにして App 側の state をクリアする */
  onClearInitialSearchTerm?: () => void;
  /** 問題に紐づかない気づき（気づき置き場） */
  freeInsights?: SubconsciousMemo[];
  onAddFreeInsight?: (text: string) => void;
  onUpdateFreeInsight?: (id: string, text: string) => void;
  onDeleteFreeInsight?: (id: string) => void;
  /** 解説の取り込み箱（v238〜。確認待ちの承認はホームでもここでもできる） */
  explanationInboxItems?: MuseExplanationInboxItem[];
  onApproveExplanationInbox?: (itemId: string) => void;
  onOverwriteExplanationInbox?: (itemId: string) => void;
  onOverwriteAllExplanationInbox?: (itemIds: string[]) => void;
  onRejectExplanationInbox?: (itemId: string) => void;
  onOpenExplanationInboxProblem?: (problemId: string) => void;
  /** 解説到着カードの取り込み済み分の既読時刻（v287〜） */
  explanationAppliedSeenAt?: string;
  /** 解説到着カードの取り込み済み分を既読にする（v287〜） */
  onMarkExplanationAppliedSeen?: () => void;
  /** 解説から一覧に戻る時の目印（開いた問題）。nonceが変わるたびその問題の周りに窓を作って寄せる */
  returnAnchor?: { problemId: string; nonce: number } | null;
  /** 起動直後に見せる今日解く・解き直す問題の件数（v27） */
  todayRecommendationCount?: number;
  ownReviewCount?: number;
  onOpenToday?: () => void;
  /** 電車での軽い入口（v31）: 候補箱の承認待ち件数と入口。0件なら出さない */
  candidateWaitingCount?: number;
  onOpenCandidates?: () => void;
  /** ホームから保管庫を開く（v36） */
  onOpenVault?: () => void;
}

export type CatalogSortOrder = 'memo_newest' | 'newest' | 'oldest' | 'university' | 'weak';

export default memo(function ProblemCatalogTab({
  problems,
  folders,
  tags,
  onOpenProblem,
  onStartQuiz,
  onToggleWeak,
  onToggleFavorite,
  onAddToReview,
  onNextAction,
  onStartSingleExercise,
  nextActionRegisteredIds,
  mistakeRiskLabels,
  recordProblemIds,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  onDeleteProblem,
  onBatchDeleteProblems,
  onMoveProblemsToFolder,
  onUpdateProblemsFolders,
  onAddProblemsToFolders,
  onCreateFolder,
  onUpdateFolder,
  onDeleteFolder,
  onReorderFolders,
  onOpenRandomQuiz,
  onCreateNewProblem,
  onOpenDataManagement,
  onOpenExternalAiImport,
  onOpenProblemIntake,
  onOpenLightbox,
  onUpdateMemo,
  onUpdateTags,
  onOpenSourceManagement,
  initialCatalogMode,
  initialSearchTerm,
  initialFieldFilter,
  onClearInitialSearchTerm,
  explanationInboxItems = [],
  onApproveExplanationInbox,
  onOverwriteExplanationInbox,
  onOverwriteAllExplanationInbox,
  onRejectExplanationInbox,
  onOpenExplanationInboxProblem,
  explanationAppliedSeenAt,
  onMarkExplanationAppliedSeen,
  freeInsights,
  onAddFreeInsight,
  onUpdateFreeInsight,
  onDeleteFreeInsight,
  returnAnchor,
  todayRecommendationCount = 0,
  ownReviewCount = 0,
  onOpenToday,
  candidateWaitingCount = 0,
  onOpenCandidates,
  onOpenVault
}: ProblemCatalogTabProps) {
  const [filterMastery, setFilterMastery] = useState<MasteryFilter>(() => {
    try {
      const saved = sessionStorage.getItem(CATALOG_MASTERY_STORAGE_KEY);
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
        sessionStorage.setItem(CATALOG_MASTERY_STORAGE_KEY, val);
      } else {
        sessionStorage.removeItem(CATALOG_MASTERY_STORAGE_KEY);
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

  // 記録の絞り込み（v255。選択は端末に覚える）
  const [recordFilters, setRecordFilters] = useState<RecordFilterKey[]>(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(CATALOG_RECORD_FILTERS_STORAGE_KEY) || '[]');
      if (Array.isArray(saved)) {
        return saved.filter((k): k is RecordFilterKey =>
          RECORD_FILTER_OPTIONS.some((o) => o.key === k));
      }
    } catch {}
    return [];
  });
  const handleToggleRecordFilter = useCallback((key: RecordFilterKey) => {
    setRecordFilters((prev) => {
      // 「一度も触ってない」は他の記録条件と両立しないので単独選択にする
      const next = prev.includes(key)
        ? prev.filter((k) => k !== key)
        : key === 'untouched'
          ? ['untouched' as RecordFilterKey]
          : [...prev.filter((k) => k !== 'untouched'), key];
      try {
        if (next.length > 0) sessionStorage.setItem(CATALOG_RECORD_FILTERS_STORAGE_KEY, JSON.stringify(next));
        else sessionStorage.removeItem(CATALOG_RECORD_FILTERS_STORAGE_KEY);
      } catch {}
      return next;
    });
  }, []);

  const recordFlagsByProblem = useMemo(() => {
    const map = new Map<string, ProblemRecordFlags>();
    for (const p of problems) {
      map.set(p.id, {
        mistake: recordProblemIds?.mistake.has(p.id) ?? false,
        realMistake: recordProblemIds?.realMistake.has(p.id) ?? false,
        insightMemo: !!(p.insightMemo && p.insightMemo.trim()),
        sideMemo: recordProblemIds?.sideMemo.has(p.id) ?? false,
        exercised: recordProblemIds?.exercised.has(p.id) ?? false,
      });
    }
    return map;
  }, [problems, recordProblemIds]);

  const recordFilterCounts = useMemo(() => {
    const counts = new Map<RecordFilterKey, number>();
    for (const o of RECORD_FILTER_OPTIONS) counts.set(o.key, 0);
    for (const p of problems) {
      const flags = recordFlagsByProblem.get(p.id);
      if (!flags) continue;
      for (const o of RECORD_FILTER_OPTIONS) {
        if (matchesRecordFilters(flags, [o.key])) counts.set(o.key, (counts.get(o.key) || 0) + 1);
      }
    }
    return counts;
  }, [problems, recordFlagsByProblem]);

  // Subview toggle: 'problems' (standard catalog) vs 'memos' (all insight memos timeline)
  const [subviewMode, setSubviewMode] = useState<'problems' | 'memos'>(() => {
    if (initialCatalogMode) return initialCatalogMode;
    try {
      const saved = localStorage.getItem(CATALOG_SUBVIEW_STORAGE_KEY) || sessionStorage.getItem(CATALOG_SUBVIEW_STORAGE_KEY);
      return saved === 'memos' ? 'memos' : 'problems';
    } catch {
      return 'problems';
    }
  });
  const [freeInsightDraft, setFreeInsightDraft] = useState('');
  const [editingFreeId, setEditingFreeId] = useState<string | null>(null);
  const [editingFreeText, setEditingFreeText] = useState('');
  const [memoKind, setMemoKind] = useState<'problems' | 'free'>(() => {
    try {
      return localStorage.getItem('science_catalog_memo_kind') === 'free' ? 'free' : 'problems';
    } catch {
      return 'problems';
    }
  });
  const [savedFreeId, setSavedFreeId] = useState<string | null>(null);
  const handleSetMemoKind = (kind: 'problems' | 'free') => {
    setMemoKind(kind);
    try {
      localStorage.setItem('science_catalog_memo_kind', kind);
    } catch {}
  };

  useEffect(() => {
    try {
      localStorage.setItem(CATALOG_SUBVIEW_STORAGE_KEY, subviewMode);
      sessionStorage.setItem(CATALOG_SUBVIEW_STORAGE_KEY, subviewMode);
    } catch (_) {}
  }, [subviewMode]);

  // Total count of problems that have an insight memo
  const totalMemoCount = useMemo(() => {
    return problems.filter((p) => p.insightMemo && p.insightMemo.trim().length > 0).length;
  }, [problems]);
  // Multi-select Folder Filter: empty array means all, or array of folderId / 'uncategorized'
  const [selectedFolderIds, setSelectedFolderIds] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(CATALOG_FOLDERS_STORAGE_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacySingle = sessionStorage.getItem(CATALOG_FOLDER_STORAGE_KEY);
      if (legacySingle && legacySingle !== 'all') {
        return [legacySingle];
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Search state with persistence (appliedSearchTerm triggers filtering only on Search Button / Enter)
  const [appliedSearchTerm, setAppliedSearchTerm] = useState<string>(() => {
    try {
      return sessionStorage.getItem(CATALOG_SEARCH_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });

  // Search is executed ONLY when the search button is clicked or Enter is pressed
  // Priority optimization: defer heavy catalog filtering so keystrokes remain instantaneous
  const deferredSearchTerm = useDeferredValue(appliedSearchTerm);

  const handleExecuteSearch = (val: string) => {
    const trimmed = val.trim();
    if (trimmed) recordSearchTerm(trimmed);
    setAppliedSearchTerm(trimmed);
    setAiSearchState('idle');
    setAiPicks([]);
    setAiSearchError('');
    try {
      if (trimmed) {
        sessionStorage.setItem(CATALOG_SEARCH_STORAGE_KEY, trimmed);
      } else {
        sessionStorage.removeItem(CATALOG_SEARCH_STORAGE_KEY);
      }
    } catch (err) {
      console.warn('Failed to save catalog search term:', err);
    }
  };

  const handleClearSearch = () => {
    setAppliedSearchTerm('');
    setAiSearchState('idle');
    setAiPicks([]);
    setAiSearchError('');
    try {
      sessionStorage.removeItem(CATALOG_SEARCH_STORAGE_KEY);
    } catch (err) {
      console.warn('Failed to clear catalog search term:', err);
    }
  };

  // 検索対象の切り替え（問題解説の左リストから移行。値: all/problem/explanation/memo）
  const [searchScope, setSearchScope] = useState<'all' | 'problem' | 'explanation' | 'memo'>(() => {
    try {
      const saved = sessionStorage.getItem('science_catalog_search_scope');
      if (saved && ['all', 'problem', 'explanation', 'memo'].includes(saved)) {
        return saved as 'all' | 'problem' | 'explanation' | 'memo';
      }
    } catch {}
    return 'all';
  });
  const handleScopeChange = (scope: 'all' | 'problem' | 'explanation' | 'memo') => {
    setSearchScope(scope);
    try {
      sessionStorage.setItem('science_catalog_search_scope', scope);
    } catch {}
  };

  // AIで探す・もしかして（問題解説の左リストから移行）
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
  // 分野タグ編集モーダル（問題解説の左リストから移行）
  const [isEditTagsModalOpen, setIsEditTagsModalOpen] = useState(false);
  const [newTagInput, setNewTagInput] = useState('');
  const handleAddTag = () => {
    const trimmed = newTagInput.trim();
    if (!trimmed || !onUpdateTags) return;
    if (tags.includes(trimmed)) {
      setNewTagInput('');
      return;
    }
    onUpdateTags([...tags, trimmed]);
    setNewTagInput('');
  };
  const handleDeleteTag = (tagToDelete: string) => {
    if (!onUpdateTags) return;
    onUpdateTags(tags.filter((t) => t !== tagToDelete));
    if (selectedFields.includes(tagToDelete)) {
      setSelectedFields((prev) => prev.filter((t) => t !== tagToDelete));
    }
  };

  // ホームからの検索引き渡しを受ける。appliedSearchTerm の初期値は sessionStorage を
  // マウント時にしか読まないため、カタログを開いたことがある（マウント済みの）場合は
  // この effect で受けないとホーム検索が効かない。受け取ったら App 側をクリアして、
  // 同じ語でも次回また渡せるようにする。
  useEffect(() => {
    if (initialSearchTerm) {
      handleExecuteSearch(initialSearchTerm);
      onClearInitialSearchTerm?.();
    }
  }, [initialSearchTerm, onClearInitialSearchTerm]);

  // Multi-select Field filter state: empty array means all
  const [selectedFields, setSelectedFields] = useState<string[]>(() => {
    try {
      const savedList = sessionStorage.getItem(CATALOG_FIELDS_STORAGE_KEY);
      if (savedList) {
        const parsed = JSON.parse(savedList);
        if (Array.isArray(parsed)) return parsed;
      }
      const legacySingle = sessionStorage.getItem(CATALOG_FIELD_STORAGE_KEY);
      if (legacySingle && legacySingle !== 'すべて') {
        return [legacySingle];
      }
    } catch {
      // ignore
    }
    return [];
  });

  // 科目ごとの棚。分野タグの絞り込みとは別に、科目そのもので分ける。
  const [subjectShelf, setSubjectShelf] = useState<SubjectShelf>(() => {
    try {
      const saved = sessionStorage.getItem(CATALOG_SUBJECT_SHELF_STORAGE_KEY);
      if (saved === 'other' || isScienceSubject(saved)) return saved;
    } catch {}
    return 'all';
  });
  const handleSetSubjectShelf = useCallback((shelf: SubjectShelf) => {
    setSubjectShelf(shelf);
    try {
      if (shelf === 'all') sessionStorage.removeItem(CATALOG_SUBJECT_SHELF_STORAGE_KEY);
      else sessionStorage.setItem(CATALOG_SUBJECT_SHELF_STORAGE_KEY, shelf);
    } catch {}
  }, []);
  const subjectShelfCounts = useMemo(() => {
    const counts: Record<SubjectShelf, number> = { all: problems.length, '化学': 0, '生物': 0, '物理': 0, '地学': 0, other: 0 };
    for (const p of problems) {
      const subject = problemSubject(p);
      if (subject) counts[subject] += 1;
      else counts.other += 1;
    }
    return counts;
  }, [problems]);

  // 生物分類は棚の絞り込みだけ。今日の分の上限・順序には使わない。
  const [bioFieldFilter, setBioFieldFilter] = useState('');
  const [bioChapterFilter, setBioChapterFilter] = useState('');
  const [bioThemeFilter, setBioThemeFilter] = useState('');
  const bioChapters = useMemo(() => bioClassificationValues(problems, 'bioChapter'), [problems]);
  const bioThemes = useMemo(() => bioClassificationValues(problems, 'bioTheme'), [problems]);

  useEffect(() => {
    if (!initialFieldFilter?.field) return;
    // 科目名で渡されたら棚を開く。それ以外は従来の分野タグ絞り込み。
    if (isScienceSubject(initialFieldFilter.field)) {
      handleSetSubjectShelf(initialFieldFilter.field);
      setSelectedFields([]);
    } else {
      setSelectedFields([initialFieldFilter.field]);
    }
  }, [initialFieldFilter, handleSetSubjectShelf]);

  // Field match mode: 'all' (AND: すべて含む) | 'any' (OR: いずれか含む)
  const [fieldMatchMode, setFieldMatchMode] = useState<'all' | 'any'>(() => {
    try {
      const saved = sessionStorage.getItem(CATALOG_FIELD_MATCH_MODE_STORAGE_KEY);
      return saved === 'any' ? 'any' : 'all'; // Default to 'all' (AND)
    } catch {
      return 'all';
    }
  });

  // Weak filter state
  const [onlyWeak, setOnlyWeak] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(CATALOG_WEAK_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Favorite filter state
  const [onlyFavorite, setOnlyFavorite] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(CATALOG_FAVORITE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const totalFavoriteCount = useMemo(() => {
    return problems.filter((p) => Boolean(p.isFavorite)).length;
  }, [problems]);

  // View mode: 'grid' | 'list'
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    try {
      const saved = sessionStorage.getItem(CATALOG_VIEW_MODE_STORAGE_KEY);
      return saved === 'list' ? 'list' : 'grid';
    } catch {
      return 'grid';
    }
  });

  // 一覧の列数（v239）: 1列／2列／3列を本人が切り替える。端末ごとに覚える
  // （localStorageのみ、同期データには入れない）。未設定の初期値は
  // スマホ幅（768px未満）は今まで通り1列、それ以外は2列。
  const [gridColumns, setGridColumns] = useState<1 | 2 | 3>(() => {
    try {
      const saved = localStorage.getItem(CATALOG_GRID_COLUMNS_STORAGE_KEY);
      if (saved === '1' || saved === '2' || saved === '3') return Number(saved) as 1 | 2 | 3;
    } catch {
      // ignore
    }
    return typeof window !== 'undefined' && window.innerWidth < 768 ? 1 : 2;
  });
  const handleSetGridColumns = useCallback((cols: 1 | 2 | 3) => {
    setGridColumns(cols);
    try {
      localStorage.setItem(CATALOG_GRID_COLUMNS_STORAGE_KEY, String(cols));
    } catch {
      // ignore
    }
  }, []);

  // Persistent Storage Helper
  const getStoredCatalogSetting = (key: string, defaultVal: string): string => {
    try {
      return localStorage.getItem(key) || sessionStorage.getItem(key) || defaultVal;
    } catch {
      return defaultVal;
    }
  };

  const setStoredCatalogSetting = (key: string, val: string): void => {
    try {
      localStorage.setItem(key, val);
    } catch {}
    try {
      sessionStorage.setItem(key, val);
    } catch {}
  };

  // Problem Catalog Sort Order (default: 'newest')
  const [problemSortOrder, setProblemSortOrder] = useState<CatalogSortOrder>(() => {
    return getStoredCatalogSetting('science_catalog_sort_order', 'newest') as CatalogSortOrder;
  });

  // Insight Memos Sort Order (default: 'memo_newest' - メモしたのが新しい順)
  const [memoSortOrder, setMemoSortOrder] = useState<CatalogSortOrder>(() => {
    return getStoredCatalogSetting('science_catalog_memo_sort_order', 'memo_newest') as CatalogSortOrder;
  });

  const sortOrder = subviewMode === 'memos' ? memoSortOrder : problemSortOrder;

  const setSortOrder = useCallback((newOrder: CatalogSortOrder) => {
    if (subviewMode === 'memos') {
      setMemoSortOrder(newOrder);
      setStoredCatalogSetting('science_catalog_memo_sort_order', newOrder);
    } else {
      setProblemSortOrder(newOrder);
      setStoredCatalogSetting('science_catalog_sort_order', newOrder);
    }
  }, [subviewMode]);

  // Multi-selection state for batch operations
  const [selectedProblemIds, setSelectedProblemIds] = useState<Set<string>>(new Set());

  // Folder modal state (create or edit)
  const [isFolderModalOpen, setIsFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<ProblemFolder | null>(null);
  const [folderFormName, setFolderFormName] = useState('');
  const [folderFormColor, setFolderFormColor] = useState('blue');
  const [folderFormDesc, setFolderFormDesc] = useState('');

  // Folder reorder modal state & drag state
  const [isReorderModalOpen, setIsReorderModalOpen] = useState(false);
  const [draggingFolderIndex, setDraggingFolderIndex] = useState<number | null>(null);
  const [dragOverFolderIndex, setDragOverFolderIndex] = useState<number | null>(null);

  // Move-to-folder modal state (single or batch)
  const [isMoveModalOpen, setIsMoveModalOpen] = useState(false);
  const [problemsToMove, setProblemsToMove] = useState<string[]>([]);
  const [selectedFolderIdsForMove, setSelectedFolderIdsForMove] = useState<string[]>([]);

  // AI Studio smart export modal state
  const [isAiStudioExportModalOpen, setIsAiStudioExportModalOpen] = useState(false);
  const [aiExportTargetProblems, setAiExportTargetProblems] = useState<MathProblem[]>([]);
  const [aiExportFilterInfo, setAiExportFilterInfo] = useState<FilterExportInfo>({ type: 'all' });

  // Mobile folders drawer toggle
  const [isMobileFolderDrawerOpen, setIsMobileFolderDrawerOpen] = useState(false);
  // v265: 一覧上部の整理。絞り込み・並び替えはボタンで開く面に畳む
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [isSortPanelOpen, setIsSortPanelOpen] = useState(false);

  // フォルダ一覧はドロワー式に統一（v161）。旧サイドバーの折り畳み状態は廃止。

  // Custom folders section inside sidebar fold state
  const [isCustomFoldersFolded, setIsCustomFoldersFolded] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(CATALOG_CUSTOM_FOLDERS_FOLDED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Toggle Folder Selection (multi-select OR matching)
  const handleToggleFolder = useCallback((folderId: string) => {
    if (folderId === 'all' || folderId === 'すべて') {
      setSelectedFolderIds([]);
      try {
        sessionStorage.removeItem(CATALOG_FOLDERS_STORAGE_KEY);
        sessionStorage.removeItem(CATALOG_FOLDER_STORAGE_KEY);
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
          sessionStorage.setItem(CATALOG_FOLDERS_STORAGE_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(CATALOG_FOLDERS_STORAGE_KEY);
        }
      } catch (err) {
        console.warn('Failed to save folders to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  // Toggle Field Selection (multi-select OR matching)
  const handleToggleField = useCallback((tag: string) => {
    if (tag === 'すべて') {
      setSelectedFields([]);
      try {
        sessionStorage.removeItem(CATALOG_FIELDS_STORAGE_KEY);
        sessionStorage.removeItem(CATALOG_FIELD_STORAGE_KEY);
      } catch (_) {}
      return;
    }

    setSelectedFields((prev) => {
      let next: string[];
      if (prev.includes(tag)) {
        next = prev.filter((t) => t !== tag);
      } else {
        next = [...prev, tag];
      }
      try {
        if (next.length > 0) {
          sessionStorage.setItem(CATALOG_FIELDS_STORAGE_KEY, JSON.stringify(next));
        } else {
          sessionStorage.removeItem(CATALOG_FIELDS_STORAGE_KEY);
        }
      } catch (err) {
        console.warn('Failed to save fields to sessionStorage:', err);
      }
      return next;
    });
  }, []);

  // Sync state to sessionStorage
  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_FOLDER_STORAGE_KEY, selectedFolderIds.length === 1 ? selectedFolderIds[0] : (selectedFolderIds.length === 0 ? 'all' : selectedFolderIds[0]));
      sessionStorage.setItem(CATALOG_FOLDERS_STORAGE_KEY, JSON.stringify(selectedFolderIds));
    } catch (_) {}
  }, [selectedFolderIds]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_CUSTOM_FOLDERS_FOLDED_STORAGE_KEY, String(isCustomFoldersFolded));
    } catch (_) {}
  }, [isCustomFoldersFolded]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_FIELD_STORAGE_KEY, selectedFields.length === 1 ? selectedFields[0] : (selectedFields.length === 0 ? 'すべて' : selectedFields[0]));
      sessionStorage.setItem(CATALOG_FIELDS_STORAGE_KEY, JSON.stringify(selectedFields));
    } catch (_) {}
  }, [selectedFields]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_FIELD_MATCH_MODE_STORAGE_KEY, fieldMatchMode);
    } catch (_) {}
  }, [fieldMatchMode]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_WEAK_STORAGE_KEY, String(onlyWeak));
    } catch (_) {}
  }, [onlyWeak]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_FAVORITE_STORAGE_KEY, String(onlyFavorite));
    } catch (_) {}
  }, [onlyFavorite]);

  useEffect(() => {
    try {
      sessionStorage.setItem(CATALOG_VIEW_MODE_STORAGE_KEY, viewMode);
    } catch (_) {}
  }, [viewMode]);

  // Folder map for O(1) lookup
  const folderMap = useMemo(() => {
    const map = new Map<string, ProblemFolder>();
    for (const f of folders) {
      map.set(f.id, f);
    }
    return map;
  }, [folders]);

  // Active folder details (when single folder is selected)
  const activeFolder = selectedFolderIds.length === 1 && selectedFolderIds[0] !== 'uncategorized'
    ? folderMap.get(selectedFolderIds[0]) || null
    : null;

  // Counts per folder
  const folderCounts = useMemo(() => {
    const targetProblems = subviewMode === 'memos'
      ? problems.filter((p) => p.insightMemo && p.insightMemo.trim().length > 0)
      : problems;

    const counts: Record<string, number> = {
      all: targetProblems.length,
      uncategorized: 0,
    };
    for (const f of folders) {
      counts[f.id] = 0;
    }
    for (const p of targetProblems) {
      const assignedIds = getProblemFolderIds(p).filter(id => folderMap.has(id));
      if (assignedIds.length === 0) {
        counts.uncategorized = (counts.uncategorized || 0) + 1;
      } else {
        for (const fId of assignedIds) {
          if (counts[fId] !== undefined) {
            counts[fId] += 1;
          }
        }
      }
    }
    return counts;
  }, [problems, folders, folderMap, subviewMode]);

  // Search tokens derived from deferredSearchTerm for priority optimization
  const searchTokens = useMemo(() => {
    return deferredSearchTerm
      .normalize('NFKC')
      .toLowerCase()
      .split(/\s+/)
      .map(t => t.trim())
      .filter(t => t.length > 0);
  }, [deferredSearchTerm]);

  // MiniSearch の補助ヒット（日本語の語区切り・軽いタイポで、通常の
  // そのまま一致では拾えない問題）。インデックスは問題集合が変わった
  // ときだけ作り直され、ここの再計算では使い回される。
  // 失敗しても従来の検索だけで動き続ける。
  // MiniSearch 索引は idle 分割で作る（v270）。完成したら補助ヒットを足し直す。
  const [miniSearchReadyTick, setMiniSearchReadyTick] = useState(getMiniSearchReadyVersion);
  useEffect(() => subscribeMiniSearchReady(() => setMiniSearchReadyTick(getMiniSearchReadyVersion())), []);
  useEffect(() => { ensureProblemMiniSearchAsync(problems); }, [problems]);
  const searchSupplementIds = useMemo(() => {
    if (searchTokens.length === 0) return null;
    try {
      const fields: MiniSearchField[] =
        subviewMode === 'problems' && searchScope === 'problem'
          ? ['title', 'university', 'field', 'problemText']
          : subviewMode === 'problems' && searchScope === 'explanation'
            ? ['breakthrough', 'strategy', 'meta']
            : subviewMode === 'problems' && searchScope === 'memo'
              ? ['memo', 'chat']
              : ['title', 'university', 'field', 'problemText', 'breakthrough', 'strategy', 'meta', 'memo', 'chat'];
      return new Set(searchMiniSearchSupplement(problems, searchTokens, fields).keys());
    } catch (err) {
      console.warn('MiniSearch supplement failed; continuing with exact search only:', err);
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problems, searchTokens, searchScope, subviewMode, miniSearchReadyTick]);

  // Filter problems based on subviewMode, folder, search, field, weak
  const filteredProblems = useMemo(() => {
    return problems.filter((p) => {
      // In memo list view mode, only include problems that have a memo text
      if (subviewMode === 'memos') {
        const hasMemo = p.insightMemo && p.insightMemo.trim().length > 0;
        if (!hasMemo) return false;
      }

      // 1. Folder filter (OR matching if multiple folders selected)
      if (selectedFolderIds.length > 0) {
        const assignedIds = getProblemFolderIds(p).filter(id => folderMap.has(id));
        const matchesFolder = selectedFolderIds.some((fId) => {
          if (fId === 'uncategorized') {
            return assignedIds.length === 0;
          }
          return getProblemFolderIds(p).includes(fId);
        });
        if (!matchesFolder) return false;
      }

      // 1b. 科目の棚
      if (subjectShelf !== 'all') {
        const subject = problemSubject(p);
        if (subjectShelf === 'other' ? subject !== undefined : subject !== subjectShelf) return false;
      }

      // 1c. 生物分類（分野9分類・章・テーマ）。棚の絞り込み専用
      if (subjectShelf === '生物' && !problemMatchesBioClassification(p, {
        bioField: bioFieldFilter, bioChapter: bioChapterFilter, bioTheme: bioThemeFilter,
      })) return false;

      // 2. Field filter (AND / OR matching)
      if (selectedFields.length > 0) {
        const fields = parseProblemFields(p.field);
        const matchesField = fieldMatchMode === 'all'
          ? selectedFields.every((f) => fields.includes(f))
          : selectedFields.some((f) => fields.includes(f));
        if (!matchesField) return false;
      }

      // 3. Mastery & Weak & Favorite filter
      if (onlyFavorite && !p.isFavorite) {
        return false;
      }

      if (filterMastery !== 'all') {
        const probStatus = getMasteryStatus(p);
        if (probStatus !== filterMastery) return false;
      } else if (onlyWeak && !p.isWeak) {
        return false;
      }

      // 3b. 記録の絞り込み（v255）
      if (recordFilters.length > 0) {
        const flags = recordFlagsByProblem.get(p.id);
        if (!flags || !matchesRecordFilters(flags, recordFilters)) return false;
      }

      // 4. Search query（検索対象の切り替え対応: 問題文/解説・突破口/気づきメモ/全対象）
      if (searchTokens.length > 0) {
        const titleStr = (p.title || '').toLowerCase();
        const uniStr = (p.university || '').toLowerCase();
        const fieldStr = (p.field || '').toLowerCase();
        const textStr = (p.problemText || '').toLowerCase();
        const breakStr = (p.breakthroughPoint || '').toLowerCase();
        const memoStr = (p.insightMemo || '').toLowerCase();
        const stratStr = (p.strategyAndBreakthrough || '').toLowerCase();
        const metaStr = (p.metaSolutionRule || '').toLowerCase();
        const analysisStr = (p.analysisResult || '').toLowerCase();
        const chatStr = (p.chatHistory || []).map(c => c.text || '').join(' ').toLowerCase();

        let haystack: string;
        if (subviewMode === 'problems' && searchScope === 'problem') {
          haystack = `${titleStr} ${uniStr} ${fieldStr} ${textStr}`;
        } else if (subviewMode === 'problems' && searchScope === 'explanation') {
          haystack = `${analysisStr} ${breakStr} ${stratStr} ${metaStr}`;
        } else if (subviewMode === 'problems' && searchScope === 'memo') {
          haystack = `${memoStr} ${chatStr}`;
        } else {
          haystack = `${titleStr} ${uniStr} ${fieldStr} ${textStr} ${breakStr} ${memoStr} ${stratStr} ${metaStr} ${chatStr}`;
        }
        const allTokensMatch = searchTokens.every((token) => haystack.includes(token));
        // そのまま一致で全語が当たらなくても、MiniSearch の補助で
        // 全語が当たっていれば残す（語区切り・タイポの拾い漏れ対策）
        if (!allTokensMatch && !(searchSupplementIds && searchSupplementIds.has(p.id))) return false;
      }

      return true;
    });
  }, [problems, subviewMode, selectedFolderIds, subjectShelf, bioFieldFilter, bioChapterFilter, bioThemeFilter, selectedFields, fieldMatchMode, onlyWeak, onlyFavorite, filterMastery, recordFilters, recordFlagsByProblem, searchTokens, folderMap, searchScope, searchSupplementIds]);

  // 検索中の並び順用に、当たりの段を問題ごとに付ける（v245）。
  // 段付けは問題解説の左リスト（ProblemList）と同じ共通ロジック。
  // 1 = そのまま一致 / 2 = 略称・「する」落とし / 3 = 近い一致 /
  // 4 = MiniSearch 補助のみ（あいまい一致）。絞り込み自体は変えず、
  // ここは並び順のためだけに使う。対象テキストは上の絞り込みの
  // haystack と同じ範囲に揃える。
  const searchTierMap = useMemo(() => {
    const map = new Map<string, number>();
    if (searchTokens.length === 0) return map;
    for (const p of filteredProblems) {
      let rawTexts: (string | undefined | null)[];
      if (subviewMode === 'problems' && searchScope === 'problem') {
        rawTexts = [p.title, p.university, p.field, p.problemText];
      } else if (subviewMode === 'problems' && searchScope === 'explanation') {
        rawTexts = [p.analysisResult, p.breakthroughPoint, p.strategyAndBreakthrough, p.metaSolutionRule];
      } else if (subviewMode === 'problems' && searchScope === 'memo') {
        rawTexts = [p.insightMemo, ...(p.chatHistory || []).map(c => c.text)];
      } else {
        rawTexts = [
          p.title, p.university, p.field, p.problemText, p.breakthroughPoint,
          p.insightMemo, p.strategyAndBreakthrough, p.metaSolutionRule,
          ...(p.chatHistory || []).map(c => c.text),
        ];
      }
      const normTexts = rawTexts.filter(Boolean).map(t => normalizeSearchText(t));
      const tier = problemSearchTier(searchTokens, normTexts);
      if (tier > 0) {
        map.set(p.id, tier);
      } else if (searchSupplementIds && searchSupplementIds.has(p.id)) {
        map.set(p.id, 4);
      }
    }
    return map;
  }, [filteredProblems, searchTokens, searchScope, subviewMode, searchSupplementIds]);

  // もしかして: 検索結果が薄いときだけ近い言葉を提案（問題解説の左リストから移行）
  const searchSuggestions = useMemo(() => {
    if (!appliedSearchTerm || filteredProblems.length >= 5) return [];
    return suggestSearchTerms(appliedSearchTerm, problems);
  }, [appliedSearchTerm, filteredProblems.length, problems]);

  // Helper to get memo creation/update timestamp for "メモしたのが新しい順"
  const getProblemMemoTimestamp = useCallback((p: MathProblem): number => {
    const hasMemo = Boolean(p.insightMemo && p.insightMemo.trim().length > 0);
    if (!hasMemo) return 0;
    if (p.memoUpdatedAt) {
      const t = new Date(p.memoUpdatedAt).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    if (p.updatedAt) {
      const t = new Date(p.updatedAt).getTime();
      if (!isNaN(t) && t > 0) return t;
    }
    const t = new Date(p.createdAt).getTime();
    return isNaN(t) ? 0 : t;
  }, []);

  // Sort filtered problems
  const sortedProblems = useMemo(() => {
    const list = [...filteredProblems];
    // 従来の並び順（同段の中と、検索していない時に使う）
    const compareRest = (a: MathProblem, b: MathProblem): number => {
      if (sortOrder === 'memo_newest') {
        const timeDiff = getProblemMemoTimestamp(b) - getProblemMemoTimestamp(a);
        if (timeDiff !== 0) return timeDiff;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      } else if (sortOrder === 'newest') {
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      } else if (sortOrder === 'oldest') {
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      } else if (sortOrder === 'university') {
        return (a.university || '').localeCompare(b.university || '', 'ja');
      } else if (sortOrder === 'weak') {
        if (a.isWeak === b.isWeak) {
          return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        }
        return a.isWeak ? -1 : 1;
      }
      return 0;
    };
    if (searchTokens.length > 0) {
      // 検索中は当たりの段が最優先（そのまま一致→あいまい一致の順）。
      // 3・4段目は下へ。同段の中は従来の並び順のまま。
      list.sort((a, b) => {
        const tierDiff = compareSearchTier(searchTierMap, a.id, b.id);
        if (tierDiff !== 0) return tierDiff;
        return compareRest(a, b);
      });
    } else {
      list.sort(compareRest);
    }
    return list;
  }, [filteredProblems, sortOrder, getProblemMemoTimestamp, searchTokens, searchTierMap]);

  // All filtered problems are the render source now.
  const visibleProblems = sortedProblems;

  // Plain (non-virtualized) rendering since v97, leaning on CSS
  // content-visibility (see the item wrappers in the views below) to keep
  // off-screen layout/paint cheap. TanStack Virtual was removed from this
  // tab only, as an isolation step for the React error #185 (Maximum update
  // depth exceeded) reports on iOS Safari — the stack top was the
  // virtualizer's onChange notification and it fired most often when
  // leaving this tab; v96's useFlushSync: false did not stop it.
  // ProblemList (search overlay) still uses virtualization, unchanged.
  //
  // v246: カードの作成自体を段階化する。v286: 作るカードは最大300枚の
  // 「窓」に絞り、スクロールに合わせて窓を60枚ずつずらす。窓の外は
  // 高さだけ確保した仮置きを置くので、スクロールバーの長さは保たれる。
  // 一度作って捨てたカードは実測した高さで仮置きするので、窓がずれても
  // 全体の高さが変わらず、見ている位置が跳ねない。件数・全件選択・
  // 一括操作は描画枚数とは無関係に全件（sortedProblems）が対象のまま。
  const chunkResetKey = [
    subviewMode,
    viewMode,
    memoKind,
    searchScope,
    searchTokens.join(' '),
    selectedFolderIds.join(','),
    subjectShelf,
    selectedFields.join(','),
    fieldMatchMode,
    filterMastery,
    recordFilters.join(','),
    onlyWeak ? 'weak' : '',
    onlyFavorite ? 'fav' : '',
    sortOrder,
  ].join('|');
  const chunkTotal = sortedProblems.length;
  const [cardWindow, setCardWindow] = useState<CardWindow>(() => initialCardWindow(chunkTotal));
  const chunkResetKeyRef = useRef(chunkResetKey);
  if (chunkResetKeyRef.current !== chunkResetKey) {
    // 検索・絞り込み・並び替えが変わったら先頭から作り直す
    chunkResetKeyRef.current = chunkResetKey;
    setCardWindow(initialCardWindow(chunkTotal));
  }
  const cardWindowRef = useRef(cardWindow);
  cardWindowRef.current = cardWindow;
  // 捨てたカードの実測高さ（表示形式・列数ごと）。仮置きの高さに使う
  const measuredCardHeightsRef = useRef(new Map<string, number>());
  const heightKeyPrefix = `${subviewMode}|${viewMode}|${gridColumns}|`;

  // 窓を動かす前に、捨てるカードの高さを測って覚える
  const moveCardWindow = useCallback((next: CardWindow) => {
    const prev = cardWindowRef.current;
    if (next.start === prev.start && next.end === prev.end) return;
    try {
      const wrappers = document.querySelectorAll<HTMLElement>('[data-catalog-card-index]');
      wrappers.forEach((el) => {
        const index = Number(el.getAttribute('data-catalog-card-index'));
        if (index >= prev.start && index < prev.end && (index < next.start || index >= next.end)) {
          const problemId = el.getAttribute('data-catalog-problem-id');
          const height = el.offsetHeight;
          if (problemId && height > 0) {
            measuredCardHeightsRef.current.set(heightKeyPrefix + problemId, height);
          }
        }
      });
    } catch { /* 計測できなくても仮置きの見積もり高さで動く */ }
    cardWindowRef.current = next;
    setCardWindow(next);
  }, [heightKeyPrefix]);

  // 合間に少しずつ足す（上限300枚まで）
  useEffect(() => {
    const grown = growCardWindow(cardWindow, chunkTotal);
    if (grown.end === cardWindow.end) return;
    let cancelled = false;
    const grow = () => {
      if (!cancelled) moveCardWindow(growCardWindow(cardWindowRef.current, chunkTotal));
    };
    let idleId: number | null = null;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(grow, { timeout: 120 });
    } else {
      timerId = setTimeout(grow, 50);
    }
    return () => {
      cancelled = true;
      if (idleId !== null && 'cancelIdleCallback' in window) window.cancelIdleCallback(idleId);
      if (timerId !== null) clearTimeout(timerId);
    };
  }, [cardWindow, chunkTotal, moveCardWindow]);

  // 目印へ寄せている間はスクロール換算で窓を動かさない
  // （戻った直後はスクロール位置が解説側のままで、先頭へ引き戻してしまう）
  const suppressScrollWindowUntilRef = useRef(0);

  // スクロールに合わせて窓をずらす
  useEffect(() => {
    if (chunkTotal === 0) return;
    let rafId: number | null = null;
    const checkScroll = () => {
      rafId = null;
      if (Date.now() < suppressScrollWindowUntilRef.current) return;
      // 一覧が非表示（別タブ表示中）の間はスクロール換算が当てにならない
      const placeholder = document.querySelector('[data-testid="catalog-card-placeholder"]');
      if (placeholder && (placeholder as HTMLElement).offsetParent === null) return;
      const target = scrollCardWindowTarget({
        win: cardWindowRef.current,
        total: chunkTotal,
        scrollY: window.scrollY || document.documentElement.scrollTop || 0,
        viewportHeight: window.innerHeight,
        documentHeight: document.documentElement.scrollHeight,
      });
      moveCardWindow(target);
    };
    const onScroll = () => {
      if (rafId === null) rafId = requestAnimationFrame(checkScroll);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    // 窓が動いた直後も、まだ端が仮置きなら続けてずらす
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [cardWindow, chunkTotal, moveCardWindow]);

  // 解説から戻る時は、開いた問題を目印にその周りへ窓を作って寄せる
  const handledReturnNonceRef = useRef(0);
  useEffect(() => {
    if (!returnAnchor || returnAnchor.nonce === handledReturnNonceRef.current) return;
    handledReturnNonceRef.current = returnAnchor.nonce;
    const index = sortedProblems.findIndex((p) => p.id === returnAnchor.problemId);
    if (index < 0) return;
    suppressScrollWindowUntilRef.current = Date.now() + 1500;
    moveCardWindow(cardWindowAroundIndex(index, chunkTotal));
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const el = document.querySelector<HTMLElement>(
        `[data-catalog-problem-id="${CSS.escape(returnAnchor.problemId)}"]`
      );
      const card = el?.querySelector('[id^="problem-card-"]');
      if (el && card) {
        el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'center' });
        // 数式描画で高さが変わってずれる分を数回だけ寄せ直す
        if (tries < 4) setTimeout(attempt, 250);
      } else if (tries < 20) {
        setTimeout(attempt, 100);
      }
    };
    requestAnimationFrame(() => setTimeout(attempt, 50));
    // sortedProblems は目印が来た時点の並びでよい（nonce で1回だけ）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [returnAnchor]);

  // The lane counts below now drive the CSS grid column counts.
  const [windowWidth, setWindowWidth] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));

  useEffect(() => {
    const onResize = () => setWindowWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // フォルダ一覧はドロワー化したため、一覧は常に横幅いっぱい（v161）
  const problemGridLanes = gridColumns;
  const memoGridLanes = windowWidth < 768 ? 1 : 2;

  // Per-view styles for the plain-rendered item wrappers: content-visibility
  // lets the browser skip layout/paint of off-screen cards, and
  // contain-intrinsic-size (with `auto`, so a once-rendered card's real size
  // is remembered) keeps the scrollbar stable while they are skipped.
  // Heights reuse the estimates the removed virtualizers used.
  // v249: 複数列ではメモ無しカードのプレビューが約2倍になりカードが
  // 高くなったため、仮置き・省略時の高さも列数に合わせて上げる
  // （190pxのままだと描画が進むにつれて全体の高さが伸び、
  // 一番下へ送っても最下カードに届かない）。
  const catalogGridCardHeight = problemGridLanes === 1 ? 190 : problemGridLanes === 3 ? 215 : 260;
  const catalogGridItemStyle: React.CSSProperties = {
    contentVisibility: 'auto',
    containIntrinsicSize: `auto ${catalogGridCardHeight}px`,
  };
  const catalogListItemStyle: React.CSSProperties = {
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 120px',
  };
  const catalogMemoItemStyle: React.CSSProperties = {
    contentVisibility: 'auto',
    containIntrinsicSize: 'auto 240px',
  };

  // 窓の外のカードの仮置き（v246、v286で窓方式）。高さだけ確保して
  // スクロールバーの長さと位置を保つ。中身は空。一度作ったカードは
  // 実測高さを使うので、窓がずれても全体の高さが変わらない。
  const catalogPlaceholder = (problem: MathProblem, estimateHeight: number) => {
    const height = measuredCardHeightsRef.current.get(heightKeyPrefix + problem.id) ?? estimateHeight;
    return (
      <div
        aria-hidden="true"
        data-testid="catalog-card-placeholder"
        style={{ height, contentVisibility: 'auto', containIntrinsicSize: `auto ${height}px` }}
      />
    );
  };
  const inCardWindow = (index: number) => index >= cardWindow.start && index < cardWindow.end;

  // Memo exercise starter passing current catalog filters (Entry B)

  // Multi-selection handlers
  const handleToggleSelectProblem = useCallback((id: string) => {
    setSelectedProblemIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  // カードへ渡す選択関数は固定化する（その場で作るとカードのメモ化が
  // cb.onSelect で毎回落ちて全カードが描き直しになる）
  const handleCardSelect = useCallback((id: string) => {
    onOpenProblem(id);
  }, [onOpenProblem]);

  const handleSelectAll = useCallback(() => {
    if (selectedProblemIds.size === sortedProblems.length && sortedProblems.length > 0) {
      setSelectedProblemIds(new Set());
    } else {
      setSelectedProblemIds(new Set(sortedProblems.map((p) => p.id)));
    }
  }, [sortedProblems, selectedProblemIds.size]);

  const handleClearSelection = useCallback(() => {
    setSelectedProblemIds(new Set());
  }, []);

  // Compute smart label and metadata for filtered markdown export
  const { exportButtonLabel, currentFilterInfo } = useMemo<{
    exportButtonLabel: string;
    currentFilterInfo: FilterExportInfo;
  }>(() => {
    const count = filteredProblems.length;
    if (appliedSearchTerm) {
      const shortTerm = appliedSearchTerm.length > 10 ? appliedSearchTerm.slice(0, 9) + '…' : appliedSearchTerm;
      return {
        exportButtonLabel: `📄 検索「${shortTerm}」の${count}問を出力 (.md)`,
        currentFilterInfo: {
          type: 'search',
          name: appliedSearchTerm,
          count
        }
      };
    }
    if (selectedFields.length > 0) {
      const modeSep = fieldMatchMode === 'all' ? ' & ' : ' / ';
      const fieldNames = selectedFields.join(modeSep);
      return {
        exportButtonLabel: `📄 分野「${fieldNames}」の${count}問を出力 (.md)`,
        currentFilterInfo: {
          type: 'tag',
          name: fieldNames,
          count
        }
      };
    }
    if (selectedFolderIds.length > 0) {
      const folderNames = selectedFolderIds
        .map((fId) => (fId === 'uncategorized' ? '未分類' : folderMap.get(fId)?.name || 'フォルダ'))
        .join(', ');
      return {
        exportButtonLabel: `📄 フォルダ「${folderNames}」の${count}問を出力 (.md)`,
        currentFilterInfo: {
          type: 'folder',
          name: folderNames,
          count
        }
      };
    }
    return {
      exportButtonLabel: `📄 表示中の${count}問を出力 (.md)`,
      currentFilterInfo: {
        type: 'all',
        count
      }
    };
  }, [appliedSearchTerm, selectedFields, fieldMatchMode, selectedFolderIds, folderMap, filteredProblems.length]);

  // Handle direct download of currently filtered problems
  const handleExportFilteredProblems = () => {
    if (filteredProblems.length === 0) return;
    downloadFilteredProblemsMarkdown(filteredProblems, folders, currentFilterInfo);
  };

  // Open AI Studio smart export modal
  const handleOpenAiStudioExport = (targetList: MathProblem[], info: FilterExportInfo) => {
    if (targetList.length === 0) return;
    setAiExportTargetProblems(targetList);
    setAiExportFilterInfo(info);
    setIsAiStudioExportModalOpen(true);
  };

  // Handle direct download of multiple selected problems
  const handleExportSelectedProblems = () => {
    if (selectedProblemIds.size === 0) return;
    const selectedList = sortedProblems.filter((p) => selectedProblemIds.has(p.id));
    if (selectedList.length === 0) return;
    downloadFilteredProblemsMarkdown(selectedList, folders, {
      type: 'selection',
      count: selectedList.length
    });
  };

  // Open Create Folder Modal
  const handleOpenCreateFolder = () => {
    setEditingFolder(null);
    setFolderFormName('');
    setFolderFormColor('blue');
    setFolderFormDesc('');
    setIsFolderModalOpen(true);
  };

  // Open Edit Folder Modal
  const handleOpenEditFolder = (folder: ProblemFolder, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setEditingFolder(folder);
    setFolderFormName(folder.name);
    setFolderFormColor(folder.color || 'blue');
    setFolderFormDesc(folder.description || '');
    setIsFolderModalOpen(true);
  };

  // Save Folder (create or edit)
  const handleSaveFolderSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = folderFormName.trim();
    if (!name) return;

    if (editingFolder) {
      await onUpdateFolder(editingFolder.id, name, folderFormColor, folderFormDesc.trim());
    } else {
      const newF = await onCreateFolder(name, folderFormColor, folderFormDesc.trim());
      setSelectedFolderIds([newF.id]);
    }
    setIsFolderModalOpen(false);
  };

  // Delete Folder
  const handleDeleteFolderClick = async (folder: ProblemFolder, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const count = folderCounts[folder.id] || 0;
    const msg = count > 0
      ? `フォルダ「${folder.name}」を削除しますか？\n（含まれる ${count} 件の問題は未分類へ移動し、問題自体は削除されません）`
      : `フォルダ「${folder.name}」を削除しますか？`;

    if (await confirmDialog({ message: msg, confirmText: '削除する', danger: true })) {
      await onDeleteFolder(folder.id);
      if (selectedFolderIds.includes(folder.id)) {
        setSelectedFolderIds(prev => prev.filter(id => id !== folder.id));
      }
    }
  };

  // Reorder folder helper functions
  const handleMoveFolderUp = useCallback((folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const idx = folders.findIndex(f => f.id === folderId);
    if (idx <= 0) return;
    const newFolders = [...folders];
    const temp = newFolders[idx];
    newFolders[idx] = newFolders[idx - 1];
    newFolders[idx - 1] = temp;
    if (onReorderFolders) {
      onReorderFolders(newFolders);
    }
  }, [folders, onReorderFolders]);

  const handleMoveFolderDown = useCallback((folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const idx = folders.findIndex(f => f.id === folderId);
    if (idx < 0 || idx >= folders.length - 1) return;
    const newFolders = [...folders];
    const temp = newFolders[idx];
    newFolders[idx] = newFolders[idx + 1];
    newFolders[idx + 1] = temp;
    if (onReorderFolders) {
      onReorderFolders(newFolders);
    }
  }, [folders, onReorderFolders]);

  const handleMoveFolderToTop = useCallback((folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const idx = folders.findIndex(f => f.id === folderId);
    if (idx <= 0) return;
    const target = folders[idx];
    const newFolders = [target, ...folders.filter(f => f.id !== folderId)];
    if (onReorderFolders) {
      onReorderFolders(newFolders);
    }
  }, [folders, onReorderFolders]);

  const handleMoveFolderToBottom = useCallback((folderId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const idx = folders.findIndex(f => f.id === folderId);
    if (idx < 0 || idx >= folders.length - 1) return;
    const target = folders[idx];
    const newFolders = [...folders.filter(f => f.id !== folderId), target];
    if (onReorderFolders) {
      onReorderFolders(newFolders);
    }
  }, [folders, onReorderFolders]);

  const handleDropFolder = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= folders.length || toIndex >= folders.length) return;
    const newFolders = [...folders];
    const [moved] = newFolders.splice(fromIndex, 1);
    newFolders.splice(toIndex, 0, moved);
    if (onReorderFolders) {
      onReorderFolders(newFolders);
    }
  }, [folders, onReorderFolders]);

  // Open Move Modal for selected problem(s)
  const handleOpenMoveModal = (problemIds: string[]) => {
    setProblemsToMove(problemIds);
    if (problemIds.length === 1) {
      const singleProb = problems.find(p => p.id === problemIds[0]);
      setSelectedFolderIdsForMove(singleProb ? getProblemFolderIds(singleProb).filter(id => folderMap.has(id)) : []);
    } else {
      // 複数問題選択時は、全問題のフォルダを合体させず初期状態を「空（チェックなし）」にする
      setSelectedFolderIdsForMove([]);
    }
    setIsMoveModalOpen(true);
  };

  // Toggle folder checkbox in modal
  const handleToggleFolderInMoveModal = (folderId: string) => {
    setSelectedFolderIdsForMove(prev =>
      prev.includes(folderId) ? prev.filter(id => id !== folderId) : [...prev, folderId]
    );
  };

  // Save multiple folder assignments from modal
  const handleExecuteMultiFolderAssign = () => {
    if (problemsToMove.length === 0) return;

    if (problemsToMove.length === 1) {
      // 単一問題の編集: 選択されたフォルダを直接適用
      if (onUpdateProblemsFolders) {
        onUpdateProblemsFolders(problemsToMove, selectedFolderIdsForMove);
      } else {
        onMoveProblemsToFolder(problemsToMove, selectedFolderIdsForMove[0] || null);
      }
    } else {
      // 複数問題の編集: 各問題が元々持っている folderIds を保持したまま、今回モーダルでチェックされたフォルダだけを追加
      if (selectedFolderIdsForMove.length > 0) {
        if (onAddProblemsToFolders) {
          onAddProblemsToFolders(problemsToMove, selectedFolderIdsForMove);
        } else if (onUpdateProblemsFolders) {
          for (const pId of problemsToMove) {
            const p = problems.find(item => item.id === pId);
            if (p) {
              const current = getProblemFolderIds(p);
              const merged = Array.from(new Set([...current, ...selectedFolderIdsForMove]));
              onUpdateProblemsFolders([pId], merged);
            }
          }
        }
      }
    }
    setIsMoveModalOpen(false);
    setProblemsToMove([]);
    setSelectedProblemIds(new Set());
  };

  // Execute single Move to Folder (quick 1-click move or add)
  const handleExecuteMove = (targetFolderId: string | null) => {
    if (problemsToMove.length === 0) return;

    if (problemsToMove.length === 1) {
      if (onUpdateProblemsFolders) {
        onUpdateProblemsFolders(problemsToMove, targetFolderId ? [targetFolderId] : []);
      } else {
        onMoveProblemsToFolder(problemsToMove, targetFolderId);
      }
    } else {
      // 複数問題の場合は対象フォルダを選択問題の既存フォルダを維持したまま追加
      if (targetFolderId) {
        if (onAddProblemsToFolders) {
          onAddProblemsToFolders(problemsToMove, [targetFolderId]);
        } else if (onUpdateProblemsFolders) {
          for (const pId of problemsToMove) {
            const p = problems.find(item => item.id === pId);
            if (p) {
              const current = getProblemFolderIds(p);
              const merged = Array.from(new Set([...current, targetFolderId]));
              onUpdateProblemsFolders([pId], merged);
            }
          }
        }
      }
    }
    setIsMoveModalOpen(false);
    setProblemsToMove([]);
    // Clear batch selection
    setSelectedProblemIds(new Set());
  };

  // Filter by university (one-tap)
  const handleFilterByUniversity = useCallback((univ: string) => {
    const trimmed = univ.trim();
    if (!trimmed) return;
    setAppliedSearchTerm(trimmed);
    try {
      sessionStorage.setItem(CATALOG_SEARCH_STORAGE_KEY, trimmed);
    } catch (err) {
      console.warn('Failed to save catalog search term:', err);
    }
  }, []);

  // Render unified ProblemCardItem matching the Problem List (commentary feature)
  const renderProblemCard = useCallback((problem: MathProblem, fillHeight = false) => {
    const isSelected = selectedProblemIds.has(problem.id);
    const assignedFolderIds = getProblemFolderIds(problem).filter(id => folderMap.has(id));
    const assignedFolders: FolderBadgeInfo[] = [];
    for (const fId of assignedFolderIds) {
      const f = folderMap.get(fId);
      if (f) {
        assignedFolders.push({ id: f.id, name: f.name, color: f.color });
      }
    }

    const matchBadges: { label: string; icon: React.ReactNode; color: string }[] = [];
    let matchSnippet: { source: string; text: string; icon: React.ReactNode } | null = null;

    if (searchTokens.length > 0) {
      // 当たり判定＋抜粋は問題ID＋検索語でメモ化済み（段階描画の
      // チャンク追加や再描画で解説全文の正規化を繰り返さない）。
      // 内容が編集されれば材料の不一致で自動的に再計算される。
      const cardMatch = getProblemSearchCardMatch(problem, searchTokens);

      if (cardMatch.hasProblemMatch) {
        matchBadges.push({ label: '問題文', icon: <FileText className="w-2.5 h-2.5" />, color: 'bg-emerald-50 text-emerald-700 border-emerald-200' });
      }
      if (cardMatch.hasAnalysisMatch) {
        matchBadges.push({ label: '解説', icon: <BookOpen className="w-2.5 h-2.5" />, color: 'bg-indigo-50 text-indigo-700 border-indigo-200' });
      }
      if (cardMatch.hasMemoMatch) {
        matchBadges.push({ label: 'メモ', icon: <Lightbulb className="w-2.5 h-2.5" />, color: 'bg-amber-50 text-amber-800 border-amber-200' });
      }
      if (cardMatch.hasChatMatch) {
        matchBadges.push({ label: 'AI対話', icon: <MessageSquare className="w-2.5 h-2.5" />, color: 'bg-purple-50 text-purple-700 border-purple-200' });
      }

      if (cardMatch.snippetText) {
        if (cardMatch.snippetSource === 'memo') {
          matchSnippet = { source: '気づきメモ', text: cardMatch.snippetText, icon: <Lightbulb className="w-2.5 h-2.5" /> };
        } else if (cardMatch.snippetSource === 'chat') {
          matchSnippet = { source: 'AI対話', text: cardMatch.snippetText, icon: <MessageSquare className="w-2.5 h-2.5" /> };
        } else if (cardMatch.snippetSource === 'analysis') {
          matchSnippet = { source: '解説', text: cardMatch.snippetText, icon: <BookOpen className="w-2.5 h-2.5" /> };
        } else if (cardMatch.snippetSource === 'problem') {
          matchSnippet = { source: '問題文', text: cardMatch.snippetText, icon: <FileText className="w-2.5 h-2.5" /> };
        }
      }
    }

    return (
      <ProblemCardItem
        key={problem.id}
        prob={problem}
        isSelected={isSelected}
        selectable={true}
        isChecked={isSelected}
        onToggleCheck={handleToggleSelectProblem}
        folderItems={assignedFolders}
        showUncategorizedBadge={true}
        onFolderClick={(id) => handleOpenMoveModal([id])}
        searchTokens={searchTokens}
        matchBadges={matchBadges}
        riskBadgeLabel={mistakeRiskLabels?.get(problem.id)}
        matchSnippet={matchSnippet}
        cardSize={gridColumns === 1 ? 'large' : gridColumns === 3 ? 'compact' : 'medium'}
        fillHeight={fillHeight}
        onSelect={handleCardSelect}
        onToggleWeak={onToggleWeak}
        onToggleFavorite={onToggleFavorite}
        onAddToReview={onAddToReview}
        onNextAction={onNextAction}
        onStartSingleExercise={onStartSingleExercise}
        nextActionRegistered={nextActionRegisteredIds?.has(problem.id) ?? false}
        onSetMasteryStatus={onSetMasteryStatus}
        onCycleMasteryStatus={onCycleMasteryStatus}
        onDelete={onDeleteProblem}
        onStartQuiz={onStartQuiz}
        onFilterByUniversity={handleFilterByUniversity}
      />
    );
  }, [selectedProblemIds, folderMap, searchTokens, gridColumns, handleToggleSelectProblem, handleOpenMoveModal, handleCardSelect, onToggleWeak, onToggleFavorite, onAddToReview, onNextAction, onStartSingleExercise, nextActionRegisteredIds, onSetMasteryStatus, onCycleMasteryStatus, onDeleteProblem, onStartQuiz, handleFilterByUniversity]);

  // AIで探すの候補1件分: 通常のカード（renderProblemCard）の上に「AIの理由」の帯を付ける（v192）
  const renderAiPickCard = (pick: { problem: MathProblem; reason: string }, fillHeight = false) => (
    <div className={fillHeight ? 'flex h-full flex-col' : undefined}>
      <div
        className="mb-1.5 flex items-start gap-1.5 rounded-lg border border-violet-200 bg-violet-100/70 px-2.5 py-1.5 text-xs leading-relaxed text-violet-900"
        data-testid={`catalog-ai-pick-reason-${pick.problem.id}`}
      >
        <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
        <span>
          <span className="font-black">AIの理由：</span>
          {pick.reason}
        </span>
      </div>
      {fillHeight ? (
        <div className="min-h-0 flex-1">{renderProblemCard(pick.problem, true)}</div>
      ) : (
        renderProblemCard(pick.problem)
      )}
    </div>
  );

  // Render InsightMemoCardItem for the dedicated Memo List View
  const renderInsightMemoCard = useCallback((problem: MathProblem) => {
    const assignedFolderIds = getProblemFolderIds(problem).filter(id => folderMap.has(id));
    const assignedFolders: FolderBadgeInfo[] = [];
    for (const fId of assignedFolderIds) {
      const f = folderMap.get(fId);
      if (f) {
        assignedFolders.push({ id: f.id, name: f.name, color: f.color });
      }
    }

    return (
      <InsightMemoCardItem
        key={problem.id}
        prob={problem}
        folderItems={assignedFolders}
        searchTokens={searchTokens}
        onOpenProblem={onOpenProblem}
        onUpdateMemo={onUpdateMemo}
        onOpenLightbox={onOpenLightbox}
        onToggleWeak={onToggleWeak}
        onToggleFavorite={onToggleFavorite}
        onStartQuiz={onStartQuiz}
        onFilterByUniversity={handleFilterByUniversity}
        onFilterByField={(f) => handleToggleField(f)}
      />
    );
  }, [folderMap, searchTokens, onOpenProblem, onUpdateMemo, onOpenLightbox, onToggleWeak, onToggleFavorite, onStartQuiz, handleFilterByUniversity, handleToggleField]);

  // 気づきメモ一覧の切替（問題のメモ / 問題に紐づかない気づき）
  const memoKindSwitch = freeInsights === undefined ? null : (
    <div className="flex items-center gap-1.5 mb-4 bg-white border border-amber-200/80 rounded-2xl p-1.5 shadow-2xs w-fit max-w-full flex-wrap">
      <button
        type="button"
        onClick={() => handleSetMemoKind('problems')}
        className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
          memoKind === 'problems'
            ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
            : 'text-slate-600 hover:bg-amber-50'
        }`}
      >
        <span>📝 問題のメモ</span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${memoKind === 'problems' ? 'bg-amber-200/70 text-amber-900' : 'bg-amber-100 text-amber-800'}`}>{totalMemoCount}件</span>
      </button>
      <button
        type="button"
        onClick={() => handleSetMemoKind('free')}
        className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
          memoKind === 'free'
            ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
            : 'text-slate-600 hover:bg-amber-50'
        }`}
      >
        <span>💡 紐づかない気づき</span>
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${memoKind === 'free' ? 'bg-amber-200/70 text-amber-900' : 'bg-amber-100 text-amber-800'}`}>{(freeInsights || []).length}件</span>
      </button>
    </div>
  );

  // 問題に紐づかない気づき（気づき置き場）: 問題のメモと同じカード表示・編集方式
  const freeInsightList = freeInsights === undefined ? null : (() => {
    const q = (appliedSearchTerm || '').trim().toLowerCase();
    const shownFree = (freeInsights || []).filter(
      (m) => !q || (m.text || '').toLowerCase().includes(q)
    );
    return (
      <div>
        {onAddFreeInsight && (
          <div className="mb-4 bg-white border border-amber-200/80 rounded-2xl p-3.5 flex items-start gap-2 shadow-2xs">
            <textarea
              value={freeInsightDraft}
              onChange={(e) => setFreeInsightDraft(e.target.value)}
              placeholder="一文の気づきをここに書き留める…"
              rows={2}
              className="flex-1 text-sm p-2.5 bg-amber-50/40 border border-amber-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-400/40 resize-y"
            />
            <button
              type="button"
              onClick={() => {
                const v = freeInsightDraft.trim();
                if (!v) return;
                onAddFreeInsight(v);
                setFreeInsightDraft('');
              }}
              className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-extrabold rounded-xl shadow-2xs transition-all cursor-pointer shrink-0"
            >
              追加
            </button>
          </div>
        )}
        {shownFree.length === 0 ? (
          <p className="text-xs text-amber-700/70 font-bold bg-amber-50/60 border border-amber-200/80 rounded-2xl p-4">まだありません。短い気づきはここに置けます（型メモからも移せます）。</p>
        ) : (
          <div className={`grid gap-4 ${
            'grid-cols-1 md:grid-cols-2'
          }`}>
            {shownFree.map((m) => (
              <div
                key={m.id}
                className="bg-white rounded-3xl border border-amber-200/90 shadow-2xs hover:shadow-md hover:border-amber-300 transition-all duration-200 overflow-hidden flex flex-col group"
              >
                <div className="bg-gradient-to-r from-amber-50/90 via-amber-50/40 to-white px-4 sm:px-5 py-3 border-b border-amber-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-800">
                      <Lightbulb className="w-3 h-3 fill-current" />
                      <span>気づきメモ</span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600 border border-slate-200/80">
                      問題に紐づかない気づき
                    </span>
                    {m.category && m.category !== '全般' && (
                      <span className="text-[11px] font-bold text-slate-600">{m.category}</span>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-500 font-bold">
                    {m.createdAt ? new Date(m.createdAt).toLocaleDateString('ja-JP') : ''}
                  </span>
                </div>

                <div className="p-4 sm:p-5 space-y-4 flex-1">
                  {editingFreeId === m.id ? (
                    <div className="bg-amber-50/60 rounded-2xl p-4 border border-amber-300 space-y-3 animate-fadeIn">
                      <div className="flex items-center justify-between text-xs font-black text-amber-900">
                        <span className="flex items-center gap-1.5">
                          <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                          <span>気づきメモを編集</span>
                        </span>
                        <span className="text-[10px] text-amber-700/80 font-normal">
                          Markdown / LaTeX数式（$...$）対応
                        </span>
                      </div>
                      <textarea
                        value={editingFreeText}
                        onChange={(e) => setEditingFreeText(e.target.value)}
                        rows={5}
                        placeholder="一文の気づきを書き留める…"
                        className="w-full p-3 bg-white border border-amber-200 rounded-xl text-xs sm:text-sm font-sans text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-amber-500/30 leading-relaxed resize-y"
                      />
                      <div className="flex items-center justify-end space-x-2 pt-1 border-t border-amber-200/60">
                        <button
                          type="button"
                          onClick={() => setEditingFreeId(null)}
                          className="min-h-[44px] px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-amber-100/50 rounded-xl cursor-pointer"
                        >
                          キャンセル
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const v = editingFreeText.trim();
                            if (v && onUpdateFreeInsight) {
                              onUpdateFreeInsight(m.id, v);
                              setSavedFreeId(m.id);
                              window.setTimeout(() => setSavedFreeId(null), 2000);
                            }
                            setEditingFreeId(null);
                          }}
                          className="min-h-[44px] px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95"
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                          <span>保存する</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="bg-amber-50/50 rounded-2xl p-4 sm:p-5 border border-amber-200/80 relative">
                      <div className="absolute right-3 top-3 opacity-10 pointer-events-none">
                        <Lightbulb className="w-12 h-12 text-amber-600" />
                      </div>
                      <div className="prose prose-sm max-w-none text-slate-800 text-xs sm:text-sm leading-relaxed font-sans font-medium space-y-2">
                        <RenderMarkdown text={m.text} />
                      </div>
                    </div>
                  )}
                </div>

                <div className="bg-slate-50/70 px-4 sm:px-5 py-2.5 border-t border-slate-100 flex items-center justify-between gap-2 mt-auto">
                  <div className="flex items-center space-x-2">
                    {savedFreeId === m.id && (
                      <span className="text-xs font-extrabold text-emerald-600 flex items-center gap-1 animate-fadeIn">
                        <Check className="w-3.5 h-3.5" />
                        <span>保存しました</span>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center space-x-2 shrink-0">
                    {editingFreeId !== m.id && onUpdateFreeInsight && (
                      <button
                        type="button"
                        onClick={() => { setEditingFreeId(m.id); setEditingFreeText(m.text); }}
                        className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 hover:border-amber-400 rounded-xl text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                        <span>メモを編集</span>
                      </button>
                    )}
                    {onDeleteFreeInsight && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (await confirmDialog({ message: 'この気づきを削除しますか？', confirmText: '削除する', danger: true })) onDeleteFreeInsight(m.id);
                        }}
                        className="min-h-[44px] px-3 py-1.5 bg-white hover:bg-red-50 text-red-600 border border-red-200 hover:border-red-300 rounded-xl text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>削除</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  })();


  // v265: 絞り込み中の条件を札で出す（タップで解除）
  const activeFilterChips: { key: string; label: string; clear: () => void }[] = [];
  if (subjectShelf !== 'all') {
    activeFilterChips.push({
      key: 'subject-shelf',
      label: `${SUBJECT_SHELVES.find((s) => s.value === subjectShelf)?.label || subjectShelf}の棚`,
      clear: () => handleSetSubjectShelf('all'),
    });
  }
  if (subjectShelf === '生物' && bioFieldFilter) activeFilterChips.push({ key: 'bio-field', label: bioFieldFilter, clear: () => setBioFieldFilter('') });
  if (subjectShelf === '生物' && bioChapterFilter) activeFilterChips.push({ key: 'bio-chapter', label: `章: ${bioChapterFilter}`, clear: () => setBioChapterFilter('') });
  if (subjectShelf === '生物' && bioThemeFilter) activeFilterChips.push({ key: 'bio-theme', label: `テーマ: ${bioThemeFilter}`, clear: () => setBioThemeFilter('') });
  selectedFields.forEach((f) => activeFilterChips.push({ key: `field-${f}`, label: f, clear: () => handleToggleField(f) }));
  recordFilters.forEach((k) => {
    const o = RECORD_FILTER_OPTIONS.find((x) => x.key === k);
    if (o) activeFilterChips.push({ key: `record-${k}`, label: o.label, clear: () => handleToggleRecordFilter(k) });
  });
  if (filterMastery !== 'all') {
    const label = filterMastery === 'unattempted' ? 'まだ挑んでない' : filterMastery === 'failed' ? '出来なかった' : 'できるようになった';
    activeFilterChips.push({ key: 'mastery', label, clear: () => handleSelectMasteryFilter('all') });
  }
  if (onlyWeak) activeFilterChips.push({ key: 'weak', label: '苦手のみ', clear: () => setOnlyWeak(false) });
  if (onlyFavorite) activeFilterChips.push({ key: 'favorite', label: 'お気に入りのみ', clear: () => setOnlyFavorite(false) });
  if (searchScope !== 'all') {
    const label = searchScope === 'problem' ? '対象: 問題文' : searchScope === 'explanation' ? '対象: 解説・読み始め' : '対象: 気づきメモ';
    activeFilterChips.push({ key: 'scope', label, clear: () => handleScopeChange('all') });
  }
  // 絞り込みを全部外す（v46）。科目の棚・生物分類・記録・習得状況・検索対象も含める。
  // 以前は空表示のリセットが検索・分野・フォルダ・苦手・お気に入りだけで、
  // ホームから科目（例：物理0問）を開くと戻るボタン自体が出なかった。
  const hasAnyCatalogFilter = Boolean(
    appliedSearchTerm || selectedFields.length > 0 || selectedFolderIds.length > 0 ||
    onlyWeak || onlyFavorite || subjectShelf !== 'all' || bioFieldFilter || bioChapterFilter ||
    bioThemeFilter || recordFilters.length > 0 || filterMastery !== 'all' || searchScope !== 'all'
  );
  const clearAllFilters = () => {
    handleClearSearch();
    handleSetSubjectShelf('all');
    setBioFieldFilter('');
    setBioChapterFilter('');
    setBioThemeFilter('');
    setSelectedFields([]);
    setSelectedFolderIds([]);
    setOnlyWeak(false);
    setOnlyFavorite(false);
    recordFilters.forEach((k) => handleToggleRecordFilter(k));
    handleSelectMasteryFilter('all');
    handleScopeChange('all');
  };

  return (
    <div id="problem-catalog-page" className="flex-1 w-full p-3 sm:p-5 md:p-6 space-y-6">
      {/* ホーム（v36）: 起動直後の最前面。問題を解く流れへの入口と版番号を常に出す。 */}
      <section aria-label="ホーム" data-testid="catalog-home" className="rounded-3xl border border-teal-200 bg-white p-3 sm:p-4 shadow-sm space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-black text-slate-900">理科の箱 <span className="text-teal-700">ホーム</span></h1>
            <p className="mt-1 text-xs sm:text-sm font-bold text-slate-600">問題を解く → 解説を読む → ミスを残す → 巡回が提案する</p>
          </div>
          <span data-testid="catalog-home-version" aria-label={`バージョン ${APP_VERSION}`}
            className="min-h-[44px] shrink-0 rounded-full bg-teal-700 px-3 py-1.5 text-sm font-black text-white shadow-sm">
            v{APP_VERSION}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" data-testid="catalog-today-strip" onClick={onOpenToday} disabled={!onOpenToday}
            className="min-h-[76px] rounded-2xl bg-teal-700 px-3 py-3 text-left text-white shadow-sm hover:bg-teal-800 cursor-pointer active:scale-[0.99] transition-all disabled:cursor-default disabled:opacity-60">
            <span className="block text-base font-black">今日解く問題</span>
            <span className="mt-1 block text-xs font-bold text-teal-100">
              {todayRecommendationCount + ownReviewCount > 0
                ? `おすすめ ${todayRecommendationCount}件・復習 ${ownReviewCount}件`
                : '今日解く・解き直す問題'}
            </span>
          </button>
          <button type="button" data-testid="catalog-home-problems" onClick={() => {
              setSubviewMode('problems');
              document.getElementById('catalog-subject-shelves')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="min-h-[76px] rounded-2xl border border-blue-200 bg-blue-50 px-3 py-3 text-left text-blue-950 shadow-sm hover:bg-blue-100 cursor-pointer active:scale-[0.99] transition-all">
            <span className="block text-base font-black">問題一覧</span>
            <span className="mt-1 block text-xs font-bold text-blue-800">全{problems.length}件から選んで解く</span>
          </button>
          <button type="button" data-testid="catalog-candidates-strip" onClick={onOpenCandidates} disabled={!onOpenCandidates}
            className="min-h-[76px] rounded-2xl border border-amber-300 bg-amber-50 px-3 py-3 text-left text-amber-950 shadow-sm hover:bg-amber-100 cursor-pointer active:scale-[0.99] transition-all disabled:cursor-default disabled:opacity-60">
            <span className="block text-base font-black">候補箱{candidateWaitingCount > 0 ? `（${candidateWaitingCount}件）` : ''}</span>
            <span className="mt-1 block text-xs font-bold text-amber-800">
              {candidateWaitingCount > 0 ? '巡回の提案を承認・却下する' : '巡回の提案はここに入る'}
            </span>
          </button>
          <button type="button" data-testid="catalog-home-vault" onClick={onOpenVault} disabled={!onOpenVault}
            className="min-h-[76px] rounded-2xl border border-slate-300 bg-slate-50 px-3 py-3 text-left text-slate-900 shadow-sm hover:bg-slate-100 cursor-pointer active:scale-[0.99] transition-all disabled:cursor-default disabled:opacity-60">
            <span className="block text-base font-black">保管庫（1問の記録）</span>
            <span className="mt-1 block text-xs font-bold text-slate-600">答案写真・採点を見返す</span>
          </button>
        </div>
        {problems.length === 0 && (onCreateNewProblem || onOpenProblemIntake) && (
          <div className="flex flex-wrap gap-2" data-testid="catalog-home-zero-next">
            {onCreateNewProblem && (
              <button type="button" data-testid="catalog-home-create-problem" onClick={onCreateNewProblem}
                className="min-h-[44px] flex-1 min-w-[150px] rounded-full bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 active:scale-[0.98] cursor-pointer">
                設定なしで問題を入れる
              </button>
            )}
            {onOpenProblemIntake && (
              <button type="button" data-testid="catalog-home-intake-problem" onClick={onOpenProblemIntake}
                className="min-h-[44px] flex-1 min-w-[150px] rounded-full border border-teal-300 bg-white px-4 py-2.5 text-sm font-extrabold text-teal-800 hover:bg-teal-50 active:scale-[0.98] cursor-pointer">
                写真・文章を放り込む
              </button>
            )}
          </div>
        )}
      </section>
      {onApproveExplanationInbox && onOverwriteExplanationInbox && onRejectExplanationInbox && (
        <ExplanationInboxCard
          items={explanationInboxItems}
          onApprove={onApproveExplanationInbox}
          onOverwrite={onOverwriteExplanationInbox}
          onOverwriteAll={onOverwriteAllExplanationInbox}
          onReject={onRejectExplanationInbox}
          onOpenProblem={onOpenExplanationInboxProblem}
          appliedSeenAt={explanationAppliedSeenAt}
          onMarkAppliedSeen={onMarkExplanationAppliedSeen}
        />
      )}
      {/* 科目で絞る（v27。棚ではなく絞り込み） */}
      <section id="catalog-subject-shelves" aria-label="科目で絞る" data-testid="catalog-subject-shelves">
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
          {SUBJECT_SHELVES.map((shelf) => {
            const active = subjectShelf === shelf.value;
            return (
              <button
                key={shelf.value}
                type="button"
                data-testid={`catalog-shelf-${shelf.value}`}
                aria-pressed={active}
                onClick={() => handleSetSubjectShelf(shelf.value)}
                className={`min-h-[44px] rounded-2xl border px-2.5 py-2 text-left transition-all cursor-pointer active:scale-[0.98] ${
                  active
                    ? 'bg-teal-700 border-teal-700 text-white shadow-sm'
                    : 'bg-teal-50 border-teal-200 text-slate-800 hover:border-teal-400'
                }`}
              >
                <span className="block text-base font-black">{shelf.label}</span>
                <span className={`hidden sm:block text-[11px] font-bold mt-0.5 ${active ? 'text-teal-100' : 'text-teal-800'}`}>{shelf.sub}</span>
                <span className={`block text-[11px] font-extrabold mt-1.5 ${active ? 'text-white' : 'text-slate-500'}`}>
                  問題 {subjectShelfCounts[shelf.value]}件
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {subjectShelf === '生物' && (
        <section aria-label="生物の分野・章・テーマ" data-testid="catalog-bio-classification" className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-2">
          <div className="flex flex-wrap gap-1.5">
            <button type="button" onClick={() => setBioFieldFilter('')}
              className={`min-h-[44px] rounded-full px-3 py-1.5 text-xs font-black cursor-pointer ${!bioFieldFilter ? 'bg-emerald-700 text-white' : 'bg-white text-emerald-800 border border-emerald-200'}`}>分野すべて</button>
            {BIO_FIELDS.map((field) => (
              <button key={field} type="button" onClick={() => setBioFieldFilter(field)}
                className={`min-h-[44px] rounded-full px-3 py-1.5 text-xs font-black cursor-pointer ${bioFieldFilter === field ? 'bg-emerald-700 text-white' : 'bg-white text-emerald-800 border border-emerald-200'}`}>{field}</button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select aria-label="生物の章" value={bioChapterFilter} onChange={(e) => setBioChapterFilter(e.target.value)}
              className="min-h-[44px] rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-slate-700">
              <option value="">章すべて</option>
              {bioChapters.map((chapter) => <option key={chapter} value={chapter}>{chapter}</option>)}
            </select>
            <select aria-label="生物のテーマ" value={bioThemeFilter} onChange={(e) => setBioThemeFilter(e.target.value)}
              className="min-h-[44px] rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm font-bold text-slate-700">
              <option value="">テーマすべて</option>
              {bioThemes.map((theme) => <option key={theme} value={theme}>{theme}</option>)}
            </select>
          </div>
        </section>
      )}

      {/* Top Header Card */}
      <div className="bg-white rounded-3xl p-3 sm:p-4 border border-slate-200/90 shadow-2xs space-y-3">
        {/* View Mode Switcher Header: 🗂️ 問題一覧 vs 📝 気づきメモ一覧 */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex flex-1 sm:flex-none items-center bg-slate-100/90 p-1 rounded-2xl border border-slate-200/80 shadow-2xs min-w-0">
            <button
              type="button"
              id="catalog-subview-problems-btn"
              onClick={() => setSubviewMode('problems')}
              className={`min-h-[44px] flex-1 sm:flex-none justify-center px-1.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap ${
                subviewMode === 'problems'
                  ? 'bg-white text-blue-700 shadow-xs ring-1 ring-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Folder className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${subviewMode === 'problems' ? 'text-blue-600' : 'text-slate-500'}`} />
              <span>問題一覧</span>
            </button>

            <button
              type="button"
              id="catalog-subview-memos-btn"
              onClick={() => setSubviewMode('memos')}
              className={`min-h-[44px] flex-1 sm:flex-none justify-center px-1.5 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-black transition-all flex items-center gap-1 sm:gap-1.5 cursor-pointer whitespace-nowrap ${
                subviewMode === 'memos'
                  ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300'
                  : 'text-slate-600 hover:text-amber-800'
              }`}
            >
              <Lightbulb className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${subviewMode === 'memos' ? 'text-amber-700 fill-current' : 'text-amber-500'}`} />
              <span className="sm:hidden">気づきメモ</span><span className="hidden sm:inline">気づきメモ一覧</span>
            </button>
          </div>

          {onOpenProblemIntake && (
            <button
              type="button"
              data-testid="catalog-problem-intake-btn"
              onClick={onOpenProblemIntake}
              className="min-h-[44px] px-2 sm:px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold flex items-center gap-1 sm:gap-1.5 transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>問題を入れる</span>
            </button>
          )}
        </div>

        {/* Layout Grid: Left Sidebar (Folders) + Right Main (Problems) */}
        <div className="grid grid-cols-1 gap-3">
          {/* フォルダ一覧を開く左下の浮きボタン (v164: 開く入口をここに統一) */}
          <button
            type="button"
            id="catalog-folder-fab"
            onClick={() => setIsMobileFolderDrawerOpen(true)}
            className={`${isFilterPanelOpen || isSortPanelOpen ? 'hidden' : ''} fixed bottom-[calc(6rem+env(safe-area-inset-bottom))] left-4 sm:left-6 z-30 w-12 h-12 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-lg flex items-center justify-center cursor-pointer active:scale-95 transition-all`}
            title="フォルダ一覧を開く"
          >
            <Folder className="w-5 h-5" />
            <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-white text-blue-700 border border-blue-200 text-[10px] font-black flex items-center justify-center shadow-2xs">
              {folders.length}
            </span>
          </button>

          {/* Left Column: Folders Navigation (Desktop & Mobile Drawer) */}
          {isMobileFolderDrawerOpen && (
            <>
              <div
                className="fixed inset-0 bg-slate-900/40 z-40 animate-fadeIn"
                onClick={() => setIsMobileFolderDrawerOpen(false)}
              />
              <aside
                id="catalog-folder-drawer"
                className="fixed inset-y-0 left-0 z-50 w-[380px] max-w-[92vw] bg-white shadow-2xl border-r border-slate-200 p-3 flex flex-col gap-2.5 overflow-y-auto animate-in slide-in-from-left duration-200"
              >
            <div className="bg-slate-50/80 rounded-2xl border border-slate-200/80 p-3 space-y-1.5">
              <div className="flex items-center justify-between px-2 py-1 text-xs font-bold text-slate-500">
                <span className="flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-slate-500" />
                  <span>フォルダ一覧</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-mono text-slate-500">{folders.length}個</span>
                  <button
                    type="button"
                    id="catalog-aside-collapse-btn"
                    onClick={() => setIsMobileFolderDrawerOpen(false)}
                    className="min-h-[44px] p-1 rounded-md text-slate-500 hover:text-slate-700 hover:bg-slate-200 transition-colors flex items-center gap-1 text-[11px] font-semibold cursor-pointer"
                    title="フォルダ一覧を閉じる"
                  >
                    <PanelLeftClose className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">閉じる</span>
                  </button>
                </div>
              </div>

              {/* Special Folder: All */}
              <button
                type="button"
                id="catalog-folder-all"
                onClick={() => {
                  handleToggleFolder('all');
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                  selectedFolderIds.length === 0
                    ? 'bg-blue-50 text-blue-800 ring-1 ring-blue-300 font-extrabold'
                    : 'text-slate-700 hover:bg-white/80'
                }`}
              >
                <div className="flex items-center space-x-2.5 truncate">
                  <FolderOpen className="w-4 h-4 shrink-0 text-blue-600" />
                  <span className="truncate">すべての問題</span>
                </div>
                <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ${
                  selectedFolderIds.length === 0 ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-700'
                }`}>
                  {folderCounts.all || 0}
                </span>
              </button>

              {/* Special Folder: Uncategorized */}
              <button
                type="button"
                id="catalog-folder-uncategorized"
                onClick={() => {
                  handleToggleFolder('uncategorized');
                }}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-bold transition-all text-left cursor-pointer ${
                  selectedFolderIds.includes('uncategorized')
                    ? 'bg-slate-800 text-white shadow-xs font-extrabold ring-1 ring-slate-400'
                    : 'text-slate-600 hover:bg-white/80'
                }`}
              >
                <div className="flex items-center space-x-2.5 truncate">
                  <FolderMinus className={`w-4 h-4 shrink-0 ${selectedFolderIds.includes('uncategorized') ? 'text-white' : 'text-slate-500'}`} />
                  <span className="truncate">未分類</span>
                  {selectedFolderIds.includes('uncategorized') && <Check className="w-3.5 h-3.5 text-slate-200" />}
                </div>
                <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ${
                  selectedFolderIds.includes('uncategorized') ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                }`}>
                  {folderCounts.uncategorized || 0}
                </span>
              </button>

              {/* Custom User Folders Accordion Header */}
              <div className="flex items-center justify-between px-2 pt-2 pb-1 border-t border-slate-200/60 text-xs font-bold text-slate-500">
                <button
                  type="button"
                  id="catalog-toggle-custom-folders-btn"
                  onClick={() => setIsCustomFoldersFolded(!isCustomFoldersFolded)}
                  className="flex items-center gap-1 text-slate-600 hover:text-slate-900 transition-colors cursor-pointer text-left flex-1 justify-between pr-2"
                  title={isCustomFoldersFolded ? '作成フォルダを展開' : '作成フォルダを折り畳む'}
                >
                  <span className="flex items-center gap-1">
                    {isCustomFoldersFolded ? (
                      <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                    )}
                    <span>作成したフォルダ</span>
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full font-mono bg-slate-200 text-slate-700">
                    {folders.length}
                  </span>
                </button>
                {folders.length > 1 && (
                  <button
                    type="button"
                    id="catalog-open-reorder-modal-sidebar-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsReorderModalOpen(true);
                    }}
                    className="px-3 min-h-[44px] rounded-lg bg-white border border-slate-300 text-slate-600 hover:text-blue-600 hover:bg-blue-50 transition-colors flex items-center gap-1 text-[11px] font-bold cursor-pointer shrink-0"
                    title="フォルダの表示順を並び替え"
                  >
                    <ArrowUpDown className="w-4 h-4 text-slate-500" />
                    <span>並び替え</span>
                  </button>
                )}
              </div>

              {/* Custom User Folders List */}
              {!isCustomFoldersFolded && (
                <div className="space-y-1 max-h-[420px] overflow-y-auto pr-0.5">
                  {folders.map((folder, index) => {
                    const colorConfig = getFolderColorConfig(folder.color);
                    const isSelected = selectedFolderIds.includes(folder.id);
                    const count = folderCounts[folder.id] || 0;
                    const isDraggingThis = draggingFolderIndex === index;
                    const isDragOverThis = dragOverFolderIndex === index;

                    return (
                      <div
                        key={folder.id}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData('text/plain', String(index));
                          setDraggingFolderIndex(index);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dragOverFolderIndex !== index) {
                            setDragOverFolderIndex(index);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverFolderIndex === index) {
                            setDragOverFolderIndex(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const fromIndexStr = e.dataTransfer.getData('text/plain');
                          const fromIdx = fromIndexStr !== '' ? parseInt(fromIndexStr, 10) : draggingFolderIndex;
                          if (fromIdx !== null && !isNaN(fromIdx) && fromIdx !== index) {
                            handleDropFolder(fromIdx, index);
                          }
                          setDraggingFolderIndex(null);
                          setDragOverFolderIndex(null);
                        }}
                        onDragEnd={() => {
                          setDraggingFolderIndex(null);
                          setDragOverFolderIndex(null);
                        }}
                        onClick={() => {
                          handleToggleFolder(folder.id);
                        }}
                        className={`group relative flex items-center justify-between px-2.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                          isDraggingThis ? 'opacity-40 border-dashed border-2 border-blue-400 bg-blue-50/50' : ''
                        } ${
                          isDragOverThis ? 'ring-2 ring-blue-500 bg-blue-50/70 shadow-xs' : ''
                        } ${
                          isSelected
                            ? `${colorConfig.accentBg} text-white shadow-xs font-extrabold ring-1 ring-blue-300`
                            : 'text-slate-700 hover:bg-white/90'
                        }`}
                      >
                        <div className="flex items-center space-x-1.5 min-w-0 pr-1">
                          <span
                            title="ドラッグして並び替え"
                            onClick={(e) => e.stopPropagation()}
                            className="shrink-0"
                          >
                            <GripVertical
                              className={`w-3.5 h-3.5 opacity-60 cursor-grab active:cursor-grabbing transition-opacity ${
                                isSelected ? 'text-white' : 'text-slate-500'
                              }`}
                            />
                          </span>
                          <Folder
                            className={`w-4 h-4 shrink-0 ${
                              isSelected ? 'text-white' : colorConfig.badgeText
                            }`}
                          />
                          <span className="truncate text-xs">{folder.name}</span>
                          {isSelected && <Check className="w-3.5 h-3.5 text-white/90 shrink-0" />}
                        </div>

                        <div className="flex items-center space-x-1 shrink-0">
                          <span className={`text-[11px] px-1.5 py-0.5 rounded-full font-mono ${
                            isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                          }`}>
                            {count}
                          </span>

                        </div>
                      </div>
                    );
                  })}

                  {folders.length === 0 && (
                    <div className="p-3 text-center text-xs text-slate-500 bg-white/50 rounded-xl border border-dashed border-slate-200">
                      フォルダがありません
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 新規フォルダ作成（v364: ヘッダーからドロワーへ移した） */}
            <button
              type="button"
              id="catalog-create-folder-btn"
              onClick={handleOpenCreateFolder}
              className="w-full px-3.5 py-2.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              <span>新規フォルダ作成</span>
            </button>
              </aside>
            </>
          )}

          {/* Right Column: Problem Catalog & Filtering */}
          <main className="col-span-1 space-y-3">
            {/* Active Folder Header Banner */}
            <div className={`px-2.5 sm:px-3 py-2 rounded-2xl border flex items-center justify-between gap-2 ${
              subviewMode === 'memos' ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'
            }`}>
              <div className="flex flex-1 items-center space-x-2.5 min-w-0">
                <div className={`hidden sm:flex w-7 h-7 rounded-lg items-center justify-center shrink-0 ${
                  subviewMode === 'memos'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-blue-50 text-blue-700'
                }`}>
                  {subviewMode === 'memos' ? (
                    <Lightbulb className="w-4 h-4 fill-current" />
                  ) : (
                    <Folder className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] sm:text-sm font-bold text-slate-800 truncate">
                      {subviewMode === 'memos'
                        ? selectedFolderIds.length === 0
                          ? 'すべての気づきメモ'
                          : selectedFolderIds.length === 1
                          ? selectedFolderIds[0] === 'uncategorized'
                            ? '未分類の気づきメモ'
                            : `${activeFolder?.name || 'フォルダ'} の気づきメモ`
                          : `選択中フォルダの気づきメモ (${selectedFolderIds.length}個)`
                        : selectedFolderIds.length === 0
                        ? (subjectShelf === 'all' ? 'すべての問題' : `${SUBJECT_SHELVES.find((s) => s.value === subjectShelf)?.label}の棚`)
                        : selectedFolderIds.length === 1
                        ? selectedFolderIds[0] === 'uncategorized'
                          ? '未分類の問題'
                          : activeFolder?.name || 'フォルダ'
                        : `選択中のフォルダ (${selectedFolderIds.length}個)`}
                    </h3>
                    {/* v282: 件数表示はここ1か所。絞り込み中は「表示中 / 全体」 */}
                    <span
                      data-testid="catalog-count"
                      className={`text-[10px] sm:text-[11px] font-bold px-1.5 sm:px-2 py-0.5 rounded-full shrink-0 border ${
                        subviewMode === 'memos'
                          ? 'bg-amber-100 text-amber-900 border-amber-200'
                          : 'bg-white border-slate-200 text-slate-700'
                      }`}
                    >
                      {subviewMode === 'memos'
                        ? filteredProblems.length === totalMemoCount
                          ? `${filteredProblems.length} 件のメモ`
                          : `${filteredProblems.length} / 全${totalMemoCount} 件のメモ`
                        : filteredProblems.length === problems.length
                          ? `${filteredProblems.length} 件`
                          : `${filteredProblems.length} / 全${problems.length} 件`}
                    </span>
                  </div>
                  {activeFolder?.description ? (
                    <p className="text-xs text-slate-500 font-sans mt-0.5 truncate">
                      {activeFolder.description}
                    </p>
                  ) : selectedFolderIds.length > 1 ? (
                    <p className="text-xs text-blue-600 font-sans mt-0.5 truncate">
                      {selectedFolderIds
                        .map((fId) => (fId === 'uncategorized' ? '未分類' : folderMap.get(fId)?.name || ''))
                        .filter(Boolean)
                        .join('、')}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="flex shrink-0 items-center justify-end space-x-1.5 flex-wrap gap-y-1">
                <button
                  type="button"
                  id="catalog-filter-panel-btn"
                  onClick={() => { setIsFilterPanelOpen(!isFilterPanelOpen); setIsSortPanelOpen(false); }}
                  className={`px-1.5 sm:px-3 min-h-[44px] text-xs font-extrabold rounded-xl shadow-2xs flex items-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer active:scale-95 border ${isFilterPanelOpen ? 'bg-blue-50 text-blue-800 border-blue-300' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
                >
                  <span>絞り込み</span>
                  {activeFilterChips.length > 0 && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono 'bg-blue-100 text-blue-800'`}>{activeFilterChips.length}</span>
                  )}
                </button>
                <button
                  type="button"
                  id="catalog-sort-panel-btn"
                  onClick={() => { setIsSortPanelOpen(!isSortPanelOpen); setIsFilterPanelOpen(false); }}
                  className={`px-1.5 sm:px-3 min-h-[44px] text-xs font-extrabold rounded-xl shadow-2xs flex items-center gap-1 sm:gap-1.5 whitespace-nowrap cursor-pointer active:scale-95 border ${isSortPanelOpen ? 'bg-blue-50 text-blue-800 border-blue-300' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'}`}
                >
                  <ArrowUpDown className="w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                  <span>並び替え</span>
                </button>
                {activeFolder && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleOpenEditFolder(activeFolder)}
                      className="min-h-[44px] px-2.5 text-[11px] font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>フォルダ編集</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteFolderClick(activeFolder)}
                      className="min-h-[44px] px-2.5 text-[11px] font-bold text-red-600 bg-white hover:bg-red-50 border border-red-300 rounded-lg shadow-2xs flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5 text-red-500" />
                      <span>フォルダ削除</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Filter and Search Controls Bar */}
            <div className="space-y-2.5">
              {/* Row 1: Search input stretched horizontally full-width (一段独立して横いっぱいに拡張) */}
              <div className="w-full">
                <SearchInputBar
                  id="catalog-search-input"
                  value={appliedSearchTerm}
                  placeholder={
                    subviewMode === 'memos'
                      ? '問題文、解説、ミス、条件、図表の言葉を検索 (Enterで確定)...'
                      : '問題、図、反応、部位、論述、大学名を検索 (Enterで確定)...'
                  }
                  size="lg"
                  containerClassName="w-full"
                  className="w-full"
                  inputClassName="w-full shadow-2xs focus:bg-white"
                  buttonClassName="shadow-xs font-black px-5 sm:px-6"
                  onSearch={handleExecuteSearch}
                  onClear={handleClearSearch}
                />
              </div>

              {/* 最近の検索: 検索していない時だけ、タップで再検索できるチップを出す */}
              {subviewMode === 'problems' && !appliedSearchTerm && (
                <SearchHistoryChips onSelect={handleExecuteSearch} size="md" />
              )}

              {isSortPanelOpen && (
              <div data-testid="catalog-sort-panel">
              {/* Row 2: Sort Order Selector & Quick Filters (一段ずらした下の行に配置) */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="text-xs font-bold text-slate-500">並び順:</span>
                    <select
                      id="catalog-sort-select"
                      value={sortOrder}
                      onChange={(e) => setSortOrder(e.target.value as CatalogSortOrder)}
                      className="px-3 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs sm:text-sm font-bold text-slate-700 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 shadow-2xs transition-colors"
                    >
                      {subviewMode === 'memos' ? (
                        <>
                          <option value="memo_newest">メモしたのが新しい順（デフォルト）</option>
                          <option value="newest">問題作成が新しい順</option>
                          <option value="oldest">問題作成が古い順</option>
                          <option value="university">大学・模試名順</option>
                          <option value="weak">苦手優先</option>
                        </>
                      ) : (
                        <>
                          <option value="newest">新しい順</option>
                          <option value="memo_newest">📝 メモしたのが新しい順</option>
                          <option value="oldest">古い順</option>
                          <option value="university">大学・模試名順</option>
                          <option value="weak">苦手優先</option>
                        </>
                      )}
                    </select>
                  </div>

                </div>

                <div className="flex items-center gap-2">
                  {/* View Mode Toggle (active in problems mode) */}
                  {subviewMode === 'problems' && (
                    <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 text-slate-600">
                      <button
                        type="button"
                        onClick={() => setViewMode('grid')}
                        className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                          viewMode === 'grid' ? 'bg-white text-blue-600 shadow-2xs' : 'hover:text-slate-900'
                        }`}
                        title="グリッドカード表示" aria-label="グリッドカード表示"
                      >
                        <Grid className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('list')}
                        className={`p-1.5 rounded-lg transition-all cursor-pointer ${
                          viewMode === 'list' ? 'bg-white text-blue-600 shadow-2xs' : 'hover:text-slate-900'
                        }`}
                        title="コンパクトリスト表示" aria-label="コンパクトリスト表示"
                      >
                        <List className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* 列数の切り替え（v239）: カードの大きさを本人が選ぶ */}
                  {subviewMode === 'problems' && viewMode === 'grid' && (
                    <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 text-slate-600" role="group" aria-label="一覧の列数">
                      {([1, 2, 3] as const).map((cols) => (
                        <button
                          key={cols}
                          type="button"
                          data-testid={`catalog-grid-columns-${cols}`}
                          onClick={() => handleSetGridColumns(cols)}
                          className={`min-h-[44px] px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                            gridColumns === cols ? 'bg-white text-blue-600 shadow-2xs' : 'hover:text-slate-900'
                          }`}
                          title={`${cols}列で表示`}
                        >
                          {cols}列
                        </button>
                      ))}
                    </div>
                  )}

                </div>
              </div>

              </div>
              )}

              {/* v265: 絞り込み中の条件の札 */}
              {activeFilterChips.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap text-xs" data-testid="catalog-active-filter-chips">
                  {activeFilterChips.map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={chip.clear}
                      className="min-h-[44px] px-3 py-2 rounded-full bg-blue-50 border border-blue-200 text-blue-800 font-bold flex items-center gap-1 cursor-pointer hover:bg-blue-100 active:scale-95"
                      title="この条件を解除"
                    >
                      <span>{chip.label}</span>
                      <X className="w-3 h-3" />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="min-h-[44px] px-3 py-2 text-slate-600 font-extrabold underline cursor-pointer hover:text-slate-800"
                  >
                    すべて解除
                  </button>
                </div>
              )}

              {isFilterPanelOpen && (
              <div className="space-y-3 pt-2 border-t border-slate-100" data-testid="catalog-filter-panel">
              {/* 検索対象の切り替え（問題解説の左リストから移行） */}
              {subviewMode === 'problems' && (
                <div className="flex items-center space-x-1.5 overflow-x-auto pb-0.5 text-xs">
                  <span className="font-bold text-slate-500 shrink-0">対象:</span>
                  {(['all', 'problem', 'explanation', 'memo'] as const).map((scope) => (
                    <button
                      key={scope}
                      type="button"
                      id={`catalog-scope-${scope}-btn`}
                      onClick={() => handleScopeChange(scope)}
                      className={`min-h-[44px] px-2 py-1 rounded-lg font-bold transition-colors shrink-0 cursor-pointer ${
                        searchScope === scope
                          ? 'bg-slate-200 text-slate-800 ring-1 ring-slate-400'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {scope === 'all' && '全対象'}
                      {scope === 'problem' && '問題文'}
                      {scope === 'explanation' && '解説・読み始め'}
                      {scope === 'memo' && '気づきメモ'}
                    </button>
                  ))}
                  <div className="flex-1" />
                  {onOpenSourceManagement && (
                    <button
                      type="button"
                      id="catalog-manage-sources-btn"
                      onClick={onOpenSourceManagement}
                      className="min-h-[44px] flex items-center space-x-1 px-2 py-1 rounded-lg font-bold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-800 border border-slate-200 hover:border-blue-200 transition-colors shrink-0 cursor-pointer"
                      title="大学・出典マスターの管理と一括置換"
                    >
                      <School className="w-3 h-3 text-blue-600" />
                      <span>出典管理</span>
                    </button>
                  )}
                  {onUpdateTags && (
                    <button
                      type="button"
                      id="catalog-edit-tags-btn"
                      onClick={() => setIsEditTagsModalOpen(true)}
                      className="min-h-[44px] flex items-center space-x-1 px-2 py-1 rounded-lg font-bold bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100 transition-colors shrink-0 cursor-pointer"
                    >
                      <Tag className="w-3 h-3" />
                      <span>タグ編集</span>
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap">
                  {/* Weak Filter Toggle */}
                  <button
                    type="button"
                    id="catalog-weak-filter-btn"
                    onClick={() => setOnlyWeak(!onlyWeak)}
                    className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center space-x-1.5 cursor-pointer shadow-2xs active:scale-95 ${
                      onlyWeak
                        ? 'bg-rose-100 text-rose-800 font-extrabold ring-1 ring-rose-300'
                        : 'bg-slate-50 text-slate-600 hover:bg-slate-100 border border-slate-200'
                    }`}
                    title="苦手マークのついた問題のみ表示"
                  >
                    <Flame className={`w-3.5 h-3.5 ${onlyWeak ? 'fill-current text-rose-600' : 'text-rose-500'}`} />
                    <span className="hidden sm:inline">苦手のみ</span>
                  </button>

                  {/* Favorite Filter Toggle */}
                  <button
                    type="button"
                    id="catalog-favorite-filter-btn"
                    onClick={() => setOnlyFavorite(!onlyFavorite)}
                    className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center space-x-1.5 cursor-pointer active:scale-95 shadow-2xs ${
                      onlyFavorite
                        ? 'bg-rose-100 text-rose-800 font-extrabold ring-1 ring-rose-300'
                        : 'bg-slate-50 text-slate-600 hover:bg-rose-50/50 hover:text-rose-600 border border-slate-200'
                    }`}
                    title="お気に入り（復習重点）の問題のみ表示"
                  >
                    <Heart className={`w-3.5 h-3.5 ${onlyFavorite ? 'fill-rose-500 text-rose-500' : 'text-rose-500'}`} />
                    <span className="hidden sm:inline">お気に入りのみ</span>
                    {totalFavoriteCount > 0 && (
                      <span className={`text-[10px] px-1.5 rounded-full font-mono 'bg-slate-200/80 text-slate-700'`}>
                        {totalFavoriteCount}
                      </span>
                    )}
                  </button>
              </div>

              {/* もしかして: 結果が薄いとき、君の問題の中にある近い言葉を提案（移行） */}
              {subviewMode === 'problems' && appliedSearchTerm && filteredProblems.length < 5 && searchSuggestions.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap text-xs bg-amber-50/80 border border-amber-200/80 rounded-lg px-2.5 py-1.5 text-amber-900">
                  <span className="font-bold shrink-0">もしかして:</span>
                  {searchSuggestions.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => handleExecuteSearch(term)}
                      className="min-h-[44px] px-2 py-0.5 bg-white border border-amber-300 rounded-full font-bold text-amber-800 cursor-pointer hover:bg-amber-100"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              )}

              {/* AIで探す: ふわふわした説明からAIに候補を選ばせる（移行） */}
              {subviewMode === 'problems' && appliedSearchTerm && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    id="catalog-ai-search-btn"
                    onClick={() => handleAiSearch(appliedSearchTerm)}
                    disabled={aiSearchState === 'loading'}
                    className="w-full py-2 px-3 bg-violet-50 hover:bg-violet-100 text-violet-800 border border-violet-200 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 disabled:opacity-50"
                    title="検索語をイメージとしてAIに渡し、候補の中から合いそうな問題を選ばせます（AI精査と同じキー・無料枠）"
                  >
                    <Sparkles className="w-4 h-4" />
                    {aiSearchState === 'loading' ? 'AIが探しています…' : `AIで探す（「${appliedSearchTerm}」のイメージで）`}
                  </button>
                  {aiSearchState === 'error' && (
                    <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-2.5 py-1.5">{aiSearchError}</div>
                  )}
                  {aiSearchState === 'done' && aiPicks.length === 0 && (
                    <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                      候補の中に合いそうな問題は見つかりませんでした。言葉を変えてもう一度どうぞ。
                    </div>
                  )}
                  {/* v192: AIの候補は通常の検索結果と同じカードで、結果エリアの先頭に出す
                      （renderAiPicks。ここには置かない） */}
                </div>
              )}

              {/* Mastery Status Filter Segmented Control (すべて / 未挑戦 / 要復習 / できた) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 bg-slate-100/90 rounded-xl border border-slate-200/90 text-xs">
                <button
                  type="button"
                  id="catalog-mastery-all-btn"
                  onClick={() => handleSelectMasteryFilter('all')}
                  className={`min-h-[44px] py-1.5 px-1 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    filterMastery === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs font-extrabold border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="全問題を表示"
                >
                  <span className="whitespace-nowrap">すべて</span>
                </button>

                <button
                  type="button"
                  id="catalog-mastery-unattempted-btn"
                  onClick={() => handleSelectMasteryFilter('unattempted')}
                  className={`min-h-[44px] py-1.5 px-1 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    filterMastery === 'unattempted'
                      ? 'bg-slate-200 text-slate-800 ring-1 ring-slate-400 font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                  title="まだ挑んでない（未挑戦）問題を表示"
                >
                  <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
                  <span className="truncate">まだ挑んでない</span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">({unattemptedCount})</span>
                </button>

                <button
                  type="button"
                  id="catalog-mastery-failed-btn"
                  onClick={() => handleSelectMasteryFilter('failed')}
                  className={`min-h-[44px] py-1.5 px-1 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    filterMastery === 'failed'
                      ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-300 font-extrabold'
                      : 'text-rose-700 hover:text-rose-900'
                  }`}
                  title="出来なかった（要復習・苦手）問題を表示"
                >
                  <span className="w-2 h-2 rounded-full bg-rose-400 shrink-0" />
                  <span className="truncate">出来なかった</span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">({failedCount})</span>
                </button>

                <button
                  type="button"
                  id="catalog-mastery-mastered-btn"
                  onClick={() => handleSelectMasteryFilter('mastered')}
                  className={`min-h-[44px] py-1.5 px-1 rounded-lg font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                    filterMastery === 'mastered'
                      ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-300 font-extrabold'
                      : 'text-emerald-700 hover:text-emerald-900'
                  }`}
                  title="できるようになった（習得済）問題を表示"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="truncate">できるようになった</span>
                  <span className="text-[10px] font-mono opacity-80 shrink-0">({masteredCount})</span>
                </button>
              </div>

              {/* Field Filter Pills (Multi-select with AND/OR matching) */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs scrollbar-thin">
                <span className="text-[11px] font-bold text-slate-500 mr-0.5 shrink-0 flex items-center gap-1">
                  <Tag className="w-3 h-3" />
                  <span>分野:</span>
                </span>

                {/* AND / OR Match Mode Toggle Button */}
                <div className="inline-flex rounded-lg p-0.5 bg-slate-200/90 shrink-0 text-[10.5px] font-bold border border-slate-300/60">
                  <button
                    type="button"
                    onClick={() => setFieldMatchMode('all')}
                    className={`min-h-[44px] px-1.5 py-0.5 rounded-md transition-all cursor-pointer ${
                      fieldMatchMode === 'all'
                        ? 'bg-blue-100 text-blue-800 font-extrabold ring-1 ring-blue-300'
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
                        ? 'bg-blue-100 text-blue-800 font-extrabold ring-1 ring-blue-300'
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
                  className={`min-h-[44px] px-2.5 py-1 rounded-lg font-bold text-xs shrink-0 cursor-pointer transition-all ${
                    selectedFields.length === 0
                      ? 'bg-blue-100 text-blue-800 font-extrabold ring-1 ring-blue-300'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  すべて
                </button>
                {tags.map((tag) => {
                  const isSelected = selectedFields.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleToggleField(tag)}
                      className={`min-h-[44px] px-2.5 py-1 rounded-lg font-bold text-xs shrink-0 cursor-pointer transition-all flex items-center gap-1 ${
                        isSelected
                          ? 'bg-blue-100 text-blue-800 font-extrabold ring-1 ring-blue-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <span>{tag}</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </button>
                  );
                })}
              </div>

              {/* 記録の絞り込み（v255。複数選択は AND） */}
              <div className="flex items-center space-x-1.5 overflow-x-auto pb-1 text-xs scrollbar-thin">
                <span className="text-[11px] font-bold text-slate-500 mr-0.5 shrink-0">記録:</span>
                {RECORD_FILTER_OPTIONS.map((o) => {
                  const isSelected = recordFilters.includes(o.key);
                  return (
                    <button
                      key={o.key}
                      type="button"
                      data-testid={`catalog-record-filter-${o.key}`}
                      onClick={() => handleToggleRecordFilter(o.key)}
                      className={`min-h-[44px] px-2.5 py-1 rounded-lg font-bold text-xs shrink-0 cursor-pointer transition-all flex items-center gap-1 ${
                        isSelected
                          ? 'bg-rose-100 text-rose-800 font-extrabold ring-1 ring-rose-300'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <span>{o.label}</span>
                      <span className="text-[10px] font-mono opacity-80">({recordFilterCounts.get(o.key) || 0})</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                    </button>
                  );
                })}
              </div>


              <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100">
                {/* Dynamic Filter/Folder/Search Markdown Export Button */}
                <button
                  type="button"
                  id="catalog-filter-export-btn"
                  onClick={handleExportFilteredProblems}
                  disabled={filteredProblems.length === 0}
                  className="min-h-[44px] px-2.5 py-1 text-xs font-extrabold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 rounded-lg shadow-2xs flex items-center gap-1.5 cursor-pointer disabled:opacity-40 transition-all active:scale-95"
                  title="現在絞り込まれている問題をNotebookLM/Gemini用Markdownファイルとして一括出力"
                >
                  <FileText className="w-3.5 h-3.5 text-emerald-600" />
                  <span>{exportButtonLabel}</span>
                </button>

                {/* Google AI Studio Smart Export Button (Proposals 1-4) */}
                <button
                  type="button"
                  id="catalog-ai-studio-export-btn"
                  onClick={() => handleOpenAiStudioExport(filteredProblems, currentFilterInfo)}
                  disabled={filteredProblems.length === 0}
                  className="min-h-[44px] px-2.5 py-1 text-xs font-extrabold text-indigo-800 bg-indigo-50 hover:bg-indigo-100 rounded-lg flex items-center gap-1.5 cursor-pointer disabled:opacity-40 transition-all active:scale-95 border border-indigo-200"
                  title="Google AI Studio用に出力（軽量ダイジェスト・JSONL・Part分割・プロンプト一体型）"
                >
                  <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                  <span>🤖 AI Studio用 (軽量/JSONL/分割)</span>
                </button>

                {onOpenExternalAiImport && (
                  <button
                    type="button"
                    onClick={onOpenExternalAiImport}
                    className="min-h-[44px] px-2.5 py-1 text-xs font-extrabold text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg flex items-center gap-1.5 cursor-pointer border border-slate-300"
                    title="外部AIの解説を取り込む（Markdown）"
                  >
                    <Bot className="w-3.5 h-3.5 text-slate-600" />
                    <span>外部AI解説取り込み</span>
                  </button>
                )}

              </div>
              </div>
              )}

              {/* Applied Search Badge Indicator */}
              {appliedSearchTerm && (
                <div className="flex items-center justify-between text-xs bg-blue-50/90 border border-blue-200 rounded-xl px-3 py-1.5 text-blue-900 font-medium">
                  <span className="truncate">
                    検索適用中: <strong className="font-bold">「{appliedSearchTerm}」</strong>
                  </span>
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="text-blue-600 hover:text-blue-800 font-bold ml-2 cursor-pointer shrink-0 text-xs hover:underline"
                  >
                    解除
                  </button>
                </div>
              )}
            </div>

            {/* 分野タグ編集モーダル（問題解説の左リストから移行） */}
            {isEditTagsModalOpen && onUpdateTags && (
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
                      placeholder="新タグ (例: 化学・反応と計算)"
                      className="flex-1 text-xs px-2.5 py-1.5 border border-slate-200 rounded-lg text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddTag}
                      className="min-h-[44px] px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg flex items-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3 mr-0.5" />
                      <span>追加</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsEditTagsModalOpen(false)}
                    className="min-h-[44px] mt-3 w-full py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all cursor-pointer"
                  >
                    完了
                  </button>
                </div>
              </div>
            )}

            {/* Batch Operations Bar (When in problems mode and 1 or more problems selected) */}
            {subviewMode === 'problems' && sortedProblems.length > 0 && (
              <div className={`flex flex-wrap items-center justify-between gap-2 px-1 py-1.5 text-xs text-slate-600 font-bold ${selectedProblemIds.size > 0 ? 'bg-blue-50 border border-blue-200 rounded-2xl px-2.5' : ''}`}>
                <button
                  type="button"
                  id="catalog-batch-select-all-btn"
                  onClick={handleSelectAll}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center space-x-2.5 transition-all cursor-pointer select-none active:scale-95 ${
                    selectedProblemIds.size === sortedProblems.length && sortedProblems.length > 0
                      ? 'bg-blue-50 border-blue-300 text-blue-800 shadow-2xs'
                      : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300 shadow-2xs'
                  }`}
                  title={
                    selectedProblemIds.size === sortedProblems.length && sortedProblems.length > 0
                      ? '全選択を解除'
                      : '表示中の全問題を選択'
                  }
                >
                  {selectedProblemIds.size === sortedProblems.length && sortedProblems.length > 0 ? (
                    <div className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </div>
                  ) : (
                    <div className="w-5 h-5 rounded-md border-2 border-slate-300 bg-white hover:border-blue-500 transition-colors shrink-0" />
                  )}
                  <span className="text-xs font-extrabold">
                    全選択 ({selectedProblemIds.size} / {sortedProblems.length}件)
                  </span>
                </button>

                {selectedProblemIds.size > 0 && (
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      id="catalog-batch-export-btn"
                      onClick={handleExportSelectedProblems}
                      className="min-h-[44px] px-2.5 py-1 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 border border-emerald-300 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95"
                      title="選択した問題のみを1つのMarkdownファイルにまとめて出力"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-600" />
                      <span>📄 選択した{selectedProblemIds.size}問をまとめ出力 (.md)</span>
                    </button>
                    <button
                      type="button"
                      id="catalog-batch-ai-export-btn"
                      onClick={() => {
                        const selectedList = sortedProblems.filter((p) => selectedProblemIds.has(p.id));
                        handleOpenAiStudioExport(selectedList, {
                          type: 'selection',
                          name: `選択した${selectedList.length}問`,
                          count: selectedList.length,
                        });
                      }}
                      className="min-h-[44px] px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 rounded-lg text-xs font-extrabold flex items-center gap-1.5 cursor-pointer active:scale-95 border border-indigo-200"
                      title="選択した問題をGoogle AI Studio用（軽量/JSONL/分割/プロンプト）で出力"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>🤖 AI Studio用 ({selectedProblemIds.size}問)</span>
                    </button>
                    <button
                      type="button"
                      id="catalog-batch-move-btn"
                      onClick={() => handleOpenMoveModal(Array.from(selectedProblemIds))}
                      className="min-h-[44px] px-2.5 py-1 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-2xs cursor-pointer"
                    >
                      <FolderSync className="w-3.5 h-3.5" />
                      <span>{selectedProblemIds.size}件をフォルダへ移動</span>
                    </button>

                    {onAddToReview && (
                      <button
                        type="button"
                        onClick={() => {
                          Array.from(selectedProblemIds).forEach(id => onAddToReview(id));
                        }}
                        className="min-h-[44px] px-2.5 py-1 bg-teal-50 text-teal-700 hover:bg-teal-100 border border-teal-200 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-2xs cursor-pointer"
                        title="選択した問題を「今日の復習」にまとめて登録（登録済み・要復習・お気に入りはそのまま）"
                      >
                        <RefreshCcw className="w-3.5 h-3.5" />
                        <span>復習に追加</span>
                      </button>
                    )}
                    {onSetMasteryStatus && (
                      <div className="flex items-center space-x-1 border-l border-slate-200 pl-2">
                        <span className="text-[10px] text-slate-500 font-bold hidden sm:inline">習得状況を一括変更:</span>
                        <button
                          type="button"
                          onClick={() => {
                            Array.from(selectedProblemIds).forEach(id => onSetMasteryStatus(id, 'mastered'));
                          }}
                          className="min-h-[44px] px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                          title="選択した問題をすべて「できるようになった」に変更"
                        >
                          〇 できた
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            Array.from(selectedProblemIds).forEach(id => onSetMasteryStatus(id, 'failed'));
                          }}
                          className="min-h-[44px] px-2 py-0.5 bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                          title="選択した問題をすべて「出来なかった（要復習）」に変更"
                        >
                          ✕ 要復習
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            Array.from(selectedProblemIds).forEach(id => onSetMasteryStatus(id, 'unattempted'));
                          }}
                          className="min-h-[44px] px-2 py-0.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                          title="選択した問題をすべて「まだ挑んでない（未挑戦）」に戻す"
                        >
                          − 未挑戦
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const ids = Array.from(selectedProblemIds);
                        if (await confirmDialog({ message: `選択した ${ids.length} 件の問題を削除しますか？`, confirmText: '削除する', danger: true })) {
                          onBatchDeleteProblems(ids);
                          handleClearSelection();
                        }
                      }}
                      className="min-h-[44px] px-2.5 py-1 bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 rounded-lg text-xs font-extrabold flex items-center gap-1 shadow-2xs cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>一括削除</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearSelection}
                      className="text-xs text-slate-500 hover:text-slate-600 underline cursor-pointer"
                    >
                      選択解除
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Problem / Memo Content */}
            {subviewMode === 'memos' && memoKindSwitch}
            <div>
            {/* AIで探すの候補: 通常の検索結果と同じカードで、結果の先頭に出す（v192） */}
            {subviewMode === 'problems' && aiSearchState === 'done' && aiPicks.length > 0 && (
              <div id="catalog-ai-search-picks" className="mb-4">
                <div className="mb-2 flex items-center gap-1.5 text-xs font-black text-violet-800">
                  <Sparkles className="h-3.5 w-3.5 text-violet-600" />
                  <span>AIの候補（{aiPicks.length}件）— この下に通常の検索結果が続きます</span>
                </div>
                {viewMode === 'grid' ? (
                  <div
                    className={problemGridLanes > 1 ? 'grid' : 'grid items-start'}
                    style={{ gridTemplateColumns: `repeat(${problemGridLanes}, minmax(0, 1fr))`, gap: '12px' }}
                  >
                    {aiPicks.map((pick) => (
                      <div key={pick.problem.id} style={catalogGridItemStyle}>
                        {renderAiPickCard(pick, problemGridLanes > 1)}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5 max-w-5xl">
                    {aiPicks.map((pick) => (
                      <div key={pick.problem.id} style={catalogListItemStyle}>
                        {renderAiPickCard(pick)}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            {sortedProblems.length === 0 ? (
              <>
              {!(subviewMode === 'memos' && memoKind === 'free') && (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/90 shadow-2xs space-y-3">
                <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto ${
                  subviewMode === 'memos' ? 'bg-amber-50 text-amber-500' : 'bg-slate-100 text-slate-500'
                }`}>
                  {subviewMode === 'memos' ? (
                    <Lightbulb className="w-7 h-7" />
                  ) : (
                    <Folder className="w-7 h-7" />
                  )}
                </div>
                <h4 className="text-sm sm:text-base font-extrabold text-slate-800">
                  {appliedSearchTerm && isMiniSearchBuilding()
                    ? '検索の準備中です…'
                    : subviewMode === 'memos'
                    ? totalMemoCount === 0
                      ? '気づきメモが登録された問題はまだありません'
                      : '条件に一致する気づきメモがありません'
                    : problems.length === 0
                    ? '最初の理科問題を入れて始められます'
                    : '条件に一致する問題がありません'}
                </h4>
                <p className="text-xs text-slate-500 font-sans max-w-md mx-auto leading-relaxed">
                  {appliedSearchTerm && isMiniSearchBuilding()
                    ? 'あいまい検索の索引を作っています。完成すると結果が表示されます。'
                    : subviewMode === 'memos'
                    ? totalMemoCount === 0
                      ? '問題詳細で解説を読んで残した気づきやミスが、ここに集まります。'
                      : appliedSearchTerm
                      ? '検索ワードを変更するか、フォルダや分野のフィルターを解除してお試しください。'
                      : '選択中のフォルダまたは分野に登録された気づきメモがありません。'
                    : appliedSearchTerm
                    ? '検索ワードを変更するか、フォルダや分野のフィルターを解除してお試しください。'
                    : problems.length === 0
                    ? '同期やAPIキーの設定は要りません。問題はこの端末に保存されます。問題を解く→解説を読む→ミスを残す、の順で使います。図と小さい単位は、その補助です。'
                    : '今の絞り込みでは問題がありません。絞り込みを全部外すか、新しい問題を登録してください。'}
                </p>

                {subviewMode === 'problems' && problems.length === 0 ? (
                  <div className="flex flex-wrap justify-center gap-2" data-testid="catalog-no-setup-start">
                    {onCreateNewProblem && (
                      <button type="button" onClick={onCreateNewProblem}
                        className="px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold rounded-xl cursor-pointer shadow-xs transition-all">
                        設定なしで問題を入れる
                      </button>
                    )}
                    {onOpenProblemIntake && (
                      <button type="button" onClick={onOpenProblemIntake}
                        className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-extrabold rounded-xl cursor-pointer transition-all">
                        写真・文章を放り込む
                      </button>
                    )}
                  </div>
                ) : subviewMode === 'memos' && totalMemoCount === 0 ? (
                  <button
                    type="button"
                    onClick={() => setSubviewMode('problems')}
                    className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl cursor-pointer shadow-xs transition-all"
                  >
                    🗂️ 問題一覧を表示する
                  </button>
                ) : hasAnyCatalogFilter ? (
                  <button
                    type="button"
                    data-testid="catalog-empty-reset-filters"
                    onClick={clearAllFilters}
                    className="min-h-[44px] px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-extrabold rounded-xl cursor-pointer transition-all"
                  >
                    絞り込みを全部外して問題一覧へ
                  </button>
                ) : null}
              </div>
              )}
              {subviewMode === 'memos' && memoKind === 'free' && freeInsightList}
              </>
            ) : subviewMode === 'memos' ? (
              /* DEDICATED INSIGHT MEMO TIMELINE / GRID VIEW */
              <>
                {memoKind === 'free' ? freeInsightList : (<>
                <div
                  className={memoGridLanes > 1 ? 'grid' : 'grid items-start'}
                  style={{ gridTemplateColumns: `repeat(${memoGridLanes}, minmax(0, 1fr))`, gap: '16px' }}
                >
                  {sortedProblems.map((problem, index) => (
                    <div key={problem.id} data-index={index} data-catalog-card-index={index} data-catalog-problem-id={problem.id} style={catalogMemoItemStyle}>
                      {inCardWindow(index) ? renderInsightMemoCard(problem) : catalogPlaceholder(problem, 240)}
                    </div>
                  ))}
                </div>

                <div className="pb-6" />
              </>)}
              </>
            ) : viewMode === 'grid' ? (
              /* GRID VIEW (plain rendering, content-visibility) */
              <>
                <div
                  className={problemGridLanes > 1 ? 'grid' : 'grid items-start'}
                  style={{ gridTemplateColumns: `repeat(${problemGridLanes}, minmax(0, 1fr))`, gap: '12px' }}
                >
                  {sortedProblems.map((problem, index) => (
                    <div key={problem.id} data-index={index} data-catalog-card-index={index} data-catalog-problem-id={problem.id} style={catalogGridItemStyle}>
                      {inCardWindow(index) ? renderProblemCard(problem, problemGridLanes > 1) : catalogPlaceholder(problem, catalogGridCardHeight)}
                    </div>
                  ))}
                </div>

                <div className="pb-6" />
              </>
            ) : (
              /* LIST VIEW (plain rendering, content-visibility) */
              <>
                <div
                  className={`flex flex-col gap-2.5 max-w-5xl`}
                >
                  {sortedProblems.map((problem, index) => (
                    <div key={problem.id} data-index={index} data-catalog-card-index={index} data-catalog-problem-id={problem.id} style={catalogListItemStyle}>
                      {inCardWindow(index) ? renderProblemCard(problem) : catalogPlaceholder(problem, 120)}
                    </div>
                  ))}
                </div>

                <div className="pb-6" />
              </>
            )}
            </div>
          </main>
        </div>
      </div>

      {/* CREATE / EDIT FOLDER MODAL */}
      {isFolderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {editingFolder ? 'フォルダを編集' : '新規フォルダ作成'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsFolderModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-lg cursor-pointer"
               aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveFolderSubmit} className="space-y-4">
              {/* Folder Name Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">フォルダ名</label>
                <input
                  type="text"
                  required
                  value={folderFormName}
                  onChange={(e) => setFolderFormName(e.target.value)}
                  placeholder="例: 北大理科 過去問演習、化学 特訓など"
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              {/* Folder Color Picker */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">テーマカラー</label>
                <div className="grid grid-cols-4 gap-2">
                  {Object.values(FOLDER_COLORS).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setFolderFormColor(c.id)}
                      className={`flex items-center space-x-1.5 p-2 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                        folderFormColor === c.id
                          ? `${c.badgeBg} ${c.badgeText} ${c.badgeBorder} ring-2 ring-blue-500/20 font-extrabold`
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full ${c.dotColor} shrink-0`} />
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Folder Description Input */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">フォルダの説明・目標（任意）</label>
                <textarea
                  rows={2}
                  value={folderFormDesc}
                  onChange={(e) => setFolderFormDesc(e.target.value)}
                  placeholder="例: 旧帝大の記述対策として、初見で解けなかった典型題を整理。"
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 resize-none"
                />
              </div>

              {/* Modal Buttons */}
              <div className="flex items-center justify-end space-x-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsFolderModalOpen(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-sm cursor-pointer"
                >
                  {editingFolder ? '保存する' : '作成する'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MOVE / ASSIGN TO FOLDERS MODAL (Supports Multi-Folder) */}
      {isMoveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center space-x-2">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <FolderSync className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {problemsToMove.length > 1 ? '選択したフォルダを所属に追加' : 'フォルダの所属設定'}
                  </h3>
                  <p className="text-xs text-slate-500 font-sans">
                    {problemsToMove.length > 1
                      ? `${problemsToMove.length} 件の問題（チェックしたフォルダを追加）`
                      : '1 件の問題のフォルダを設定'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMoveModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-600 rounded-lg cursor-pointer"
               aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex items-center justify-between px-1 text-xs">
              <span className="text-slate-500 font-bold">
                {problemsToMove.length > 1
                  ? '追加したいフォルダにチェック（既存のフォルダは維持されます）:'
                  : '所属させたいフォルダにチェック:'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedFolderIdsForMove([])}
                className="text-slate-500 hover:text-rose-600 font-bold transition-colors cursor-pointer text-[11px]"
              >
                {problemsToMove.length > 1 ? '選択解除' : '全解除（未分類）'}
              </button>
            </div>

            <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
              {folders.length === 0 ? (
                <div className="text-center py-6 text-slate-500 text-xs">
                  まだフォルダがありません。下のボタンから作成できます。
                </div>
              ) : (
                folders.map((f) => {
                  const colorConfig = getFolderColorConfig(f.color);
                  const isChecked = selectedFolderIdsForMove.includes(f.id);

                  return (
                    <div
                      key={f.id}
                      onClick={() => handleToggleFolderInMoveModal(f.id)}
                      className={`w-full flex items-center justify-between p-3 rounded-xl border transition-all cursor-pointer ${
                        isChecked
                          ? 'border-blue-500 bg-blue-50/30 ring-1 ring-blue-400/40 shadow-2xs'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center space-x-3 min-w-0">
                        <div className="text-blue-600 shrink-0">
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-blue-600" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-300" />
                          )}
                        </div>
                        <Folder className={`w-4 h-4 shrink-0 ${colorConfig.badgeText}`} />
                        <div className="min-w-0">
                          <span className="text-xs font-bold text-slate-800 block truncate">{f.name}</span>
                          {f.description && (
                            <span className="text-[10px] text-slate-500 line-clamp-1">{f.description}</span>
                          )}
                        </div>
                      </div>
                      
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleExecuteMove(f.id);
                        }}
                        className="min-h-[44px] text-[10px] text-slate-500 hover:text-blue-600 font-bold px-2 py-1 rounded bg-slate-100 hover:bg-blue-50 transition-colors shrink-0 cursor-pointer ml-2"
                        title={problemsToMove.length > 1 ? 'このフォルダを選択中の全問題に追加して閉じる' : 'このフォルダのみに設定して閉じる'}
                      >
                        {problemsToMove.length > 1 ? '+ 追加' : '単独設定'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  setIsMoveModalOpen(false);
                  handleOpenCreateFolder();
                }}
                className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新規フォルダ作成</span>
              </button>

              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setIsMoveModalOpen(false)}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleExecuteMultiFolderAssign}
                  disabled={problemsToMove.length > 1 && selectedFolderIdsForMove.length === 0}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:hover:bg-blue-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer disabled:cursor-not-allowed transition-all active:scale-95"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {problemsToMove.length > 1
                      ? `選択したフォルダを追加 (${selectedFolderIdsForMove.length})`
                      : `保存 (${selectedFolderIdsForMove.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FOLDER REORDER MODAL */}
      {isReorderModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 sm:p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center space-x-2.5">
                <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                  <ArrowUpDown className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    フォルダの並び替え
                  </h3>
                  <p className="text-[11px] text-slate-500 font-medium">
                    ドラッグまたは矢印ボタンで表示順を変更できます
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-600 hover:bg-slate-100 rounded-xl cursor-pointer transition-colors"
                title="閉じる" aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-blue-50/70 p-3 rounded-2xl border border-blue-100 text-xs text-blue-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5 text-[11px]">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>アプリ全体のフォルダ選択に自動連動</span>
              </p>
              <p className="text-[11px] text-blue-700/90 leading-relaxed">
                ここで設定した並び順は自動保存され、問題一覧サイドバーはもちろん、問題詳細編集でのフォルダ選択、一括フォルダ所属モーダル、エクスポートなどすべての画面に反映されます。
              </p>
            </div>

            {/* Folder list */}
            {folders.length <= 1 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-dashed border-slate-200 space-y-2">
                <Folder className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="font-bold text-slate-600">並び替え可能なフォルダが2つ以上ありません</p>
                <p className="text-[11px] text-slate-500">「新規フォルダ作成」からフォルダを2つ以上作成してください。</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
                {folders.map((folder, index) => {
                  const colorConfig = getFolderColorConfig(folder.color);
                  const count = folderCounts[folder.id] || 0;
                  const isDraggingThis = draggingFolderIndex === index;
                  const isDragOverThis = dragOverFolderIndex === index;

                  return (
                    <div
                      key={folder.id}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', String(index));
                        setDraggingFolderIndex(index);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverFolderIndex !== index) {
                          setDragOverFolderIndex(index);
                        }
                      }}
                      onDragLeave={() => {
                        if (dragOverFolderIndex === index) {
                          setDragOverFolderIndex(null);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromIndexStr = e.dataTransfer.getData('text/plain');
                        const fromIdx = fromIndexStr !== '' ? parseInt(fromIndexStr, 10) : draggingFolderIndex;
                        if (fromIdx !== null && !isNaN(fromIdx) && fromIdx !== index) {
                          handleDropFolder(fromIdx, index);
                        }
                        setDraggingFolderIndex(null);
                        setDragOverFolderIndex(null);
                      }}
                      onDragEnd={() => {
                        setDraggingFolderIndex(null);
                        setDragOverFolderIndex(null);
                      }}
                      className={`flex flex-col gap-3 p-3 rounded-2xl border transition-all ${
                        isDraggingThis
                          ? 'opacity-40 border-dashed border-2 border-blue-400 bg-blue-50/50'
                          : isDragOverThis
                          ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/60 shadow-md'
                          : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-2xs hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-center space-x-2.5 min-w-0 flex-1">
                        {/* Drag Handle */}
                        <div
                          className="cursor-grab active:cursor-grabbing p-1 text-slate-500 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
                          title="ドラッグして順序を入れ替え"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>

                        {/* Order Index Badge */}
                        <span className="text-[11px] font-mono font-bold text-slate-500 w-5 text-center">
                          #{index + 1}
                        </span>

                        {/* Folder badge */}
                        <div className="flex items-center space-x-2 min-w-0">
                          <Folder className={`w-4 h-4 shrink-0 ${colorConfig.badgeText}`} />
                          <span className="text-xs font-bold text-slate-800 truncate">
                            {folder.name}
                          </span>
                        </div>

                        {/* Problem count */}
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 shrink-0">
                          {count}問
                        </span>
                      </div>

                      {/* Action buttons (v70): large, labeled, always visible */}
                      <div className="grid grid-cols-4 gap-2 w-full">
                        <button
                          type="button"
                          title="一番上へ移動"
                          data-testid="catalog-reorder-to-top"
                          disabled={index === 0}
                          onClick={(e) => handleMoveFolderToTop(folder.id, e)}
                          className="min-h-[48px] px-2 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 text-slate-800 text-[11px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 active:scale-95 touch-manipulation"
                        >
                          <ChevronsUp className="w-4 h-4" />
                          <span>先頭へ</span>
                        </button>
                        <button
                          type="button"
                          title="上へ移動"
                          data-testid="catalog-reorder-up"
                          disabled={index === 0}
                          onClick={(e) => handleMoveFolderUp(folder.id, e)}
                          className="min-h-[48px] px-2 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 text-slate-800 text-[11px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 active:scale-95 touch-manipulation"
                        >
                          <ArrowUp className="w-4 h-4" />
                          <span>上へ</span>
                        </button>
                        <button
                          type="button"
                          title="下へ移動"
                          data-testid="catalog-reorder-down"
                          disabled={index === folders.length - 1}
                          onClick={(e) => handleMoveFolderDown(folder.id, e)}
                          className="min-h-[48px] px-2 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 text-slate-800 text-[11px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 active:scale-95 touch-manipulation"
                        >
                          <ArrowDown className="w-4 h-4" />
                          <span>下へ</span>
                        </button>
                        <button
                          type="button"
                          title="一番下へ移動"
                          data-testid="catalog-reorder-to-bottom"
                          disabled={index === folders.length - 1}
                          onClick={(e) => handleMoveFolderToBottom(folder.id, e)}
                          className="min-h-[48px] px-2 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 text-slate-800 text-[11px] font-black transition-all cursor-pointer flex items-center justify-center gap-1 active:scale-95 touch-manipulation"
                        >
                          <ChevronsDown className="w-4 h-4" />
                          <span>最後へ</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-slate-100">
              <div className="flex items-center gap-1.5 text-xs text-emerald-600 font-bold">
                <Check className="w-3.5 h-3.5" />
                <span>変更は即時保存されます</span>
              </div>
              <button
                type="button"
                onClick={() => setIsReorderModalOpen(false)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer transition-all active:scale-95"
              >
                <Check className="w-3.5 h-3.5" />
                <span>完了</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google AI Studio Smart Export Modal (Proposals 1-4) */}
      <AiStudioExportModal
        isOpen={isAiStudioExportModalOpen}
        onClose={() => setIsAiStudioExportModalOpen(false)}
        problems={aiExportTargetProblems}
        folders={folders}
        filterInfo={aiExportFilterInfo}
      />
    </div>
  );
});
