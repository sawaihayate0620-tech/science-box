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
  ChevronDown,
  ChevronUp,
  Flame,
  Heart,
  FileText,
  Filter,
  Eye,
  SlidersHorizontal,
  Copy,
  Bot,
  Settings,
  Save,
  ClipboardPaste,
  History,
  ListPlus,
  Target,
  ArrowUpDown,
  Trophy,
  Bell,
  ExternalLink,
  Image as ImageIcon,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { MathProblem, ProblemFolder, MasteryStatus, CorrectionRecord, CorrectionMediaStatus,
  CorrectionSaveResult, FilePayload } from '../types';
import ExamSetIntakeModal, { ExamSetImportInfo } from './ExamSetIntakeModal';
import { useExerciseHandwriting } from './ExerciseHandwriting';
import ProblemReorderModal from './ProblemReorderModal';
import ReservationBox from './ReservationBox';
import FoldBar from './FoldBar';
import SubjectSolvingFlow from './SubjectSolvingFlow';
import type { ExerciseReservationItem } from '../lib/exerciseReservations';
import { RenderMarkdown } from '../lib/math';
import { parseProblemFields } from '../lib/tagUtils';
import { getProblemFolderIds } from '../lib/folderUtils';
import { getMasteryStatus, MasteryFilter, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { SearchInputBar } from './SearchInputBar';
import { openAiStudioNewChat } from '../lib/aiStudioLink';
import { extractCleanSnippet, extractEffectiveProblemText } from '../lib/problemUtils';
import {
  MemoExerciseFilterOptions,
  DEFAULT_MEMO_EXERCISE_FILTER,
  filterMemoExerciseCandidates,
  drawMemoExerciseProblems,
  pickReservedProblemsRandomly,
  pickReservedProblemIdForSwap,
  swapSingleProblemWithMode,
  replenishProblem,
  CATEGORY_WEIGHT_SETTING_ITEMS,
} from '../lib/memoExerciseUtils';
import {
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
  ExamSetSession,
  ExamSetTimerState,
  loadActiveExamSetSession,
  saveActiveExamSetSession,
  loadLastExamSetFilter,
  saveLastExamSetFilter,
  loadExamSetTimerState,
  saveExamSetTimerState,
  computeExamElapsedSeconds,
} from '../lib/examSetStorage';
import { NextActionLabel } from './NextActionLabel';
import {
  getExamPhaseInfo,
  formatExamClock,
  formatExamMemoProblemsForAiStudio,
  formatExamGradingProblemForAiStudio,
  formatExamGradingProblemsForAiStudio,
  totalScoreOfRecord,
  getCrossedExamBoundaries,
  buildLatestExamRecordByProblem,
  examMemoRecordId,
  ExamBoundaryEvent,
  ExamBoundaryId,
  EXAM_TOTAL_MAX_SCORE,
  EXAM_MAX_SCORE_PER_PROBLEM,
} from '../lib/examSetUtils';
import { EXAM_SET_SYSTEM_INSTRUCTIONS } from '../lib/examSetInstructions';
import {
  EXERCISE_REMOTE_APPLIED_EVENT,
  suppressExerciseSyncNotifications,
} from '../lib/exerciseSyncSignal';
import { SystemInstructionConfig } from '../lib/memoExerciseInstructions';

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
interface ExamSetTabProps {
  problems: MathProblem[];
  folders: ProblemFolder[];
  tags: string[];
  onOpenProblem: (id: string) => void;
  /** 問題がまだ無い時に問題一覧へ戻る入口（任意） */
  onGoToProblems?: () => void;
  onToggleFavorite?: (id: string) => void;
  onSetMasteryStatus?: (id: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (id: string) => void;
  correctionRecords?: CorrectionRecord[];
  onSaveCorrectionRecord?: (record: CorrectionRecord, photos: FilePayload[]) => Promise<CorrectionSaveResult>;
  /** 既存レコードの写真読み込み（取り込み時の写真蓄積に使う） */
  onLoadCorrectionPhotos?: (record: CorrectionRecord) => Promise<FilePayload[] | null>;
  /** 本番保管庫タブを開く */
  onOpenExamVault?: (problemId?: string) => void;
  /** その問題の「次にどうする？」窓を開く（任意。v196〜） */
  onNextAction?: (problemId: string) => void;
  /** 実戦演習の予約ボックスの中身（v140） */
  reservationItems?: ExerciseReservationItem[];
  /** 予約をセットに入れた時の消化（ボックスから消す） */
  onConsumeReservation?: (problemId: string) => void;
  /** 予約ボックスから1件外す */
  onRemoveReservation?: (itemId: string) => void;
  /** 予約ボックスの優先順位を押した順番で確定する（v334） */
  onSetReservationPriorities?: (orderedItemIds: string[]) => void;
}

type IntakeKind = 'memo' | 'grading' | 'grading-batch';

export default function ExamSetTab({
  problems,
  folders,
  tags,
  onOpenProblem,
  onGoToProblems,
  onToggleFavorite,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  correctionRecords = [],
  onSaveCorrectionRecord,
  onLoadCorrectionPhotos,
  onOpenExamVault,
  onNextAction,
  reservationItems = [],
  onConsumeReservation,
  onRemoveReservation,
  onSetReservationPriorities,
}: ExamSetTabProps) {
  // ---- Filter (本番セット用に保存。メモ済み絞り込みは使わない) ----
  const [filter, setFilter] = useState<MemoExerciseFilterOptions>(() => loadLastExamSetFilter());
  useEffect(() => {
    saveLastExamSetFilter(filter);
  }, [filter]);
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  // ---- Selection & session ----
  const [selectedProblemIds, setSelectedProblemIds] = useState<string[]>([]);
  const [isConfirmed, setIsConfirmed] = useState<boolean>(false);
  // 確定後の畳み（v310）: 予約ボックス・条件設定を別々に畳む。
  // まとめて畳むと条件設定まで巻き込んで消えるため（v281の1行畳みを分けた）。
  // 確定直後は畳んだ状態から始める。抽選方式・重みは畳まず常時表示（v311）。
  const [reservationFoldOpen, setReservationFoldOpen] = useState<boolean>(false);
  const [filterFoldOpen, setFilterFoldOpen] = useState<boolean>(false);
  // null = 自動（採点が始まっていたら開く）。タップしたらその状態を優先する。
  const [gradingOpenState, setGradingOpenState] = useState<boolean | null>(null);
  const [sessionRecordId, setSessionRecordId] = useState<string | null>(null);
  const [memoEvalImported, setMemoEvalImported] = useState<boolean>(false);
  const [sessionCreatedAt, setSessionCreatedAt] = useState<string>(() => new Date().toISOString());
  const [isAllPreExpanded, setIsAllPreExpanded] = useState<boolean>(false);
  const [expandedPreviewIds, setExpandedPreviewIds] = useState<Set<string>>(new Set());
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);
  useEffect(() => {
    if (!actionFeedback) return;
    const t = setTimeout(() => setActionFeedback(null), 6000);
    return () => clearTimeout(t);
  }, [actionFeedback]);

  // ---- Lottery mode & shared category weights (設計図演習と共通の設定) ----
  const [lotteryMode, setLotteryMode] = useState<MemoExerciseLotteryMode>(() => loadMemoExerciseLotteryMode());
  useEffect(() => {
    saveMemoExerciseLotteryMode(lotteryMode);
  }, [lotteryMode]);
  const [categoryWeights, setCategoryWeights] = useState<Record<number, number>>(() => loadMemoExerciseCategoryWeights());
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
  const isAllWeightsZero = useMemo(
    () => Object.values(categoryWeights).every((w) => (w ?? 0) <= 0),
    [categoryWeights]
  );
  const isCurrentDiffFromDefault = useMemo(
    () =>
      Object.entries(defaultCategoryWeights).some(
        ([cat, defVal]) => Math.abs((categoryWeights[Number(cat)] ?? defVal) - defVal) > 0.001
      ),
    [categoryWeights, defaultCategoryWeights]
  );
  const isDefaultDiffFromHokudai = useMemo(
    () =>
      Object.entries(HOKUDAI_CATEGORY_WEIGHT_DEFAULTS).some(
        ([cat, hokVal]) => Math.abs((defaultCategoryWeights[Number(cat)] ?? hokVal) - hokVal) > 0.001
      ),
    [defaultCategoryWeights]
  );
  const isCustomizedWeights = useMemo(
    () =>
      Object.entries(HOKUDAI_CATEGORY_WEIGHT_DEFAULTS).some(
        ([cat, defVal]) => Math.abs((categoryWeights[Number(cat)] ?? defVal) - defVal) > 0.001
      ),
    [categoryWeights]
  );
  const handleCommitWeight = useCallback((categoryPriority: number, weight: number) => {
    setCategoryWeights((prev) => (prev[categoryPriority] === weight ? prev : { ...prev, [categoryPriority]: weight }));
  }, []);
  const handleCommitDefaultWeight = useCallback((categoryPriority: number, weight: number) => {
    setDefaultCategoryWeights((prev) =>
      prev[categoryPriority] === weight ? prev : { ...prev, [categoryPriority]: weight }
    );
  }, []);
  const handleResetWeightsToDefault = useCallback(() => {
    setCategoryWeights({ ...defaultCategoryWeights });
    setActionFeedback('出題頻度の重みを保存された初期値に戻しました（設計図演習と共通の設定です）。');
  }, [defaultCategoryWeights]);
  const handleSaveCurrentAsDefault = useCallback(() => {
    setDefaultCategoryWeights({ ...categoryWeights });
    setActionFeedback('現在の重みを新しい初期値（デフォルト設定）として保存しました。');
  }, [categoryWeights]);
  const handleResetDefaultWeightsToHokudai = useCallback(() => {
    const hokudai = resetMemoExerciseDefaultCategoryWeightsToHokudai();
    setDefaultCategoryWeights({ ...hokudai });
    setActionFeedback('初期値を理科の標準配分に戻しました。');
  }, []);
  const handleApplyDefaultsToCurrent = useCallback(() => {
    setCategoryWeights({ ...defaultCategoryWeights });
    setWeightsTab('current');
    setActionFeedback('初期値を現在の出題重みに適用しました。');
  }, [defaultCategoryWeights]);

  // 予約ボックスから取りに行く（v140）: 確定前だけ。今のセットへ入れ、
  // 入れた予約はボックスから消える。満杯の時は勝手に追い出さず案内する。
  const handleTakeReservation = useCallback(
    (item: ExerciseReservationItem) => {
      if (isConfirmed) {
        setActionFeedback('確定した後はセットに入れられません。新しい本番セットを始めてから取りに行ってください。');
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

  // ---- Candidates & selection ----
  const candidateProblems = useMemo(
    () => filterMemoExerciseCandidates(problems, filter, new Set<string>()),
    [problems, filter]
  );
  // 除外の仕組みは廃止（v179・ユーザー決定）。抽選系の引数は常に空で固定する。
  const excludedSet = useMemo(() => new Set<string>(), []);
  const selectedProblems = useMemo(() => {
    const map = new Map(problems.map((p) => [p.id, p]));
    return selectedProblemIds.map((id) => map.get(id)).filter((p): p is MathProblem => !!p);
  }, [problems, selectedProblemIds]);

  // Restore session on mount / initial draw
  const sessionRestoredRef = useRef(false);
  useEffect(() => {
    if (sessionRestoredRef.current) return;
    const saved = loadActiveExamSetSession();
    if (saved && saved.problemIds.length > 0) {
      const existingIds = saved.problemIds.filter((id) => problems.some((p) => p.id === id));
      if (existingIds.length > 0) {
        sessionRestoredRef.current = true;
        setSelectedProblemIds(existingIds);
        setIsConfirmed(!!saved.isConfirmed);
        setSessionRecordId(saved.recordId || null);
        setMemoEvalImported(!!saved.memoEvalImported);
        setSessionCreatedAt(saved.createdAt || new Date().toISOString());
        return;
      }
    }
    if (candidateProblems.length > 0 && selectedProblemIds.length === 0) {
      sessionRestoredRef.current = true;
      const drawn = drawMemoExerciseProblems(candidateProblems, lotteryMode, filter.tags, 5, new Set(), categoryWeights);
      setSelectedProblemIds(drawn.map((p) => p.id));
    }
  }, [problems, candidateProblems, lotteryMode, filter.tags, categoryWeights, selectedProblemIds.length]);

  // Persist session
  useEffect(() => {
    if (selectedProblemIds.length === 0) return;
    const session: ExamSetSession = {
      id: 'current',
      createdAt: sessionCreatedAt,
      isConfirmed,
      problemIds: selectedProblemIds,
      excludedProblemIds: [],
      filterSnapshot: filter,
      recordId: sessionRecordId,
      memoEvalImported,
    };
    saveActiveExamSetSession(session);
  }, [selectedProblemIds, isConfirmed, filter, sessionRecordId, memoEvalImported, sessionCreatedAt]);

  // ---- Timer (elapsed based; phases are guides only, never blocks) ----
  const [timerState, setTimerState] = useState<ExamSetTimerState>(() => loadExamSetTimerState());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    saveExamSetTimerState(timerState);
  }, [timerState]);

  // 他端末から新しい演習状態が届いたら、localStorage から再読込する
  // （App 側が「リモートが新しいセクションだけ」書き戻してから通知する）
  useEffect(() => {
    const handler = () => {
      suppressExerciseSyncNotifications(3000);
      const saved = loadActiveExamSetSession();
      sessionRestoredRef.current = true;
      if (saved && saved.problemIds.length > 0) {
        setSelectedProblemIds(saved.problemIds);
        setIsConfirmed(!!saved.isConfirmed);
        setSessionRecordId(saved.recordId || null);
        setMemoEvalImported(!!saved.memoEvalImported);
        setSessionCreatedAt(saved.createdAt || new Date().toISOString());
        if (saved.filterSnapshot) {
          setFilter({ ...DEFAULT_MEMO_EXERCISE_FILTER, ...saved.filterSnapshot, memoFilter: 'all', excludeMemoDone: false });
        }
      } else {
        setSelectedProblemIds([]);
        setIsConfirmed(false);
        setSessionRecordId(null);
        setMemoEvalImported(false);
      }
      setTimerState(loadExamSetTimerState());
      setNowMs(Date.now());
      prevElapsedRef.current = null;
    };
    window.addEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    return () => window.removeEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (timerState.status !== 'running') return;
    setNowMs(Date.now());
    // v275: 経過秒が変わった時だけ再描画する
    const id = window.setInterval(() => {
      setNowMs((prev) => {
        const now = Date.now();
        return Math.floor(now / 1000) === Math.floor(prev / 1000) ? prev : now;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [timerState.status]);
  const elapsedSeconds = computeExamElapsedSeconds(timerState, nowMs);
  const phaseInfo = getExamPhaseInfo(elapsedSeconds);

  const handleStartTimer = useCallback(() => {
    setTimerState((prev) => {
      if (prev.status === 'running') return prev;
      if (prev.status === 'paused') {
        return { status: 'running', accumulatedSeconds: prev.accumulatedSeconds, runningSince: Date.now() };
      }
      return { status: 'running', accumulatedSeconds: 0, runningSince: Date.now() };
    });
  }, []);
  const handlePauseTimer = useCallback(() => {
    setTimerState((prev) => {
      if (prev.status !== 'running') return prev;
      return {
        status: 'paused',
        accumulatedSeconds: computeExamElapsedSeconds(prev, Date.now()),
        runningSince: null,
      };
    });
  }, []);

  // v331: 各問の手書き (メモ用・答案用、端末内保存) と AI Studio へのコピー
  // v337: 手書き画面のタイマーは演習タイマー (経過時間) と同じ表示にする
  const handwriting = useExerciseHandwriting('exam-set', selectedProblems, {
    text: formatExamClock(elapsedSeconds),
    subLabel: phaseInfo.isOvertime ? `延長 +${formatExamClock(phaseInfo.overtimeSec)}` : `${phaseInfo.label}（目安）`,
    running: timerState.status === 'running',
    alert: phaseInfo.isOvertime,
    // v340: 手書き画面から一時停止・再開・開始できる
    onToggle: () => { if (timerState.status === 'running') handlePauseTimer(); else handleStartTimer(); },
  });

  // ---- Phase boundary signals (メモ演習の Time-Up と同じ「振動＋ポップアップ」。
  // 区切りは目安なので合図だけ: タイマーは止めず、フェーズも強制遷移しない) ----
  const [boundaryNotice, setBoundaryNotice] = useState<ExamBoundaryEvent | null>(null);
  const prevElapsedRef = useRef<number | null>(null);
  useEffect(() => {
    // 初回（マウント/復帰時）は現在値を基準にするだけ。過去の区切りを遡って鳴らさない。
    if (prevElapsedRef.current === null) {
      prevElapsedRef.current = elapsedSeconds;
      return;
    }
    const crossed = getCrossedExamBoundaries(prevElapsedRef.current, elapsedSeconds);
    prevElapsedRef.current = elapsedSeconds;
    if (crossed.length > 0 && timerState.status === 'running') {
      triggerVibration();
      // 一度に複数跨いだ場合（タブが裏にいた等）は最後の区切りだけ知らせる
      setBoundaryNotice(crossed[crossed.length - 1]);
    }
  }, [elapsedSeconds, timerState.status]);

  const handleResetTimer = useCallback(() => {
    // 区切り検知の基準をリセットする（次の開始で現在値=0 を基準にし直す）
    prevElapsedRef.current = null;
    setBoundaryNotice(null);
    setTimerState({ status: 'idle', accumulatedSeconds: 0, runningSince: null });
  }, []);

  // ---- Draw / swap / exclude ----
  const handleSelectLotteryMode = useCallback(
    (mode: MemoExerciseLotteryMode) => {
      setLotteryMode(mode);
      if (!isConfirmed && candidateProblems.length > 0) {
        const drawn = drawMemoExerciseProblems(candidateProblems, mode, filter.tags, 5, excludedSet, categoryWeights);
        if (drawn.length > 0) {
          setSelectedProblemIds(drawn.map((p) => p.id));
          setSessionRecordId(null);
          setMemoEvalImported(false);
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
    setSessionRecordId(null);
    setMemoEvalImported(false);
    setActionFeedback(
      `5問を再抽選しました（モード: ${lotteryMode === 'coverage' ? 'A:分野網羅型' : 'B:出題頻度反映型'}、対象候補: ${candidateProblems.length}問${reservedFirst.length > 0 ? `、うち予約ボックスから${reservedFirst.length}問` : ''}）`
    );
  }, [candidateProblems, excludedSet, isConfirmed, lotteryMode, filter.tags, categoryWeights, isAllWeightsZero, reservationItems, onConsumeReservation]);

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

  const handleConfirmSet = useCallback(() => {
    if (selectedProblemIds.length === 0) {
      setActionFeedback('問題が選択されていません。');
      return;
    }
    setIsConfirmed(true);
    setReservationFoldOpen(false);
    setFilterFoldOpen(false);
    setGradingOpenState(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setActionFeedback('本番セットを確定しました。タイマーを開始して、まず15分で5問分の設計図を書きましょう。');
  }, [selectedProblemIds]);

  const handleUnlockSet = useCallback(() => {
    setIsConfirmed(false);
    setReservationFoldOpen(false);
    setFilterFoldOpen(false);
    setActionFeedback('確定を解除しました。入れ替えが可能です。');
  }, []);

  const togglePreview = useCallback((id: string) => {
    setExpandedPreviewIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const updateFilter = useCallback((patch: Partial<MemoExerciseFilterOptions>) => {
    setFilter((prev) => ({ ...prev, ...patch, memoFilter: 'all' as const, excludeMemoDone: false }));
  }, []);
  const handleToggleFolderId = useCallback((folderId: string) => {
    setFilter((prev) => {
      const current = prev.folderIds || [];
      const next = current.includes(folderId) ? current.filter((id) => id !== folderId) : [...current, folderId];
      return { ...prev, folderIds: next };
    });
  }, []);
  const handleClearAllFolders = useCallback(() => {
    setFilter((prev) => ({ ...prev, folderIds: [] }));
  }, []);

  // ---- Records (this session's exam-set record) ----
  const examRecords = useMemo(
    () => correctionRecords.filter((r) => r.kind === 'exam-set'),
    [correctionRecords]
  );
  const sessionRecord = useMemo(() => {
    if (sessionRecordId) return examRecords.find((r) => r.id === sessionRecordId) || null;
    if (selectedProblemIds.length === 5) {
      // recordId 未保存のまま再読み込みされた場合の救済: 問題セットが完全一致する最新レコード
      const sorted = [...examRecords].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      return (
        sorted.find(
          (r) =>
            r.problemIds.length === selectedProblemIds.length &&
            r.problemIds.every((id, i) => id === selectedProblemIds[i])
        ) || null
      );
    }
    return null;
  }, [examRecords, sessionRecordId, selectedProblemIds]);
  // メモ評価はメモの保管庫の別レコードに分けて保存される（そのレコードへの参照）
  const sessionMemoRecord = useMemo(() => {
    if (!sessionRecord) return null;
    if (sessionRecord.memoRecordId) {
      const byId = correctionRecords.find((r) => r.id === sessionRecord.memoRecordId);
      if (byId) return byId;
    }
    return (
      correctionRecords.find(
        (r) => r.id === examMemoRecordId(sessionRecord.id) || r.sourceExamRecordId === sessionRecord.id
      ) || null
    );
  }, [correctionRecords, sessionRecord]);
  const totalScore = totalScoreOfRecord(sessionRecord);
  const gradedCount = useMemo(() => {
    if (!sessionRecord) return 0;
    return sessionRecord.sections.filter((s) => typeof s.score === 'number').length;
  }, [sessionRecord]);
  // 採点パネルの開閉（v281）: 解いてる間は畳む。採点・メモ評価が始まっていたら開く。
  const gradingOpen =
    gradingOpenState ?? (gradedCount > 0 || memoEvalImported || !!sessionMemoRecord);
  const scoreByProblem = useMemo(() => {
    const map = new Map<string, number>();
    if (sessionRecord) {
      for (const s of sessionRecord.sections) {
        if (s.problemId && typeof s.score === 'number') map.set(s.problemId, s.score);
      }
    }
    return map;
  }, [sessionRecord]);

  // Latest exam-set record per problem (for the per-card 「採点履歴を見る」
  // jump buttons). Records are ordered newest-first.
  const latestExamRecordByProblem = useMemo(
    () => buildLatestExamRecordByProblem(examRecords),
    [examRecords]
  );

  // Card button: 採点履歴は本番保管庫タブにあるので、タブ遷移と対象セクションへの
  // フォーカスは App 側（本番保管庫タブ）に任せる。
  const handleJumpToExamRecord = useCallback(
    (problemId: string) => {
      if (!latestExamRecordByProblem.has(problemId)) return;
      onOpenExamVault?.(problemId);
    },
    [latestExamRecordByProblem, onOpenExamVault]
  );

  // ---- Copy helpers ----
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyWithFeedback = useCallback(async (key: string, text: string, okMessage: string) => {
    const success = await copyTextToClipboard(text);
    if (success) {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 3000);
      setActionFeedback(okMessage);
    } else {
      setActionFeedback('クリップボードへのコピーに失敗しました。');
    }
  }, []);

  // ---- Instructions modal ----
  const [isInstructionModalOpen, setIsInstructionModalOpen] = useState(false);
  const [isReorderModalOpen, setIsReorderModalOpen] = useState<boolean>(false);
  const [activeInstructionId, setActiveInstructionId] = useState<string>(EXAM_SET_SYSTEM_INSTRUCTIONS[0].id);
  const activeInstruction: SystemInstructionConfig =
    EXAM_SET_SYSTEM_INSTRUCTIONS.find((c) => c.id === activeInstructionId) || EXAM_SET_SYSTEM_INSTRUCTIONS[0];

  // ---- Intake modal ----
  const [intake, setIntake] = useState<{ open: boolean; kind: IntakeKind; label: string; photoLabel: string; targetProblemId?: string; apiMode?: boolean }>({
    open: false,
    kind: 'memo',
    label: '',
    photoLabel: '写真',
  });
  const openIntake = useCallback((kind: IntakeKind, label: string, photoLabel: string, targetProblemId?: string, apiMode?: boolean) => {
    setIntake({ open: true, kind, label, photoLabel, targetProblemId, apiMode });
  }, []);

  // メモ評価の分離保存: メモレコード（写真つき）を保存し、本番側にはリンク用レコードを置く
  const handleSaveMemoIntake = useCallback(
    async (
      memoRecord: CorrectionRecord,
      photos: FilePayload[],
      examRecord: CorrectionRecord
    ): Promise<CorrectionSaveResult> => {
      if (!onSaveCorrectionRecord) return { status: 'none' };
      const status = await onSaveCorrectionRecord(memoRecord, photos);
      await onSaveCorrectionRecord(examRecord, []);
      return status;
    },
    [onSaveCorrectionRecord]
  );

  const handleImported = useCallback(
    (info: ExamSetImportInfo) => {
      setSessionRecordId(info.record.id);
      if (intake.kind === 'memo') {
        setMemoEvalImported(true);
        setActionFeedback('設計図評価を取り込みました。続けて、同じチャットに5問分の答案をまとめて送って採点を取り込んでください。');
        return;
      }
      // grading: 復習への自動追加は廃止（2026-11-27 の作り替えで復習登録自体が
      // 無くなった。記録が証拠になり、詰まりどころは本人がボタンから書く）
      const unscoredNotes = info.unscoredProblemIds.map((pid) => {
        const idx = selectedProblemIds.indexOf(pid);
        return idx >= 0 ? `第${idx + 1}問` : '一部の問題';
      });
      let msg = `採点を取り込みました（現在 ${gradedCount + info.scored.filter((s) => !scoreByProblem.has(s.problemId)).length}/5問採点済み）。`;
      if (intake.kind === 'grading-batch') {
        msg += info.record.overallText
          ? '全体講評も一緒に保存されています。'
          : '全体講評は含まれていませんでした。';
      }
      if (unscoredNotes.length > 0) {
        msg += ` ${unscoredNotes.join('・')}は点数を読み取れませんでした（記録自体は保存されています）。`;
      }
      setActionFeedback(msg);
    },
    [intake.kind, problems, selectedProblemIds, gradedCount, scoreByProblem]
  );

  const boundaryNoticeText: Record<ExamBoundaryId, { title: string; body: string }> = {
    memoEnd: {
      title: '設計図の時間（目安）が終わりました',
      body: '15分経過の合図です。次は設計図確認の時間（目安）ですが、そのまま設計図を続けても構いません。タイマーは止まらず、実際の経過時間がそのまま記録されます。',
    },
    confirmEnd: {
      title: '設計図確認の時間（目安）が終わりました',
      body: '20分経過の合図です。次は解く時間（目安）ですが、そのまま確認を続けても構いません。タイマーは止まらず、実際の経過時間がそのまま記録されます。',
    },
    totalEnd: {
      title: '120分経過（目安）',
      body: '目安の120分が経過しました。延長して続けることもできます。タイマーは止まらず、経過時間はそのまま記録され続けます。解き終わったら、下の採点ステップへ進んでください。',
    },
  };

  const phaseSteps = [
    { key: 'memo', label: '設計図', range: '0〜15分' },
    { key: 'confirm', label: '設計図確認', range: '15〜20分' },
    { key: 'solve', label: '解く', range: '20〜120分' },
  ] as const;

  return (
    <div className="flex-1 w-full p-3 sm:p-5 md:p-6 space-y-4 md:space-y-6">
      {/* Floating Timer Chip */}
      {selectedProblems.length > 0 && timerState.status !== 'idle' && (
        <aside
          aria-label="本番セットタイマー常時表示"
          style={{ right: 'max(env(safe-area-inset-right, 0px) + 0.75rem, 0.75rem)' }}
          className={`fixed z-35 top-[calc(env(safe-area-inset-top,0px)+5.1rem)] sm:top-[calc(env(safe-area-inset-top,0px)+5.25rem)] landscape:top-[calc(env(safe-area-inset-top,0px)+3.25rem)] bg-slate-900/95 text-white backdrop-blur-md rounded-2xl border shadow-xl px-3 py-2 transition-all duration-200 flex items-center gap-2 select-none print:hidden ${
            phaseInfo.isOvertime
              ? 'border-rose-500/80 ring-2 ring-rose-500/40'
              : 'border-slate-700'
          }`}
        >
          <Timer className={`w-4 h-4 ${phaseInfo.isOvertime ? 'text-rose-300' : 'text-rose-200'}`} />
          <div className="leading-tight">
            <div className="text-sm font-black tabular-nums">{formatExamClock(elapsedSeconds)}</div>
            <div className="text-[9px] font-bold text-slate-300">
              {phaseInfo.isOvertime ? `延長 +${formatExamClock(phaseInfo.overtimeSec)}` : `${phaseInfo.label}（目安）`}
            </div>
          </div>
          {timerState.status === 'running' ? (
            <button type="button" onClick={handlePauseTimer} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer" aria-label="一時停止">
              <Pause className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button type="button" onClick={handleStartTimer} className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer" aria-label="再開">
              <Play className="w-3.5 h-3.5" />
            </button>
          )}
        </aside>
      )}

      {/* Header + Timer Card */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="px-3.5 py-2.5 bg-rose-600 text-white">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="bg-white/90 rounded-xl p-1 shrink-0"><PixelIcon name="examSet" size={24} /></span>
              <h2 className="text-base font-black truncate">本番セット演習</h2>
              <span className="text-[10px] sm:text-xs font-black px-2 py-0.5 rounded-full bg-white/20 text-rose-50 border border-white/20 shrink-0">
                {isConfirmed ? '演習中（確定済み）' : '5問選定中'}
              </span>
              <span className="text-xs font-bold text-rose-100 shrink-0">
                {selectedProblemIds.length}問 ・ 該当{candidateProblems.length}問
              </span>
            </div>
            <div className={`flex items-center gap-3 ${isConfirmed ? 'w-full justify-center py-2' : 'ml-auto shrink-0'}`}>
              <div className="text-right">
                <div className={`${isConfirmed ? 'text-5xl sm:text-6xl' : 'text-3xl'} font-black tabular-nums leading-none`}>{formatExamClock(elapsedSeconds)}</div>
                <div className="text-[10px] font-bold text-rose-100 mt-1">
                  経過時間 / 目安 120分
                  {phaseInfo.isOvertime && <span className="text-white font-black">（+{formatExamClock(phaseInfo.overtimeSec)} 超過）</span>}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                {timerState.status === 'running' ? (
                  <button
                    type="button"
                    onClick={handlePauseTimer}
                    className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white text-rose-700 text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>一時停止</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleStartTimer}
                    className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white text-rose-700 text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>{timerState.status === 'paused' ? '再開' : '開始'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetTimer}
                  className="px-3.5 py-1.5 min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>リセット</span>
                </button>
              </div>
            </div>
          </div>

          {/* Phase stepper (guides only) */}
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {phaseSteps.map((step) => {
              const isCurrent = phaseInfo.phase === step.key;
              const isPast =
                (step.key === 'memo' && elapsedSeconds >= 15 * 60) ||
                (step.key === 'confirm' && elapsedSeconds >= 20 * 60) ||
                (step.key === 'solve' && phaseInfo.isOvertime);
              return (
                <div
                  key={step.key}
                  className={`rounded-xl px-3 py-2 border transition-all ${
                    isCurrent
                      ? 'bg-white text-rose-800 border-white shadow-md'
                      : isPast
                        ? 'bg-white/25 text-white border-white/40'
                        : 'bg-white/10 text-rose-100 border-white/20'
                  }`}
                >
                  <div className="text-xs font-black flex items-center gap-1.5">
                    <span>{step.label}</span>
                    {isCurrent && <span className="text-[9px] bg-rose-600 text-white px-1.5 py-0.2 rounded-full">いまここ（目安）</span>}
                    {isPast && !isCurrent && <Check className="w-3 h-3" />}
                  </div>
                  <div className={`text-[10px] font-bold ${isCurrent ? 'text-rose-500' : 'text-rose-100/80'}`}>
                    {step.range}
                    {isCurrent && !phaseInfo.isOvertime && (
                      <span> ・ 次の目安まで あと {formatExamClock(phaseInfo.phaseRemainingSec)}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 予約ボックス（実戦演習用）: 取りに行くまでセットには入らない。
          確定後は予約ボックスだけを畳む（v310） */}
      {isConfirmed && (
        <FoldBar
          label="予約ボックス"
          summary={`${reservationItems.length}問（確定済み）`}
          open={reservationFoldOpen}
          onToggle={() => setReservationFoldOpen((prev) => !prev)}
          testid="exam-reservation-fold"
        />
      )}
      {(!isConfirmed || reservationFoldOpen) && (
      <ReservationBox
        title="本番セットの予約ボックス"
        accent="rose"
        items={reservationItems}
        titleFor={(id) => problems.find((p) => p.id === id)?.title || id}
        statementFor={(id) => problems.find((p) => p.id === id)?.problemText}
        canTake={!isConfirmed && selectedProblemIds.length < 5}
        takeNote={
          isConfirmed
            ? '確定した後は入れられません。新しい本番セットを始めてから取りに行ってください。'
            : selectedProblemIds.length >= 5
              ? 'セットが5問埋まっています。各問題の「別の問題に変える」を押すと、予約ボックスから入れ替えられます。'
              : null
        }
        onTake={handleTakeReservation}
        onRemove={(itemId) => onRemoveReservation?.(itemId)}
        onSetPriorities={onSetReservationPriorities}
        testidPrefix="exam-reservation"
      />
      )}

      {/* Action Feedback */}
      {actionFeedback && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-900 rounded-2xl text-xs font-bold flex items-start gap-2 shadow-2xs animate-fadeIn">
          <CheckCircle2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
          <span className="leading-relaxed">{actionFeedback}</span>
        </div>
      )}

      {/* Phase Boundary Signal Modal (Pop-up + Vibration; 合図のみ — タイマーは止まらない) */}
      {boundaryNotice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border-2 border-rose-400 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-rose-100 text-rose-600 mx-auto flex items-center justify-center animate-bounce">
              <Bell className="w-8 h-8 fill-rose-500" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                ⏰ {boundaryNoticeText[boundaryNotice.id].title}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {boundaryNoticeText[boundaryNotice.id].body}
              </p>
            </div>
            <div className="pt-2 flex justify-center">
              <button
                type="button"
                onClick={() => setBoundaryNotice(null)}
                className="px-6 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs transition-all cursor-pointer shadow-md active:scale-95"
              >
                確認して閉じる
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Filter Panel */}
      {isConfirmed && (
        <FoldBar
          label="条件設定"
          summary={`該当${candidateProblems.length}問（確定済み）`}
          open={filterFoldOpen}
          onToggle={() => setFilterFoldOpen((prev) => !prev)}
          testid="exam-filter-fold"
        />
      )}
      {(!isConfirmed || filterFoldOpen) && (
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="p-3.5 sm:p-4 flex items-center justify-between border-b border-slate-100 bg-slate-50/50">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-rose-600" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-800">演習問題の検索・絞り込み条件</h3>
            <span className="text-[11px] font-bold text-slate-500 bg-slate-200/70 px-2 py-0.5 rounded-full">
              該当: {candidateProblems.length}問 / 全{problems.length}問
            </span>
          </div>
          {!isConfirmed && (
          <button
            type="button"
            onClick={() => setIsFilterPanelOpen((prev) => !prev)}
            className="px-3 py-1.5 min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <Filter className="w-3.5 h-3.5 text-slate-500" />
            <span>{isFilterPanelOpen ? '条件設定を閉じる' : '条件設定を開く'}</span>
            {isFilterPanelOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          )}
        </div>

        {(isFilterPanelOpen || isConfirmed) && (
          <div className="p-4 sm:p-5 space-y-4 bg-white animate-fadeIn text-xs">
            <div>
              <label className="block text-slate-700 font-bold mb-1">キーワード検索（問題文・大学名・定石・メモ・AI解説）</label>
              <SearchInputBar
                id="exam-set-keyword-search"
                value={filter.keyword}
                placeholder="キーワードを入力（スペース区切りで複数検索）..."
                size="md"
                onSearch={(term) => updateFilter({ keyword: term })}
                onClear={() => updateFilter({ keyword: '' })}
              />
            </div>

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
                      className={`px-2 py-0.5 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold transition-all cursor-pointer ${filter.tagMatchMode === 'all' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
                    >
                      AND (すべて一致)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateFilter({ tagMatchMode: 'any' })}
                      className={`px-2 py-0.5 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold transition-all cursor-pointer ${filter.tagMatchMode === 'any' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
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
                  className={`px-2.5 py-1 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer ${filter.tags.length === 0 ? 'bg-blue-600 text-white shadow-2xs' : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200'}`}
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
                        const next = isSelected ? filter.tags.filter((item) => item !== t) : [...filter.tags, t];
                        updateFilter({ tags: next });
                      }}
                      className={`px-2.5 py-1 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer ${isSelected ? 'bg-blue-600 text-white shadow-2xs' : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'}`}
                    >
                      {t}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="font-bold text-slate-700 flex items-center gap-1">
                  <Folder className="w-3.5 h-3.5 text-amber-500" />
                  <span>フォルダの複数選択（OR条件: 選択したいずれかのフォルダに属する問題を抽出）</span>
                </label>
                {filter.folderIds.length > 0 && (
                  <button type="button" onClick={handleClearAllFolders} className="text-[11px] text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer min-h-[44px] px-2">
                    選択解除（全フォルダ対象）
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2.5 bg-slate-50 rounded-xl border border-slate-200/80">
                <button
                  type="button"
                  onClick={handleClearAllFolders}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${filter.folderIds.length === 0 ? 'bg-amber-600 text-white shadow-2xs font-extrabold' : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'}`}
                >
                  <span>全フォルダ対象</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleFolderId('uncategorized')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${filter.folderIds.includes('uncategorized') ? 'bg-amber-600 text-white shadow-2xs font-extrabold' : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'}`}
                >
                  <Folder className="w-3 h-3 text-slate-500" />
                  <span>未分類のみ</span>
                </button>
                {folders.map((f) => {
                  const isSelected = filter.folderIds.includes(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleToggleFolderId(f.id)}
                      className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${isSelected ? 'bg-amber-600 text-white shadow-2xs font-extrabold' : 'bg-white text-slate-700 hover:bg-slate-200/70 border border-slate-200'}`}
                    >
                      <Folder className={`w-3 h-3 ${isSelected ? 'text-amber-200' : 'text-amber-500'}`} />
                      <span>{f.name}</span>
                      {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-slate-700 font-bold mb-1">習得度</label>
                <select
                  value={filter.masteryFilter}
                  onChange={(e) => updateFilter({ masteryFilter: e.target.value as MasteryFilter })}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-medium text-xs text-slate-800"
                >
                  <option value="all">すべての習得度</option>
                  <option value="unattempted">− 未挑戦のみ</option>
                  <option value="failed">✕ 要復習（出来なかった）</option>
                  <option value="mastered">〇 できた（習得済み）</option>
                </select>
              </div>
              <div className="flex items-center gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => updateFilter({ onlyWeak: !filter.onlyWeak })}
                  className={`flex-1 px-3 py-2 rounded-xl font-bold transition-all border flex items-center justify-center gap-1 cursor-pointer ${filter.onlyWeak ? 'bg-rose-50 border-rose-300 text-rose-700 shadow-2xs' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                  <Flame className={`w-3.5 h-3.5 ${filter.onlyWeak ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`} />
                  <span>苦手のみ</span>
                </button>
                <button
                  type="button"
                  onClick={() => updateFilter({ onlyFavorites: !filter.onlyFavorites })}
                  className={`flex-1 px-3 py-2 rounded-xl font-bold transition-all border flex items-center justify-center gap-1 cursor-pointer ${filter.onlyFavorites ? 'bg-rose-50 border-rose-300 text-rose-700 shadow-2xs' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'}`}
                >
                  <Heart className={`w-3.5 h-3.5 ${filter.onlyFavorites ? 'fill-rose-500 text-rose-500' : 'text-slate-500'}`} />
                  <span>お気に入り</span>
                </button>
              </div>
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setFilter({ ...DEFAULT_MEMO_EXERCISE_FILTER })}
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

      {/* Control Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {isConfirmed ? (
            <span className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-900 border border-rose-300 font-black text-xs flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-rose-700" />
              <span>本番セット確定中（{selectedProblems.length}問・問題文のみ表示）</span>
            </span>
          ) : (
            <span className="px-3 py-1.5 rounded-xl bg-amber-100 text-amber-900 border border-amber-300 font-black text-xs flex items-center gap-1.5">
              <Unlock className="w-4 h-4 text-amber-700" />
              <span>セット調整中（確定前）</span>
            </span>
          )}

          {/* Lottery Mode Switcher (設計図演習と共通)。確定後も常時表示（v311） */}
          <>
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => handleSelectLotteryMode('frequency')}
              className={`px-2.5 py-1 min-h-[44px] rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${lotteryMode === 'frequency' ? 'bg-amber-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              title="理科4科目の配分を反映して重点配分します（設計図演習と共通設定）"
            >
              <span>B: 出題頻度反映型</span>
              <span className={`text-[9px] px-1.5 py-0.2 rounded-full font-black ${lotteryMode === 'frequency' ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'}`}>
                初期値
              </span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectLotteryMode('coverage')}
              className={`px-2.5 py-1 min-h-[44px] rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${lotteryMode === 'coverage' ? 'bg-blue-600 text-white shadow-2xs font-black' : 'text-slate-600 hover:text-slate-900'}`}
              title="化学を1問確保した上で、残り4問をできる限り異なる科目から選定します"
            >
              <span>A: 分野網羅型</span>
            </button>
          </div>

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
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
            title="モードB（配分反映型）の8分野の重み設定（設計図演習と共通・理科比率）"
          >
            <Settings className="w-3.5 h-3.5" />
            <span>出題頻度の重み設定（設計図演習と共通）</span>
          </button>

          <span className="text-[11px] font-bold text-slate-500">候補: {candidateProblems.length}問</span>
          </>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isConfirmed ? (
            <>
              <button
                type="button"
                onClick={handleFullRedraw}
                className="px-3.5 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>5問を再抽選</span>
              </button>
              <button
                type="button"
                onClick={() => setIsAllPreExpanded((prev) => !prev)}
                className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{isAllPreExpanded ? '全文を閉じる' : '全問の全文を見る'}</span>
              </button>
              {selectedProblemIds.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setIsReorderModalOpen(true)}
                  className="px-3 py-2 min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="5問の中身はそのままに、解く順番（第1問〜第5問）だけを入れ替えます"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                  <span>順番を変える</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirmSet}
                disabled={selectedProblemIds.length === 0}
                className="px-4 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ml-auto"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>この5問で確定する</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleUnlockSet}
                className="px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
              >
                <Unlock className="w-3.5 h-3.5" />
                <span>確定を解除</span>
              </button>
              <span className="text-[11px] text-slate-500 font-bold ml-auto">経過 {formatExamClock(elapsedSeconds)} ・ {phaseInfo.label}フェーズ（目安）</span>
            </>
          )}
        </div>
      </div>

      {/* Category Frequency Weights Configuration Panel (Mode B, 設計図演習と共通設定) */}
      {isWeightsSettingsOpen && (
        <div className="bg-white rounded-2xl border-2 border-amber-300/80 p-4 sm:p-5 shadow-sm space-y-4 animate-fadeIn">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-amber-100 pb-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <SlidersHorizontal className="w-4 h-4 text-amber-600 shrink-0" />
                <h4 className="text-sm font-extrabold text-slate-900 truncate">出題頻度の重み設定（モードB: 出題頻度反映型）</h4>
                {isCurrentDiffFromDefault ? (
                  <span className="text-[10px] bg-amber-100 text-amber-900 border border-amber-300 px-2 py-0.5 rounded-full font-black shrink-0">通常重み変更中</span>
                ) : isDefaultDiffFromHokudai ? (
                  <span className="text-[10px] bg-purple-100 text-purple-900 border border-purple-300 px-2 py-0.5 rounded-full font-black shrink-0">カスタム初期値</span>
                ) : null}
              </div>
              <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setWeightsTab('current')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${weightsTab === 'current' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-amber-600" />
                  <span>演習の出題重み（通常）</span>
                  {isCurrentDiffFromDefault && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
                </button>
                <button
                  type="button"
                  onClick={() => setWeightsTab('defaults')}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${weightsTab === 'defaults' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'}`}
                >
                  <Settings className="w-3.5 h-3.5 text-purple-600" />
                  <span>初期値の変更・保存</span>
                  {isDefaultDiffFromHokudai && <span className="w-2 h-2 rounded-full bg-purple-600 shrink-0" />}
                </button>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {weightsTab === 'current'
                  ? '現在の演習（モードB）の抽選に使用する各分野の出題比率です。0にした分野は抽選から完全に除外されます。この設定は設計図演習と共通です（どちらで変えても両方に反映されます）。'
                  : '「初期値に戻す」を実行したときに適用される基準の重みを設定できます。変更した初期値は自動保存されます。この設定は設計図演習と共通です。'}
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
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>初期値に戻す</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCurrentAsDefault}
                    disabled={!isCurrentDiffFromDefault}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl border border-purple-300 bg-purple-50 hover:bg-purple-100 disabled:opacity-40 text-purple-800 text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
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
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                    <span>北大標準に戻す</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyDefaultsToCurrent}
                    className="px-3 py-1.5 min-h-[44px] rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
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

          {weightsTab === 'current' && isAllWeightsZero && (
            <div className="p-3 bg-rose-50 border border-rose-300 rounded-xl flex items-start gap-2.5 text-xs text-rose-900 animate-fadeIn">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-black">すべての分野の重みが 0 に設定されているため、モードB（出題頻度反映型）での抽選ができません。</p>
                <p className="text-rose-700">いずれかの分野のスライダーを 0 より大きくするか、「初期値に戻す」ボタンを押してください。</p>
              </div>
            </div>
          )}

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

          <p className="text-[11px] text-slate-500 font-medium pt-2 border-t border-slate-100">
            ※ この重みは「B: 出題頻度反映型」のみに適用され、「A: 分野網羅型」には影響しません。設定は自動保存され、設計図演習と共通です。
          </p>
        </div>
      )}

      {/* Problem Cards (statement only — 解説・突破口は表示しない) */}
      <div className="space-y-4">
        <h3 className="text-sm font-black text-slate-800 flex items-center gap-2 px-1">
          <FileText className="w-4 h-4 text-rose-600" />
          <span>本番セット {selectedProblems.length}/5問</span>
          {isConfirmed && <span className="text-[10px] font-bold text-slate-500">（演習中は問題文のみ表示されます）</span>}
        </h3>

        {selectedProblems.length === 0 ? (
          <div className="p-8 bg-white border border-dashed border-slate-300 rounded-2xl text-center space-y-3">
            <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto" />
            <p className="text-sm font-bold text-slate-700">{problems.length === 0 ? 'まだ問題が入っていません。' : '現在選ばれている問題がありません。'}</p>
            <p className="text-xs text-slate-500">
              {problems.length === 0
                ? '問題一覧で問題を入れてから、本番セットを組めます。'
                : candidateProblems.length === 0
                  ? '今の条件に合う問題がありません。条件設定で条件を広げてください。再抽選しても同じです。'
                  : '条件を変更するか、再抽選してください。'}
            </p>
            {problems.length === 0 ? (
              onGoToProblems && <button type="button" onClick={onGoToProblems} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer active:scale-95" data-testid="exam-empty-go-problems">問題一覧へ</button>
            ) : (
              <button
                type="button"
                onClick={handleFullRedraw}
                disabled={candidateProblems.length === 0}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                再抽選する
              </button>
            )}
          </div>
        ) : (
          selectedProblems.map((problem, idx) => {
            const fieldTags = parseProblemFields(problem.field);
            const folderNames = getProblemFolderIds(problem)
              .map((fid) => folders.find((f) => f.id === fid)?.name)
              .filter((n): n is string => !!n);
            const mastery = getMasteryStatus(problem);
            const score = scoreByProblem.get(problem.id);
            const latestExamRecord = latestExamRecordByProblem.get(problem.id);
            // Post-confirmation: ALWAYS full text (auto-expanded).
            // Pre-confirmation: full text if master toggle is on OR individual toggle is on.
            const isExpanded = isConfirmed || isAllPreExpanded || expandedPreviewIds.has(problem.id);
            const statementText = extractEffectiveProblemText(problem);
            return (
              <article key={problem.id} className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden hover:shadow-md transition-shadow">
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-black shadow-2xs">
                      第{idx + 1}問
                    </span>
                    {typeof score === 'number' && (
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${score >= EXAM_MAX_SCORE_PER_PROBLEM ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-rose-50 text-rose-700 border-rose-300'}`}>
                        採点済み {score} / {EXAM_MAX_SCORE_PER_PROBLEM}点
                      </span>
                    )}
                    <h4 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug flex-1 min-w-[180px]">
                      {problem.title || '（無題の問題）'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => onToggleFavorite?.(problem.id)}
                      className={`p-2 rounded-xl transition-all cursor-pointer ${problem.isFavorite ? 'text-rose-600 bg-rose-50' : 'text-slate-500 hover:text-rose-500 hover:bg-rose-50/60'}`}
                      title={problem.isFavorite ? 'お気に入りから外す' : 'お気に入りに追加'} aria-label={problem.isFavorite ? 'お気に入りから外す' : 'お気に入りに追加'}
                    >
                      <Heart className={`w-4.5 h-4.5 ${problem.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                    </button>
                    {isConfirmed && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          data-testid="exam-handwriting-open-memo"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.openHandwriting('memo', problem, `第${idx + 1}問の手書きメモ`)}
                          className="px-2.5 py-1.5 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
                          title="この問題のメモをiPadで書きます（端末内に保存）"
                        >
                          メモ手書き{handwriting.hasHandwriting('memo', problem.id) ? 'あり' : ''}
                        </button>
                        <button
                          type="button"
                          data-testid="exam-handwriting-open-answer"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.openHandwriting('answer', problem, `第${idx + 1}問の手書き答案`)}
                          className="px-2.5 py-1.5 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
                          title="この問題の答案をiPadで書きます（端末内に保存）"
                        >
                          答案手書き{handwriting.hasHandwriting('answer', problem.id) ? 'あり' : ''}
                        </button>
                        <button
                          type="button"
                          data-testid="exam-handwriting-copy-memo"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.copyOne('memo', problem, idx, '手書きメモ')}
                          disabled={!handwriting.hasHandwriting('memo', problem.id)}
                          className="px-2.5 py-1.5 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 disabled:opacity-40 border border-indigo-200 text-indigo-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
                          title="この問題の手書きメモだけコピーしてAI Studioを開きます"
                        >
                          メモ1問コピー
                        </button>
                        <button
                          type="button"
                          data-testid="exam-handwriting-copy-answer"
                          data-problem-id={problem.id}
                          onClick={() => handwriting.copyOne('answer', problem, idx, '手書き答案')}
                          disabled={!handwriting.hasHandwriting('answer', problem.id)}
                          className="px-2.5 py-1.5 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 disabled:opacity-40 border border-indigo-200 text-indigo-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
                          title="この問題の手書き答案だけコピーしてAI Studioを開きます"
                        >
                          答案1問コピー
                        </button>
                      </div>
                    )}
                    {!isConfirmed && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleSwapProblem(problem.id, idx)}
                          className="px-2.5 py-1.5 min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1"
                          title="この1問だけを入れ替える。予約ボックスに問題があれば、そこから入ります"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          <span>別の問題に変える</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {problem.university && (
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 border border-blue-200 font-bold flex items-center gap-1">
                        <School className="w-3 h-3" />
                        <span>{problem.university}</span>
                      </span>
                    )}
                    {folderNames.map((f, i) => (
                      <span key={`f${i}`} className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                        {f}
                      </span>
                    ))}
                    {fieldTags.map((t, i) => (
                      <span key={`t${i}`} className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 font-bold">
                        {t}
                      </span>
                    ))}
                  </div>

                  {/* Statement (問題文のみ): expanded = full text with proper math rendering */}
                  {isExpanded ? (
                    /* Full Text View: RenderMarkdown (KaTeX) — same as memo exercise tab */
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
                        {statementText ? (
                          <RenderMarkdown text={statementText} />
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
                    /* Collapsed preview (pre-confirmation) */
                    <div className="relative">
                      <div className="text-sm leading-relaxed text-slate-800 whitespace-pre-wrap break-words bg-slate-50/80 border border-slate-100 rounded-xl p-3.5 max-h-28 overflow-hidden">
                        {extractCleanSnippet(statementText)}
                      </div>
                      {statementText.length > 180 && (
                        <div className="absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-slate-50 to-transparent rounded-b-xl pointer-events-none" />
                      )}
                    </div>
                  )}
                  {/* Individual toggle: hidden once confirmed (auto-expanded) or when the master toggle is on — same as memo tab */}
                  {!isConfirmed && !isAllPreExpanded && (
                    <button
                      type="button"
                      onClick={() => togglePreview(problem.id)}
                      className="text-xs font-bold text-rose-700 hover:text-rose-900 underline cursor-pointer"
                    >
                      {isExpanded ? '問題文を閉じる' : '問題文の全文を見る'}
                    </button>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {/* Jump to this problem's latest grading record in 本番保管庫 (only when a record exists — same as memo tab) */}
                    {latestExamRecord && (
                      <button
                        type="button"
                        data-testid="exam-card-history-btn"
                        data-problem-id={problem.id}
                        onClick={() => handleJumpToExamRecord(problem.id)}
                        className="px-3 py-2 min-h-[44px] rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="本番保管庫タブで、この問題の最新の採点を開きます"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>採点履歴を見る</span>
                        <span className="text-[10px] font-bold text-teal-500">
                          {new Date(latestExamRecord.createdAt).toLocaleDateString('ja-JP', {
                            month: 'numeric',
                            day: 'numeric',
                          })}
                        </span>
                      </button>
                    )}
                    {/* 次にどうする？（v196〜。ミス記録を書く入口は窓の中に残る） */}
                    {onNextAction && (
                      <button
                        type="button"
                        data-testid="exam-card-next-action-btn"
                        data-problem-id={problem.id}
                        onClick={() => onNextAction(problem.id)}
                        className="px-3 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 border border-indigo-600 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                        title="この問題を次にどうするか決める（設計図演習・本番セットの予約ボックス／復習ボックス／ミス記録／そのまま）"
                      >
                        <ListPlus className="w-3.5 h-3.5" />
                        <span><NextActionLabel problemId={problem.id} /></span>
                      </button>
                    )}
                  </div>

                  {/* Mastery quick control */}
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                    <span className="text-[11px] font-bold text-slate-500">習得度: {MASTERY_CONFIGS[mastery].label}</span>
                    <div className="flex items-center gap-1" role="group" aria-label="習得度を直接設定">
                      {(Object.keys(MASTERY_CONFIGS) as MasteryStatus[]).map((status) => {
                        const cfg = MASTERY_CONFIGS[status];
                        const active = mastery === status;
                        return (
                          <button
                            key={status}
                            type="button"
                            onClick={() => onSetMasteryStatus?.(problem.id, status)}
                            className={`px-2 py-1 min-h-[44px] rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${active ? cfg.activePillClass : cfg.inactivePillClass}`}
                          >
                            {cfg.shortLabel} {cfg.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </div>

      {/* Grading Relay Panel */}
      {isConfirmed && selectedProblems.length > 0 && (
        <div className="bg-white rounded-2xl border-2 border-rose-200 shadow-sm overflow-hidden">
          <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Bot className="w-6 h-6 text-rose-300" />
              <div>
                <h3 className="text-sm sm:text-base font-black">外部AI採点（API直接／Google AI Studio）</h3>
                {gradingOpen && (
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    5問すべて解き終えたら、①設計図評価（答案を見る前にブラインド評価）→ ②5問まとめて採点＋全体講評 の順に進めます。APIボタンなら写真を選ぶだけでアプリ内完結、コピー往復も従来通り使えます。
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-black flex items-center gap-1.5">
                <Trophy className="w-4 h-4 text-amber-300" />
                <span>採点 {gradedCount}/5問</span>
                {gradedCount > 0 && <span>・ 合計 {totalScore} / {EXAM_TOTAL_MAX_SCORE}点</span>}
              </span>
              <button
                type="button"
                onClick={() => setGradingOpenState(!gradingOpen)}
                aria-expanded={gradingOpen}
                data-testid="exam-grading-fold"
                className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white text-slate-900 text-xs font-black transition-all cursor-pointer flex items-center gap-1 active:scale-95"
              >
                {gradingOpen ? '畳む' : '解き終わったら開く'}
                {gradingOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={openAiStudioNewChat}
                data-testid="exam-aistudio-open"
                className="px-3 py-1.5 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                title="新しいタブでGoogle AI Studioの新規チャットを開きます（この画面はそのまま残ります）"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>AI Studioを開く</span>
              </button>
              {gradingOpen && (
              <>
              <button
                type="button"
                onClick={() => setIsInstructionModalOpen(true)}
                className="px-3 py-1.5 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black transition-all cursor-pointer"
              >
                System Instruction を開く
              </button>
              <button
                type="button"
                onClick={() => onOpenExamVault?.()}
                className="px-3 py-1.5 min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
              >
                <History className="w-3.5 h-3.5" />
                <span>本番セットの記録</span>
              </button>
              </>
              )}
            </div>
          </div>

          {gradingOpen && (
          <div className="p-4 sm:p-5 space-y-5">
            {/* Step 1: memo evaluation (blind, before answers) */}
            <section className="space-y-2.5">
              <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-black flex items-center justify-center">1</span>
                設計図評価（最初に・答案の前に送る）
                {(memoEvalImported || !!sessionMemoRecord) && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300 text-[10px] font-black">取り込み済み</span>
                )}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                その回のメモ（5問分）の写真を添付して、答案を出す前に評価してもらいます。答案を見た後の評価の甘さを避けるため、先にこの評価だけを確定させます。
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyWithFeedback(
                      'exam-memo-data',
                      `【メモ評価のお願い】本番セット演習（5問・120分）のメモ評価をお願いします。System Instruction「① メモ評価」に従い、答案を見る前のブラインド評価をしてください。\n\n${formatExamMemoProblemsForAiStudio(selectedProblems)}`,
                      '設計図評価用データ（5問分の問題文＋読み始め）をコピーしました。AI Studioのチャットに貼り、5問分のメモ写真を添付してください。'
                    )
                  }
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  {copiedKey === 'exam-memo-data' ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKey === 'exam-memo-data' ? 'コピー済み' : '設計図評価用データをコピー'}</span>
                </button>
                <button
                  type="button"
                  data-testid="exam-handwriting-copy-all-memo"
                  onClick={() => handwriting.copyAll('memo', `【メモ評価のお願い】本番セット演習（5問・120分）のメモ評価をお願いします。System Instruction「① メモ評価」に従い、答案を見る前のブラインド評価をしてください。\n\n${formatExamMemoProblemsForAiStudio(selectedProblems)}`, '手書きメモ')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="プロンプトと手書きメモ5枚をまとめてコピーしてAI Studioを開きます"
                >
                  <Copy className="w-4 h-4" />
                  <span>プロンプトと手書きメモをコピーしてAI Studioへ</span>
                </button>

                <button
                  type="button"
                  data-testid="exam-copy-handwriting-only-memo"
                  onClick={() => void handwriting.copyHandwritingOnly('memo', '手書きメモ')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 border border-indigo-300 text-indigo-700 text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="手書きメモ全部を1枚画像にしてコピーだけします（AI Studioは開きません）"
                >
                  <Copy className="w-4 h-4" />
                  <span>手書きだけコピー</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIntake('memo', 'APIで設計図評価', 'メモ（5問分）の写真', undefined, true)}
                  data-testid="exam-api-memo-button"
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <Bot className="w-4 h-4" />
                  <span>APIで設計図評価</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIntake('memo', '設計図評価の取り込み', 'メモ（5問分）の写真')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>設計図評価を取り込む</span>
                </button>
              </div>
            </section>

            {/* Step 2: batch grading + overall comment */}
            <section className="space-y-2.5 border-t border-slate-100 pt-4">
              <h4 className="text-xs font-black text-slate-800 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-rose-600 text-white text-[11px] font-black flex items-center justify-center">2</span>
                採点と全体講評（5問まとめて）
                {sessionRecord?.overallText && (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300 text-[10px] font-black">全体講評 取り込み済み</span>
                )}
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                5問分の「問題文＋解説（全文）」をまとめてコピーして同じチャットに貼り、答案写真を第1問から順に添付します（1問に複数枚ある場合は、その問題の分を続けて添付）。返信には5問分の採点と全体講評がまとめて返るので、1回貼れば自動で振り分けます。解説と違う解き方（別解）の場合は、解説と比べずに問題文から独自に検証して採点するよう指示文に明記してあります。
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyWithFeedback(
                      'exam-grading-batch-data',
                      `【採点のお願い】本番セット演習（5問・120分）の採点をお願いします。System Instruction「② 採点」に従い、5問分をまとめて採点し、最後に全体講評を書いてください。答案写真は第1問から順に添付します。1問に複数枚ある場合は、その問題の分を続けて添付します。\n\n${formatExamGradingProblemsForAiStudio(selectedProblems)}`,
                      '5問分の採点用データ（問題文＋解説全文）をコピーしました。同じチャットに貼り、答案写真を第1問から順に添付してください。'
                    )
                  }
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  {copiedKey === 'exam-grading-batch-data' ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedKey === 'exam-grading-batch-data' ? 'コピー済み' : '5問まとめて採点データをコピー'}</span>
                </button>
                <button
                  type="button"
                  data-testid="exam-handwriting-copy-all-answer"
                  onClick={() => handwriting.copyAll('answer', `【採点のお願い】本番セット演習（5問・120分）の採点をお願いします。System Instruction「② 採点」に従い、5問分をまとめて採点し、最後に全体講評を書いてください。手書き答案は第1問から順に付けます。\n\n${formatExamGradingProblemsForAiStudio(selectedProblems)}`, '手書き答案')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="プロンプトと手書き答案5枚をまとめてコピーしてAI Studioを開きます"
                >
                  <Copy className="w-4 h-4" />
                  <span>プロンプトと手書き答案をコピーしてAI Studioへ</span>
                </button>

                <button
                  type="button"
                  data-testid="exam-copy-handwriting-only-answer"
                  onClick={() => void handwriting.copyHandwritingOnly('answer', '手書き答案')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-indigo-50 border border-indigo-300 text-indigo-700 text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                  title="手書き答案全部を1枚画像にしてコピーだけします（AI Studioは開きません）"
                >
                  <Copy className="w-4 h-4" />
                  <span>手書きだけコピー</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIntake('grading-batch', 'APIで採点', '答案写真（問題ごと）', undefined, true)}
                  data-testid="exam-api-grading-button"
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <Bot className="w-4 h-4" />
                  <span>APIで採点</span>
                </button>
                <button
                  type="button"
                  onClick={() => openIntake('grading-batch', '採点と全体講評の取り込み', '答案写真（問題ごと）')}
                  className="px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <ClipboardPaste className="w-4 h-4" />
                  <span>採点と全体講評をまとめて取り込む</span>
                </button>
              </div>
              <div className="space-y-2">
                {selectedProblems.map((problem, idx) => {
                  const score = scoreByProblem.get(problem.id);
                  const key = `exam-grading-${problem.id}`;
                  return (
                    <div key={problem.id} className="flex flex-wrap items-center gap-2 p-3 rounded-xl border border-slate-200 bg-slate-50/60">
                      <span className="px-2 py-0.5 rounded-md bg-slate-800 text-white text-[10px] font-black">第{idx + 1}問</span>
                      <span className="text-xs font-bold text-slate-800 flex-1 min-w-[160px] truncate">{problem.title || '（無題の問題）'}</span>
                      {typeof score === 'number' ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-black border ${score >= EXAM_MAX_SCORE_PER_PROBLEM ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-rose-50 text-rose-700 border-rose-300'}`}>
                          {score} / {EXAM_MAX_SCORE_PER_PROBLEM}点
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black border bg-white text-slate-500 border-slate-300">未採点</span>
                      )}
                      <button
                        type="button"
                        title="この問題だけ採点し直す時に使います"
                        onClick={() =>
                          copyWithFeedback(
                            key,
                            `【採点のお願い】第${idx + 1}問だけの採点をお願いします。System Instruction「② 採点」に従い、添付した答案写真を採点してください。全体講評は不要です。\n\n${formatExamGradingProblemForAiStudio(problem, idx)}`,
                            `第${idx + 1}問の採点用データ（問題文＋解説全文）をコピーしました。同じチャットに貼り、この問題の答案写真を添付してください。`
                          )
                        }
                        className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-600 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95"
                      >
                        {copiedKey === key ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === key ? 'コピー済み' : '1問だけコピー'}</span>
                      </button>
                      <button
                        type="button"
                        title="この問題だけの採点を取り込む時に使います"
                        onClick={() => openIntake('grading', `第${idx + 1}問の採点の取り込み`, `第${idx + 1}問の答案写真`, problem.id)}
                        className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1 active:scale-95"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        <span>1問だけ取り込む</span>
                      </button>
                      {typeof score === 'number' && (
                        <>
                          <button type="button" onClick={() => onOpenProblem(problem.id)} className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-teal-700 text-white text-[11px] font-black cursor-pointer active:scale-95" data-testid="exam-after-grading-explanation">解説を読む</button>
                          {onNextAction && <button type="button" onClick={() => onNextAction(problem.id)} className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95" data-testid="exam-after-grading-next">ミスを残す・次を決める</button>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
          )}
        </div>
      )}

      {/* System Instruction Modal */}
      {isInstructionModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-4" role="dialog" aria-modal="true">
          <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden animate-fadeIn">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <Bot className="w-5 h-5 text-rose-300" />
                <div>
                  <h3 className="text-sm font-black">本番セット用 System Instruction</h3>
                  <p className="text-[10px] text-slate-300">Google AI Studio の System Instructions に登録して使います</p>
                </div>
              </div>
              <button type="button" onClick={() => setIsInstructionModalOpen(false)} className="p-2 rounded-xl hover:bg-white/10 text-white cursor-pointer" aria-label="閉じる">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 sm:p-5 space-y-3 overflow-y-auto">
              <div className="flex flex-wrap gap-1.5">
                {EXAM_SET_SYSTEM_INSTRUCTIONS.map((cfg) => (
                  <button
                    key={cfg.id}
                    type="button"
                    onClick={() => setActiveInstructionId(cfg.id)}
                    className={`px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-black border transition-all cursor-pointer ${activeInstruction.id === cfg.id ? 'bg-rose-600 text-white border-rose-600 shadow-md' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}
                  >
                    {cfg.name}
                  </button>
                ))}
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-[11px] text-rose-900 leading-relaxed font-medium">
                <p className="font-black mb-1">使い方（1つのチャットで進める）</p>
                <p>
                  最初は「① メモ評価」を System Instructions に登録してメモ評価を受けます。採点に移るときは、同じチャットの System Instructions を「② 採点」に差し替えてください（チャットの履歴は残ります）。②は5問まとめての採点と全体講評を1回の返信で返す指示文です。
                </p>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{activeInstruction.purpose}</p>
              <textarea
                readOnly
                value={activeInstruction.instructionText}
                rows={14}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed font-mono text-slate-800"
              />
              <button
                type="button"
                onClick={() => copyWithFeedback(`exam-inst-${activeInstruction.id}`, activeInstruction.instructionText, `「${activeInstruction.name}」の指示文をコピーしました。`)}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black shadow-md transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95"
              >
                {copiedKey === `exam-inst-${activeInstruction.id}` ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copiedKey === `exam-inst-${activeInstruction.id}` ? 'コピー済み' : 'この指示文をコピー'}</span>
              </button>
            </div>
          </div>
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

      {/* Intake Modal */}
      {handwriting.modal}
      {handwriting.feedback && (
        <p data-testid="exam-handwriting-feedback" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-xl px-3 py-2 shadow-lg">{handwriting.feedback}</p>
      )}
      <ExamSetIntakeModal
        isOpen={intake.open}
        onClose={() => setIntake((prev) => ({ ...prev, open: false }))}
        intakeLabel={intake.label}
        photoLabel={intake.photoLabel}
        intakeKind={intake.kind}
        targetProblemId={intake.targetProblemId}
        problemIds={selectedProblemIds}
        problems={problems}
        existingRecord={sessionRecord}
        existingMemoRecord={sessionMemoRecord}
        apiMode={!!intake.apiMode}
        initialPhotos={
          !intake.open
            ? []
            : intake.kind === 'memo'
            ? handwriting.getPhotoPayloads('memo', '手書きメモ')
            : intake.kind === 'grading-batch'
              ? handwriting.getPhotoPayloads('answer', '手書き答案')
              : intake.kind === 'grading'
                ? handwriting.getPhotoPayloads('answer', '手書き答案', intake.targetProblemId)
                : []
        }
        memoEvalText={
          sessionMemoRecord
            ? sessionMemoRecord.rawText?.trim() ||
              sessionMemoRecord.sections
                .map((s) => [s.heading, s.memoBody || s.body].filter(Boolean).join('\n'))
                .filter(Boolean)
                .join('\n\n')
            : undefined
        }
        onSaveMemoIntake={handleSaveMemoIntake}
        onSave={onSaveCorrectionRecord}
        onLoadExistingPhotos={onLoadCorrectionPhotos}
        onImported={handleImported}
      />
    </div>
  );
}
