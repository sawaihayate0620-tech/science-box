/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  Bell,
  Shuffle,
  X,
  Check,
  CheckCircle2,
  AlertTriangle,
  Folder,
  Tag,
  School,
  Lock,
  Unlock,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Flame,
  Heart,
  FileText,
  Filter,
  Eye,
  SlidersHorizontal,
  Sparkles,
  Layers,
  Copy,
  Bot,
  Settings,
  Save,
  ClipboardPaste,
  History,
  ArrowUp,
  ArrowUpDown,
  ListPlus,
  ExternalLink,
  Image as ImageIcon
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { MathProblem, ProblemFolder, MasteryStatus, CorrectionRecord, CorrectionMediaStatus,
  CorrectionSaveResult, FilePayload } from '../types';
import CorrectionIntakeModal from './CorrectionIntakeModal';
import { useExerciseHandwriting } from './ExerciseHandwriting';
import ProblemReorderModal from './ProblemReorderModal';
import ReservationBox from './ReservationBox';
import FoldBar from './FoldBar';
import SubjectSolvingFlow from './SubjectSolvingFlow';
import type { ExerciseReservationItem } from '../lib/exerciseReservations';
import { RenderMarkdown } from '../lib/math';
import { parseProblemFields } from '../lib/tagUtils';
import { problemMatchesFolder, getProblemFolderIds } from '../lib/folderUtils';
import { getMasteryStatus, MasteryFilter, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { SearchInputBar } from './SearchInputBar';
import { extractCleanSnippet } from '../lib/problemUtils';
import {
  MemoExerciseFilterOptions,
  DEFAULT_MEMO_EXERCISE_FILTER,
  MemoExerciseSession,
  MemoDoneFilterMode,
  filterMemoExerciseCandidates,
  drawMemoExerciseProblems,
  pickReservedProblemsRandomly,
  pickReservedProblemIdForSwap,
  drawRandomProblems,
  swapSingleProblemWithMode,
  swapSingleProblem,
  replenishProblem,
  formatTimerDigital,
  formatProblemsForAiStudio,
  CATEGORY_WEIGHT_SETTING_ITEMS,
  CategoryWeightSettingItem,
  getProblemEffectiveWeight,
} from '../lib/memoExerciseUtils';
import { NextActionLabel } from './NextActionLabel';
import {
  loadLastMemoExerciseFilter,
  saveLastMemoExerciseFilter,
  loadActiveMemoExerciseSession,
  saveActiveMemoExerciseSession,
  loadMemoExerciseTimerState,
  saveMemoExerciseTimerState,
  MemoExerciseTimerState,
  MemoExerciseTimerDuration,
  MemoExerciseLotteryMode,
  loadMemoExerciseLotteryMode,
  saveMemoExerciseLotteryMode,
  HOKUDAI_CATEGORY_WEIGHT_DEFAULTS,
  loadMemoExerciseCategoryWeights,
  saveMemoExerciseCategoryWeights,
  loadMemoExerciseDefaultCategoryWeights,
  saveMemoExerciseDefaultCategoryWeights,
  resetMemoExerciseDefaultCategoryWeightsToHokudai,
  triggerVibration,
  copyTextToClipboard,
} from '../lib/memoExerciseStorage';
import {
  EXERCISE_REMOTE_APPLIED_EVENT,
  suppressExerciseSyncNotifications,
} from '../lib/exerciseSyncSignal';
import {
  MEMO_EXERCISE_SYSTEM_INSTRUCTIONS,
  SystemInstructionConfig,
} from '../lib/memoExerciseInstructions';
import { openAiStudioNewChat } from '../lib/aiStudioLink';

interface CategoryWeightSliderCardProps {
  priority: number;
  label: string;
  weight: number;
  referenceWeight: number; // In 'current' mode: defaultWeight. In 'defaults' mode: Hokudai standard default.
  referenceLabel: string;  // "初期値" or "北大標準"
  onWeightChange: (priority: number, newWeight: number) => void;
  mode: 'current' | 'default';
}

/**
 * Dedicated slider card for category weight in Mode B.
 * Implements smooth range slider with numerical value display, +/-0.1 step buttons,
 * and instant preset buttons (0除外, 1.0, 2.5, 初期値).
 */
function CategoryWeightSliderCard({
  priority,
  label,
  weight,
  referenceWeight,
  referenceLabel,
  onWeightChange,
  mode,
}: CategoryWeightSliderCardProps) {
  const isExcluded = weight <= 0;
  const isDiffFromReference = Math.abs(weight - referenceWeight) > 0.001;

  const handleSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    if (!isNaN(val)) {
      onWeightChange(priority, Math.round(val * 10) / 10);
    }
  };

  const handleStep = (delta: number) => {
    const nextVal = Math.max(0, Math.min(10, Math.round((weight + delta) * 10) / 10));
    onWeightChange(priority, nextVal);
  };

  return (
    <div
      className={`p-3.5 rounded-2xl border transition-all ${
        isExcluded
          ? 'bg-rose-50/70 border-rose-200'
          : isDiffFromReference
          ? 'bg-amber-50/50 border-amber-300 ring-1 ring-amber-200/70 shadow-2xs'
          : 'bg-slate-50/80 border-slate-200 hover:border-slate-300'
      }`}
    >
      {/* Category header & badge */}
      <div className="flex items-center justify-between gap-1 mb-1.5">
        <span className="text-xs font-black text-slate-800 truncate" title={label}>
          {priority}. {label}
        </span>
        {isExcluded ? (
          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-rose-600 text-white shrink-0 shadow-2xs">
            除外 (0.0)
          </span>
        ) : isDiffFromReference ? (
          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300/80 shrink-0">
            {mode === 'default' ? 'カスタム初期値' : '変更中'}
          </span>
        ) : (
          <span className="text-[10px] font-bold text-slate-500 shrink-0">
            {referenceLabel}通り
          </span>
        )}
      </div>

      {/* Main Numerical Display + Reference */}
      <div className="flex items-baseline justify-between mb-2">
        <div className="flex items-baseline gap-1">
          <span className={`text-2xl font-black tabular-nums tracking-tight ${isExcluded ? 'text-rose-600' : 'text-slate-900'}`}>
            {weight.toFixed(1)}
          </span>
          <span className="text-[11px] font-bold text-slate-500">倍率</span>
        </div>
        <span className="text-[11px] text-slate-500 font-bold tabular-nums">
          ({referenceLabel}: {referenceWeight.toFixed(1)})
        </span>
      </div>

      {/* Slider & Step Controls */}
      <div className="flex items-center gap-2 mb-2">
        <button
          type="button"
          onClick={() => handleStep(-0.1)}
          disabled={weight <= 0}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-30 text-slate-700 text-xs font-black shadow-2xs transition-all active:scale-95 shrink-0 cursor-pointer"
          title="-0.1"
          aria-label="-0.1"
        >
          -
        </button>

        <div className="relative flex-1 flex items-center">
          <input
            type="range"
            min="0"
            max="10"
            step="0.1"
            value={weight}
            onChange={handleSliderChange}
            className="w-full h-2.5 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-amber-600 focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={() => handleStep(0.1)}
          disabled={weight >= 10}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-30 text-slate-700 text-xs font-black shadow-2xs transition-all active:scale-95 shrink-0 cursor-pointer"
          title="+0.1"
          aria-label="+0.1"
        >
          +
        </button>
      </div>

      {/* Preset shortcut buttons */}
      <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-slate-100/90 text-[10px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onWeightChange(priority, 0)}
            className={`px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded font-bold transition-all cursor-pointer ${
              weight === 0
                ? 'bg-rose-600 text-white font-black'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            0 (除外)
          </button>
          <button
            type="button"
            onClick={() => onWeightChange(priority, 1.0)}
            className={`px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded font-bold transition-all cursor-pointer ${
              Math.abs(weight - 1.0) < 0.05
                ? 'bg-amber-600 text-white font-black'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            1.0
          </button>
          <button
            type="button"
            onClick={() => onWeightChange(priority, 2.5)}
            className={`px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded font-bold transition-all cursor-pointer ${
              Math.abs(weight - 2.5) < 0.05
                ? 'bg-amber-600 text-white font-black'
                : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
            }`}
          >
            2.5
          </button>
        </div>

        <button
          type="button"
          onClick={() => onWeightChange(priority, referenceWeight)}
          className="px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 transition-all cursor-pointer truncate"
          title={`${referenceLabel} (${referenceWeight.toFixed(1)}) に復元`}
        >
          {referenceLabel}
        </button>
      </div>
    </div>
  );
}

interface MemoExerciseTabProps {
  problems: MathProblem[];
  folders: ProblemFolder[];
  tags: string[];
  initialFilter?: MemoExerciseFilterOptions | null;
  onClearInitialFilter?: () => void;
  onOpenProblem: (id: string) => void;
  /** 問題がまだ無い時に問題一覧へ戻る入口（任意） */
  onGoToProblems?: () => void;
  onToggleFavorite?: (id: string) => void;
  onSetMasteryStatus?: (id: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (id: string) => void;
  correctionRecords?: CorrectionRecord[];
  onSaveCorrectionRecord?: (record: CorrectionRecord, photos: FilePayload[]) => Promise<CorrectionSaveResult>;
  /** 添削履歴は保管庫タブへ移動した。履歴を開く導線（問題指定つき／なし） */
  onOpenCorrectionVault?: (problemId?: string) => void;
  /** その問題の「次にどうする？」窓を開く（任意。v196〜） */
  onNextAction?: (problemId: string) => void;
  /** メモ演習の予約ボックスの中身（v140） */
  reservationItems?: ExerciseReservationItem[];
  /** 予約をセットに入れた時の消化（ボックスから消す） */
  onConsumeReservation?: (problemId: string) => void;
  /** 予約ボックスから1件外す */
  onRemoveReservation?: (itemId: string) => void;
  /** 予約ボックスの優先順位を押した順番で確定する（v334） */
  onSetReservationPriorities?: (orderedItemIds: string[]) => void;
}

export default function MemoExerciseTab({
  problems,
  folders,
  tags,
  initialFilter,
  onClearInitialFilter,
  onOpenProblem,
  onGoToProblems,
  onToggleFavorite,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  correctionRecords = [],
  onSaveCorrectionRecord,
  onOpenCorrectionVault,
  onNextAction,
  reservationItems = [],
  onConsumeReservation,
  onRemoveReservation,
  onSetReservationPriorities,
}: MemoExerciseTabProps) {
  // 1. Filter options (retains passed initialFilter if provided, else loads last saved filter)
  const [filter, setFilter] = useState<MemoExerciseFilterOptions>(() => {
    if (initialFilter) return initialFilter;
    return loadLastMemoExerciseFilter();
  });

  // Track if initial filter was applied from problem search screen
  const [appliedInitialFilterNotice, setAppliedInitialFilterNotice] = useState<boolean>(!!initialFilter);

  // If initialFilter prop updates from another tab, sync it into state
  useEffect(() => {
    if (initialFilter) {
      setFilter(initialFilter);
      setAppliedInitialFilterNotice(true);
      onClearInitialFilter?.();
    }
  }, [initialFilter, onClearInitialFilter]);

  // Persist filter whenever it changes
  useEffect(() => {
    saveLastMemoExerciseFilter(filter);
  }, [filter]);

  // UI state for filter drawer on mobile/iPad
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);

  // 3. Selection & Session state
  const [selectedProblemIds, setSelectedProblemIds] = useState<string[]>([]);
  const [isConfirmed, setIsConfirmed] = useState<boolean>(false);
  // 確定後の畳み（v310）: 予約ボックス・条件設定を別々に畳む。
  // まとめて畳むと条件設定まで巻き込んで消えるため（v281の1行畳みを分けた）。
  // 確定直後は畳んだ状態から始める。抽選方式・重みは畳まず常時表示（v311）。
  const [reservationFoldOpen, setReservationFoldOpen] = useState<boolean>(false);
  const [filterFoldOpen, setFilterFoldOpen] = useState<boolean>(false);
  
  // Master toggle: expand all 5 questions full text pre-confirmation
  const [isAllPreExpanded, setIsAllPreExpanded] = useState<boolean>(false);
  // Individual toggles for pre-confirmation
  const [expandedPreviewIds, setExpandedPreviewIds] = useState<Set<string>>(new Set());

  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Auto-dismiss action feedback message
  useEffect(() => {
    if (!actionFeedback) return;
    const timer = setTimeout(() => setActionFeedback(null), 3500);
    return () => clearTimeout(timer);
  }, [actionFeedback]);

  // ==========================================
  // Lottery Mode & Category Frequency Weights (Mode B)
  // ==========================================
  const [lotteryMode, setLotteryMode] = useState<MemoExerciseLotteryMode>(() => loadMemoExerciseLotteryMode());

  useEffect(() => {
    saveMemoExerciseLotteryMode(lotteryMode);
  }, [lotteryMode]);

  // User-customizable field weights for Mode B (current exercise weights)
  const [categoryWeights, setCategoryWeights] = useState<Record<number, number>>(() =>
    loadMemoExerciseCategoryWeights()
  );

  // User-customizable baseline default weights (saved defaults)
  const [defaultCategoryWeights, setDefaultCategoryWeights] = useState<Record<number, number>>(() =>
    loadMemoExerciseDefaultCategoryWeights()
  );

  const [isWeightsSettingsOpen, setIsWeightsSettingsOpen] = useState<boolean>(false);
  const [weightsTab, setWeightsTab] = useState<'current' | 'defaults'>('current');

  useEffect(() => {
    saveMemoExerciseCategoryWeights(categoryWeights);
  }, [categoryWeights]);

  useEffect(() => {
    saveMemoExerciseDefaultCategoryWeights(defaultCategoryWeights);
  }, [defaultCategoryWeights]);

  // True if all category weights are 0 (lottery is impossible in Mode B)
  const isAllWeightsZero = useMemo(() => {
    return Object.values(categoryWeights).every((w) => (w ?? 0) <= 0);
  }, [categoryWeights]);

  // True if any current weight is different from user's custom default
  const isCurrentDiffFromDefault = useMemo(() => {
    return Object.entries(defaultCategoryWeights).some(
      ([cat, defVal]) => Math.abs((categoryWeights[Number(cat)] ?? defVal) - defVal) > 0.001
    );
  }, [categoryWeights, defaultCategoryWeights]);

  // True if user's custom default is different from factory Hokudai standard
  const isDefaultDiffFromHokudai = useMemo(() => {
    return Object.entries(HOKUDAI_CATEGORY_WEIGHT_DEFAULTS).some(
      ([cat, hokVal]) => Math.abs((defaultCategoryWeights[Number(cat)] ?? hokVal) - hokVal) > 0.001
    );
  }, [defaultCategoryWeights]);

  // True if any current weight is different from factory Hokudai standard
  const isCustomizedWeights = useMemo(() => {
    return Object.entries(HOKUDAI_CATEGORY_WEIGHT_DEFAULTS).some(
      ([cat, defVal]) => Math.abs((categoryWeights[Number(cat)] ?? defVal) - defVal) > 0.001
    );
  }, [categoryWeights]);

  // Handler to commit a validated current category weight
  const handleCommitWeight = useCallback((categoryPriority: number, weight: number) => {
    setCategoryWeights((prev) => {
      if (prev[categoryPriority] === weight) return prev;
      return {
        ...prev,
        [categoryPriority]: weight,
      };
    });
  }, []);

  // Handler to commit a validated default category weight
  const handleCommitDefaultWeight = useCallback((categoryPriority: number, weight: number) => {
    setDefaultCategoryWeights((prev) => {
      if (prev[categoryPriority] === weight) return prev;
      return {
        ...prev,
        [categoryPriority]: weight,
      };
    });
  }, []);

  // Handler to reset current weights to user's saved defaults
  const handleResetWeightsToDefault = useCallback(() => {
    setCategoryWeights({ ...defaultCategoryWeights });
    setActionFeedback('出題頻度の重みを保存された初期値に戻しました。');
  }, [defaultCategoryWeights]);

  // Handler to save current exercise weights as new defaults
  const handleSaveCurrentAsDefault = useCallback(() => {
    setDefaultCategoryWeights({ ...categoryWeights });
    setActionFeedback('現在の重みを新しい初期値（デフォルト設定）として保存しました。');
  }, [categoryWeights]);

  // Handler to reset custom defaults back to Hokudai standards
  const handleResetDefaultWeightsToHokudai = useCallback(() => {
    const hokudai = resetMemoExerciseDefaultCategoryWeightsToHokudai();
    setDefaultCategoryWeights({ ...hokudai });
    setActionFeedback('初期値を理科の標準配分（3.5, 3.0, 2.5...）に戻しました。');
  }, []);

  // Handler to immediately apply default weights to current exercise weights
  const handleApplyDefaultsToCurrent = useCallback(() => {
    setCategoryWeights({ ...defaultCategoryWeights });
    setWeightsTab('current');
    setActionFeedback('初期値を現在の出題重みに適用しました。');
  }, [defaultCategoryWeights]);

  // ==========================================
  // System Instruction Modal & Copy States
  // ==========================================
  const [isPromptModalOpen, setIsPromptModalOpen] = useState<boolean>(false);
  const [isReorderModalOpen, setIsReorderModalOpen] = useState<boolean>(false);
  const [isCorrectionModalOpen, setIsCorrectionModalOpen] = useState<boolean>(false);
  // 取り込み画面をAPI添削モードで開くか（v325）。「添削結果を取り込む」は従来通り貼り付け。
  const [correctionModalApiMode, setCorrectionModalApiMode] = useState<boolean>(false);

  // Correction records shown in this tab (memo-exercise only)
  const memoCorrectionRecords = useMemo(
    () => correctionRecords.filter((r) => r.kind === 'memo-exercise'),
    [correctionRecords]
  );

  // Latest memo-exercise correction record per problem (for the per-card
  // 「添削履歴を見る」 jump buttons). Records are ordered newest-first.
  const latestCorrectionByProblem = useMemo(() => {
    const map = new Map<string, CorrectionRecord>();
    const sorted = [...memoCorrectionRecords].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    for (const rec of sorted) {
      for (const pid of rec.problemIds) {
        if (!map.has(pid)) map.set(pid, rec);
      }
    }
    return map;
  }, [memoCorrectionRecords]);

  // メモ済みの判定（v324）: メモ演習の添削履歴に含まれる問題だけが「メモ済み」。
  // 手動印は廃止したので、「添削履歴を見る」が出る問題とメモ済みが必ず一致する。
  const memoCorrectionProblemIds = useMemo(
    () => new Set(latestCorrectionByProblem.keys()),
    [latestCorrectionByProblem]
  );

  // Card button: 添削履歴は保管庫タブへ移動したので、タブ遷移と対象セクションへの
  // フォーカスは App 側（保管庫タブ）に任せる。
  const handleJumpToCorrection = useCallback(
    (problemId: string) => {
      if (!latestCorrectionByProblem.has(problemId)) return;
      onOpenCorrectionVault?.(problemId);
    },
    [latestCorrectionByProblem, onOpenCorrectionVault]
  );

  // Floating back-to-top button visibility (shown once the page is scrolled down)
  const [showBackToTop, setShowBackToTop] = useState<boolean>(false);
  useEffect(() => {
    const onScroll = () => setShowBackToTop(window.scrollY > 600);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const [activePromptId, setActivePromptId] = useState<string>(MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0].id);
  const [copiedPromptFeedback, setCopiedPromptFeedback] = useState<boolean>(false);
  const [isCopyingProblems, setIsCopyingProblems] = useState<boolean>(false);
  const [copiedProblemsFeedback, setCopiedProblemsFeedback] = useState<boolean>(false);

  // Active coach object
  const selectedCoach = useMemo(() => {
    return (
      MEMO_EXERCISE_SYSTEM_INSTRUCTIONS.find((c) => c.id === activePromptId) ||
      MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0]
    );
  }, [activePromptId]);

  // ==========================================
  // Timer State & Wall-Clock Accuracy (Zero Audio, Pop-up + Vibration)
  // ==========================================
  const [timerDurationMinutes, setTimerDurationMinutes] = useState<MemoExerciseTimerDuration>(() => {
    const saved = loadMemoExerciseTimerState();
    return saved.durationMinutes;
  });
  const [timerRemainingSeconds, setTimerRemainingSeconds] = useState<number>(() => {
    const saved = loadMemoExerciseTimerState();
    return saved.remainingSeconds;
  });
  const [timerStatus, setTimerStatus] = useState<'idle' | 'running' | 'paused' | 'completed'>(() => {
    const saved = loadMemoExerciseTimerState();
    return saved.status;
  });
  const [timerTargetEndTime, setTimerTargetEndTime] = useState<number | null>(() => {
    const saved = loadMemoExerciseTimerState();
    return saved.targetEndTime;
  });
  const [showTimeUpModal, setShowTimeUpModal] = useState<boolean>(false);

  // Ref to hold interval timer and prevent duplicate completion notifications
  const timerIntervalRef = useRef<number | null>(null);
  const hasNotifiedCompletionRef = useRef<boolean>(false);

  // Persist timer state whenever key states change
  useEffect(() => {
    const state: MemoExerciseTimerState = {
      durationMinutes: timerDurationMinutes,
      remainingSeconds: timerRemainingSeconds,
      status: timerStatus,
      targetEndTime: timerTargetEndTime,
    };
    saveMemoExerciseTimerState(state);
  }, [timerDurationMinutes, timerRemainingSeconds, timerStatus, timerTargetEndTime]);

  // 他端末から新しい演習状態が届いたら、localStorage から再読込する
  // （App 側が「リモートが新しいセクションだけ」書き戻してから通知する）
  useEffect(() => {
    const handler = () => {
      suppressExerciseSyncNotifications(3000);
      const savedSession = loadActiveMemoExerciseSession();
      sessionRestoredRef.current = true;
      if (savedSession && savedSession.problemIds.length > 0) {
        setSelectedProblemIds(savedSession.problemIds);
        setIsConfirmed(!!savedSession.isConfirmed);
        if (savedSession.filterSnapshot) {
          setFilter({ ...DEFAULT_MEMO_EXERCISE_FILTER, ...savedSession.filterSnapshot });
        }
      } else {
        setSelectedProblemIds([]);
        setIsConfirmed(false);
      }
      const savedTimer = loadMemoExerciseTimerState();
      setTimerDurationMinutes(savedTimer.durationMinutes);
      setTimerRemainingSeconds(savedTimer.remainingSeconds);
      setTimerStatus(savedTimer.status);
      setTimerTargetEndTime(savedTimer.targetEndTime);
      hasNotifiedCompletionRef.current = savedTimer.status === 'completed';
      setShowTimeUpModal(false);
    };
    window.addEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    return () => window.removeEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Background/resume wake check: if status became completed while tab was backgrounded
  useEffect(() => {
    if (timerStatus === 'completed' && !hasNotifiedCompletionRef.current) {
      hasNotifiedCompletionRef.current = true;
      setShowTimeUpModal(true);
      triggerVibration();
    }
  }, [timerStatus]);

  // Ticking effect using wall-clock calculation to prevent drift and tab-switch freezing
  useEffect(() => {
    if (timerStatus === 'running' && timerTargetEndTime) {
      const tick = () => {
        const now = Date.now();
        const diff = Math.max(0, Math.round((timerTargetEndTime - now) / 1000));
        // v275: 秒が変わった時だけ再描画する（500msごとのタブ全体再描画を止める）
        setTimerRemainingSeconds((prev) => (prev === diff ? prev : diff));

        if (diff <= 0) {
          setTimerStatus('completed');
          setTimerTargetEndTime(null);
          if (!hasNotifiedCompletionRef.current) {
            hasNotifiedCompletionRef.current = true;
            setShowTimeUpModal(true);
            triggerVibration();
          }
          if (timerIntervalRef.current) {
            clearInterval(timerIntervalRef.current);
            timerIntervalRef.current = null;
          }
        }
      };

      // Immediate tick and recurring interval
      tick();
      timerIntervalRef.current = window.setInterval(tick, 250);

      return () => {
        if (timerIntervalRef.current) {
          clearInterval(timerIntervalRef.current);
          timerIntervalRef.current = null;
        }
      };
    } else {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    }
  }, [timerStatus, timerTargetEndTime]);

  // Timer Handlers
  const handleSelectDuration = useCallback((minutes: MemoExerciseTimerDuration) => {
    setTimerDurationMinutes(minutes);
    hasNotifiedCompletionRef.current = false;
    if (timerStatus === 'idle' || timerStatus === 'completed') {
      setTimerRemainingSeconds(minutes * 60);
      setTimerStatus('idle');
      setTimerTargetEndTime(null);
    } else if (timerStatus === 'paused') {
      setTimerRemainingSeconds(minutes * 60);
      setTimerStatus('idle');
      setTimerTargetEndTime(null);
    }
  }, [timerStatus]);

  const handleStartTimer = useCallback(() => {
    hasNotifiedCompletionRef.current = false;
    const durationSec = timerRemainingSeconds > 0 ? timerRemainingSeconds : timerDurationMinutes * 60;
    const targetEnd = Date.now() + durationSec * 1000;
    setTimerTargetEndTime(targetEnd);
    setTimerStatus('running');
    setShowTimeUpModal(false);
  }, [timerRemainingSeconds, timerDurationMinutes]);

  const handlePauseTimer = useCallback(() => {
    if (timerTargetEndTime) {
      const left = Math.max(0, Math.round((timerTargetEndTime - Date.now()) / 1000));
      setTimerRemainingSeconds(left);
    }
    setTimerTargetEndTime(null);
    setTimerStatus('paused');
  }, [timerTargetEndTime]);

  const handleResetTimer = useCallback(() => {
    hasNotifiedCompletionRef.current = false;
    setTimerStatus('idle');
    setTimerRemainingSeconds(timerDurationMinutes * 60);
    setTimerTargetEndTime(null);
    setShowTimeUpModal(false);
  }, [timerDurationMinutes]);

  // 4. Candidate problems matching current filter
  const candidateProblems = useMemo(() => {
    return filterMemoExerciseCandidates(problems, filter, memoCorrectionProblemIds);
  }, [problems, filter, memoCorrectionProblemIds]);

  // 除外の仕組みは廃止（v179・ユーザー決定）。抽選系の引数は常に空で固定する。
  const excludedSet = useMemo(() => new Set<string>(), []);

  // 5. Restore active session from storage on initial mount if available and valid
  const sessionRestoredRef = useRef(false);
  useEffect(() => {
    if (sessionRestoredRef.current) return;
    const savedSession = loadActiveMemoExerciseSession();
    if (savedSession && Array.isArray(savedSession.problemIds) && savedSession.problemIds.length > 0) {
      // Verify problems still exist in library
      const existingIds = savedSession.problemIds.filter((id) => problems.some((p) => p.id === id));
      if (existingIds.length > 0) {
        sessionRestoredRef.current = true;
        setSelectedProblemIds(existingIds);
        setIsConfirmed(!!savedSession.isConfirmed);
        return;
      }
    }

    // Otherwise, perform initial draw with lottery mode
    if (candidateProblems.length > 0 && selectedProblemIds.length === 0) {
      sessionRestoredRef.current = true;
      const drawn = drawMemoExerciseProblems(candidateProblems, lotteryMode, filter.tags, 5, new Set(), categoryWeights);
      setSelectedProblemIds(drawn.map((p) => p.id));
    }
  }, [problems, candidateProblems, lotteryMode, filter.tags, categoryWeights, selectedProblemIds.length]); // Run once on initial load

  // Persist active session when selection or confirmation changes
  useEffect(() => {
    if (selectedProblemIds.length > 0) {
      const session: MemoExerciseSession = {
        id: 'current',
        createdAt: new Date().toISOString(),
        isConfirmed,
        problemIds: selectedProblemIds,
        excludedProblemIds: [],
        filterSnapshot: filter,
      };
      saveActiveMemoExerciseSession(session);
    }
  }, [selectedProblemIds, isConfirmed, filter]);

  // Current problem objects for the selected IDs in order
  const selectedProblems = useMemo(() => {
    const map = new Map(problems.map((p) => [p.id, p]));
    return selectedProblemIds.map((id) => map.get(id)).filter((p): p is MathProblem => !!p);
  }, [problems, selectedProblemIds]);

  // v331: 各問の手書きメモ (端末内保存) と AI Studio へのコピー
  // v337: 手書き画面のタイマーは演習タイマーと同じ表示にする
  const handwriting = useExerciseHandwriting('memo-exercise', selectedProblems, {
    text: formatTimerDigital(timerRemainingSeconds),
    subLabel: timerStatus === 'running' ? '演習中' : timerStatus === 'paused' ? '一時停止' : timerStatus === 'completed' ? '時間終了' : `${timerDurationMinutes}分`,
    running: timerStatus === 'running',
    alert: timerStatus === 'completed' || (timerStatus === 'running' && timerRemainingSeconds <= 120),
    // v340: 手書き画面から一時停止・再開・開始できる (時間終了後は出さない)
    onToggle: timerStatus === 'completed'
      ? undefined
      : () => { if (timerStatus === 'running') handlePauseTimer(); else handleStartTimer(); },
  });

  // 予約ボックスから取りに行く（v140）: 確定前だけ。今のセットへ入れ、
  // 入れた予約はボックスから消える。満杯の時は勝手に追い出さず案内する。
  const handleTakeReservation = useCallback(
    (item: ExerciseReservationItem) => {
      if (isConfirmed) {
        setActionFeedback('確定した後はセットに入れられません。新しい演習を始めてから取りに行ってください。');
        return;
      }
      if (selectedProblemIds.includes(item.problemId)) {
        onConsumeReservation?.(item.problemId);
        setActionFeedback('その問題はもうセットに入っていたので、予約ボックスから外しました。');
        return;
      }
      if (selectedProblemIds.length >= 5) {
        setActionFeedback('セットが5問埋まっています。その問題の「別の問題に変える」を押すと、予約ボックスから入れ替えられます。');
        return;
      }
      setSelectedProblemIds((prev) => [...prev, item.problemId]);
      onConsumeReservation?.(item.problemId);
      setActionFeedback('予約ボックスからセットに入れました。');
    },
    [isConfirmed, selectedProblemIds, onConsumeReservation]
  );

  // ==========================================
  // Action Handlers
  // ==========================================

  // Lottery mode selection handler
  const handleSelectLotteryMode = useCallback(
    (mode: MemoExerciseLotteryMode) => {
      setLotteryMode(mode);
      if (!isConfirmed && candidateProblems.length > 0) {
        const drawn = drawMemoExerciseProblems(candidateProblems, mode, filter.tags, 5, excludedSet, categoryWeights);
        if (drawn.length > 0) {
          setSelectedProblemIds(drawn.map((p) => p.id));
          setActionFeedback(
            mode === 'coverage'
              ? '抽選モードを「A: 分野網羅型」に切り替え、5問を再選定しました。'
              : '抽選モードを「B: 出題頻度反映型」に切り替え、5問を再選定しました。'
          );
        } else if (mode === 'frequency' && isAllWeightsZero) {
          setActionFeedback('全項目の重みが0のため、出題頻度反映型での抽選ができません。「重みを初期値に戻す」を実行してください。');
        }
      }
    },
    [isConfirmed, candidateProblems, filter.tags, excludedSet, categoryWeights, isAllWeightsZero]
  );

  // Full Redraw of 5 problems using current lottery mode
  const handleFullRedraw = useCallback(() => {
    if (isConfirmed) return;
    // 予約ボックス優先（v189・ユーザー決定、v232でランダム化）：今の条件に合う予約の中から
    // ランダムに最大5問を先に入れ、残りを抽選で埋める
    const reservedFirst = pickReservedProblemsRandomly(reservationItems, candidateProblems, 5);
    const reservedIds = new Set(reservedFirst.map((p) => p.id));
    const remainingCount = 5 - reservedFirst.length;
    const drawn =
      remainingCount > 0
        ? drawMemoExerciseProblems(
            candidateProblems,
            lotteryMode,
            filter.tags,
            remainingCount,
            new Set([...excludedSet, ...reservedIds]),
            categoryWeights
          )
        : [];
    const combined = [...reservedFirst, ...drawn];
    if (combined.length === 0) {
      if (lotteryMode === 'frequency' && isAllWeightsZero) {
        setActionFeedback('すべての分野の重みが0のため、出題頻度反映型での抽選ができません。「重みを初期値に戻す」を実行してください。');
      } else {
        setActionFeedback('現在の条件に一致する問題がありません。');
      }
      return;
    }
    setSelectedProblemIds(combined.map((p) => p.id));
    reservedFirst.forEach((p) => onConsumeReservation?.(p.id));
    setActionFeedback(
      `5問を再抽選しました（モード: ${lotteryMode === 'coverage' ? 'A:分野網羅型' : 'B:出題頻度反映型'}、対象候補: ${candidateProblems.length}問${reservedFirst.length > 0 ? `、うち予約ボックスから${reservedFirst.length}問` : ''}）`
    );
  }, [candidateProblems, excludedSet, isConfirmed, lotteryMode, filter.tags, categoryWeights, isAllWeightsZero, reservationItems, onConsumeReservation]);

  // Swap a single problem with another candidate respecting the active lottery mode
  const handleSwapProblem = useCallback(
    (targetId: string, index: number) => {
      if (isConfirmed) return;
      // 予約ボックスに問題があれば、まずそこから入れる（v179・ユーザー決定、v232でランダム化）。
      // まだセットに入っていない予約の中からランダムに1問を使う。
      const reservedId = pickReservedProblemIdForSwap(reservationItems, selectedProblemIds, problems);
      if (reservedId) {
        const next = [...selectedProblemIds];
        next[index] = reservedId;
        setSelectedProblemIds(next);
        onConsumeReservation?.(reservedId);
        setActionFeedback(`第${index + 1}問を、予約ボックスの問題に入れ替えました。`);
        return;
      }
      const replacement = swapSingleProblemWithMode(
        candidateProblems,
        selectedProblemIds,
        targetId,
        excludedSet,
        lotteryMode,
        filter.tags,
        categoryWeights
      );

      if (!replacement) {
        setActionFeedback('他に交換可能な候補問題がありません（すべて選択中です）。');
        return;
      }

      const next = [...selectedProblemIds];
      next[index] = replacement.id;
      setSelectedProblemIds(next);
      setActionFeedback(`第${index + 1}問を別の問題に入れ替えました（他の4問は維持）。`);
    },
    [candidateProblems, selectedProblemIds, excludedSet, isConfirmed, lotteryMode, filter.tags, categoryWeights, reservationItems, problems, onConsumeReservation]
  );

  // One-tap copy: 5 confirmed problems full text + breakthrough
  const handleCopyFiveProblems = useCallback(async () => {
    if (selectedProblems.length === 0) {
      setActionFeedback('コピー対象の問題がありません。');
      return;
    }
    setIsCopyingProblems(true);
    const markdown = formatProblemsForAiStudio(selectedProblems);
    const success = await copyTextToClipboard(markdown);
    setIsCopyingProblems(false);

    if (success) {
      setCopiedProblemsFeedback(true);
      setTimeout(() => setCopiedProblemsFeedback(false), 3000);
      setActionFeedback('5問の問題文全文と読み始めをMarkdown形式でコピーしました！');
    } else {
      setActionFeedback('クリップボードへのコピーに失敗しました。');
    }
  }, [selectedProblems]);

  // Copy System Instruction
  const handleCopySystemInstruction = useCallback(async (instructionText: string) => {
    const success = await copyTextToClipboard(instructionText);
    if (success) {
      setCopiedPromptFeedback(true);
      setTimeout(() => setCopiedPromptFeedback(false), 3000);
      setActionFeedback('System Instruction をクリップボードにコピーしました！');
    } else {
      setActionFeedback('コピーに失敗しました。');
    }
  }, []);

  // Confirm / Lock the 5 questions
  const handleConfirmSet = useCallback(() => {
    if (selectedProblemIds.length === 0) {
      setActionFeedback('問題が選択されていません。');
      return;
    }
    setIsConfirmed(true);
    setReservationFoldOpen(false);
    setFilterFoldOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setActionFeedback('5問の演習セットを確定しました！タイマーを開始して読み始めと手順を考えましょう。');
  }, [selectedProblemIds]);

  // Unlock / Edit set again
  const handleUnlockSet = useCallback(() => {
    setIsConfirmed(false);
    setReservationFoldOpen(false);
    setFilterFoldOpen(false);
    setActionFeedback('確定を解除しました。入れ替えが可能です。');
  }, []);

  // Toggle problem preview expand/collapse for single card
  const togglePreview = useCallback((id: string) => {
    setExpandedPreviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  // Toggle master 5-questions expansion pre-confirmation
  const handleToggleAllPreExpanded = useCallback(() => {
    setIsAllPreExpanded((prev) => !prev);
  }, []);

  // Filter setters
  const updateFilter = useCallback((patch: Partial<MemoExerciseFilterOptions>) => {
    setFilter((prev) => ({ ...prev, ...patch }));
  }, []);

  // Multi-folder toggle handler (OR condition)
  const handleToggleFolderId = useCallback((folderId: string) => {
    setFilter((prev) => {
      const current = prev.folderIds || [];
      const next = current.includes(folderId)
        ? current.filter((id) => id !== folderId)
        : [...current, folderId];
      return { ...prev, folderIds: next };
    });
  }, []);

  const handleClearAllFolders = useCallback(() => {
    setFilter((prev) => ({ ...prev, folderIds: [] }));
  }, []);

  // 選定画面の条件1行要約（v366）: 設定中の条件だけを並べ、無ければ「条件：なし」
  const filterSummaryParts: string[] = [];
  if (filter.keyword.trim()) filterSummaryParts.push(`キーワード「${filter.keyword.trim()}」`);
  if (filter.tags.length > 0) filterSummaryParts.push(`分野${filter.tags.join('・')}`);
  if (filter.folderIds.length > 0) {
    filterSummaryParts.push(
      `フォルダ${filter.folderIds
        .map((id) => (id === 'uncategorized' ? '未分類のみ' : folders.find((f) => f.id === id)?.name || id))
        .join('・')}`,
    );
  }
  if (filter.memoFilter === 'memoDone') filterSummaryParts.push('設計図済みのみ');
  if (filter.memoFilter === 'unmemo') filterSummaryParts.push('未設計図のみ');
  if (filter.excludeMemoDone) filterSummaryParts.push('設計図済み除外');
  if (filter.masteryFilter === 'unattempted') filterSummaryParts.push('未挑戦のみ');
  if (filter.masteryFilter === 'failed') filterSummaryParts.push('要復習のみ');
  if (filter.masteryFilter === 'mastered') filterSummaryParts.push('できたのみ');
  if (filter.onlyWeak) filterSummaryParts.push('苦手のみ');
  if (filter.onlyFavorites) filterSummaryParts.push('お気に入りのみ');
  const filterSummary = filterSummaryParts.length > 0 ? `条件：${filterSummaryParts.join('・')}` : '条件：なし';

  return (
    <div className="flex-1 w-full p-3 sm:p-5 md:p-6 space-y-4 md:space-y-6">
      {/* Persistent Floating Timer (Always visible in top right while viewing 5 problems) */}
      {selectedProblems.length > 0 && (
        <aside
          aria-label="演習タイマー常時表示"
          style={{ right: 'max(env(safe-area-inset-right, 0px) + 0.75rem, 0.75rem)' }}
          className={`fixed z-35 top-[calc(env(safe-area-inset-top,0px)+5.1rem)] sm:top-[calc(env(safe-area-inset-top,0px)+5.25rem)] landscape:top-[calc(env(safe-area-inset-top,0px)+3.25rem)] bg-slate-900/95 hover:bg-slate-900 text-white backdrop-blur-md rounded-2xl border shadow-xl px-2.5 sm:px-3 py-1.5 transition-all duration-200 flex items-center gap-2 select-none print:hidden ${
            timerStatus === 'running'
              ? timerRemainingSeconds <= 120
                ? 'border-rose-500/80 ring-2 ring-rose-500/40 shadow-rose-950/40'
                : 'border-emerald-500/60 shadow-emerald-950/30'
              : timerStatus === 'paused'
              ? 'border-amber-500/70 shadow-amber-950/30'
              : timerStatus === 'completed'
              ? 'border-rose-500 shadow-rose-950/40'
              : 'border-slate-700/80'
          }`}
        >
          {/* Status Indicator Icon */}
          <div className="flex items-center">
            {timerStatus === 'running' ? (
              <Timer
                className={`w-4 h-4 ${
                  timerRemainingSeconds <= 120
                    ? 'text-rose-400 animate-bounce'
                    : 'text-emerald-400 animate-pulse'
                }`}
              />
            ) : timerStatus === 'paused' ? (
              <Pause className="w-4 h-4 text-amber-400" />
            ) : timerStatus === 'completed' ? (
              <Bell className="w-4 h-4 text-rose-400 animate-pulse" />
            ) : (
              <Timer className="w-4 h-4 text-slate-500" />
            )}
          </div>

          {/* Digital Time & Status Label (Click to scroll to top controller) */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-baseline gap-1.5 cursor-pointer text-left focus:outline-none group"
            title="タップでタイマー設定（画面上部）へ移動"
          >
            <span
              className={`font-mono font-black text-sm sm:text-base tracking-wider transition-colors ${
                timerStatus === 'running'
                  ? timerRemainingSeconds <= 120
                    ? 'text-rose-300 animate-pulse'
                    : 'text-emerald-300'
                  : timerStatus === 'paused'
                  ? 'text-amber-300'
                  : timerStatus === 'completed'
                  ? 'text-rose-400'
                  : 'text-slate-100'
              }`}
            >
              {formatTimerDigital(timerRemainingSeconds)}
            </span>
            <span
              className={`text-[9.5px] font-black px-1.5 py-0.2 rounded leading-tight ${
                timerStatus === 'running'
                  ? timerRemainingSeconds <= 120
                    ? 'bg-rose-500/25 text-rose-300'
                    : 'bg-emerald-500/25 text-emerald-300'
                  : timerStatus === 'paused'
                  ? 'bg-amber-500/25 text-amber-300'
                  : timerStatus === 'completed'
                  ? 'bg-rose-500/25 text-rose-300'
                  : 'bg-slate-800 text-slate-400'
              }`}
            >
              {timerStatus === 'running'
                ? '演習中'
                : timerStatus === 'paused'
                ? '一時停止'
                : timerStatus === 'completed'
                ? '時間終了'
                : `${timerDurationMinutes}分`}
            </span>
          </button>

          {/* Quick Action Buttons (Play / Pause / Reset) */}
          <div className="flex items-center gap-1 pl-1 border-l border-slate-700/80">
            {timerStatus === 'running' ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePauseTimer();
                }}
                className="p-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/40 text-amber-300 hover:text-amber-100 transition-all cursor-pointer active:scale-95"
                title="タイマーを一時停止"
                aria-label="タイマーを一時停止"
              >
                <Pause className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleStartTimer();
                }}
                className="p-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/40 text-emerald-300 hover:text-emerald-100 transition-all cursor-pointer active:scale-95"
                title={timerStatus === 'paused' ? 'タイマーを再開' : '演習を開始'}
                aria-label={timerStatus === 'paused' ? 'タイマーを再開' : '演習を開始'}
              >
                <Play className="w-3.5 h-3.5 fill-current" />
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleResetTimer();
              }}
              className="p-1 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800 transition-all cursor-pointer active:scale-95"
              title="タイマーをリセット"
              aria-label="タイマーをリセット"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>
        </aside>
      )}

      {/* Floating Back-to-Top (same bottom-right spot as the old history toggle,
          which was removed: the user returns UP from the history, not down to it) */}
      {showBackToTop && !isCorrectionModalOpen && (
        <button
          type="button"
          data-testid="correction-back-to-top"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          style={{
            right: 'max(env(safe-area-inset-right, 0px) + 0.75rem, 0.75rem)',
            bottom: 'calc(64px + env(safe-area-inset-bottom, 0px) + 1.5rem)',
          }}
          className="fixed z-40 min-h-[44px] px-4 py-2.5 rounded-full bg-slate-900/95 hover:bg-slate-900 text-white text-xs font-black shadow-xl border border-slate-700/80 backdrop-blur-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 select-none print:hidden"
          title="画面の一番上（演習問題）に戻ります"
          aria-label="一番上に戻る"
        >
          <ArrowUp className="w-4 h-4" />
          <span>一番上へ</span>
        </button>
      )}

      {/* 1. Header Banner & Integrated 15/20 min Timer */}
      <div className="bg-amber-600 rounded-2xl px-3.5 py-2.5 text-white shadow-md relative overflow-hidden">
        <div className={`relative z-10 flex flex-wrap items-center gap-x-3 gap-y-2 ${isConfirmed ? 'justify-center' : 'justify-between'}`}>
          {/* Title & count on one line; description removed (v366) */}
          <div className="flex items-center gap-2 min-w-0">
            <span className="bg-white/90 rounded-xl p-1 shrink-0"><PixelIcon name="memoExercise" size={24} /></span>
            <h2 className="text-base font-black tracking-tight truncate">設計図演習（15・20分）</h2>
            <span className="text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full bg-white/25 text-amber-100 border border-white/20 shrink-0">
              {isConfirmed ? '演習中（確定済み）' : '5問選定中'}
            </span>
            <span className="text-xs font-bold text-amber-100 shrink-0">
              {selectedProblems.length}問 ・ 該当{candidateProblems.length}問
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsPromptModalOpen(true)}
            className="ml-auto inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white/20 hover:bg-white/30 text-white text-[11px] font-bold transition-all cursor-pointer backdrop-blur-xs border border-white/20 active:scale-95 shadow-2xs shrink-0"
            title="Google AI Studio添削用のSystem Instruction（4種類）を開いて確認・コピーします"
          >
            <Bot className="w-3.5 h-3.5 text-amber-200" />
            <span>🤖 添削用 System Instruction</span>
          </button>

          {/* Right: Master 3/15/20 min Timer Controller (Zero Audio, Pop-up + Vibration) */}
          <div className={`bg-black/35 backdrop-blur-md border border-white/25 rounded-2xl shadow-xl flex flex-col sm:flex-row sm:items-center gap-3 ${isConfirmed ? 'w-full justify-center p-4 sm:p-5' : 'shrink-0 p-2.5 sm:p-3'}`}>
            {/* Digital Timer Display & Duration Selector */}
            <div className="flex items-center justify-between sm:justify-start gap-3">
              {/* 3m / 15m / 20m Duration Selector */}
              <div className="inline-flex rounded-xl bg-white/15 p-0.5 border border-white/20 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => handleSelectDuration(3)}
                  className={`px-2.5 sm:px-3 py-1.5 min-h-[44px] rounded-lg transition-all cursor-pointer ${
                    timerDurationMinutes === 3
                      ? 'bg-white text-amber-950 font-black shadow-2xs'
                      : 'text-amber-100 hover:text-white'
                  }`}
                  title="3分制限に設定"
                >
                  3分
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDuration(15)}
                  className={`px-2.5 sm:px-3 py-1.5 min-h-[44px] rounded-lg transition-all cursor-pointer ${
                    timerDurationMinutes === 15
                      ? 'bg-white text-amber-950 font-black shadow-2xs'
                      : 'text-amber-100 hover:text-white'
                  }`}
                  title="15分制限に設定"
                >
                  15分
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectDuration(20)}
                  className={`px-2.5 sm:px-3 py-1.5 min-h-[44px] rounded-lg transition-all cursor-pointer ${
                    timerDurationMinutes === 20
                      ? 'bg-white text-amber-950 font-black shadow-2xs'
                      : 'text-amber-100 hover:text-white'
                  }`}
                  title="20分制限に設定"
                >
                  20分
                </button>
              </div>

              {/* Big Digital Clock */}
              <div className="flex items-baseline gap-1.5">
                <span
                  className={`${isConfirmed ? 'text-5xl sm:text-6xl' : 'text-2xl sm:text-3xl'} font-mono font-black tracking-wider transition-colors ${
                    timerStatus === 'running'
                      ? timerRemainingSeconds <= 120
                        ? 'text-rose-300 animate-pulse'
                        : 'text-emerald-300'
                      : timerStatus === 'completed'
                      ? 'text-rose-400 font-black'
                      : 'text-white'
                  }`}
                >
                  {formatTimerDigital(timerRemainingSeconds)}
                </span>
                <span className="text-[10px] font-bold text-amber-200 uppercase tracking-wider">
                  {timerStatus === 'running'
                    ? '測定中'
                    : timerStatus === 'paused'
                    ? '一時停止'
                    : timerStatus === 'completed'
                    ? '時間終了'
                    : '待機中'}
                </span>
              </div>
            </div>

            {/* Timer Action Buttons (Start, Pause, Reset) - Zero audio */}
            <div className="flex items-center gap-1.5">
              {timerStatus === 'running' ? (
                <button
                  type="button"
                  onClick={handlePauseTimer}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-extrabold text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Pause className="w-4 h-4 fill-current" />
                  <span>一時停止</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartTimer}
                  className="px-4 py-2 min-h-[44px] rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs transition-all shadow-md flex items-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{timerStatus === 'paused' ? '再開' : '演習開始'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleResetTimer}
                className="p-2 min-h-[44px] min-w-[44px] rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all cursor-pointer flex items-center justify-center active:scale-95"
                title="タイマーをリセット" aria-label="タイマーをリセット"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Notice if search filter was carried over from problem list */}
        {appliedInitialFilterNotice && (
          <div className="mt-3.5 pt-3 border-t border-white/20 flex items-center justify-between gap-2 text-xs text-amber-100">
            <span className="flex items-center gap-1.5 font-bold">
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
              <span>問題検索画面の絞り込み条件（キーワード・分野・フォルダ等）を引き継ぎました。</span>
            </span>
            <button
              type="button"
              onClick={() => setAppliedInitialFilterNotice(false)}
              className="text-white hover:text-amber-200 underline text-[11px] font-bold cursor-pointer"
            >
              閉じる
            </button>
          </div>
        )}
      </div>

      {/* 予約ボックス（メモ演習用）: 取りに行くまで演習には入らない。
          確定後は予約ボックスだけを畳む（v310） */}
      {isConfirmed && (
        <FoldBar
          label="予約ボックス"
          summary={`${reservationItems.length}問（確定済み）`}
          open={reservationFoldOpen}
          onToggle={() => setReservationFoldOpen((prev) => !prev)}
          testid="memo-reservation-fold"
        />
      )}
      {(!isConfirmed || reservationFoldOpen) && (
      <ReservationBox
        title="設計図演習の予約ボックス"
        accent="sky"
        items={reservationItems}
        titleFor={(id) => problems.find((p) => p.id === id)?.title || id}
        statementFor={(id) => problems.find((p) => p.id === id)?.problemText}
        canTake={!isConfirmed && selectedProblemIds.length < 5}
        takeNote={
          isConfirmed
            ? '確定した後は入れられません。新しい演習を始めてから取りに行ってください。'
            : selectedProblemIds.length >= 5
              ? 'セットが5問埋まっています。各問題の「別の問題に変える」を押すと、予約ボックスから入れ替えられます。'
              : null
        }
        onTake={handleTakeReservation}
        onRemove={(itemId) => onRemoveReservation?.(itemId)}
        onSetPriorities={onSetReservationPriorities}
        testidPrefix="memo-reservation"
      />
      )}

      {/* Floating Action Feedback Toast */}
      {actionFeedback && (
        <div className="bg-slate-900/95 text-white px-4 py-2.5 rounded-2xl shadow-lg border border-slate-700/80 text-xs font-bold flex items-center gap-2 animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{actionFeedback}</span>
        </div>
      )}

      {/* Time-Up Modal Notification (Pop-up + Vibration) */}
      {showTimeUpModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-2 border-rose-400 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center animate-bounce">
              <Bell className="w-8 h-8 fill-rose-500" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                ⏰ 演習終了！
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                制限時間の{timerDurationMinutes}分が経過しました！<br />
                5問の設計図を確認し、添削を受けましょう。取り込んだ後は解説と比べてミスを残します。
              </p>
            </div>
            <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
              <button
                type="button"
                onClick={() => setShowTimeUpModal(false)}
                className="px-6 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition-all cursor-pointer shadow-md active:scale-95"
              >
                確認して閉じる
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowTimeUpModal(false);
                  handleResetTimer();
                }}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-all cursor-pointer active:scale-95"
              >
                タイマーをリセット
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter / Search Configuration Area (Section 3 & 4: Multi-folder OR & 3-way memo filter) */}
      {isConfirmed && (
        <FoldBar
          label="条件設定"
          summary={`該当${candidateProblems.length}問（確定済み）`}
          open={filterFoldOpen}
          onToggle={() => setFilterFoldOpen((prev) => !prev)}
          testid="memo-filter-fold"
        />
      )}
      {(!isConfirmed || filterFoldOpen) && (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        {!isConfirmed ? (
          <button
            type="button"
            onClick={() => setIsFilterPanelOpen((prev) => !prev)}
            aria-expanded={isFilterPanelOpen}
            data-testid="memo-filter-summary"
            className="w-full px-3.5 py-2.5 flex items-center gap-2 bg-slate-50/50 hover:bg-slate-50 text-left cursor-pointer min-w-0"
            title={isFilterPanelOpen ? '条件設定を閉じる' : 'タップして条件を変更'}
          >
            <SlidersHorizontal className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs sm:text-sm font-extrabold text-slate-800 truncate">{filterSummary}</span>
            <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full shrink-0">
              該当: {candidateProblems.length}問 / 全{problems.length}問
            </span>
            <span className="ml-auto flex items-center gap-1 text-xs font-bold text-slate-600 shrink-0">
              <Filter className="w-3.5 h-3.5 text-slate-500" />
              <span>{isFilterPanelOpen ? '閉じる' : '条件変更'}</span>
              {isFilterPanelOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </span>
          </button>
        ) : (
          <div className="px-3.5 py-2.5 flex items-center gap-2 border-b border-slate-100 bg-slate-50/50 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-amber-600 shrink-0" />
            <span className="text-xs sm:text-sm font-extrabold text-slate-800 truncate">{filterSummary}</span>
            <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full shrink-0">
              該当: {candidateProblems.length}問 / 全{problems.length}問
            </span>
          </div>
        )}

        {/* Filter Details (Openable) */}
        {(isFilterPanelOpen || isConfirmed) && (
          <div className="p-4 sm:p-5 space-y-4 bg-white animate-fadeIn text-xs">
            {/* Row 1: Keyword search */}
            <div>
              <label className="block text-slate-700 font-bold mb-1">
                キーワード検索（問題文・大学名・定石・メモ・AI解説）
              </label>
              <SearchInputBar
                id="memo-exercise-keyword-search"
                value={filter.keyword}
                placeholder="キーワードを入力（スペース区切りで複数検索）..."
                size="md"
                onSearch={(term) => updateFilter({ keyword: term })}
                onClear={() => updateFilter({ keyword: '' })}
              />
            </div>

            {/* Row 2: Tag / Field Selection */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-bold text-slate-700 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5 text-blue-600" />
                  <span>理科分野・タグ</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-slate-500 font-bold">マッチ方式:</span>
                  <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                    <button
                      type="button"
                      onClick={() => updateFilter({ tagMatchMode: 'all' })}
                      className={`px-2 py-0.5 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold transition-all cursor-pointer ${
                        filter.tagMatchMode === 'all'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      AND (すべて一致)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFilter({ tagMatchMode: 'any' })}
                      className={`px-2 py-0.5 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold transition-all cursor-pointer ${
                        filter.tagMatchMode === 'any'
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      OR (いずれか)
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200/80">
                <button
                  type="button"
                  onClick={() => updateFilter({ tags: [] })}
                  className={`px-2.5 py-1 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    filter.tags.length === 0
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'
                  }`}
                >
                  全分野
                </button>
                {tags.map((t) => {
                  const isSelected = filter.tags.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        const next = isSelected
                          ? filter.tags.filter((item) => item !== t)
                          : [...filter.tags, t];
                        updateFilter({ tags: next });
                      }}
                      className={`px-2.5 py-1 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 3: Section 3 - Multi-Select Folders (OR condition) */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-bold text-slate-700 flex items-center gap-1">
                  <Folder className="w-3.5 h-3.5 text-amber-500" />
                  <span>フォルダの複数選択（OR条件: 選択したいずれかのフォルダに属する問題を抽出）</span>
                </label>
                {filter.folderIds.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllFolders}
                    className="text-[11px] text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer"
                  >
                    選択解除（全フォルダ対象）
                  </button>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2.5 bg-slate-50 rounded-xl border border-slate-200/80">
                {/* All Folders Chip */}
                <button
                  type="button"
                  onClick={handleClearAllFolders}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    filter.folderIds.length === 0
                      ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                      : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'
                  }`}
                >
                  <span>全フォルダ対象</span>
                </button>

                {/* Uncategorized Chip */}
                <button
                  type="button"
                  onClick={() => handleToggleFolderId('uncategorized')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                    filter.folderIds.includes('uncategorized')
                      ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                      : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'
                  }`}
                >
                  <Folder className="w-3 h-3 text-slate-500" />
                  <span>未分類のみ</span>
                </button>

                {/* User Folders Chips */}
                {folders.map((f) => {
                  const isSelected = filter.folderIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleToggleFolderId(f.id)}
                      className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                        isSelected
                          ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                          : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'
                      }`}
                    >
                      <Folder className={`w-3 h-3 ${isSelected ? 'text-amber-200' : 'text-amber-500'}`} />
                      <span>{f.name}</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Row 4: Section 4 - 3-Way Memo Filter + Mastery + Flags */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              {/* Requirement 4: 3-way Memo Status Filter */}
              <div>
                <label className="block text-slate-700 font-bold mb-1 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>設計図済み状態による絞り込み</span>
                </label>
                <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => updateFilter({ memoFilter: 'all' })}
                    className={`flex-1 py-1.5 px-2 min-h-[44px] rounded-lg text-xs font-bold text-center transition-all cursor-pointer ${
                      (filter.memoFilter || 'all') === 'all'
                        ? 'bg-white text-slate-900 shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    1. すべて
                  </button>
                  <button
                    type="button"
                    onClick={() => updateFilter({ memoFilter: 'memoDone' })}
                    className={`flex-1 py-1.5 px-2 min-h-[44px] rounded-lg text-xs font-bold text-center transition-all cursor-pointer ${
                      filter.memoFilter === 'memoDone'
                        ? 'bg-emerald-600 text-white shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    2. 設計図済みのみ
                  </button>
                  <button
                    type="button"
                    onClick={() => updateFilter({ memoFilter: 'unmemo' })}
                    className={`flex-1 py-1.5 px-2 min-h-[44px] rounded-lg text-xs font-bold text-center transition-all cursor-pointer ${
                      filter.memoFilter === 'unmemo'
                        ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    3. 未設計図のみ
                  </button>
                </div>
              </div>

              {/* Mastery Status */}
              <div>
                <label className="block text-slate-700 font-bold mb-1">習得度</label>
                <select
                  value={filter.masteryFilter}
                  onChange={(e) => updateFilter({ masteryFilter: e.target.value as MasteryFilter })}
                  className="w-full px-2.5 py-2 min-h-[44px] rounded-xl border border-slate-200 bg-white font-medium text-xs text-slate-800"
                >
                  <option value="all">すべての習得度</option>
                  <option value="unattempted">− 未挑戦のみ</option>
                  <option value="failed">✕ 要復習（出来なかった）</option>
                  <option value="mastered">〇 できた（習得済み）</option>
                </select>
              </div>

              {/* Flags: Weak & Favorite */}
              <div className="flex items-center gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => updateFilter({ onlyWeak: !filter.onlyWeak })}
                  className={`flex-1 px-3 py-2 min-h-[44px] rounded-xl font-bold transition-all border flex items-center justify-center gap-1 cursor-pointer ${
                    filter.onlyWeak
                      ? 'bg-rose-50 border-rose-300 text-rose-700 shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Flame className={`w-3.5 h-3.5 ${filter.onlyWeak ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`} />
                  <span>苦手のみ</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateFilter({ onlyFavorites: !filter.onlyFavorites })}
                  className={`flex-1 px-3 py-2 min-h-[44px] rounded-xl font-bold transition-all border flex items-center justify-center gap-1 cursor-pointer ${
                    filter.onlyFavorites
                      ? 'bg-rose-50 border-rose-300 text-rose-700 shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Heart className={`w-3.5 h-3.5 ${filter.onlyFavorites ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`} />
                  <span>お気に入り</span>
                </button>
              </div>
            </div>

            {/* Reset Filters */}
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setFilter(DEFAULT_MEMO_EXERCISE_FILTER)}
                className="text-xs text-slate-500 hover:text-slate-800 font-bold underline flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>条件を初期値にリセット</span>
              </button>
            </div>
          </div>
        )}
      </div>

      )}

      {/* Control Toolbar (Redraw, Exclusions, Master Expansion, Confirm, Lottery Mode) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status badge */}
          {isConfirmed ? (
            <span className="px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-900 border border-emerald-300 font-black text-xs flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-emerald-700" />
              <span>演習セット確定中（{selectedProblems.length}問・全問全文表示）</span>
            </span>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 font-black text-xs flex items-center gap-1.5">
              <Unlock className="w-4 h-4 text-amber-700" />
              <span>セット調整中（確定前）</span>
            </span>
          )}

          {/* Lottery Mode Switcher (Section 4: A: 分野網羅型 / B: 出題頻度反映型)。確定後も常時表示（v311） */}
          <>
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => handleSelectLotteryMode('frequency')}
              className={`px-2.5 py-1 min-h-[44px] rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                lotteryMode === 'frequency'
                  ? 'bg-amber-600 text-white shadow-2xs font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="理科4科目の配分（化学1問以上必須、生物、物理、地学など）を反映して重点配分します"
            >
              <span>B: 出題頻度反映型</span>
              <span
                className={`text-[9px] px-1.5 py-0.2 rounded-full font-black ${
                  lotteryMode === 'frequency' ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                }`}
              >
                初期値
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectLotteryMode('coverage')}
              className={`px-2.5 py-1 min-h-[44px] rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                lotteryMode === 'coverage'
                  ? 'bg-blue-600 text-white shadow-2xs font-black'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
              title="化学を1問確保した上で、残り4問をできる限り異なる科目から選定し、多様な科目をバランス良く網羅します"
            >
              <span>A: 分野網羅型</span>
            </button>
          </div>

          {/* Weight Configuration Button (Settings Panel Toggle) */}
          <button
            type="button"
            onClick={() => setIsWeightsSettingsOpen((prev) => !prev)}
            className={`px-2.5 py-1.5 min-h-[44px] rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border active:scale-95 ${
              isWeightsSettingsOpen
                ? 'bg-amber-100 border-amber-300 text-amber-900 shadow-2xs font-extrabold'
                : isAllWeightsZero
                ? 'bg-rose-50 border-rose-300 text-rose-700 font-extrabold ring-2 ring-rose-300 animate-pulse'
                : isCustomizedWeights
                ? 'bg-amber-50 border-amber-300 text-amber-800 font-bold'
                : 'bg-slate-100 hover:bg-slate-200 border-slate-200 text-slate-700'
            }`}
            title="モードB（配分反映型）の8分野の重み設定（理科比率）をカスタマイズします"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
            <span>重み設定</span>
            {isAllWeightsZero ? (
              <span className="text-[10px] bg-rose-600 text-white px-1.5 py-0.2 rounded-full font-black">
                全0（抽選不可）
              </span>
            ) : isCurrentDiffFromDefault ? (
              <span className="text-[10px] bg-amber-600 text-white px-1.5 py-0.2 rounded-full font-black">
                変更中
              </span>
            ) : isDefaultDiffFromHokudai ? (
              <span className="text-[10px] bg-purple-600 text-white px-1.5 py-0.2 rounded-full font-black">
                カスタム初期値
              </span>
            ) : (
              <span className="text-[10px] text-slate-500 font-normal">
                (北大標準)
              </span>
            )}
            {isWeightsSettingsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>

          </>

          {/* Section 2-2: Master Toggle "5問すべて全文表示" pre-confirmation */}
          {!isConfirmed && selectedProblems.length > 0 && (
            <button
              type="button"
              onClick={handleToggleAllPreExpanded}
              className={`px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 border active:scale-95 ${
                isAllPreExpanded
                  ? 'bg-blue-600 border-blue-600 text-white font-black shadow-2xs'
                  : 'bg-white border-blue-200 text-blue-700 hover:bg-blue-50'
              }`}
              title="1回の操作で5問すべての問題文を全文表示または通常表示に切り替えます"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>{isAllPreExpanded ? '📄 通常表示（冒頭のみ）に戻す' : '📖 5問すべて全文表示'}</span>
            </button>
          )}

          {/* Notice when fewer than 5 problems matched */}
          {selectedProblems.length > 0 && selectedProblems.length < 5 && (
            <span className="text-xs text-amber-800 bg-amber-50 border border-amber-200/80 px-2.5 py-1 rounded-xl font-bold flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
              <span>条件一致問題が全{selectedProblems.length}問のため、{selectedProblems.length}問で構成中</span>
            </span>
          )}
        </div>

        {/* Primary Action Buttons (iPad min-height 44px) */}
        <div className="flex flex-wrap items-center gap-2">
          {!isConfirmed ? (
            <>

              {/* System Instruction Modal Button */}
              <button
                type="button"
                onClick={() => setIsPromptModalOpen(true)}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                title="Google AI Studioの添削用System Instruction（4種類）を確認・コピーします"
              >
                <Bot className="w-4 h-4 text-indigo-600" />
                <span className="hidden sm:inline">添削用System Instruction</span>
                <span className="sm:hidden">添削Prompt</span>
              </button>

              {/* Full Redraw */}
              <button
                type="button"
                onClick={handleFullRedraw}
                disabled={candidateProblems.length === 0}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                title="5問すべてを条件内の別の問題に再抽選します"
              >
                <Shuffle className="w-4 h-4 text-slate-600" />
                <span>5問を全再抽選</span>
              </button>

              {/* Reorder Button (順番だけを入れ替え・確定前のみ) */}
              {selectedProblems.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setIsReorderModalOpen(true)}
                  className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="5問の中身はそのままに、解く順番（第1問〜第5問）だけを入れ替えます"
                >
                  <ArrowUpDown className="w-4 h-4" />
                  <span>順番を変える</span>
                </button>
              )}

              {/* Confirm Button */}
              <button
                type="button"
                onClick={handleConfirmSet}
                disabled={selectedProblems.length === 0}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95"
              >
                <Check className="w-4 h-4 stroke-[3]" />
                <span>この5問で確定する</span>
              </button>
            </>
          ) : (
            <>
              {/* One-Tap Copy 5 Questions Full Text + Breakthrough (Requirement 1) */}
              <button
                type="button"
                onClick={handleCopyFiveProblems}
                disabled={isCopyingProblems || selectedProblems.length === 0}
                className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95 ${
                  copiedProblemsFeedback
                    ? 'bg-emerald-700 text-white ring-2 ring-emerald-300'
                    : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                }`}
                title="確定中の5問の問題文全文と読み始めをGoogle AI Studio貼り付け用Markdownとしてクリップボードにコピーします"
              >
                {copiedProblemsFeedback ? (
                  <>
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>コピー完了！</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    <span>5問の問題文・読み始めをコピー</span>
                  </>
                )}
              </button>

              {/* System Instruction Button */}
              <button
                type="button"
                onClick={() => setIsPromptModalOpen(true)}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs sm:text-sm font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                title="Google AI Studioの添削用System Instruction（4種類）を確認・コピーします"
              >
                <Bot className="w-4 h-4 text-indigo-600" />
                <span className="hidden sm:inline">添削用System Instruction</span>
                <span className="sm:hidden">添削Prompt</span>
              </button>

              {/* Unlock / Re-edit */}
              <button
                type="button"
                onClick={handleUnlockSet}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Unlock className="w-4 h-4 text-slate-600" />
                <span>確定解除</span>
              </button>

              {/* New 5 questions */}
              <button
                type="button"
                onClick={() => {
                  handleUnlockSet();
                  handleFullRedraw();
                }}
                className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Shuffle className="w-4 h-4 text-amber-200" />
                <span>新しい5問</span>
              </button>
            </>
          )}

          {/* Correction History: 保管庫タブへ移動したのでタブ遷移で開く */}
          {memoCorrectionRecords.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenCorrectionVault?.()}
              className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              title="保管庫タブで添削履歴を開きます"
            >
              <History className="w-4 h-4" />
              <span>添削履歴 ({memoCorrectionRecords.length}件)</span>
            </button>
          )}
        </div>
      </div>

      {/* Category Frequency Weights Configuration Panel (Mode B) */}
      {isWeightsSettingsOpen && (
        <div className="bg-white rounded-2xl border-2 border-amber-300/80 p-4 sm:p-5 shadow-sm space-y-4 animate-fadeIn">
          {/* Header row: Title + Segmented Tabs + Action buttons */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-amber-100 pb-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <SlidersHorizontal className="w-4 h-4 text-amber-600 shrink-0" />
                <h4 className="text-sm font-extrabold text-slate-900 truncate">
                  出題頻度の重み設定（モードB: 出題頻度反映型）
                </h4>
                {isCurrentDiffFromDefault ? (
                  <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-black shrink-0">
                    通常重み変更中
                  </span>
                ) : isDefaultDiffFromHokudai ? (
                  <span className="text-[10px] bg-purple-100 text-purple-900 border border-purple-300 px-2 py-0.5 rounded-full font-black shrink-0">
                    カスタム初期値
                  </span>
                ) : null}
              </div>

              {/* Segmented Tab Controls */}
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setWeightsTab('current')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    weightsTab === 'current'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                  <span>演習の出題重み（通常）</span>
                  {isCurrentDiffFromDefault && (
                    <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setWeightsTab('defaults')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                    weightsTab === 'defaults'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Settings className="w-3.5 h-3.5 text-purple-600" />
                  <span>初期値の変更・保存</span>
                  {isDefaultDiffFromHokudai && (
                    <span className="w-2 h-2 rounded-full bg-purple-600 shrink-0" />
                  )}
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                {weightsTab === 'current'
                  ? '現在の演習（モードB）の抽選に使用する各分野の出題比率です。スライダーまたは数値で調整できます。0にした分野は抽選から完全に除外されます。'
                  : '「初期値に戻す」を実行したときに適用される基準の重みを設定できます。スライダーで変更した初期値は自動保存され、次回以降の演習でも継続して使用されます。'}
              </p>
            </div>

            <div className="flex items-center gap-2 min-w-0 max-w-full flex-wrap">
              {weightsTab === 'current' ? (
                <>
                  <button
                    type="button"
                    onClick={handleResetWeightsToDefault}
                    disabled={!isCurrentDiffFromDefault && !isAllWeightsZero}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="現在の重みを保存されている初期値に戻します"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>初期値に戻す</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveCurrentAsDefault}
                    disabled={!isCurrentDiffFromDefault}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl border border-purple-300 bg-purple-50 hover:bg-purple-100 disabled:opacity-40 text-purple-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="現在の出題重みを新しい初期値として保存します"
                  >
                    <Save className="w-3.5 h-3.5 text-purple-600" />
                    <span>現在の値を初期値に保存</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleResetDefaultWeightsToHokudai}
                    disabled={!isDefaultDiffFromHokudai}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="初期値を理科の標準配分（3.5, 3.0, 2.5...）に復元します"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>北大標準に戻す</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleApplyDefaultsToCurrent}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="設定した初期値を現在の演習の重みに適用します"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>演習重みに今すぐ適用</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setIsWeightsSettingsOpen(false)}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer ml-auto"
                title="重み設定を閉じる" aria-label="重み設定を閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Warning banner if all weights are zero (Mode B impossible) */}
          {weightsTab === 'current' && isAllWeightsZero && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2.5 text-xs text-rose-900 animate-fadeIn">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-black">
                  すべての分野の重みが 0 に設定されているため、モードB（出題頻度反映型）での抽選ができません。
                </p>
                <p className="text-rose-700">
                  いずれかの分野のスライダーを 0 より大きくするか、「初期値に戻す」ボタンを押してください。
                </p>
              </div>
            </div>
          )}

          {/* 8 Field Weight Slider Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {weightsTab === 'current'
              ? CATEGORY_WEIGHT_SETTING_ITEMS.map((item) => (
                  <CategoryWeightSliderCard
                    key={item.priority}
                    priority={item.priority}
                    label={item.label}
                    weight={categoryWeights[item.priority] ?? (defaultCategoryWeights[item.priority] ?? item.defaultWeight)}
                    referenceWeight={defaultCategoryWeights[item.priority] ?? item.defaultWeight}
                    referenceLabel="初期値"
                    onWeightChange={handleCommitWeight}
                    mode="current"
                  />
                ))
              : CATEGORY_WEIGHT_SETTING_ITEMS.map((item) => (
                  <CategoryWeightSliderCard
                    key={item.priority}
                    priority={item.priority}
                    label={item.label}
                    weight={defaultCategoryWeights[item.priority] ?? item.defaultWeight}
                    referenceWeight={item.defaultWeight}
                    referenceLabel="北大標準"
                    onWeightChange={handleCommitDefaultWeight}
                    mode="default"
                  />
                ))}
          </div>

          {/* Bottom helper notice & redraw button */}
          <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-[11px] text-slate-500 font-medium">
              {weightsTab === 'current'
                ? '※ この重みは「B: 出題頻度反映型」のみに適用され、「A: 分野網羅型」には影響しません。設定は自動保存されます。'
                : '※ 変更した初期値はブラウザに自動保存されます。「初期値に戻す」を押すとこの設定に復元されます。'}
            </span>

            <div className="flex items-center gap-2">
              {weightsTab === 'current' ? (
                <>
                  <button
                    type="button"
                    onClick={() => setWeightsTab('defaults')}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-800 font-bold text-xs transition-all cursor-pointer flex items-center gap-1 active:scale-95"
                  >
                    <Settings className="w-3.5 h-3.5 text-purple-600" />
                    <span>初期値を変更・保存する</span>
                  </button>

                  {!isConfirmed && (
                    <button
                      type="button"
                      onClick={handleFullRedraw}
                      disabled={isAllWeightsZero && lotteryMode === 'frequency'}
                      className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-black text-xs transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1.5 shrink-0 active:scale-95"
                    >
                      <Shuffle className="w-3.5 h-3.5 text-amber-200" />
                      <span>この重みで5問を再抽選</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setWeightsTab('current')}
                  className="px-3 py-1.5 min-h-[44px] rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 font-bold text-xs transition-all cursor-pointer flex items-center gap-1 active:scale-95"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                  <span>演習の出題重み設定に戻る</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5 Questions View (Section 2: Natural auto-height, NO internal scroll) */}
      {selectedProblems.length === 0 ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-700 mx-auto flex items-center justify-center">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h3 className="text-base sm:text-lg font-black text-slate-800">
            {problems.length === 0
              ? 'まだ問題が入っていません'
              : lotteryMode === 'frequency' && isAllWeightsZero
                ? 'すべての出題頻度の重みが0に設定されています'
                : '条件に合致する問題がありません'}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto leading-relaxed">
            {problems.length === 0
              ? '問題一覧で問題を入れてから、設計図演習を始められます。条件をリセットしても問題は増えません。'
              : lotteryMode === 'frequency' && isAllWeightsZero
                ? 'すべての分野の重みが0のため、モードB（出題頻度反映型）での問題選定ができません。「重みを初期値に戻す」を実行して標準比率に復元してください。'
                : '指定された検索キーワードや分野・フォルダ、設計図済み絞り込み条件に当てはまる問題が見つかりませんでした。条件設定を開いて条件を広げてください。'}
          </p>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-2">
            {lotteryMode === 'frequency' && isAllWeightsZero && (
              <button
                type="button"
                onClick={() => {
                  handleResetWeightsToDefault();
                  handleFullRedraw();
                }}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black transition-all cursor-pointer shadow-2xs active:scale-95 flex items-center gap-1.5"
              >
                <RotateCcw className="w-4 h-4" />
                <span>重みを初期値に戻して再抽選</span>
              </button>
            )}
            {problems.length === 0 ? (
              onGoToProblems && <button type="button" onClick={onGoToProblems} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black transition-all cursor-pointer shadow-2xs active:scale-95" data-testid="memo-empty-go-problems">問題一覧へ</button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setFilter(DEFAULT_MEMO_EXERCISE_FILTER);
                }}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-black transition-all cursor-pointer shadow-2xs active:scale-95"
              >
                条件を全問対象にリセットして再抽選
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Confirmed Mode Banner with One-tap Copy & Instructions */}
          {isConfirmed && (
            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs shadow-2xs">
              <div className="space-y-1 min-w-0">
                <div className="font-black text-emerald-950 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>演習セット確定中（全5問の問題文全文表示・タイマー連動）</span>
                </div>
                <p className="text-emerald-800 leading-relaxed text-[11px]">
                  5問すべての設計図が完成したら添削を受けます。添削を取り込んだ後は、各問題の解説と比べてミスを残してください。
                </p>
              </div>

              {/* Quick Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                <button
                  type="button"
                  onClick={handleCopyFiveProblems}
                  disabled={isCopyingProblems || selectedProblems.length === 0}
                  className={`px-4 py-2 min-h-[44px] rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-2 active:scale-95 ${
                    copiedProblemsFeedback
                      ? 'bg-emerald-700 text-white ring-2 ring-emerald-300'
                      : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                  }`}
                  title="確定中の5問の問題文全文と読み始めをGoogle AI Studio貼り付け用Markdownとしてコピーします"
                >
                  {copiedProblemsFeedback ? (
                    <>
                      <Check className="w-4 h-4 stroke-[3]" />
                      <span>コピー完了！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>5問の問題文・読み始めをコピー</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setIsPromptModalOpen(true)}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                >
                  <Bot className="w-4 h-4 text-indigo-600" />
                  <span>添削用System Instruction</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCorrectionModalApiMode(true);
                    setIsCorrectionModalOpen(true);
                  }}
                  data-testid="memo-api-correction-button"
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-700 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-md"
                  title="コーチとメモ写真を選んでAPIへ送り、返ってきた添削を保存します"
                >
                  <Bot className="w-4 h-4" />
                  <span>APIで添削</span>
                </button>

                <button
                  type="button"
                  onClick={openAiStudioNewChat}
                  data-testid="memo-aistudio-open"
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                  title="新しいタブでGoogle AI Studioの新規チャットを開きます（この画面はそのまま残ります）"
                >
                  <ExternalLink className="w-4 h-4 text-indigo-600" />
                  <span>AI Studioを開く</span>
                </button>

                <button
                  type="button"
                  data-testid="memo-handwriting-copy-all"
                  onClick={() => handwriting.copyAll('memo', formatProblemsForAiStudio(selectedProblems), '手書きメモ')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="プロンプトと手書きメモ5枚をまとめてコピーしてAI Studioを開きます"
                >
                  <Copy className="w-4 h-4" />
                  <span>プロンプトと手書きをコピーしてAI Studioへ</span>
                </button>

                <button
                  type="button"
                  data-testid="memo-copy-prompt-only"
                  onClick={() => void handwriting.copyPromptOnly(formatProblemsForAiStudio(selectedProblems))}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                  title="プロンプト文字だけコピーします（AI Studioは開きません）"
                >
                  <Copy className="w-4 h-4" />
                  <span>プロンプトだけコピー</span>
                </button>

                <button
                  type="button"
                  data-testid="memo-copy-handwriting-only"
                  onClick={() => void handwriting.copyHandwritingOnly('memo', '手書きメモ')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                  title="手書きメモ全部を1枚画像にしてコピーだけします（AI Studioは開きません）"
                >
                  <Copy className="w-4 h-4" />
                  <span>手書きだけコピー</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setCorrectionModalApiMode(false);
                    setIsCorrectionModalOpen(true);
                  }}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-md"
                  title="Google AI Studioの添削返信と手書きメモ写真を保存します"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>添削結果を取り込む</span>
                </button>

                {memoCorrectionRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenCorrectionVault?.()}
                    className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-teal-50 text-teal-700 border border-teal-300 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 shadow-2xs"
                    title="保管庫タブで添削履歴を開きます"
                  >
                    <History className="w-4 h-4" />
                    <span>添削履歴 ({memoCorrectionRecords.length}件)</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {handwriting.feedback && (
            <p data-testid="memo-handwriting-feedback" className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2">{handwriting.feedback}</p>
          )}

          {/* Cards Stack: Pure natural height, NO internal scroll */}
          {selectedProblems.map((problem, index) => {
            const isMemoDone = memoCorrectionProblemIds.has(problem.id);
            const latestCorrection = latestCorrectionByProblem.get(problem.id);
            const curMastery = getMasteryStatus(problem);
            // Post-confirmation: ALWAYS full text.
            // Pre-confirmation: full text if master toggle is on OR individual toggle is on.
            const showFullText = isConfirmed || isAllPreExpanded || expandedPreviewIds.has(problem.id);
            const problemTags = parseProblemFields(problem.field);
            const folderIds = getProblemFolderIds(problem);
            const assignedFolders = folderIds
              .map((fid) => folders.find((f) => f.id === fid))
              .filter(Boolean) as ProblemFolder[];

            return (
              <div
                key={problem.id}
                className={`bg-white rounded-3xl border transition-all overflow-visible ${
                  isConfirmed
                    ? 'border-emerald-300 shadow-sm ring-1 ring-emerald-100'
                    : 'border-slate-200 hover:border-amber-300 shadow-2xs'
                }`}
              >
                {/* Card Header Row */}
                <div className="p-4 sm:p-5 flex flex-col gap-3 bg-gradient-to-r from-slate-50/70 to-white rounded-t-3xl border-b border-slate-100">
                  {/* 最上段: 題名の列 + 操作ボタン群 (v160: ボタン群をここへ上げ、解答状況を横長に) */}
                  <div className="flex flex-wrap items-start gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {/* Big Number Badge (#1 ~ #5) */}
                    <div className="w-10 h-10 rounded-2xl bg-orange-700 text-white font-mono font-black text-base flex items-center justify-center shadow-2xs shrink-0">
                      #{index + 1}
                    </div>

                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Title */}
                        <h4 className="text-sm sm:text-base font-extrabold text-slate-900 truncate max-w-lg">
                          {problem.title || '（無題の問題）'}
                        </h4>

                        {/* Memo Done Badge */}
                        {isMemoDone ? (
                          <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>設計図済み</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md">
                            未設計図
                          </span>
                        )}

                        {/* Current Mastery Status Badge (Clickable cycle shortcut) */}
                        <button
                          type="button"
                          id={`memo-badge-mastery-${problem.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onCycleMasteryStatus?.(problem.id);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={`text-[10px] font-extrabold px-2.5 py-1.5 min-h-[44px] rounded border flex items-center gap-0.5 transition-all cursor-pointer shadow-2xs active:scale-95 touch-manipulation ${MASTERY_CONFIGS[curMastery].badgeClass}`}
                          title={`現在の習得状況: ${MASTERY_CONFIGS[curMastery].label}（タップで切り替え）`}
                        >
                          <span className="font-mono font-black">{MASTERY_CONFIGS[curMastery].symbol}</span>
                          <span>{MASTERY_CONFIGS[curMastery].shortLabel}</span>
                        </button>

                        {/* Favorite Badge */}
                        {problem.isFavorite && (
                          <span className="text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <Heart className="w-3 h-3 text-rose-500 fill-current" />
                            <span>お気に入り</span>
                          </span>
                        )}
                      </div>

                      {/* Classifications: Source, Folders, Tags */}
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 pt-0.5">
                        {/* Source / University */}
                        {problem.university && (
                          <span className="flex items-center gap-1 bg-indigo-50 text-indigo-800 border border-indigo-200/70 font-bold px-2 py-0.5 rounded-md">
                            <School className="w-3 h-3 text-indigo-500 shrink-0" />
                            <span>{problem.university}</span>
                          </span>
                        )}

                        {/* Folders */}
                        {assignedFolders.map((f) => (
                          <span
                            key={f.id}
                            className="flex items-center gap-1 bg-blue-50 text-blue-700 border border-blue-200/70 font-bold px-2 py-0.5 rounded-md"
                          >
                            <Folder className="w-3 h-3 text-blue-500 shrink-0" />
                            <span>{f.name}</span>
                          </span>
                        ))}

                        {/* Tags */}
                        {problemTags.map((t) => (
                          <span
                            key={t}
                            className="flex items-center gap-1 bg-slate-100 text-slate-700 border border-slate-200/70 font-bold px-2 py-0.5 rounded-md"
                          >
                            <Tag className="w-3 h-3 text-slate-500 shrink-0" />
                            <span>{t}</span>
                          </span>
                        ))}
                      </div>


                    </div>
                  </div>

                  {/* Right Actions Toolbar (iPad friendly 44px min-height buttons) */}
                  <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
                    {/* Jump to this problem's latest correction in the history below */}
                    {latestCorrection && (
                      <button
                        type="button"
                        data-testid="correction-card-history-btn"
                        data-problem-id={problem.id}
                        onClick={() => handleJumpToCorrection(problem.id)}
                        className="px-3 py-2 min-h-[44px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="保管庫タブで、この問題の最新の添削を開きます"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>添削履歴を見る</span>
                        <span className="text-[10px] font-bold text-teal-500">
                          {new Date(latestCorrection.createdAt).toLocaleDateString('ja-JP', {
                            month: 'numeric',
                            day: 'numeric',
                          })}
                        </span>
                      </button>
                    )}

                    {/* v331: 手書きメモ */}
                    {isConfirmed && (
                      <>
                        <button
                          type="button"
                          data-testid="memo-handwriting-open"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.openHandwriting('memo', problem, `第${index + 1}問の手書きメモ`)}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                          title="この問題のメモをiPadで書きます（端末内に保存）"
                        >
                          <span>手書き{handwriting.hasHandwriting('memo', problem.id) ? 'あり' : ''}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="memo-handwriting-copy-one"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.copyOne('memo', problem, index, '手書きメモ')}
                          disabled={!handwriting.hasHandwriting('memo', problem.id)}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 disabled:opacity-40 text-indigo-700 border border-indigo-200 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                          title="この問題の手書きメモだけ画像にしてコピーし、AI Studioを開きます"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>1問だけコピー</span>
                        </button>
                      </>
                    )}

                    {/* 次にどうする？（v196〜。ミス記録を書く入口は窓の中に残る） */}
                    {onNextAction && (
                      <button
                        type="button"
                        data-testid="memo-exercise-next-action-btn"
                        data-problem-id={problem.id}
                        onClick={() => onNextAction(problem.id)}
                        className="px-3 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 border border-indigo-600 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="この問題を次にどうするか決める（設計図演習・本番セットの予約ボックス／復習ボックス／ミス記録／そのまま）"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                        <span><NextActionLabel problemId={problem.id} /></span>
                      </button>
                    )}

                    {/* Pre-confirmation action: Swap (予約ボックス優先) */}
                    {!isConfirmed && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleSwapProblem(problem.id, index)}
                          className="px-3 py-2 min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                          title="この問題だけを入れ替えます（他4問は維持）。予約ボックスに問題があれば、そこから入ります"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          <span>別の問題に変える</span>
                        </button>

                      </>
                    )}

                    {/* Open Problem in main problems tab */}
                    <button
                      type="button"
                      onClick={() => onOpenProblem(problem.id)}
                      className="px-3 py-2 min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                      title="この問題の詳細・AI解説画面を開く"
                    >
                      <BookOpen className="w-3.5 h-3.5 text-slate-500" />
                      <span className="hidden sm:inline">解説を開く</span>
                    </button>

                    {/* Pre-confirmation Individual Toggle */}
                    {!isConfirmed && !isAllPreExpanded && (
                      <button
                        type="button"
                        onClick={() => togglePreview(problem.id)}
                        className="px-2.5 py-2 min-h-[44px] rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                        title={showFullText ? '冒頭表示に戻す' : '全文を表示'}
                      >
                        <Eye className="w-3.5 h-3.5" />
                        {showFullText ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                  </div>

                      {/* Direct Status Control Row: 解答状況 (出来た / 出来てない / まだ挑んでいない) & お気に入り */}
                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 pt-1.5 w-full" onClick={(e) => e.stopPropagation()}>
                        {/* 解答状況 Segmented Control */}
                        <div className="flex items-center gap-1.5 flex-1 min-w-[260px]">
                          <span className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1 shrink-0">
                            <span>🎯 解答状況:</span>
                          </span>
                          <div className="flex flex-1 rounded-xl p-0.5 bg-slate-100/90 border border-slate-200 shadow-2xs">
                            {(['mastered', 'failed', 'unattempted'] as const).map((st) => {
                              const cfg = MASTERY_CONFIGS[st];
                              const isCurrent = curMastery === st;
                              const labelText = st === 'mastered' ? '出来た' : st === 'failed' ? '出来てない' : 'まだ挑んでない';
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  id={`memo-mastery-${problem.id}-${st}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onSetMasteryStatus?.(problem.id, st);
                                  }}
                                  onPointerDown={(e) => e.stopPropagation()}
                                  className={`px-2 sm:px-2.5 py-1.5 min-h-[44px] text-xs rounded-lg font-bold transition-all flex flex-1 justify-center whitespace-nowrap items-center gap-1 cursor-pointer active:scale-95 touch-manipulation ${
                                    isCurrent
                                      ? cfg.activePillClass
                                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/80'
                                  }`}
                                  title={`解答状況を「${cfg.label}」に変更（即時保存）`}
                                >
                                  <span className="font-mono font-black">{cfg.symbol}</span>
                                  <span>{labelText}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* お気に入り Toggle Button */}
                        <button
                          type="button"
                          id={`memo-favorite-btn-${problem.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite?.(problem.id);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          className={`px-2.5 py-1 min-h-[44px] rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 touch-manipulation shadow-2xs ${
                            problem.isFavorite
                              ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-700 ring-1 ring-rose-200 font-black'
                              : 'bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-600 border-slate-200'
                          }`}
                          title={problem.isFavorite ? 'お気に入り（復習重点）から解除' : 'お気に入り（復習重点）に登録'}
                          aria-label={problem.isFavorite ? 'お気に入り解除' : 'お気に入り登録'}
                        >
                          <Heart className={`w-3.5 h-3.5 transition-transform ${problem.isFavorite ? 'fill-rose-500 text-rose-500 scale-105' : 'text-slate-500'}`} />
                          <span>{problem.isFavorite ? 'お気に入り登録中' : 'お気に入り'}</span>
                        </button>
                      </div>
                </div>

                {/* Problem Statement Section: Section 2-1, 2-2, 2-3 (Auto-expanding, NO internal scroll) */}
                <div className="p-4 sm:p-6 bg-slate-50/40 rounded-b-3xl">
                  {showFullText ? (
                    /* Full Text View: Stretches naturally to full height */
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <FileText className="w-4 h-4 text-blue-600" />
                          <span className="font-extrabold">問題文全文:</span>
                        </span>
                        {isConfirmed && (
                          <span className="text-[11px] text-emerald-800 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                            全文自動展開中
                          </span>
                        )}
                      </div>

                      {/* Main Problem Text Container: No max-height, no internal scroll */}
                      <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 text-slate-900 leading-[1.9] font-sans text-base shadow-2xs">
                        {problem.problemText ? (
                          <RenderMarkdown text={problem.problemText} />
                        ) : (
                          <p className="text-slate-500 italic">（問題文テキストが登録されていません）</p>
                        )}
                      </div>

                      {/* Attached Diagram / Image (if present in original problem) */}
                      {problem.problemFile && problem.problemFile.data && (
                        <div className="rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 shadow-2xs space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                            <ImageIcon className="w-4 h-4 text-indigo-600" />
                            <span>問題の図:</span>
                          </div>
                          <div className="flex justify-center p-2 bg-slate-50 rounded-xl overflow-hidden">
                            <img
                              src={
                                problem.problemFile.data.startsWith('data:')
                                  ? problem.problemFile.data
                                  : `data:${problem.problemFile.mimeType || 'image/png'};base64,${problem.problemFile.data}`
                              }
                              alt={`${problem.title} 問題の図`}
                              className="max-h-[500px] w-auto object-contain rounded-lg shadow-sm"
                            />
                          </div>
                        </div>
                      )}
                      <SubjectSolvingFlow problem={problem} />
                    </div>
                  ) : (
                    /* Pre-confirmation Default Excerpt View */
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                        <span className="flex items-center gap-1.5 text-slate-700">
                          <FileText className="w-3.5 h-3.5 text-slate-500" />
                          <span>問題文（冒頭部分）:</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => togglePreview(problem.id)}
                          className="text-[11px] text-blue-600 hover:text-blue-800 font-bold underline cursor-pointer"
                        >
                          この問題を全文表示
                        </button>
                      </div>

                      <div className="bg-white p-3.5 sm:p-4 rounded-xl border border-slate-200/90 text-slate-800 leading-relaxed font-sans text-sm">
                        {problem.problemText ? (
                          <p className="line-clamp-3">
                            {extractCleanSnippet(problem.problemText, []) || problem.problemText.slice(0, 160)}
                          </p>
                        ) : (
                          <p className="text-slate-500 italic">（問題文テキストが登録されていません）</p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Problem Reorder Modal (順番だけを入れ替え) */}
      {isReorderModalOpen && (
        <ProblemReorderModal
          problems={selectedProblems}
          onApply={(ids) => {
            setSelectedProblemIds(ids);
            setActionFeedback('問題の順番を変更しました（中身は同じです）。');
          }}
          onClose={() => setIsReorderModalOpen(false)}
        />
      )}

      {handwriting.modal}

      {/* Correction Intake Modal */}
      {onSaveCorrectionRecord && (
        <CorrectionIntakeModal
          isOpen={isCorrectionModalOpen}
          problems={problems}
          problemIds={selectedProblems.map((p) => p.id)}
          onClose={() => setIsCorrectionModalOpen(false)}
          onSave={onSaveCorrectionRecord}
          apiMode={correctionModalApiMode}
          initialPhotos={isCorrectionModalOpen ? handwriting.getPhotoPayloads('memo', '手書きメモ') : []}
          initialCoachId={activePromptId}
          onCoachChange={setActivePromptId}
        />
      )}

      {/* System Instruction Modal (Requirement 2) */}
      {isPromptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 md:p-6 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="p-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-400/30 flex items-center justify-center shrink-0">
                  <Bot className="w-5 h-5 text-indigo-300" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-black truncate">
                    添削用 System Instruction（Google AI Studio）
                  </h3>
                  <p className="text-xs text-indigo-200/90 truncate">
                    北大理科の思考設計図を客観的に評価・添削するためのAIコーチ設定
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPromptModalOpen(false)}
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
                title="閉じる" aria-label="閉じる"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Coach Tabs Selector */}
            <div className="p-3 sm:p-4 bg-slate-50 border-b border-slate-200 shrink-0 overflow-x-auto">
              <div className="flex gap-2 min-w-max">
                {MEMO_EXERCISE_SYSTEM_INSTRUCTIONS.map((item) => {
                  const isActive = item.id === activePromptId;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActivePromptId(item.id);
                        setCopiedPromptFeedback(false);
                      }}
                      className={`px-3.5 py-2 min-h-[44px] rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                        isActive
                          ? 'bg-indigo-600 text-white shadow-md font-black'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      <span>{item.shortLabel}</span>
                      {item.isRecommended && (
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded-full font-black ${
                            isActive ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          推奨
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Active Coach Content */}
            {selectedCoach && (
              <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
                {/* Coach Profile Card */}
                <div className="p-4 bg-indigo-50/70 border border-indigo-100 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm sm:text-base font-black text-indigo-950">
                        {selectedCoach.name}
                      </h4>
                      <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                        {selectedCoach.badge}
                      </span>
                    </div>
                    <p className="text-xs text-indigo-900/90 leading-relaxed">
                      {selectedCoach.purpose}
                    </p>
                  </div>

                  {/* Copy Instruction Button */}
                  <button
                    type="button"
                    onClick={() => handleCopySystemInstruction(selectedCoach.instructionText)}
                    className={`px-4 py-2.5 min-h-[44px] rounded-xl text-xs font-black shadow-md transition-all cursor-pointer flex items-center justify-center gap-2 shrink-0 active:scale-95 ${
                      copiedPromptFeedback
                        ? 'bg-emerald-600 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                    }`}
                  >
                    {copiedPromptFeedback ? (
                      <>
                        <Check className="w-4 h-4 stroke-[3]" />
                        <span>コピーしました！</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>このSystem Instructionをコピー</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Instruction Code Box */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 font-bold px-1">
                    <span>System Instruction 内容（Google AI Studio の System Instructions 欄に登録）:</span>
                    <span>{selectedCoach.instructionText.length} 文字</span>
                  </div>
                  <pre className="p-4 bg-slate-900 text-slate-100 rounded-2xl text-xs sm:text-[13px] font-mono leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto border border-slate-800 select-all shadow-inner">
                    {selectedCoach.instructionText}
                  </pre>
                </div>

                {/* Practical Workflow Guide */}
                <div className="p-4 bg-amber-50/70 border border-amber-200/80 rounded-2xl space-y-2 text-xs text-amber-950">
                  <div className="font-extrabold flex items-center gap-1.5 text-amber-900">
                    <Sparkles className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Google AI Studio での実践的な添削運用フロー:</span>
                  </div>
                  <ol className="list-decimal list-inside space-y-1 text-amber-900/90 leading-relaxed font-medium pl-1">
                    <li>
                      <strong>System Instructions に登録:</strong> 上のボタンでコピーし、AI Studio の「System Instructions」欄に貼り付けます（一度設定すれば毎回再入力不要です）。
                    </li>
                    <li>
                      <strong>問題データを送信:</strong> 演習画面で確定した「5問の問題文・読み始めをコピー」ボタンを押し、チャット入力欄に貼り付けます。
                    </li>
                    <li>
                      <strong>手書きメモ写真を添付:</strong> 15〜20分で書いた5問分のメモ写真（1枚に複数問または個別写真）を添付して送信します。
                    </li>
                    <li>
                      <strong>AIコーチが添削:</strong> 写真から各問題のメモを判読し、本番での判定・良い点・時間短縮テクニック・模範設計図（現実的余白分量）が返信されます。
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div className="p-3 sm:p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs text-slate-500 font-medium">
                ※写真の添付は Google AI Studio の画面で行います。
              </span>
              <button
                type="button"
                onClick={() => setIsPromptModalOpen(false)}
                className="px-5 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
