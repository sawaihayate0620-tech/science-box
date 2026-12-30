import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  BookOpen,
  Bot,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  Crosshair,
  ExternalLink,
  Heart,
  ListPlus,
  Pause,
  PenLine,
  Play,
  RotateCcw,
  Search,
  Shuffle,
  Timer,
  Trash2,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import type {
  CorrectionMediaStatus,
  CorrectionSaveResult,
  CorrectionRecord,
  FilePayload,
  MasteryStatus,
  MathProblem,
  ProblemFolder,
} from '../types';
import { RenderMarkdown } from '../lib/math';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { getMasteryStatus, MASTERY_CONFIGS, type MasteryFilter } from '../lib/masteryUtils';
import {
  CATEGORY_WEIGHT_SETTING_ITEMS,
  DEFAULT_MEMO_EXERCISE_FILTER,
  filterMemoExerciseCandidates,
  formatTimerDigital,
  pickReservedProblemsRandomly,
  replenishProblem,
  type MemoExerciseFilterOptions,
} from '../lib/memoExerciseUtils';
import {
  copyTextToClipboard,
  loadMemoExerciseCategoryWeights,
  loadMemoExerciseLotteryMode,
  saveMemoExerciseCategoryWeights,
  saveMemoExerciseLotteryMode,
  triggerVibration,
  type MemoExerciseLotteryMode,
} from '../lib/memoExerciseStorage';
import {
  clampSingleExerciseDuration,
  DEFAULT_SINGLE_EXERCISE_TIMER_STATE,
  loadActiveSingleExerciseSession,
  loadLastSingleExerciseFilter,
  loadSingleExerciseTimerState,
  saveActiveSingleExerciseSession,
  saveLastSingleExerciseFilter,
  saveSingleExerciseTimerState,
  type SingleExerciseDuration,
  type SingleExerciseMode,
  type SingleExerciseSession,
  type SingleExerciseTimerState,
} from '../lib/singleExerciseStorage';
import {
  formatSingleGradingProblemForAiStudio,
  formatSingleMemoProblemForAiStudio,
  getExamSectionParts,
} from '../lib/examSetUtils';
import {
  SINGLE_EXERCISE_SYSTEM_INSTRUCTIONS,
  SINGLE_GRADING_INSTRUCTION,
  SINGLE_MEMO_EVAL_INSTRUCTION,
} from '../lib/singleExerciseInstructions';
import { EXERCISE_REMOTE_APPLIED_EVENT } from '../lib/exerciseSyncSignal';
import type { ExerciseReservationItem } from '../lib/exerciseReservations';
import { openAiStudioNewChat } from '../lib/aiStudioLink';
import { confirmDialog } from './ui/confirm-dialog';
import { useExerciseHandwriting } from './ExerciseHandwriting';
import ExamSetIntakeModal, { type ExamSetImportInfo } from './ExamSetIntakeModal';
import ReservationBox from './ReservationBox';
import { ProblemPickerModal } from './ProblemPickerModal';
import { SearchInputBar } from './SearchInputBar';
import { NextActionLabel } from './NextActionLabel';
import { SUBJECT_ANSWER_CHECKS, subjectOfProblem } from '../lib/subjectPayload';
import SubjectSolvingFlow from './SubjectSolvingFlow';

export interface SingleExerciseLaunch {
  problemId: string;
  nonce: number;
  replace?: boolean;
}

interface SingleExerciseTabProps {
  problems: MathProblem[];
  folders: ProblemFolder[];
  tags: string[];
  correctionRecords?: CorrectionRecord[];
  onSaveCorrectionRecord?: (record: CorrectionRecord, photos: FilePayload[]) => Promise<CorrectionSaveResult>;
  onLoadCorrectionPhotos?: (record: CorrectionRecord) => Promise<FilePayload[] | null>;
  onOpenProblem: (id: string) => void;
  /** 問題がまだ無い時に問題一覧へ戻る入口（任意） */
  onGoToProblems?: () => void;
  onToggleFavorite?: (id: string) => void;
  onSetMasteryStatus?: (id: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (id: string) => void;
  onNextAction?: (problemId: string) => void;
  onWriteMistakeRecord?: (problemId: string) => void;
  onOpenSingleVault?: (problemId?: string) => void;
  reservationItems?: ExerciseReservationItem[];
  onConsumeReservation?: (problemId: string) => void;
  onRemoveReservation?: (itemId: string) => void;
  onSetReservationPriorities?: (orderedItemIds: string[]) => void;
  launch?: SingleExerciseLaunch | null;
  onClearLaunch?: () => void;
  onRequestStartSingle: (
    problemId: string,
    options?: { preserveSettings?: boolean }
  ) => Promise<boolean>;
}

type IntakeState = { kind: 'memo' | 'grading'; apiMode: boolean } | null;

export default function SingleExerciseTab({
  problems,
  folders,
  tags,
  correctionRecords = [],
  onSaveCorrectionRecord,
  onLoadCorrectionPhotos,
  onOpenProblem,
  onGoToProblems,
  onToggleFavorite,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  onNextAction,
  onWriteMistakeRecord,
  onOpenSingleVault,
  reservationItems = [],
  onConsumeReservation,
  onRemoveReservation,
  onSetReservationPriorities,
  launch,
  onClearLaunch,
  onRequestStartSingle,
}: SingleExerciseTabProps) {
  const [session, setSession] = useState<SingleExerciseSession | null>(() =>
    loadActiveSingleExerciseSession()
  );
  const [timer, setTimer] = useState<SingleExerciseTimerState>(() => loadSingleExerciseTimerState());
  const [filter, setFilter] = useState<MemoExerciseFilterOptions>(() => loadLastSingleExerciseFilter());
  const [lotteryMode, setLotteryMode] = useState<MemoExerciseLotteryMode>(() =>
    loadMemoExerciseLotteryMode()
  );
  const [categoryWeights, setCategoryWeights] = useState<Record<number, number>>(() =>
    loadMemoExerciseCategoryWeights()
  );
  const [filterOpen, setFilterOpen] = useState(false);
  const [weightsOpen, setWeightsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [intake, setIntake] = useState<IntakeState>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [instructionId, setInstructionId] = useState(SINGLE_EXERCISE_SYSTEM_INSTRUCTIONS[0].id);
  const [instructionCopied, setInstructionCopied] = useState(false);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const pendingClearRef = useRef(false);
  const lastLaunchNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(t);
  }, [feedback]);

  useEffect(() => saveLastSingleExerciseFilter(filter), [filter]);
  useEffect(() => saveMemoExerciseLotteryMode(lotteryMode), [lotteryMode]);
  useEffect(() => saveMemoExerciseCategoryWeights(categoryWeights), [categoryWeights]);

  const problem = useMemo(
    () => (session ? problems.find((p) => p.id === session.problemId) ?? null : null),
    [problems, session]
  );
  const selectedProblems = useMemo(() => (problem ? [problem] : []), [problem]);

  const toggleTimer = useCallback(() => {
    const cur = timerRef.current;
    if (!sessionRef.current) return;
    if (cur.status === 'running') {
      const left = cur.targetEndTime
        ? Math.max(0, Math.round((cur.targetEndTime - Date.now()) / 1000))
        : cur.remainingSeconds;
      const next: SingleExerciseTimerState =
        left <= 0
          ? { ...cur, remainingSeconds: 0, status: 'completed', targetEndTime: null }
          : { ...cur, remainingSeconds: left, status: 'paused', targetEndTime: null };
      setTimer(next);
      saveSingleExerciseTimerState(next);
      return;
    }
    const remaining = cur.status === 'completed' || cur.remainingSeconds <= 0
      ? cur.durationMinutes * 60
      : cur.remainingSeconds;
    const next: SingleExerciseTimerState = {
      ...cur,
      remainingSeconds: remaining,
      status: 'running',
      targetEndTime: Date.now() + remaining * 1000,
    };
    setTimer(next);
    saveSingleExerciseTimerState(next);
  }, []);

  const handwriting = useExerciseHandwriting(
    'single-exercise',
    selectedProblems,
    {
      text: formatTimerDigital(timer.remainingSeconds),
      subLabel: session
        ? session.mode === 'memo'
          ? `1問演習・設計図だけ・${timer.durationMinutes}分`
          : `1問演習・答案まで・${timer.durationMinutes}分`
        : '1問演習',
      running: timer.status === 'running',
      alert: timer.status === 'completed' || (timer.status === 'running' && timer.remainingSeconds <= 60),
      onToggle: toggleTimer,
    },
    { hideSpoilers: true }
  );
  const clearHandwritingRef = useRef(handwriting.clearHandwriting);
  clearHandwritingRef.current = handwriting.clearHandwriting;

  const reloadFromStorage = useCallback((clearHandwritingAfter: boolean) => {
    const nextSession = loadActiveSingleExerciseSession();
    const nextTimer = loadSingleExerciseTimerState();
    if (clearHandwritingAfter) pendingClearRef.current = true;
    setSession(nextSession);
    setTimer(nextTimer);
    if (nextSession) setFilter({ ...DEFAULT_MEMO_EXERCISE_FILTER, ...nextSession.filterSnapshot });
  }, []);

  // 直接ジャンプの受け渡し。nonceで同じ問題・同じ画面でも必ず拾う。
  useEffect(() => {
    if (!launch || lastLaunchNonceRef.current === launch.nonce) return;
    lastLaunchNonceRef.current = launch.nonce;
    reloadFromStorage(!!launch.replace);
    onClearLaunch?.();
  }, [launch, onClearLaunch, reloadFromStorage]);

  // 他端末で開始・終了・タイマー変更が届いたら読み直す。
  useEffect(() => {
    const handler = () => {
      const before = sessionRef.current;
      const after = loadActiveSingleExerciseSession();
      const changedProblem = before?.problemId !== after?.problemId;
      const terminated = !!before && !after;
      reloadFromStorage(changedProblem || terminated);
    };
    window.addEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    return () => window.removeEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
  }, [reloadFromStorage]);

  // 問題が替わった描画の後で手書きを消す（読み込み競合はhook側で防ぐ）。
  useEffect(() => {
    if (!pendingClearRef.current) return;
    pendingClearRef.current = false;
    clearHandwritingRef.current();
  }, [session?.id, session?.problemId]);

  // タイマー進行。保存は意味のある変化だけ（開始・一時停止・完了）。
  useEffect(() => {
    if (timer.status !== 'running' || !timer.targetEndTime) return;
    const tick = () => {
      const cur = timerRef.current;
      if (cur.status !== 'running' || !cur.targetEndTime) return;
      const left = Math.max(0, Math.round((cur.targetEndTime - Date.now()) / 1000));
      if (left <= 0) {
        const next: SingleExerciseTimerState = {
          ...cur,
          remainingSeconds: 0,
          status: 'completed',
          targetEndTime: null,
        };
        setTimer(next);
        saveSingleExerciseTimerState(next);
        triggerVibration();
      } else if (left !== cur.remainingSeconds) {
        setTimer({ ...cur, remainingSeconds: left });
      }
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [timer.status, timer.targetEndTime]);

  const memoCorrectionProblemIds = useMemo(() => {
    const ids = new Set<string>();
    for (const record of correctionRecords) {
      if (record.kind !== 'memo-exercise') continue;
      for (const id of record.problemIds) ids.add(id);
      for (const section of record.sections) if (section.problemId) ids.add(section.problemId);
    }
    return ids;
  }, [correctionRecords]);

  const candidates = useMemo(
    () => filterMemoExerciseCandidates(problems, filter, memoCorrectionProblemIds),
    [problems, filter, memoCorrectionProblemIds]
  );

  const existingRecord = useMemo(() => {
    if (!session?.recordId) return null;
    return correctionRecords.find((r) => r.id === session.recordId && r.kind === 'single') ?? null;
  }, [correctionRecords, session?.recordId]);

  const existingSection = existingRecord?.sections.find((s) => s.problemId === session?.problemId);
  const existingParts = existingSection ? getExamSectionParts(existingSection) : null;
  const score = typeof existingSection?.score === 'number' ? existingSection.score : null;

  const updateFilter = (patch: Partial<MemoExerciseFilterOptions>) =>
    setFilter((prev) => ({ ...prev, ...patch }));

  const updateSession = useCallback((patch: Partial<SingleExerciseSession>) => {
    const cur = sessionRef.current;
    if (!cur) return;
    const next = { ...cur, ...patch };
    sessionRef.current = next;
    setSession(next);
    saveActiveSingleExerciseSession(next);
  }, []);

  const resetTimer = useCallback((duration: SingleExerciseDuration) => {
    const next: SingleExerciseTimerState = {
      durationMinutes: duration,
      remainingSeconds: duration * 60,
      status: 'idle',
      targetEndTime: null,
    };
    setTimer(next);
    saveSingleExerciseTimerState(next);
  }, []);

  const changeMode = (mode: SingleExerciseMode) => {
    if (!session || timer.status === 'running' || session.mode === mode) return;
    // その1問演習で設定したモードごとの時間を思い出す（答案17分→メモ→答案17分）。
    const duration = session.modeDurations[mode];
    updateSession({ mode, durationMinutes: duration });
    resetTimer(duration);
  };

  const adjustDuration = (deltaMinutes: number) => {
    if (!session || timer.status === 'running') return;
    const duration = clampSingleExerciseDuration(
      session.durationMinutes + deltaMinutes,
      session.durationMinutes
    );
    if (duration === session.durationMinutes) return;
    updateSession({
      durationMinutes: duration,
      modeDurations: { ...session.modeDurations, [session.mode]: duration },
    });
    resetTimer(duration);
  };

  const startProblem = useCallback(
    async (problemId: string): Promise<boolean> => {
      if (sessionRef.current?.problemId === problemId) {
        setFeedback('この問題で1問演習中です');
        return true;
      }
      return onRequestStartSingle(problemId, { preserveSettings: true });
    },
    [onRequestStartSingle]
  );

  const drawOne = async () => {
    const eligible = candidates.filter((p) => p.id !== session?.problemId);
    const pool = eligible.length > 0 ? eligible : candidates;
    if (pool.length === 0) {
      setFeedback('条件に合う問題がありません。条件をゆるめてください');
      return;
    }
    const reserved = pickReservedProblemsRandomly(reservationItems, pool, 1)[0];
    const chosen = reserved ?? replenishProblem(pool, [], new Set(), lotteryMode, categoryWeights);
    if (!chosen) {
      setFeedback(
        lotteryMode === 'frequency'
          ? '重みがすべて0か、条件に合う問題がありません。重み設定を見直してください'
          : '条件に合う問題がありません'
      );
      return;
    }
    const ok = await startProblem(chosen.id);
    if (ok && reserved) onConsumeReservation?.(chosen.id);
    if (ok) setFeedback(reserved ? '予約ボックスから1問選びました' : '1問抽選しました');
  };

  const takeReservation = async (item: ExerciseReservationItem) => {
    const ok = await startProblem(item.problemId);
    if (ok) onConsumeReservation?.(item.problemId);
  };

  const endExercise = async () => {
    if (!session) return;
    const hasWork =
      timer.status === 'running' ||
      timer.status === 'paused' ||
      timer.status === 'completed' ||
      (problem ? handwriting.hasHandwriting('memo', problem.id) || handwriting.hasHandwriting('answer', problem.id) : false) ||
      !!session.recordId;
    if (hasWork) {
      const ok = await confirmDialog({
        title: '1問演習を終了しますか？',
        message: 'タイマーとこの端末の手書きを消して終了します。取り込み済みの1問の記録は残ります。',
        confirmText: '終了する',
        cancelText: 'やめる',
        danger: true,
      });
      if (!ok) return;
    }
    handwriting.clearHandwriting();
    saveActiveSingleExerciseSession(null);
    saveSingleExerciseTimerState({ ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE });
    setSession(null);
    setTimer({ ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE });
    setFeedback('1問演習を終了しました');
  };

  const memoPrompt = problem
    ? `${SINGLE_MEMO_EVAL_INSTRUCTION.instructionText}\n\n---\n\n1問演習の設計図評価をお願いします。答案を見る前のブラインド評価をしてください。メモの手書きはこの依頼文の後に付けます。\n\n${formatSingleMemoProblemForAiStudio(problem)}`
    : '';
  const gradingPrompt = problem
    ? `${SINGLE_GRADING_INSTRUCTION.instructionText}\n\n---\n\n1問演習の採点をお願いします。この1問を30点満点で採点してください。全体講評は書かないでください。答案の手書きはこの依頼文の後に付けます。${
        existingRecord?.memoOverallText || existingParts?.memoBody
          ? `\n\n取り込み済みメモ評価:\n${[existingParts?.memoBody, existingRecord?.memoOverallText].filter(Boolean).join('\n\n')}`
          : '\n\nメモ評価は渡されていません。メモ段階の方針との一致は「対象外」としてください。'
      }\n\n${formatSingleGradingProblemForAiStudio(problem)}`
    : '';

  const handleImported = (info: ExamSetImportInfo) => {
    if (!sessionRef.current || !intake) return;
    const section = info.record.sections.find((s) => s.problemId === sessionRef.current?.problemId);
    const parts = section ? getExamSectionParts(section) : null;
    updateSession({
      recordId: info.record.id,
      memoEvalImported:
        sessionRef.current.memoEvalImported || intake.kind === 'memo' || !!parts?.hasMemo,
      gradingImported:
        sessionRef.current.gradingImported || intake.kind === 'grading' || !!parts?.hasGrading,
    });
    setFeedback(intake.kind === 'memo' ? '設計図評価を取り込みました' : '答案採点を取り込みました');
  };

  const activeInstruction =
    SINGLE_EXERCISE_SYSTEM_INSTRUCTIONS.find((c) => c.id === instructionId) ??
    SINGLE_EXERCISE_SYSTEM_INSTRUCTIONS[0];

  const problemText = problem
    ? (extractEffectiveProblemText(problem) || problem.problemText || '').trim()
    : '';
  const mastery = problem ? getMasteryStatus(problem) : 'unattempted';

  return (
    <div className="flex-1 w-full max-w-5xl mx-auto px-3 sm:px-5 py-4 space-y-4" data-testid="single-exercise-tab">
      <div className="bg-white rounded-2xl border border-violet-200 shadow-2xs p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
            <PixelIcon name="alarmclock" size={24} tile />
            1問演習
          </h2>
          <span className="text-xs font-bold text-slate-500">該当{candidates.length}問</span>
          <button
            type="button"
            onClick={() => onOpenSingleVault?.(session?.problemId)}
            className="ml-auto px-2.5 py-1.5 min-h-[44px] rounded-lg bg-violet-50 border border-violet-200 text-violet-700 text-[11px] font-black cursor-pointer active:scale-95 flex items-center gap-1.5"
            data-testid="single-open-vault"
          >
            <Archive className="w-4 h-4" />
            1問の記録
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPickerOpen(true)}
            className={`rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black cursor-pointer active:scale-95 flex items-center justify-center gap-1.5 ${!session ? 'flex-1 min-w-[140px] px-4 py-4 min-h-[56px] text-sm sm:text-base shadow-md' : 'px-3.5 py-2.5 min-h-[44px] text-xs'}`}
            data-testid="single-pick-problem"
          >
            <Search className={!session ? 'w-5 h-5' : 'w-4 h-4'} />
            問題を選ぶ
          </button>
          <button
            type="button"
            disabled={candidates.length === 0}
            onClick={() => void drawOne()}
            className={`rounded-xl bg-white border border-violet-300 text-violet-700 font-black cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5 ${!session ? 'flex-1 min-w-[140px] px-4 py-4 min-h-[56px] text-sm sm:text-base shadow-md' : 'px-3.5 py-2.5 min-h-[44px] text-xs'}`}
            data-testid="single-draw"
          >
            <Shuffle className={!session ? 'w-5 h-5' : 'w-4 h-4'} />
            1問抽選（該当{candidates.length}問）
          </button>
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-xs font-black cursor-pointer active:scale-95"
            data-testid="single-filter-toggle"
          >
            抽選条件{filterOpen ? 'を閉じる' : 'を開く'}
          </button>
          <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs">
            <button
              type="button"
              onClick={() => setLotteryMode('frequency')}
              className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${lotteryMode === 'frequency' ? 'bg-amber-600 text-white' : 'text-slate-600'}`}
            >
              B: 出題頻度反映型
            </button>
            <button
              type="button"
              onClick={() => setLotteryMode('coverage')}
              className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${lotteryMode === 'coverage' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
            >
              A: 分野網羅型
            </button>
          </div>
          <button
            type="button"
            onClick={() => setWeightsOpen((v) => !v)}
            className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-200 text-slate-700 text-xs font-black cursor-pointer active:scale-95"
            data-testid="single-weights-toggle"
          >
            重み設定
          </button>
        </div>

        {!session && (
          <p className="text-xs font-bold text-slate-500" data-testid="single-start-guide">
            {problems.length === 0
              ? 'まだ問題が入っていません。問題一覧で問題を入れてから、ここで1問解けます。'
              : candidates.length === 0
                ? '今の抽選条件に合う問題がありません。「抽選条件を開く」で条件を広げるか、「問題を選ぶ」で直接選んでください。'
                : '1問だけ、答案まで or 設計図だけ。下の予約ボックスからも始められます。'}
          </p>
        )}

        {filterOpen && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-3 text-xs" data-testid="single-filter-panel">
            <div>
              <label className="block font-bold text-slate-700 mb-1">キーワード検索</label>
              <SearchInputBar
                id="single-exercise-keyword-search"
                value={filter.keyword}
                placeholder="キーワードを入力（スペース区切りで複数検索）..."
                size="md"
                onSearch={(term) => updateFilter({ keyword: term })}
                onClear={() => updateFilter({ keyword: '' })}
              />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="font-bold text-slate-700">理科分野・タグ</span>
                <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-white">
                  <button type="button" onClick={() => updateFilter({ tagMatchMode: 'all' })} className={`px-2 py-1 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold cursor-pointer ${filter.tagMatchMode === 'all' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>AND</button>
                  <button type="button" onClick={() => updateFilter({ tagMatchMode: 'any' })} className={`px-2 py-1 min-h-[44px] min-w-[44px] rounded text-[10px] font-bold cursor-pointer ${filter.tagMatchMode === 'any' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}>OR</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 bg-white rounded-xl border border-slate-200">
                <button type="button" onClick={() => updateFilter({ tags: [] })} className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${filter.tags.length === 0 ? 'bg-blue-600 text-white' : 'bg-slate-50 border border-slate-200 text-slate-600'}`}>全分野</button>
                {tags.map((tag) => {
                  const selected = filter.tags.includes(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => updateFilter({ tags: selected ? filter.tags.filter((t) => t !== tag) : [...filter.tags, tag] })}
                      className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${selected ? 'bg-blue-600 text-white' : 'bg-slate-50 border border-slate-200 text-slate-700'}`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="font-bold text-slate-700 mb-1.5">フォルダ（OR条件）</div>
              <div className="flex flex-wrap gap-1.5 p-2 bg-white rounded-xl border border-slate-200">
                <button type="button" onClick={() => updateFilter({ folderIds: [] })} className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${filter.folderIds.length === 0 ? 'bg-amber-600 text-white' : 'bg-slate-50 border border-slate-200 text-slate-600'}`}>全フォルダ対象</button>
                {[{ id: 'uncategorized', name: '未分類のみ' }, ...folders].map((folder) => {
                  const selected = filter.folderIds.includes(folder.id);
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => updateFilter({ folderIds: selected ? filter.folderIds.filter((id) => id !== folder.id) : [...filter.folderIds, folder.id] })}
                      className={`px-2.5 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${selected ? 'bg-amber-600 text-white' : 'bg-slate-50 border border-slate-200 text-slate-700'}`}
                    >
                      {folder.name}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <div className="font-bold text-slate-700 mb-1">設計図済み状態</div>
                <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200">
                  {([['all', 'すべて'], ['memoDone', '設計図済み'], ['unmemo', '未設計図']] as const).map(([value, label]) => (
                    <button key={value} type="button" onClick={() => updateFilter({ memoFilter: value })} className={`flex-1 py-1.5 min-h-[44px] rounded-lg font-bold cursor-pointer ${(filter.memoFilter || 'all') === value ? 'bg-violet-600 text-white' : 'text-slate-600'}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">習得度</label>
                <select
                  value={filter.masteryFilter}
                  onChange={(e) => updateFilter({ masteryFilter: e.target.value as MasteryFilter })}
                  className="w-full px-2.5 py-2 min-h-[44px] rounded-xl border border-slate-200 bg-white text-xs"
                >
                  <option value="all">すべての習得度</option>
                  <option value="unattempted">− 未挑戦のみ</option>
                  <option value="failed">✕ 要復習</option>
                  <option value="mastered">〇 できた</option>
                </select>
              </div>
              <div className="flex items-end gap-2">
                <button type="button" onClick={() => updateFilter({ onlyWeak: !filter.onlyWeak })} className={`flex-1 px-3 py-2 min-h-[44px] rounded-xl border font-bold cursor-pointer ${filter.onlyWeak ? 'bg-rose-50 border-rose-300 text-rose-700' : 'bg-white border-slate-200 text-slate-600'}`}>苦手のみ</button>
                <button type="button" onClick={() => updateFilter({ onlyFavorites: !filter.onlyFavorites })} className={`flex-1 px-3 py-2 min-h-[44px] rounded-xl border font-bold cursor-pointer ${filter.onlyFavorites ? 'bg-rose-50 border-rose-300 text-rose-700' : 'bg-white border-slate-200 text-slate-600'}`}>お気に入り</button>
              </div>
            </div>
            <div className="flex justify-end">
              <button type="button" onClick={() => setFilter({ ...DEFAULT_MEMO_EXERCISE_FILTER })} className="text-xs text-slate-500 hover:text-slate-800 font-bold underline cursor-pointer min-h-[44px] px-2">条件を初期値にリセット</button>
            </div>
          </div>
        )}

        {weightsOpen && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3 space-y-2" data-testid="single-weights-panel">
            <div className="text-xs font-black text-slate-800">分野の重み（設計図演習・本番セットと共通）</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {CATEGORY_WEIGHT_SETTING_ITEMS.map((item) => {
                const weight = categoryWeights[item.priority] ?? item.defaultWeight;
                return (
                  <label key={item.priority} className="flex items-center gap-2 bg-white rounded-xl border border-slate-200 px-3 py-2 text-xs">
                    <span className="flex-1 min-w-0 font-bold text-slate-700 truncate">{item.priority}. {item.label}</span>
                    <input
                      type="range"
                      min="0"
                      max="10"
                      step="0.1"
                      value={weight}
                      onChange={(e) => setCategoryWeights((prev) => ({ ...prev, [item.priority]: Number(e.target.value) }))}
                      className="w-24 accent-amber-600"
                      aria-label={`${item.label}の重み`}
                    />
                    <span className="w-8 text-right font-black tabular-nums">{weight.toFixed(1)}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ReservationBox
        title="1問演習の予約ボックス"
        accent="violet"
        takeLabel="この問題をやる"
        items={reservationItems}
        titleFor={(id) => problems.find((p) => p.id === id)?.title || '（削除された問題）'}
        statementFor={(id) => {
          const p = problems.find((x) => x.id === id);
          return p ? extractEffectiveProblemText(p) || p.problemText : undefined;
        }}
        canTake
        onTake={(item) => void takeReservation(item)}
        onRemove={(itemId) => onRemoveReservation?.(itemId)}
        onSetPriorities={onSetReservationPriorities}
        testidPrefix="single-reservation"
      />

      {(feedback || handwriting.feedback) && (
        <p className="text-xs font-bold text-violet-700 bg-violet-50 border border-violet-200 rounded-xl px-3 py-2" data-testid="single-feedback">
          {feedback || handwriting.feedback}
        </p>
      )}

      {!session && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-center space-y-2" data-testid="single-empty">
          <p className="font-black text-slate-800">まだ問題が選ばれていません</p>
          <p className="text-xs text-slate-500 leading-relaxed">
            {problems.length === 0
              ? '問題を入れてから解く形です。まず問題一覧へ進んでください。'
              : '問題を選ぶか、1問抽選で始めてください。解いた後は解説を読んでミスを残します。'}
          </p>
          <div className="flex flex-wrap justify-center gap-2 pt-1">
            {problems.length === 0 ? (
              onGoToProblems && <button type="button" onClick={onGoToProblems} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer active:scale-95" data-testid="single-empty-go-problems">問題一覧へ</button>
            ) : (
              <>
                <button type="button" onClick={() => setPickerOpen(true)} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer active:scale-95" data-testid="single-empty-pick">問題を選ぶ</button>
                <button type="button" disabled={candidates.length === 0} onClick={() => void drawOne()} className="px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-violet-300 text-violet-700 text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40" data-testid="single-empty-draw">1問抽選</button>
              </>
            )}
          </div>
        </div>
      )}

      {session && !problem && (
        <div className="bg-white rounded-2xl border border-amber-200 p-6 text-center space-y-3" data-testid="single-missing-problem">
          <p className="font-black text-slate-800">選んでいた問題が見つかりません</p>
          <p className="text-xs text-slate-500">削除された問題の可能性があります。別の問題を選ぶか、終了してください。</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => setPickerOpen(true)} className="px-4 py-2.5 rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer">別の問題を選ぶ</button>
            <button type="button" onClick={() => void endExercise()} className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer">終了する</button>
          </div>
        </div>
      )}

      {session && problem && (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200 text-xs">
                <button
                  type="button"
                  disabled={timer.status === 'running'}
                  onClick={() => changeMode('answer')}
                  className={`px-3 py-2 rounded-lg font-black cursor-pointer disabled:opacity-50 ${session.mode === 'answer' ? 'bg-violet-600 text-white' : 'text-slate-600'}`}
                  data-testid="single-mode-answer"
                >
                  答案まで・{session.modeDurations.answer}分
                </button>
                <button
                  type="button"
                  disabled={timer.status === 'running'}
                  onClick={() => changeMode('memo')}
                  className={`px-3 py-2 rounded-lg font-black cursor-pointer disabled:opacity-50 ${session.mode === 'memo' ? 'bg-sky-600 text-white' : 'text-slate-600'}`}
                  data-testid="single-mode-memo"
                >
                  設計図だけ・{session.modeDurations.memo}分
                </button>
              </div>
              <div className="flex items-center gap-1" aria-label="時間設定">
                {([-5, -1] as const).map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    disabled={timer.status === 'running'}
                    onClick={() => adjustDuration(delta)}
                    className="px-2.5 py-2 min-h-[44px] rounded-lg border bg-white border-slate-200 text-slate-600 text-xs font-black cursor-pointer disabled:opacity-50 active:scale-95"
                    data-testid={`single-duration-adjust-${delta}`}
                    aria-label={`時間を${-delta}分減らす`}
                  >
                    {delta}分
                  </button>
                ))}
                <span
                  className="px-2 py-2 min-h-[44px] inline-flex items-center rounded-lg bg-slate-800 text-white text-xs font-black tabular-nums"
                  data-testid="single-duration-current"
                >
                  {session.durationMinutes}分
                </span>
                {([1, 5] as const).map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    disabled={timer.status === 'running'}
                    onClick={() => adjustDuration(delta)}
                    className="px-2.5 py-2 min-h-[44px] rounded-lg border bg-white border-slate-200 text-slate-600 text-xs font-black cursor-pointer disabled:opacity-50 active:scale-95"
                    data-testid={`single-duration-adjust-${delta}`}
                    aria-label={`時間を${delta}分増やす`}
                  >
                    +{delta}分
                  </button>
                ))}
              </div>
              {timer.status === 'running' && (
                <span className="text-[11px] font-bold text-slate-500">タイマー中は種別・時間を変えられません（一時停止してから）</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-violet-50 border border-violet-200 px-4 py-3">
              <div className="min-w-[110px]">
                <div className="text-[10px] font-black text-violet-500">残り時間</div>
                <div className={`text-4xl font-black tabular-nums ${timer.status === 'completed' ? 'text-rose-600' : 'text-slate-900'}`} data-testid="single-timer-text">
                  {formatTimerDigital(timer.remainingSeconds)}
                </div>
                <div className="text-[11px] font-bold text-slate-500">
                  {timer.status === 'running' ? '進行中' : timer.status === 'paused' ? '一時停止中' : timer.status === 'completed' ? '時間終了' : 'まだ開始していません'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={toggleTimer}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5"
                  data-testid="single-timer-toggle"
                >
                  {timer.status === 'running' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                  {timer.status === 'running' ? '一時停止' : timer.status === 'paused' ? '再開' : timer.status === 'completed' ? 'もう一度開始' : '開始'}
                </button>
                <button
                  type="button"
                  onClick={() => resetTimer(session.durationMinutes)}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5"
                  data-testid="single-timer-reset"
                >
                  <RotateCcw className="w-4 h-4" />
                  リセット
                </button>
                <button
                  type="button"
                  onClick={() => void endExercise()}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-white border border-rose-300 text-rose-600 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5"
                  data-testid="single-end"
                >
                  <Trash2 className="w-4 h-4" />
                  終了・破棄
                </button>
              </div>
            </div>

            {timer.status === 'completed' && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 space-y-2" data-testid="single-time-up-next">
                <p className="text-xs font-black text-slate-800">時間終了。次は下の{session.mode === 'answer' ? '答案採点' : '設計図評価'}へ進むか、解説を読んでミスを残してください。</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => onOpenProblem(problem.id)} className="px-3 py-2 min-h-[44px] rounded-lg bg-teal-700 text-white text-xs font-black cursor-pointer active:scale-95">解説を読む</button>
                  {onWriteMistakeRecord && <button type="button" onClick={() => onWriteMistakeRecord(problem.id)} className="px-3 py-2 min-h-[44px] rounded-lg bg-white border border-amber-300 text-amber-700 text-xs font-black cursor-pointer active:scale-95">ミスを残す</button>}
                </div>
              </div>
            )}

            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold text-slate-500">
                {problem.university && <span className="px-2 py-0.5 rounded-full bg-slate-100">{problem.university}</span>}
                {problem.field && <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">{problem.field}</span>}
                <span className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">
                  {session.mode === 'memo' ? '設計図だけ' : '答案まで'}・{session.durationMinutes}分
                </span>
                {score !== null && <span className="px-2 py-0.5 rounded-full bg-violet-600 text-white">{score} / 30点</span>}
              </div>
              <h3 className="text-base sm:text-lg font-black text-slate-900 break-words" data-testid="single-problem-title">
                {problem.title || '（無題の問題）'}
              </h3>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-base leading-relaxed text-slate-900 break-words overflow-x-auto" data-testid="single-problem-statement">
                {problemText ? <RenderMarkdown text={problemText} /> : <p className="text-slate-500 italic">（問題文テキストが登録されていません）</p>}
              </div>
              {/* 問題の図（v40）: 物理の図・地学の図表・生物の実験図・化学の装置/グラフは
                  解く材料なので1問演習でも出す。隠す場所・ピンは付けず素の図だけ
                  （補助の道具で問題の図を伏せない）。正解図は出さない。 */}
              {problem.problemFile?.data && (
                <figure id="single-problem-figure-anchor" className="rounded-2xl border border-slate-200 bg-white p-3" data-testid="single-problem-figure">
                  <img
                    src={problem.problemFile.data}
                    alt={problem.problemFile.name || problem.title || '問題の図'}
                    className="mx-auto max-h-[70vh] w-auto max-w-full rounded-lg object-contain"
                  />
                  <figcaption className="mt-1 text-center text-[11px] font-bold text-slate-500">問題の図</figcaption>
                </figure>
              )}
              <SubjectSolvingFlow
                problem={problem}
                onOpenScratchpad={() => handwriting.openHandwriting('memo', problem, subjectOfProblem(problem) === '物理' ? '白図' : '計算用紙')}
                onOpenDiscourse={() => handwriting.openHandwriting(session.mode === 'answer' ? 'answer' : 'memo', problem, '論述手書き')}
                discourseLabel="論述を手書きで書く"
                onScrollToFigure={() => document.getElementById('single-problem-figure-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              />
              <p className="text-[11px] font-bold text-slate-500">演習画面では問題文と問題の図だけを表示します。読み始め・解説・正解図は出しません。</p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => handwriting.openHandwriting('memo', problem, 'メモ手書き')} className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-open-memo-handwriting">
                <PenLine className="w-4 h-4" />
                メモ手書き{handwriting.hasHandwriting('memo', problem.id) ? '（あり）' : ''}
              </button>
              {session.mode === 'answer' && (
                <button type="button" onClick={() => handwriting.openHandwriting('answer', problem, '答案手書き')} className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-open-answer-handwriting">
                  <PenLine className="w-4 h-4" />
                  答案手書き{handwriting.hasHandwriting('answer', problem.id) ? '（あり）' : ''}
                </button>
              )}
              {onToggleFavorite && (
                <button type="button" onClick={() => onToggleFavorite(problem.id)} className={`px-3.5 py-2.5 min-h-[44px] rounded-xl border text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5 ${problem.isFavorite ? 'bg-rose-50 border-rose-300 text-rose-600' : 'bg-white border-slate-200 text-slate-700'}`} data-testid="single-favorite">
                  <Heart className={`w-4 h-4 ${problem.isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                  お気に入り
                </button>
              )}
              {onNextAction && (
                <button type="button" onClick={() => onNextAction(problem.id)} className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-next-action">
                  <ListPlus className="w-4 h-4" />
                  <NextActionLabel problemId={problem.id} />
                </button>
              )}
              <button type="button" onClick={() => onOpenProblem(problem.id)} className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white border border-teal-300 text-teal-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-open-explanation">
                <BookOpen className="w-4 h-4" />
                解説を開く
              </button>
              {onWriteMistakeRecord && (
                <button type="button" onClick={() => onWriteMistakeRecord(problem.id)} className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white border border-amber-300 text-amber-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-mistake-record">
                  <Crosshair className="w-4 h-4" />
                  ミス記録を書く
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500">解答状況: {MASTERY_CONFIGS[mastery].label}</span>
              {(Object.keys(MASTERY_CONFIGS) as MasteryStatus[]).map((status) => {
                const cfg = MASTERY_CONFIGS[status];
                const active = mastery === status;
                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => (onSetMasteryStatus ? onSetMasteryStatus(problem.id, status) : onCycleMasteryStatus?.(problem.id))}
                    className={`px-2.5 py-1.5 min-h-[44px] rounded-lg border text-[11px] font-black cursor-pointer active:scale-95 ${active ? cfg.activePillClass : cfg.inactivePillClass}`}
                    data-testid={`single-mastery-${status}`}
                  >
                    {cfg.symbol} {cfg.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white rounded-2xl border border-sky-200 p-4 space-y-3" data-testid="single-memo-correction-panel">
              <h3 className="font-black text-slate-900 flex items-center gap-2">
                <Bot className="w-4 h-4 text-sky-600" />
                設計図評価（ブラインド）
                {(session.memoEvalImported || existingParts?.hasMemo) && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-black">取り込み済み</span>
                )}
              </h3>
              <p className="text-[11px] text-slate-500 leading-relaxed">問題文と読み始めだけを送ります。答案・解説は見せません。</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => setIntake({ kind: 'memo', apiMode: true })} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-black cursor-pointer active:scale-95" data-testid="single-memo-api">APIで設計図評価</button>
                <button type="button" onClick={() => void handwriting.copyAll('memo', memoPrompt, '手書きメモ')} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-sky-300 text-sky-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-memo-copy-aistudio">
                  <Copy className="w-4 h-4" /> プロンプト+手書きをコピーしてAI Studioへ
                </button>
                <button type="button" onClick={() => void handwriting.copyPromptOnly(memoPrompt)} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-sky-300 text-sky-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-memo-copy-prompt-only">
                  <Copy className="w-4 h-4" /> プロンプトだけコピー
                </button>
                <button type="button" onClick={() => void handwriting.copyHandwritingOnly('memo', '手書きメモ')} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-sky-300 text-sky-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-memo-copy-handwriting-only">
                  <Copy className="w-4 h-4" /> 手書きだけコピー
                </button>
                <button type="button" onClick={openAiStudioNewChat} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-memo-open-aistudio">
                  <ExternalLink className="w-4 h-4" /> AI Studioを開く
                </button>
                <button type="button" onClick={() => setIntake({ kind: 'memo', apiMode: false })} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-memo-import">
                  <ClipboardPaste className="w-4 h-4" /> 設計図評価を取り込む
                </button>
              </div>
              {(session.memoEvalImported || existingParts?.hasMemo) && (
                <div className="rounded-xl bg-white border border-sky-200 px-3 py-2.5 space-y-2" data-testid="single-after-memo-eval">
                  <p className="text-xs font-black text-slate-800">評価の次：解説と比べて、ミスを1行残す</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => onOpenProblem(problem.id)} className="px-3 py-2 min-h-[44px] rounded-lg bg-teal-700 text-white text-xs font-black cursor-pointer active:scale-95">解説を読む</button>
                    {onWriteMistakeRecord && <button type="button" onClick={() => onWriteMistakeRecord(problem.id)} className="px-3 py-2 min-h-[44px] rounded-lg bg-white border border-amber-300 text-amber-700 text-xs font-black cursor-pointer active:scale-95">ミスを残す</button>}
                    {onNextAction && <button type="button" onClick={() => onNextAction(problem.id)} className="px-3 py-2 min-h-[44px] rounded-lg bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95">次にどうするか決める</button>}
                  </div>
                </div>
              )}
            </section>

            {session.mode === 'answer' && (
              <section className="bg-white rounded-2xl border border-violet-200 p-4 space-y-3" data-testid="single-grading-panel">
                <h3 className="font-black text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-violet-600" />
                  答案採点（30点満点）
                  {(session.gradingImported || existingParts?.hasGrading) && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-black">取り込み済み{score !== null ? `・${score} / 30点` : ''}</span>
                  )}
                </h3>
                <p className="text-[11px] text-slate-500 leading-relaxed">問題文と解説全文を採点の基準にします。設計図評価とは同じ1問の記録に入ります。</p>
                {subjectOfProblem(problem) && <p className="text-[11px] font-bold text-violet-700" data-testid="single-subject-answer-check">{subjectOfProblem(problem)}の答案確認：{SUBJECT_ANSWER_CHECKS[subjectOfProblem(problem)!]}</p>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setIntake({ kind: 'grading', apiMode: true })} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-black cursor-pointer active:scale-95" data-testid="single-grading-api">APIで採点</button>
                  <button type="button" onClick={() => void handwriting.copyAll('answer', gradingPrompt, '手書き答案')} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-violet-300 text-violet-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-grading-copy-aistudio">
                    <Copy className="w-4 h-4" /> プロンプト+手書きをコピーしてAI Studioへ
                  </button>
                  <button type="button" onClick={() => void handwriting.copyPromptOnly(gradingPrompt)} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-violet-300 text-violet-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-grading-copy-prompt-only">
                    <Copy className="w-4 h-4" /> プロンプトだけコピー
                  </button>
                  <button type="button" onClick={() => void handwriting.copyHandwritingOnly('answer', '手書き答案')} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-violet-300 text-violet-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-grading-copy-handwriting-only">
                    <Copy className="w-4 h-4" /> 手書きだけコピー
                  </button>
                  <button type="button" onClick={openAiStudioNewChat} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-grading-open-aistudio">
                    <ExternalLink className="w-4 h-4" /> AI Studioを開く
                  </button>
                  <button type="button" onClick={() => setIntake({ kind: 'grading', apiMode: false })} className="px-3 py-2.5 min-h-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-black cursor-pointer active:scale-95 flex items-center gap-1.5" data-testid="single-grading-import">
                    <ClipboardPaste className="w-4 h-4" /> 採点を取り込む
                  </button>
                </div>
                {(session.gradingImported || existingParts?.hasGrading) && (
                  <div className="rounded-xl bg-white border border-violet-200 px-3 py-2.5 space-y-2" data-testid="single-after-grading">
                    <p className="text-xs font-black text-slate-800">採点の次：解説を読む → ミスを1行残す → 必要なら復習に入れる</p>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => onOpenProblem(problem.id)} className="px-3 py-2 rounded-lg bg-teal-700 text-white text-xs font-black cursor-pointer active:scale-95">解説を読む</button>
                      {onWriteMistakeRecord && <button type="button" onClick={() => onWriteMistakeRecord(problem.id)} className="px-3 py-2 rounded-lg bg-white border border-amber-300 text-amber-700 text-xs font-black cursor-pointer active:scale-95">ミスを残す</button>}
                      {onNextAction && <button type="button" onClick={() => onNextAction(problem.id)} className="px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95">次にどうするか決める</button>}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>

          <details className="bg-white rounded-2xl border border-slate-200 p-4">
            <summary className="text-xs font-black text-slate-700 cursor-pointer">1問演習の指示文（AI Studio用）</summary>
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-2">
                {SINGLE_EXERCISE_SYSTEM_INSTRUCTIONS.map((cfg) => (
                  <button key={cfg.id} type="button" onClick={() => setInstructionId(cfg.id)} className={`px-3 py-2 rounded-xl border text-xs font-black cursor-pointer ${activeInstruction.id === cfg.id ? 'bg-slate-800 text-white border-slate-800' : 'bg-white border-slate-300 text-slate-700'}`}>
                    {cfg.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(activeInstruction.instructionText);
                    setInstructionCopied(ok);
                    window.setTimeout(() => setInstructionCopied(false), 2500);
                  }}
                  className="px-3 py-2 rounded-xl bg-violet-600 text-white text-xs font-black cursor-pointer"
                >
                  {instructionCopied ? 'コピーしました' : '指示文をコピー'}
                </button>
              </div>
              <p className="text-[11px] text-slate-500">{activeInstruction.purpose}</p>
              <pre className="whitespace-pre-wrap break-words text-[11px] leading-relaxed bg-slate-50 border border-slate-200 rounded-xl p-3 max-h-80 overflow-y-auto">{activeInstruction.instructionText}</pre>
            </div>
          </details>
        </>
      )}

      <ProblemPickerModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        problems={problems}
        tags={tags}
        folders={folders}
        activeNoteTitle="1問演習"
        relatedProblemIds={session ? [session.problemId] : []}
        onToggleProblemLink={() => undefined}
        onClearAllLinks={() => undefined}
        singleSelect
        singleSelectTitle="1問演習の問題を選ぶ"
        singleSelectSubtitle="タップした問題で1問演習を始めます（タイマーは自動では始まりません）"
        onSelectSingleProblem={startProblem}
      />

      {intake && session && problem && onSaveCorrectionRecord && (
        <ExamSetIntakeModal
          isOpen
          variant="single"
          onClose={() => setIntake(null)}
          intakeLabel={intake.kind === 'memo' ? '1問演習の設計図評価を取り込む' : '1問演習の答案採点を取り込む'}
          photoLabel={intake.kind === 'memo' ? '1問演習の設計図の写真' : '1問演習の答案写真'}
          intakeKind={intake.kind}
          targetProblemId={problem.id}
          apiMode={intake.apiMode}
          initialPhotos={handwriting.getPhotoPayloads(
            intake.kind === 'memo' ? 'memo' : 'answer',
            intake.kind === 'memo' ? '手書きメモ' : '手書き答案',
            problem.id
          )}
          memoEvalText={
            intake.kind === 'grading'
              ? [existingParts?.memoTranscription, existingParts?.memoBody, existingRecord?.memoOverallText]
                  .filter(Boolean)
                  .join('\n\n') || undefined
              : undefined
          }
          problemIds={[problem.id]}
          problems={problems}
          existingRecord={existingRecord}
          onSave={onSaveCorrectionRecord}
          onLoadExistingPhotos={onLoadCorrectionPhotos}
          onImported={handleImported}
        />
      )}

      {handwriting.modal}
    </div>
  );
}
