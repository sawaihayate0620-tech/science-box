import React, { useState, useEffect, useRef } from 'react';
import { 
  X, 
  Sparkles, 
  RotateCcw, 
  Dices, 
  Star, 
  Lightbulb, 
  AlertTriangle, 
  BookOpen, 
  Image as ImageIcon,
  ArrowUpRight,
  SlidersHorizontal,
  PenTool,
  Heart,
  Copy,
  Check,
  Notebook,
  Maximize2,
  Play,
  Pause,
  Clock,
  Timer,
  Volume2,
  VolumeX,
  Settings,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import { MathProblem, FilePayload, MasteryStatus } from '../types';
import { RenderMarkdown } from '../lib/math';
import { parseProblemFields } from '../lib/tagUtils';
import { extractEffectiveProblemText, extractEffectiveBreakthroughPoint } from '../lib/problemUtils';
import { 
  QuizFilterOptions, 
  formatQuizFilterLabel,
  QUIZ_TIMER_PRESETS,
  loadQuizTimerDuration,
  saveQuizTimerDuration,
  formatTimeDigital,
  formatTimeShort,
} from '../lib/quizUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import HandwrittenCanvasModal from './HandwrittenCanvasModal';
import ProblemFullscreenModal from './ProblemFullscreenModal';
import InsightMemoSection from './InsightMemoSection';

function playTimerCompleteChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    // Gentle cheerful two-tone chime
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.15); // A5
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    osc.start();
    osc.stop(ctx.currentTime + 0.45);
  } catch (_) {}
}

const QUIZ_SCRATCHPAD_STORAGE_PREFIX = 'science_quiz_scratchpad_';

function getCachedScratchpad(problemId: string): { strokesData: string | null; imageData: string | null } | null {
  try {
    const raw = sessionStorage.getItem(`${QUIZ_SCRATCHPAD_STORAGE_PREFIX}${problemId}`);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (_) {}
  return null;
}

function saveCachedScratchpad(problemId: string, draft: { strokesData: string | null; imageData: string | null } | null) {
  try {
    if (draft && (draft.strokesData || draft.imageData)) {
      sessionStorage.setItem(`${QUIZ_SCRATCHPAD_STORAGE_PREFIX}${problemId}`, JSON.stringify(draft));
    } else {
      sessionStorage.removeItem(`${QUIZ_SCRATCHPAD_STORAGE_PREFIX}${problemId}`);
    }
  } catch (_) {}
}

interface QuizModalProps {
  isOpen: boolean;
  problem: MathProblem | null;
  onClose: () => void;
  onNextRandomProblem: () => void;
  onSaveMemo?: (problemId: string, memoText: string) => void;
  onSaveMemoFile?: (problemId: string, file: FilePayload | null) => void;
  onToggleWeak?: (problemId: string) => void;
  onToggleFavorite?: (problemId: string) => void;
  onSetMasteryStatus?: (problemId: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (problemId: string) => void;
  /** 読み始めの想起チェックの自己判定を「詰まり」履歴へ記録する（できた=recalled / 出来なかった=missed） */
  onQuizSelfEval?: (problemId: string, result: 'recalled' | 'missed') => void;
  hasMultipleAvailable: boolean;
  onOpenImageLightbox?: (imgData: string, title: string) => void;
  onOpenProblem?: (problemId: string) => void;
  /** 答えを明かした後に、その問題の単問演習へ飛ぶ。false（別問題の確認でやめた）ならクイズに残る。 */
  onStartSingleExercise?: (problemId: string) => Promise<boolean>;
  filterOptions?: QuizFilterOptions | null;
  candidatesCount?: number;
  onOpenFilterConfig?: () => void;
}

export default function QuizModal({
  isOpen,
  problem,
  onClose,
  onNextRandomProblem,
  onSaveMemo,
  onSaveMemoFile,
  onToggleWeak,
  onToggleFavorite,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  onQuizSelfEval,
  hasMultipleAvailable,
  onOpenImageLightbox,
  onOpenProblem,
  onStartSingleExercise,
  filterOptions,
  candidatesCount = 1,
  onOpenFilterConfig,
}: QuizModalProps) {
  const [timerDuration, setTimerDuration] = useState<number>(() => filterOptions?.timerDurationSeconds ?? loadQuizTimerDuration());
  const [timeLeft, setTimeLeft] = useState<number>(() => filterOptions?.timerDurationSeconds ?? loadQuizTimerDuration());
  const [isRevealed, setIsRevealed] = useState(false);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(() => (filterOptions?.timerDurationSeconds ?? loadQuizTimerDuration()) > 0);
  const [isHandwrittenModalOpen, setIsHandwrittenModalOpen] = useState(false);
  const [isProblemFullscreen, setIsProblemFullscreen] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [isSoundEnabled, setIsSoundEnabled] = useState(true);
  // UI整理 段階2（v281）: 設定系（時間プリセット・延長・音・出題範囲）は歯車の裏へ。
  // 回答前は問題文＋残り時間＋答えを明かすだけを出す。
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const hasChimedRef = useRef<boolean>(false);

  // Permanent Insight Memo state for the current quiz problem
  const [memoText, setMemoText] = useState(problem?.insightMemo || '');
  const [showMemoBeforeReveal, setShowMemoBeforeReveal] = useState(false);

  // Scratchpad canvas draft state for current quiz problem session (seamlessly preserved & synced to problem memo)
  const [scratchpadStrokes, setScratchpadStrokes] = useState<string | null>(null);
  const [scratchpadImage, setScratchpadImage] = useState<string | null>(null);

  const currentMasteryStatus = getMasteryStatus(problem);
  const masteryCfg = MASTERY_CONFIGS[currentMasteryStatus];

  // Cleanup copy timeout on unmount
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  // Initialize/restore scratchpad and memo state whenever problem changes or modal opens
  useEffect(() => {
    if (isOpen && problem) {
      const dur = filterOptions?.timerDurationSeconds ?? loadQuizTimerDuration();
      setTimerDuration(dur);
      setTimeLeft(dur);
      setIsRevealed(false);
      setIsTimerRunning(dur > 0);
      setIsCopied(false);
      setMemoText(problem.insightMemo || '');
      setShowMemoBeforeReveal(false);
      setIsSettingsOpen(false);
      hasChimedRef.current = false;
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);

      const cached = getCachedScratchpad(problem.id);
      if (cached && (cached.strokesData || cached.imageData)) {
        setScratchpadStrokes(cached.strokesData);
        setScratchpadImage(cached.imageData);
      } else {
        setScratchpadStrokes(null);
        setScratchpadImage(null);
      }
    }
  }, [problem?.id, isOpen]);

  const handleChangeMemoText = (newText: string) => {
    setMemoText(newText);
    if (problem && onSaveMemo) {
      onSaveMemo(problem.id, newText);
    }
  };

  // Copy problem text handler
  const handleCopyProblemText = async () => {
    if (!problem) return;
    const textToCopy = (
      extractEffectiveProblemText(problem) ||
      problem.problemText ||
      problem.title ||
      ''
    ).trim();
    if (!textToCopy) return;

    const success = await copyToClipboard(textToCopy);
    if (success) {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      setIsCopied(true);
      copyTimeoutRef.current = setTimeout(() => {
        setIsCopied(false);
      }, 2000);
    }
  };

  // Save current scratchpad to session cache (temporary during active browser session)
  const persistCurrentScratchpad = (strokes: string | null, image: string | null) => {
    if (!problem) return;
    saveCachedScratchpad(problem.id, {
      strokesData: strokes,
      imageData: image,
    });
  };

  const handleCloseQuiz = () => {
    persistCurrentScratchpad(scratchpadStrokes, scratchpadImage);
    onClose();
  };

  const handleNextRandom = () => {
    persistCurrentScratchpad(scratchpadStrokes, scratchpadImage);
    onNextRandomProblem();
  };

  const handleGoToExplanation = () => {
    if (!problem) return;
    persistCurrentScratchpad(scratchpadStrokes, scratchpadImage);
    if (onOpenProblem) {
      onOpenProblem(problem.id);
    }
  };

  const handleGoToSingleExercise = async () => {
    if (!problem || !onStartSingleExercise) return;
    persistCurrentScratchpad(scratchpadStrokes, scratchpadImage);
    const started = await onStartSingleExercise(problem.id);
    // 別問題で演習中の確認で「やめる」を選んだ時はクイズを閉じない。
    if (started) onClose();
  };

  // Countdown timer interval (paused when handwritten scratchpad is open or time is 0)
  useEffect(() => {
    let interval: any = null;
    if (isOpen && isTimerRunning && timerDuration > 0 && timeLeft > 0 && !isRevealed && !isHandwrittenModalOpen) {
      interval = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            setIsTimerRunning(false);
            if (!hasChimedRef.current && isSoundEnabled) {
              hasChimedRef.current = true;
              playTimerCompleteChime();
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [isOpen, isTimerRunning, timerDuration, timeLeft, isRevealed, isHandwrittenModalOpen, isSoundEnabled]);

  const handleSelectDuration = (newSeconds: number) => {
    setTimerDuration(newSeconds);
    setTimeLeft(newSeconds);
    setIsTimerRunning(newSeconds > 0);
    hasChimedRef.current = false;
    saveQuizTimerDuration(newSeconds);
  };

  const handleRestartTimer = () => {
    setTimeLeft(timerDuration);
    setIsTimerRunning(timerDuration > 0);
    hasChimedRef.current = false;
  };

  const handleToggleTimerRunning = () => {
    setIsTimerRunning((prev) => !prev);
  };

  const handleAddExtraTime = (secondsToAdd: number) => {
    setTimeLeft((prev) => prev + secondsToAdd);
    setIsTimerRunning(true);
    hasChimedRef.current = false;
  };

  // Memoize scratchpad callback & problemInfo to prevent re-render cascades (MUST be called unconditionally at top level!)
  const handleCloseScratchpad = React.useCallback((scratchpadData?: { strokesData: string | null; imageData: string | null }) => {
    if (scratchpadData) {
      setScratchpadStrokes(scratchpadData.strokesData);
      setScratchpadImage(scratchpadData.imageData);
      persistCurrentScratchpad(scratchpadData.strokesData, scratchpadData.imageData);
    }
    setIsHandwrittenModalOpen(false);
  }, [problem?.id]);

  const scratchpadProblemInfo = React.useMemo(() => {
    if (!problem) return null;
    return {
      university: problem.university,
      field: problem.field,
      text: extractEffectiveProblemText(problem),
      image: null,
      breakthroughPoint: extractEffectiveBreakthroughPoint(problem),
      explanation: problem.analysisResult,
    };
  }, [
    problem?.university,
    problem?.field,
    problem?.analysisResult,
    problem ? extractEffectiveProblemText(problem) : '',
    problem ? extractEffectiveBreakthroughPoint(problem) : null,
  ]);

  if (!isOpen || !problem) return null;

  const parsedFields = parseProblemFields(problem.field);
  const effectiveProblemText = extractEffectiveProblemText(problem);
  const effectiveBreakthrough = extractEffectiveBreakthroughPoint(problem);

  // Human readable filter description
  const filterDescription = filterOptions
    ? formatQuizFilterLabel(filterOptions, candidatesCount)
    : `全ジャンル（対象: ${candidatesCount}問）`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-fadeIn">
      <div 
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 max-w-2xl w-full my-auto flex flex-col max-h-[92vh] overflow-hidden text-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between flex-shrink-0 bg-gradient-to-r from-blue-50/90 via-white to-indigo-50/90">
          <div className="flex items-center space-x-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-700 text-white flex items-center justify-center shadow-xs flex-shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h3 className="font-extrabold text-slate-900 text-sm sm:text-base tracking-tight truncate">
                  ⚡ {timerDuration === 0 ? 'マイペース' : `${formatTimeShort(timerDuration)}`}「読み始め」想起トレーニング
                </h3>
                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${
                  timerDuration === 180
                    ? 'bg-indigo-100 text-indigo-900 border-indigo-300 font-black'
                    : timerDuration === 10
                    ? 'bg-blue-100 text-blue-800 border-blue-200'
                    : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                }`}>
                  {timerDuration === 180 ? '🎯 3分じっくり思考' : timerDuration === 10 ? '瞬発想起' : timerDuration === 0 ? 'マイペース' : `${formatTimeShort(timerDuration)}演習`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 truncate">
                {timerDuration >= 180
                  ? '素材の図・条件から「読み始め・手順の筋道・概略計算」を3分でじっくり組み立てよ'
                  : '素材の図・条件から「読み始め（最初に見る所）」を素早く想起せよ'}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-1.5 sm:space-x-2 flex-shrink-0">
            {onCycleMasteryStatus ? (
              <button
                type="button"
                id="quiz-modal-mastery-btn"
                onClick={() => onCycleMasteryStatus(problem.id)}
                className={`text-[11px] font-extrabold px-2.5 py-1 rounded-xl border flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95 ${masteryCfg.badgeClass}`}
                title={`習得状況: ${masteryCfg.label}（タップで「未挑戦 ➔ 出来なかった ➔ できた」を切り替え）`}
              >
                <span className="font-mono font-black">{masteryCfg.symbol}</span>
                <span>{masteryCfg.shortLabel}</span>
              </button>
            ) : onToggleWeak ? (
              <button
                type="button"
                onClick={() => onToggleWeak(problem.id)}
                className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                  problem.isWeak 
                    ? 'bg-amber-50 border-amber-300 text-amber-600' 
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-amber-500'
                }`}
                title={problem.isWeak ? '弱点指定中' : '弱点としてマーク'} aria-label={problem.isWeak ? '弱点指定中' : '弱点としてマーク'}
              >
                <Star className={`w-4 h-4 ${problem.isWeak ? 'fill-current' : ''}`} />
              </button>
            ) : null}
            {onToggleFavorite && (
              <button
                type="button"
                id="quiz-modal-favorite-btn"
                onClick={() => onToggleFavorite(problem.id)}
                className={`min-w-[40px] min-h-[40px] p-2 rounded-xl border transition-all cursor-pointer active:scale-95 touch-manipulation flex items-center justify-center ${
                  problem.isFavorite
                    ? 'bg-rose-50 border-rose-300 text-rose-600 ring-2 ring-rose-200 shadow-xs'
                    : 'bg-white border-slate-200/90 text-slate-500 hover:text-rose-500 hover:bg-rose-50/70 hover:border-rose-300 shadow-2xs'
                }`}
                title={problem.isFavorite ? 'お気に入り解除' : 'お気に入り（復習重点）に登録'}
                aria-label={problem.isFavorite ? 'お気に入り解除' : 'お気に入り登録'}
              >
                <Heart className={`w-5 h-5 transition-transform ${problem.isFavorite ? 'fill-rose-500 text-rose-500 scale-105' : ''}`} />
              </button>
            )}

            <button
              type="button"
              id="quiz-modal-close-btn"
              onClick={handleCloseQuiz}
              className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
              title="クイズを終了" aria-label="クイズを終了"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter scope bar: 設定（歯車）を開いた時だけ出す（v281） */}
        {isSettingsOpen && (
        <div className="px-5 py-1.5 bg-gradient-to-r from-blue-600/10 via-indigo-600/10 to-blue-600/10 border-b border-blue-100/80 flex items-center justify-between gap-2 flex-shrink-0 text-xs">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="p-0.5 bg-blue-600 text-white rounded font-bold text-[9px]">
              🎲 出題範囲
            </span>
            <span className="font-extrabold text-blue-900 text-[11px] truncate" title={filterDescription}>
              {filterDescription}
            </span>
          </div>

          {onOpenFilterConfig && (
            <button
              type="button"
              id="quiz-modal-change-filter-btn"
              onClick={onOpenFilterConfig}
              className="flex items-center gap-1 text-[10.5px] font-extrabold text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg transition-all shadow-2xs shrink-0 cursor-pointer active:scale-95"
              title="出題ジャンルやキーワードを変更"
            >
              <SlidersHorizontal className="w-3 h-3 text-indigo-600" />
              <span>条件変更</span>
            </button>
          )}
        </div>
        )}

        {/* Configurable Countdown Timer Bar */}
        <div className="px-4 sm:px-5 pt-3 pb-2.5 bg-slate-50/95 border-b border-slate-200/80 flex-shrink-0 space-y-2">
          {/* Row 1: Active Clock Display, Status & Quick Action Controls */}
          <div className="flex items-center justify-between text-xs font-bold gap-2 flex-wrap">
            <div className="flex items-center space-x-2 min-w-0">
              <span className="text-slate-600 flex items-center gap-1 shrink-0">
                <Clock className="w-3.5 h-3.5 text-blue-600" />
                <span className="hidden xs:inline">想起タイマー:</span>
              </span>
              
              {timerDuration > 0 ? (
                <div className="flex items-center gap-1.5">
                  <span className={`font-mono text-sm sm:text-base px-2.5 py-0.5 rounded-xl transition-all tracking-wider ${
                    timeLeft === 0 
                      ? 'bg-red-600 text-white font-black animate-pulse shadow-xs ring-2 ring-red-300'
                      : !isTimerRunning
                      ? 'bg-amber-100 text-amber-900 border border-amber-300 font-extrabold'
                      : timeLeft <= Math.max(3, Math.floor(timerDuration * 0.15))
                      ? 'bg-red-500 text-white font-black animate-pulse shadow-xs' 
                      : 'bg-blue-600 text-white font-extrabold shadow-2xs'
                  }`}>
                    {formatTimeDigital(timeLeft)}
                  </span>
                  
                  <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                    {timeLeft === 0 ? (
                      <span className="text-red-600 font-extrabold">⏱️ タイムアップ！</span>
                    ) : !isTimerRunning ? (
                      <span className="text-amber-700 font-bold">⏸️ 一時停止中</span>
                    ) : (
                      <span>(残り {timeLeft >= 60 ? `${Math.floor(timeLeft / 60)}分${timeLeft % 60}秒` : `${timeLeft}秒`})</span>
                    )}
                  </span>
                </div>
              ) : (
                <span className="text-xs font-bold bg-slate-200 text-slate-700 px-2.5 py-0.5 rounded-xl">
                  ∞ 制限時間なし
                </span>
              )}
            </div>

            <div className="flex items-center space-x-1.5 flex-wrap justify-end">
              {/* Fullscreen Scratchpad Button */}
              <button
                type="button"
                onClick={() => setIsHandwrittenModalOpen(true)}
                className="text-[11px] bg-blue-600 hover:bg-blue-700 text-white font-extrabold px-2.5 py-1 rounded-xl transition-all shadow-2xs flex items-center gap-1 cursor-pointer active:scale-95 border border-blue-500/30"
                title="Apple Pencil・スタイラスで全画面の手書き計算用紙・グラフ用紙を開く（一時的な下書き用紙）"
              >
                <PenTool className="w-3 h-3 text-amber-300" />
                <span className="hidden sm:inline">📐 手書き計算用紙</span>
                <span className="sm:hidden">📐 計算用紙</span>
              </button>

              {/* 設定（歯車）: 時間プリセット・延長・音・出題範囲はこの裏（v281） */}
              <button
                type="button"
                id="quiz-modal-settings-btn"
                onClick={() => setIsSettingsOpen((v) => !v)}
                aria-expanded={isSettingsOpen}
                className={`text-[11px] font-bold px-2 py-1 rounded-xl border transition-all flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 ${
                  isSettingsOpen
                    ? 'bg-slate-700 text-white border-slate-700'
                    : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                }`}
                title="時間設定・延長・音・出題範囲"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>設定</span>
                {isSettingsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
              </button>

              {!isRevealed && timerDuration > 0 && (
                <>
                  {/* Play / Pause Toggle Button */}
                  <button
                    type="button"
                    id="quiz-modal-pause-btn"
                    onClick={handleToggleTimerRunning}
                    className={`text-[10.5px] font-bold px-2 py-1 rounded-xl border transition-all flex items-center gap-1 shadow-2xs cursor-pointer active:scale-95 ${
                      !isTimerRunning
                        ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-amber-200'
                        : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                    title={isTimerRunning ? 'タイマーを一時停止' : 'タイマーを再開'}
                  >
                    {isTimerRunning ? (
                      <>
                        <Pause className="w-3 h-3 text-slate-600" />
                        <span className="hidden xs:inline">一時停止</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current text-white" />
                        <span>再開</span>
                      </>
                    )}
                  </button>

                  {isSettingsOpen && (<>
                  {/* Extension Buttons */}
                  {timerDuration >= 60 ? (
                    <>
                      <button
                        type="button"
                        id="quiz-modal-add-30s-btn"
                        onClick={() => handleAddExtraTime(30)}
                        className="text-[10.5px] bg-white hover:bg-slate-100 text-slate-700 font-bold px-2 py-1 rounded-xl border border-slate-200 transition-colors shadow-2xs cursor-pointer active:scale-95"
                        title="時間を30秒延長"
                      >
                        +30秒
                      </button>
                      <button
                        type="button"
                        id="quiz-modal-add-60s-btn"
                        onClick={() => handleAddExtraTime(60)}
                        className="text-[10.5px] bg-white hover:bg-slate-100 text-slate-700 font-bold px-2 py-1 rounded-xl border border-slate-200 transition-colors shadow-2xs cursor-pointer active:scale-95"
                        title="時間を1分延長"
                      >
                        +1分
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        id="quiz-modal-add-5s-btn"
                        onClick={() => handleAddExtraTime(5)}
                        className="text-[10px] bg-white hover:bg-slate-100 text-slate-700 font-bold px-2 py-1 rounded-xl border border-slate-200 transition-colors shadow-2xs cursor-pointer active:scale-95"
                        title="時間を5秒延長"
                      >
                        +5秒
                      </button>
                      <button
                        type="button"
                        id="quiz-modal-add-15s-btn"
                        onClick={() => handleAddExtraTime(15)}
                        className="text-[10px] bg-white hover:bg-slate-100 text-slate-700 font-bold px-2 py-1 rounded-xl border border-slate-200 transition-colors shadow-2xs cursor-pointer active:scale-95"
                        title="時間を15秒延長"
                      >
                        +15秒
                      </button>
                    </>
                  )}

                  {/* Restart Timer */}
                  <button
                    type="button"
                    id="quiz-modal-restart-timer-btn"
                    onClick={handleRestartTimer}
                    className="text-[10.5px] bg-white hover:bg-slate-100 text-slate-700 font-bold px-2 py-1 rounded-xl border border-slate-200 transition-colors flex items-center gap-0.5 shadow-2xs cursor-pointer active:scale-95"
                    title={`${formatTimeShort(timerDuration)}からリスタート`}
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span className="hidden xs:inline">再計測</span>
                  </button>

                  {/* Sound Toggle */}
                  <button
                    type="button"
                    id="quiz-modal-toggle-sound-btn"
                    onClick={() => setIsSoundEnabled(!isSoundEnabled)}
                    className={`p-1.5 rounded-xl border transition-colors cursor-pointer ${
                      isSoundEnabled
                        ? 'bg-blue-50 border-blue-200 text-blue-600'
                        : 'bg-slate-100 border-slate-200 text-slate-500'
                    }`}
                    title={isSoundEnabled ? 'タイマー終了音: ON（タップでミュート）' : 'タイマー終了音: OFF（タップでON）'}
                  >
                    {isSoundEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                  </button>
                  </>)}
                </>
              )}
            </div>
          </div>

          {/* Row 2: Timer Duration Preset Pills（設定を開いた時だけ・v281） */}
          {isSettingsOpen && (
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scrollbar-none pt-0.5 text-xs">
            <span className="text-[10.5px] font-extrabold text-slate-500 shrink-0 mr-0.5 flex items-center gap-1">
              <Timer className="w-3.5 h-3.5 text-indigo-500" />
              <span>時間設定:</span>
            </span>
            {QUIZ_TIMER_PRESETS.map((preset) => {
              const isSelected = timerDuration === preset.seconds;
              const isThreeMinutes = preset.seconds === 180;
              return (
                <button
                  key={preset.seconds}
                  type="button"
                  id={`quiz-timer-preset-${preset.seconds}`}
                  onClick={() => handleSelectDuration(preset.seconds)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold transition-all shrink-0 cursor-pointer active:scale-95 flex items-center gap-1 border ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 font-extrabold shadow-2xs ring-1 ring-blue-300'
                      : isThreeMinutes
                      ? 'bg-indigo-50/80 hover:bg-indigo-100 text-indigo-900 border-indigo-200 font-extrabold shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border-slate-200/90'
                  }`}
                  title={`${preset.label} (${preset.description}) に切り替え`}
                >
                  <span>{preset.label}</span>
                  {isThreeMinutes && !isSelected && (
                    <span className="text-[9px] bg-indigo-200 text-indigo-900 px-1 py-0.2 rounded-sm font-black">
                      3分演習
                    </span>
                  )}
                  {isSelected && (
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                  )}
                </button>
              );
            })}
          </div>

          )}

          {/* Visual Progress Bar */}
          {timerDuration > 0 && (
            <div className="w-full h-2 bg-slate-200/90 rounded-full overflow-hidden p-0.5 shadow-inner">
              <div
                className={`h-full rounded-full transition-all duration-1000 ease-linear ${
                  timeLeft <= Math.max(3, Math.floor(timerDuration * 0.15))
                    ? 'bg-red-600 animate-pulse' 
                    : timeLeft <= Math.floor(timerDuration * 0.35)
                    ? 'bg-amber-700'
                    : 'bg-blue-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, (timeLeft / timerDuration) * 100))}%` }}
              />
            </div>
          )}
        </div>

        {/* Scrollable Content Body */}
        <div data-quote-container="true" data-problem-id={problem.id} className="flex-1 overflow-y-auto p-5 space-y-4 scrollbar-thin">
          {/* Metadata Badges */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] bg-slate-100 text-slate-800 font-bold px-2.5 py-0.5 rounded-full border border-slate-200">
              🏛️ {problem.university || '出典不明'}
            </span>
            {parsedFields.map((f, idx) => (
              <span key={idx} className="text-[11px] bg-blue-50 text-blue-700 font-bold px-2.5 py-0.5 rounded-full border border-blue-100">
                📐 {f}
              </span>
            ))}
            {problem.isWeak && (
              <span className="text-[11px] bg-amber-50 text-amber-800 font-bold px-2.5 py-0.5 rounded-full border border-amber-200 flex items-center gap-0.5">
                <AlertTriangle className="w-3 h-3 text-amber-600" />
                <span>要注意問題</span>
              </span>
            )}
          </div>

          {/* 1. Problem Statement Card (KaTeX rendered math) */}
          <div className="bg-blue-50/50 p-4 sm:p-5 rounded-2xl border border-blue-200/90 shadow-2xs space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-blue-100">
              <h4 className="text-xs font-extrabold text-blue-900 flex items-center gap-1.5">
                <BookOpen className="w-4 h-4 text-blue-600" />
                <span>📝 1. 問題の再掲</span>
              </h4>
              <div className="flex items-center gap-1.5 flex-wrap">
                {/* Fullscreen Problem Statement Trigger */}
                <button
                  type="button"
                  id="quiz-modal-fullscreen-problem-btn"
                  onClick={() => setIsProblemFullscreen(true)}
                  className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95 shadow-2xs border text-indigo-700 hover:text-indigo-900 bg-white hover:bg-indigo-50 border-indigo-200"
                  title="問題文だけを全画面で大きく集中表示"
                >
                  <Maximize2 className="w-3 h-3 text-indigo-600" />
                  <span>大画面</span>
                </button>
                <button
                  type="button"
                  id="quiz-modal-copy-problem-btn"
                  onClick={handleCopyProblemText}
                  className={`text-[10.5px] font-extrabold px-2 py-0.5 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95 shadow-2xs border ${
                    isCopied
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                      : 'text-blue-700 hover:text-blue-900 bg-white hover:bg-blue-100 border-blue-200'
                  }`}
                  title={isCopied ? "コピー完了！" : "問題文をクリップボードにコピー"}
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5] text-emerald-600" />
                      <span className="text-emerald-700 font-bold">コピー完了！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-blue-600" />
                      <span>問題文コピー</span>
                    </>
                  )}
                </button>
                <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full hidden sm:inline-block">
                  まずは読み始めをイメージ
                </span>
              </div>
            </div>

            {/* Problem text rendering */}
            {effectiveProblemText ? (
              <div className="text-slate-800 text-xs sm:text-sm leading-relaxed font-sans">
                <RenderMarkdown text={effectiveProblemText} />
              </div>
            ) : (
              <div className="p-3 bg-white/80 rounded-xl border border-blue-100 text-slate-600 text-xs text-center">
                <p>素材の図・条件から、最初に見る所を想起してください。</p>
              </div>
            )}
          </div>

          {/* Reveal Breakthrough Button vs Answer Card */}
          {!isRevealed ? (
            <div className="pt-2 space-y-2">
              {/* Time's up Alert & Guidance Banner */}
              {timerDuration > 0 && timeLeft === 0 && (
                <div className="p-3.5 bg-gradient-to-r from-red-50 via-amber-50 to-orange-50 border-2 border-red-200 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 text-xs animate-fadeIn shadow-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-red-500 text-white flex items-center justify-center font-bold text-sm shrink-0 shadow-2xs">
                      ⏱️
                    </div>
                    <div>
                      <span className="font-black text-red-950 block text-xs sm:text-sm">
                        {formatTimeShort(timerDuration)}の思考時間が終了しました！
                      </span>
                      <span className="text-[11px] text-red-900/80">
                        読み始めと手順は整理できましたか？解答を確認するか、時間を延長してもう少し考えましょう。
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    <button
                      type="button"
                      onClick={() => handleAddExtraTime(30)}
                      className="px-2.5 py-1.5 bg-white hover:bg-amber-100 text-amber-900 font-extrabold rounded-xl border border-amber-300 shadow-2xs text-[11px] cursor-pointer active:scale-95"
                    >
                      +30秒 延長
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddExtraTime(60)}
                      className="px-2.5 py-1.5 bg-white hover:bg-amber-100 text-amber-900 font-extrabold rounded-xl border border-amber-300 shadow-2xs text-[11px] cursor-pointer active:scale-95"
                    >
                      +1分 延長
                    </button>
                    <button
                      type="button"
                      onClick={handleRestartTimer}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-700 font-extrabold rounded-xl border border-slate-200 shadow-2xs text-[11px] cursor-pointer active:scale-95"
                    >
                      🔄 {formatTimeShort(timerDuration)}で再挑戦
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                id="quiz-reveal-breakthrough-btn"
                onClick={() => {
                  setIsRevealed(true);
                  setIsTimerRunning(false);
                }}
                className="w-full py-3.5 px-4 bg-amber-700 hover:bg-amber-700 text-white font-extrabold text-xs sm:text-sm rounded-2xl shadow-md hover:shadow-lg transition-all flex items-center justify-center gap-2 active:scale-98 cursor-pointer"
              >
                <Lightbulb className="w-4 h-4 fill-current text-amber-200" />
                <span>答え・合図を明かす！💡</span>
              </button>

              {/* Optional Early Memo Toggle */}
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  id="quiz-early-memo-toggle-btn"
                  onClick={() => setShowMemoBeforeReveal(!showMemoBeforeReveal)}
                  className="text-xs text-slate-600 hover:text-slate-900 font-extrabold flex items-center gap-1.5 transition-colors cursor-pointer py-1 px-3 rounded-lg hover:bg-slate-100"
                >
                  <Notebook className="w-3.5 h-3.5 text-amber-600" />
                  <span>{showMemoBeforeReveal ? '気づきメモ欄を閉じる ▲' : '📝 気づきメモを記入・確認する ▼'}</span>
                  {memoText && (
                    <span className="w-2 h-2 rounded-full bg-amber-500" title="メモ記入済み" />
                  )}
                </button>
              </div>

              {showMemoBeforeReveal && (
                <div className="pt-2 animate-fadeIn">
                  <InsightMemoSection
                    key={problem.id}
                    problemId={problem.id}
                    memoText={memoText}
                    onChangeText={handleChangeMemoText}
                    isSaved={!!memoText}
                    theme="amber"
                    title="📝 この問題の気づきメモ（問題解説に自動保存）"
                    placeholder="【読み始めの反省・着眼点】なぜ読み始めが見えなかったか、次に見るべき合図や反省点をメモ..."
                    problemInfo={scratchpadProblemInfo}
                  />
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-4 animate-fadeIn">
              {/* Breakthrough Highlight Card */}
              <div className="bg-amber-50/70 p-4 sm:p-5 rounded-2xl border-2 border-amber-300 shadow-sm space-y-3">
                <div className="flex items-center space-x-1.5 text-amber-900 font-extrabold text-xs sm:text-sm pb-1.5 border-b border-amber-200">
                  <PixelIcon name="key" size={24} />
                  <span>合図ポイント（ここさえ分かれば進める急所）</span>
                </div>
                <div className="text-slate-800 text-xs sm:text-sm leading-relaxed font-sans">
                  <RenderMarkdown text={effectiveBreakthrough} />
                </div>

              </div>

              {/* 🎯 Self-Evaluation Prompt (できた / 出来なかった / 未挑戦 を1タップで即時記録) */}
              <div className="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/90 shadow-2xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                    <span>🎯 読み始めの想起チェック（習得状況を記録）:</span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-500">
                    現在の状態: <strong className={masteryCfg.textColor}>{masteryCfg.label}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    id="quiz-eval-mastered-btn"
                    onClick={() => {
                      if (onSetMasteryStatus) onSetMasteryStatus(problem.id, 'mastered');
                      else if (onToggleWeak && problem.isWeak) onToggleWeak(problem.id);
                      onQuizSelfEval?.(problem.id, 'recalled');
                    }}
                    className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                      currentMasteryStatus === 'mastered'
                        ? 'bg-emerald-600 text-white border-emerald-600 ring-2 ring-emerald-300 shadow-xs'
                        : 'bg-emerald-50/70 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                    }`}
                    title="自力で読み始め・手順を想起できた！"
                  >
                    <span className="font-mono text-sm">〇</span>
                    <span>できた！</span>
                  </button>
                  <button
                    type="button"
                    id="quiz-eval-failed-btn"
                    onClick={() => {
                      if (onSetMasteryStatus) onSetMasteryStatus(problem.id, 'failed');
                      else if (onToggleWeak && !problem.isWeak) onToggleWeak(problem.id);
                      onQuizSelfEval?.(problem.id, 'missed');
                    }}
                    className={`py-2 px-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                      currentMasteryStatus === 'failed'
                        ? 'bg-rose-600 text-white border-rose-600 ring-2 ring-rose-300 shadow-xs'
                        : 'bg-rose-50/70 hover:bg-rose-100 text-rose-800 border-rose-300'
                    }`}
                    title="読み始めが出なかった・要復習としてマーク"
                  >
                    <span className="font-mono text-sm">✕</span>
                    <span>出来なかった</span>
                  </button>
                  <button
                    type="button"
                    id="quiz-eval-unattempted-btn"
                    onClick={() => {
                      if (onSetMasteryStatus) onSetMasteryStatus(problem.id, 'unattempted');
                    }}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                      currentMasteryStatus === 'unattempted'
                        ? 'bg-slate-700 text-white border-slate-700 ring-2 ring-slate-300 shadow-xs'
                        : 'bg-slate-50 hover:bg-slate-100 text-slate-700 border-slate-300'
                    }`}
                    title="まだ挑んでない（未挑戦）に戻す"
                  >
                    <span className="font-mono text-sm">−</span>
                    <span>未挑戦に戻す</span>
                  </button>
                </div>
              </div>

              {/* Permanent Insight Memo Section for Problem */}
              <div className="pt-1 space-y-2">
                <InsightMemoSection
                  key={problem.id}
                  problemId={problem.id}
                  memoText={memoText}
                  onChangeText={handleChangeMemoText}
                  isSaved={!!memoText}
                  theme="amber"
                  title="📝 この問題の気づきメモ（問題解説に自動保存）"
                  placeholder="【読み始めの反省・着眼点】なぜ読み始めが見えなかったか、次に見るべき合図や反省点をメモ..."
                  problemInfo={scratchpadProblemInfo}
                />

              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-2.5 flex-shrink-0">
          <div className="text-[11px] text-slate-500 font-sans hidden sm:block truncate max-w-xs">
            {candidatesCount > 1 
              ? `🎲 現在の条件（${candidatesCount}問）から連続ランダム出題中`
              : '🎲 1問のみの条件で想起演習中'}
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
            {onStartSingleExercise && isRevealed && (
              <button
                type="button"
                id="quiz-modal-single-exercise-btn"
                data-testid="quiz-single-exercise-btn"
                onClick={() => void handleGoToSingleExercise()}
                className="px-3.5 py-2 bg-violet-50 hover:bg-violet-100 text-violet-700 font-bold text-xs rounded-xl border border-violet-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
                title="この問題で単問演習を始める（答案まで・20分、タイマーは自動では始まりません）"
              >
                <Timer className="w-3.5 h-3.5" />
                <span>単問演習</span>
              </button>
            )}

            {onOpenProblem && isRevealed && (
              <button
                type="button"
                id="quiz-modal-jump-footer-btn"
                onClick={handleGoToExplanation}
                className="px-3.5 py-2 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-xl border border-blue-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
                title="この問題の解説スタジオへ移動"
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>本問の解説を開く</span>
                {(scratchpadStrokes || scratchpadImage) && (
                  <span className="w-2 h-2 rounded-full bg-emerald-500" title="計算用紙あり" />
                )}
              </button>
            )}

            <button
              type="button"
              id="quiz-modal-next-random-btn"
              onClick={handleNextRandom}
              className="flex-1 sm:flex-initial px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 active:scale-95 cursor-pointer"
              title="同じ条件を維持したまま次のランダム問題へ切り替え"
            >
              <Dices className="w-3.5 h-3.5" />
              <span>🎲 次のランダム問題へ進む ➔</span>
            </button>
          </div>
        </div>
      </div>

      {/* Fullscreen Handwritten Scratchpad Canvas Modal (Temporary scratchpad with session draft retention) */}
      <HandwrittenCanvasModal
        isOpen={isHandwrittenModalOpen}
        onClose={handleCloseScratchpad}
        hideSaveButton={true}
        isScratchpad={true}
        initialImage={scratchpadImage}
        initialStrokesData={scratchpadStrokes}
        title={`📐 手書き計算用紙（下書き）: ${problem.university || '10秒想起クイズ'}`}
        subtitle="Apple Pencil / スタイラスで途中式やグラフを自由に殴り書き（※ 一時的な下書き用紙です。気づきメモには保存されません）"
        problemInfo={scratchpadProblemInfo}
        onOpenProblemStudio={handleGoToExplanation}
      />

      {/* Fullscreen Problem Statement Modal */}
      <ProblemFullscreenModal
        isOpen={isProblemFullscreen}
        onClose={() => setIsProblemFullscreen(false)}
        problem={problem}
        onOpenLightbox={onOpenImageLightbox}
      />
    </div>
  );
}
