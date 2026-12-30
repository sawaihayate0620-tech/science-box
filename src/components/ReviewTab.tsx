import React, { useMemo, useState } from 'react';
import PixelIcon from './PixelIcon';
import type { FigureMask, FigurePin, FigureStroke, MathProblem, SmallUnit, SmallUnitStatus } from '../types';
import {
  chemistryCalculationBack, effectiveSmallUnitSubject, isChemistryCalculationUnit,
  isPhysicsCalculationUnit, latestSmallUnitReview, physicsCalculationBack, problemSubject,
  repeatedAxisTraps, selectSmallUnitsForReview, separationBranch, smallUnitDirectionStates,
  earthFailedStep, earthReadingChain, effectiveRequiredPieces, repeatedMissedRequiredPieces,
  setSmallUnitStatus, smallUnitKindDef, smallUnitQuestion, undoSmallUnitSort,
} from '../lib/smallUnits';
import { finalCompressionSheet, graduationCandidates, problemFigurePins, wholeRedoProposals } from '../lib/problemLoopExtras';
import { SubjectPayloadView } from './SubjectPayloadFields';
import type { MistakeRecord } from '../lib/mistakeRecords';
import type { SelectedMistake } from '../lib/selectedMistakes';
import type { MistakePatternDoc } from '../lib/mistakePatterns';
import type { MistakeJudgment } from '../lib/mistakeJudgments';
import {
  findRecommendationDone,
  type MusePatrolRecommendation,
  type MusePatrolTopicHistoryEntry,
  type MusePatrolTopicProblem,
  type MusePatrolTopicRecommendation,
  type RecommendationDoneInfo,
} from '../lib/musePatrol';
import type { CorrectionRecord } from '../types';
import type { StuckMemo, StuckMemoSource } from '../lib/stuckMemos';
import {
  findOwnReviewDone,
  type OwnReviewDoneInfo,
  type OwnReviewItem,
} from '../lib/ownReview';
import type { MusePatrolProblemNote, MusePatrolReply } from '../lib/musePatrol';
import type { ImportFeedbackResult } from '../hooks/useMistakePatterns';
import StuckPointsView from './StuckPointsView';
import FigureMaskImage from './FigureMaskImage';
import { selectTodayDiscourse } from '../lib/discourseShelf';
import { daysUntilExam, saveExamDate, storedExamDate } from '../lib/examSchedule';
import { visibleFigureMasks } from '../lib/figureAnnotations';
import { guidanceStepForUnit, previousGuidanceStep } from '../lib/guidanceChain';
import ProblemPeekModal from './ProblemPeekModal';
import { RecommendationCard } from './RecommendationCard';
import { parseProblemFields } from '../lib/tagUtils';
import { NextActionLabel } from './NextActionLabel';

interface ReviewTabProps {
  problems: MathProblem[];
  viewSignal?: { view: 'today' | 'stuck'; nonce: number } | null;
  onOpenProblem: (id: string) => void;
  /** 小さい単位の仕分け更新（既存 handleUpdateProblemSmallUnits 経路） */
  onUpdateProblemSmallUnits?: (problemId: string, units: SmallUnit[]) => void;
  /** 同じ軸の罠を2回踏んだら、罠だけの単位候補を候補箱へ（v22） */
  onProposeAxisTrapUnits?: (problem: MathProblem, traps: { trap: string; count: number }[]) => void;
  /** 化学・物理で同じ必須ピースを2回抜かしたら候補箱へ（v25） */
  onProposeMissedPieceUnits?: (problem: MathProblem, missed: { unitId: string; piece: string; count: number; subject: '化学' | '物理'; kind?: string }[]) => void;
  /** 物理の白図描画（補助の仕分けでも描ける。問題への書き込みとして保存） */
  onChangeFigureAnnotations?: (problemId: string, masks: FigureMask[], pins: FigurePin[], strokes: FigureStroke[]) => void;
  /** 空の今日画面から問題追加・北大過去問取り込み・問題一覧へ */
  onOpenProblemIntake?: () => void;
  onOpenHokudaiImport?: () => void;
  onOpenProblemList?: () => void;
  /** ミス記録の目印から解説の該当箇所へ（v417） */
  onOpenExplanationAnchor?: (problemId: string, anchor: { explanationSectionTitle?: string; explanationQuote?: string }) => void;
  /** 巡回のおすすめ（Museのミスノートと同じデータ。巡回ごとに入れ替わる） */
  recommendations?: MusePatrolRecommendation[];
  recommendationsUpdatedAt?: string | null;
  /** 巡回の復習トピックのおすすめ（問題単位でなく、パターン・分野の単位） */
  topicRecommendations?: MusePatrolTopicRecommendation[];
  topicRecommendationsUpdatedAt?: string | null;
  /** 過去の復習トピックの履歴（差し替え前のセット。v198〜） */
  topicHistory?: MusePatrolTopicHistoryEntry[];
  /** そのトピック名の経験則ノートが存在するトピック名の集合（名前タップでノートへ） */
  topicNamesWithNotes?: Set<string>;
  /** 復習トピック名タップ時（対応する経験則ノートを開く） */
  onOpenTopicNote?: (name: string) => void;
  /** 保管庫＋本番保管庫の全記録（おすすめの「やった」自動判定に使う） */
  records?: CorrectionRecord[];
  /** ミス記録メモ（ミス記録画面の表示・編集用） */
  stuckMemos?: StuckMemo[];
  /** ミス記録を書く窓を開く（App が持つ共通ダイアログへ） */
  onWriteStuckMemo?: (problem: MathProblem, source: StuckMemoSource) => void;
  onDeleteStuckMemo?: (memoId: string) => void;
  onUpdateStuckMemoText?: (memoId: string, text: string) => void;
  /** 実戦ミス記録と、その追加・削除（任意） */
  mistakeRecords?: MistakeRecord[];
  onAddMistakeRecords?: (records: MistakeRecord[]) => void;
  onDeleteMistakeRecord?: (id: string) => void;
  /** 選択式ミス記録（任意）。ミス記録の棚の条件に使う */
  selectedMistakes?: SelectedMistake[];
  /** 選択式ミス記録の削除・コメント編集（任意） */
  onDeleteSelectedMistake?: (id: string) => void;
  onUpdateSelectedMistakeComment?: (id: string, comment: string) => void;
  onUpdateSelectedMistakeQuote?: (id: string, quoteText: string) => void;
  /** 外部AIフィードバックの判定用パターンと取り込み・削除（任意） */
  mistakePatternDoc?: MistakePatternDoc | null;
  onImportMistakeFeedback?: (text: string) => ImportFeedbackResult;
  onImportMistakeAnalysisOnly?: (text: string) => MistakePatternDoc;
  onDeleteMistakePattern?: (patternId: string) => void;
  /** 内部AI「ミスりそう」判定キャッシュと保存（任意） */
  mistakeJudgments?: MistakeJudgment[];
  onSaveMistakeJudgment?: (judgment: MistakeJudgment) => void;
  /** 自分の復習リスト（本人が理由を書いて入れる。おすすめとは分けて表示する） */
  ownReviewItems?: OwnReviewItem[];
  onUpdateOwnReviewReason?: (itemId: string, reason: string) => void;
  /** 完了した項目を未完了に戻す（v224〜） */
  onReopenOwnReviewItem?: (itemId: string) => void;
  /** 「復習に入れる」窓を開く（App が持つ共通ダイアログへ） */
  onRequestAddOwnReview?: (problem: MathProblem) => void;
  ownReviewProblemIds?: Set<string>;
  /** 「次にどうする？」窓を開く（おすすめカード・自分の復習リストの行用。App が持つ共通ダイアログへ） */
  onRequestNextAction?: (problem: { id: string }) => void;
  /** メモ演習の予約ボックスに入っている問題ID */
  memoReservationProblemIds?: Set<string>;
  /** 実戦演習の予約ボックスに入っている問題ID */
  examReservationProblemIds?: Set<string>;
  /** 単問演習の予約ボックスに入っている問題ID */
  singleReservationProblemIds?: Set<string>;
  /** ミス記録の画面から窓なしワンタップで復習リストへ入れる（任意） */
  onAddOwnReviewDirect?: (problem: MathProblem, reason: string) => void;
  /** 巡回の問題ごと書き込み（ミス記録画面の表示用） */
  museProblemNotesByProblem?: Record<string, MusePatrolProblemNote[]>;
  museRepliesByTargetId?: Record<string, MusePatrolReply[]>;
  onAddMuseReply?: (targetType: 'entry' | 'comment' | 'problemNote', targetId: string, body: string, author: 'muse' | 'user') => void;
  onDeleteMuseReply?: (replyId: string) => void;
}

/**
 * 「復習」タブ。2026-11-26 の作り替え（ユーザー設計）:
 * - 「今日の復習」は、期限で機械的に並ぶリストと自己評価（まだダメ／
 *   あやしい／覚えた）を廃止し、巡回 Muse の「次のおすすめ」が中心。
 *   やったかどうかはボタンで申告せず、記録に入れば自動で「やった」と表示する。
 * - 詰まった問題は復習には並ばず、「ミス記録」側に並ぶ。
 *   問題名タップでは移動せず、その場で問題文が開く（解説は窓の中のボタン）。
 * 旧来の復習データ（reviewState）は問題に残したまま、ここでは使わない。
 */
/** 復習トピック1件の表示（今の分と過去の履歴で共用。v198〜） */
function TopicRecommendationItem({
  topic,
  problemTitleFor,
  hasNote,
  onOpenTopicNote,
  onPeekProblem,
}: {
  topic: MusePatrolTopicRecommendation;
  problemTitleFor: (p: MusePatrolTopicProblem) => string;
  hasNote: boolean;
  onOpenTopicNote?: (name: string) => void;
  onPeekProblem: (id: string) => void;
}) {
  return (
    <div className="space-y-1" data-testid="review-topic-item">
      {hasNote && onOpenTopicNote ? (
        <button
          type="button"
          className="min-h-[44px] font-bold text-slate-900 text-sm underline decoration-slate-300 underline-offset-2 text-left cursor-pointer"
          onClick={() => onOpenTopicNote(topic.name)}
        >
          {topic.name}
        </button>
      ) : (
        <p className="font-bold text-slate-900 text-sm">{topic.name}</p>
      )}
      {topic.reason && (
        <p className="text-xs text-slate-600 leading-relaxed">{topic.reason}</p>
      )}
      {topic.problems && topic.problems.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {topic.problems.map((p) => (
            <button
              key={p.problemId}
              type="button"
              className="min-h-[44px] text-[11px] font-bold text-teal-700 bg-teal-50 border border-teal-200 rounded-full px-2.5 py-1 cursor-pointer"
              onClick={() => onPeekProblem(p.problemId)}
            >
              {problemTitleFor(p)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ReviewTab({
  problems,
  viewSignal,
  onOpenProblem,
  onUpdateProblemSmallUnits,
  onProposeAxisTrapUnits,
  onProposeMissedPieceUnits,
  onChangeFigureAnnotations,
  onOpenProblemIntake,
  onOpenHokudaiImport,
  onOpenProblemList,
  onOpenExplanationAnchor,
  recommendations = [],
  recommendationsUpdatedAt = null,
  topicRecommendations = [],
  topicRecommendationsUpdatedAt = null,
  topicHistory = [],
  topicNamesWithNotes,
  onOpenTopicNote,
  records = [],
  stuckMemos = [],
  onWriteStuckMemo,
  onDeleteStuckMemo,
  onUpdateStuckMemoText,
  mistakeRecords = [],
  onAddMistakeRecords,
  onDeleteMistakeRecord,
  selectedMistakes = [],
  onDeleteSelectedMistake,
  onUpdateSelectedMistakeComment,
  onUpdateSelectedMistakeQuote,
  mistakePatternDoc = null,
  onImportMistakeFeedback,
  onImportMistakeAnalysisOnly,
  onDeleteMistakePattern,
  mistakeJudgments = [],
  onSaveMistakeJudgment,
  ownReviewItems = [],
  onUpdateOwnReviewReason,
  onReopenOwnReviewItem,
  onRequestAddOwnReview,
  ownReviewProblemIds,
  onRequestNextAction,
  memoReservationProblemIds,
  examReservationProblemIds,
  singleReservationProblemIds,
  onAddOwnReviewDirect,
  museProblemNotesByProblem,
  museRepliesByTargetId,
  onAddMuseReply,
  onDeleteMuseReply,
}: ReviewTabProps) {
  // 表示切り替え: 今日の復習 / ミス記録
  const [view, setView] = useState<'today' | 'stuck'>('today');
  React.useEffect(() => { if (viewSignal) setView(viewSignal.view); }, [viewSignal]);
  // 問題名タップでは移動せず、その場で問題文を開く
  const [peekProblemId, setPeekProblemId] = useState<string | null>(null);

  const problemById = useMemo(() => new Map(problems.map((p) => [p.id, p])), [problems]);
  const peekProblem = peekProblemId ? problemById.get(peekProblemId) ?? null : null;

  const stuckProblemCount = useMemo(
    () => new Set(stuckMemos.map((m) => m.problemId)).size,
    [stuckMemos]
  );

  const topicDateLabel = topicRecommendationsUpdatedAt
    ? new Date(topicRecommendationsUpdatedAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
    : null;

  // 過去の復習トピック（履歴）の開閉と、日付ごとの並び（新しい順）
  const [showTopicHistory, setShowTopicHistory] = useState(false);
  const topicHistoryGroups = useMemo(
    () =>
      [...topicHistory]
        .filter((h) => h.topics.length > 0)
        .sort((a, b) =>
          a.topicsUpdatedAt < b.topicsUpdatedAt ? 1 : a.topicsUpdatedAt > b.topicsUpdatedAt ? -1 : 0
        )
        .map((h) => {
          const d = new Date(h.topicsUpdatedAt);
          return {
            ...h,
            dateLabel: Number.isNaN(d.getTime())
              ? h.topicsUpdatedAt
              : d.toLocaleDateString('ja-JP', { month: 'long', day: 'numeric' }),
          };
        }),
    [topicHistory]
  );
  const topicProblemTitleFor = (p: MusePatrolTopicProblem) =>
    problemById.get(p.problemId)?.title || p.problemTitle || p.problemId;

  const recDateLabel = recommendationsUpdatedAt
    ? new Date(recommendationsUpdatedAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })
    : null;

  // 自分の復習リストの理由編集
  const [editingOwnId, setEditingOwnId] = useState<string | null>(null);
  // 完了した項目の開閉（v224〜: 既定は畳んで「完了 N件」だけ出す）
  const [showCompletedOwn, setShowCompletedOwn] = useState(false);
  const [ownReasonDraft, setOwnReasonDraft] = useState('');


  // 自分の復習リストの「やった」も記録から自動判定（おすすめと同じ決まり）
  const ownReviewDoneMap = useMemo(() => {
    const map = new Map<string, OwnReviewDoneInfo>();
    for (const it of ownReviewItems) {
      const done = findOwnReviewDone(it, records);
      if (done) map.set(it.id, done);
    }
    return map;
  }, [ownReviewItems, records]);

  // v224〜: やった項目は完了扱いで一覧から外し、未完了だけを並べる
  const ownReviewPendingItems = useMemo(
    () => ownReviewItems.filter((it) => !ownReviewDoneMap.has(it.id)),
    [ownReviewItems, ownReviewDoneMap]
  );
  const ownReviewCompletedItems = useMemo(
    () => ownReviewItems.filter((it) => ownReviewDoneMap.has(it.id)),
    [ownReviewItems, ownReviewDoneMap]
  );

  // おすすめの「やった」は記録から自動判定（本人が押す印は作らない）
  const recommendationDoneMap = useMemo(() => {
    const map = new Map<string, RecommendationDoneInfo>();
    for (const r of recommendations) {
      const done = findRecommendationDone(r, records, recommendationsUpdatedAt);
      if (done) map.set(r.problemId, done);
    }
    return map;
  }, [recommendations, records, recommendationsUpdatedAt]);

  // やったおすすめは下へ回し、まだの問題を先に見る（v42）。未完了同士の順は巡回のまま。
  const sortedRecommendations = useMemo(
    () => [...recommendations].sort((a, b) =>
      Number(recommendationDoneMap.has(a.problemId)) - Number(recommendationDoneMap.has(b.problemId))),
    [recommendations, recommendationDoneMap],
  );
  const todayPendingCount =
    recommendations.filter((r) => !recommendationDoneMap.has(r.problemId)).length +
    ownReviewPendingItems.length;
  const todayAllDone =
    (recommendations.length > 0 || ownReviewItems.length > 0) && todayPendingCount === 0;

  // 今日の復習は巡回のおすすめと本人の復習リストで決める（v28）。期限だけでは出さない。
  const todayProblemIds = useMemo(() => new Set<string>([
    ...recommendations.filter((r)=>!recommendationDoneMap.has(r.problemId)).map((r)=>r.problemId),
    ...ownReviewPendingItems.map((it)=>it.problemId),
  ]), [recommendations, recommendationDoneMap, ownReviewPendingItems]);
  const smallUnitReviewAll = useMemo(
    () => selectSmallUnitsForReview(problems, Number.MAX_SAFE_INTEGER, new Date(), { allowedProblemIds: todayProblemIds }),
    [problems, todayProblemIds]
  );
  const smallUnitReviewEntries = smallUnitReviewAll.slice(0, 20);
  const [examDate, setExamDate] = useState<string>(() => storedExamDate() || '');
  const todayDiscourse = useMemo(
    () => selectTodayDiscourse(problems, 5, new Date(), examDate || undefined, { allowedProblemIds: todayProblemIds }),
    [problems, examDate, todayProblemIds],
  );
  const examRemaining = examDate
    ? daysUntilExam(examDate, new Date().toLocaleDateString('sv-SE')) : null;
  const [revealedUnitIds, setRevealedUnitIds] = useState<Set<string>>(new Set());
  const [missedPiecesByEntry, setMissedPiecesByEntry] = useState<Record<string, string[]>>({});
  const [previousShownByEntry, setPreviousShownByEntry] = useState<Record<string, boolean>>({});
  const [lastSortedUnit, setLastSortedUnit] = useState<{ problemId: string; unitId: string; prompt: string; direction?: 'forward' | 'reverse'; status?: SmallUnitStatus; problemTitle?: string } | null>(null);


  // v34: 全体を解き直す提案・卒業候補・直前圧縮。どれも保存項目を増やさず、
  // 承認した時だけ既存の復習リスト／仕分け履歴へ入る。却下はこの画面の間だけ隠す。
  const [dismissedRedoIds, setDismissedRedoIds] = useState<Set<string>>(new Set());
  const [dismissedGraduationIds, setDismissedGraduationIds] = useState<Set<string>>(new Set());
  const [compressionCopied, setCompressionCopied] = useState(false);
  const mistakeCounts = useMemo(() => {
    const map = new Map<string, number>();
    const add = (id?: string) => { if (id) map.set(id, (map.get(id) || 0) + 1); };
    mistakeRecords.forEach((r) => add(r.problemId));
    selectedMistakes.forEach((r) => add(r.problemId));
    stuckMemos.forEach((r) => add(r.problemId));
    return map;
  }, [mistakeRecords, selectedMistakes, stuckMemos]);
  const redoProposals = useMemo(
    () => wholeRedoProposals(problems, { mistakeCounts, excludeProblemIds: todayProblemIds })
      .filter((x) => !dismissedRedoIds.has(x.problem.id)),
    [problems, mistakeCounts, todayProblemIds, dismissedRedoIds],
  );
  const graduation = useMemo(
    () => graduationCandidates(problems).filter((x) => !dismissedGraduationIds.has(x.unit.id)),
    [problems, dismissedGraduationIds],
  );
  const compressionSheet = useMemo(() => {
    const lines = new Map<string, string[]>();
    const push = (id: string | undefined, text: string) => {
      if (!id || !text.trim()) return;
      lines.set(id, [...(lines.get(id) || []), text]);
    };
    mistakeRecords.forEach((r) => push(r.problemId,
      [r.subquestionLabel, r.scene, r.droppingWay, r.whatWrong].filter(Boolean).join(' / ')));
    selectedMistakes.forEach((r) => push(r.problemId, r.comment || r.quoteText));
    stuckMemos.forEach((r) => push(r.problemId, r.text));
    return finalCompressionSheet(problems, { todayProblemIds, mistakeLinesByProblem: lines });
  }, [problems, todayProblemIds, mistakeRecords, selectedMistakes, stuckMemos]);

  const sortSmallUnit = (problemId: string, unitId: string, prompt: string, status: SmallUnitStatus, direction?: 'forward' | 'reverse', entryKey?: string) => {
    const problem = problemById.get(problemId);
    if (!problem || !onUpdateProblemSmallUnits) return;
    const nextUnits = setSmallUnitStatus(problem.smallUnits, unitId, status, { direction, missedPieces: entryKey ? missedPiecesByEntry[entryKey] : undefined });
    onUpdateProblemSmallUnits(problemId, nextUnits);
    // 地学: 同じ軸の罠を2回踏んだら罠だけの単位候補を候補箱へ
    if (status !== 'ok' && onProposeAxisTrapUnits) {
      const traps = repeatedAxisTraps([{ id: problemId, smallUnits: nextUnits }]);
      if (traps.length) onProposeAxisTrapUnits(problem, traps);
    }
    // 化学・物理: 同じ必須ピースを2回抜かしたら候補箱へ（承認まで本登録しない。v25）
    if (onProposeMissedPieceUnits) {
      const missed = repeatedMissedRequiredPieces({ ...problem, smallUnits: nextUnits });
      if (missed.length) onProposeMissedPieceUnits(problem, missed);
    }
    setRevealedUnitIds((prev) => {
      const next = new Set(prev);
      next.delete(unitId);
      return next;
    });
    if (entryKey) setMissedPiecesByEntry((prev) => { const next = { ...prev }; delete next[entryKey]; return next; });
    setLastSortedUnit({ problemId, unitId, prompt, direction, status, problemTitle: problem.title });
  };

  const undoSortSmallUnit = () => {
    if (!lastSortedUnit || !onUpdateProblemSmallUnits) return;
    const problem = problemById.get(lastSortedUnit.problemId);
    if (problem) {
      onUpdateProblemSmallUnits(
        lastSortedUnit.problemId,
        undoSmallUnitSort(problem.smallUnits, lastSortedUnit.unitId, { direction: lastSortedUnit.direction })
      );
    }
    setLastSortedUnit(null);
  };

  return (
    <div className="flex-1 w-full overflow-y-auto">
      <div className="w-full px-3 sm:px-4 lg:px-6 py-4 space-y-4">
        {/* 表示切り替え: 今日の復習 / ミス記録 */}
        <div className="flex bg-white border border-slate-200 rounded-xl p-1 shadow-2xs" role="tablist" aria-label="今日のおすすめとミス記録の表示切り替え">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'today'}
            onClick={() => setView('today')}
            className={`flex-1 min-h-[44px] py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
              view === 'today' ? 'bg-teal-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            今日のおすすめ問題（残り{Math.max(0, recommendations.length - recommendationDoneMap.size) + Math.max(0, ownReviewItems.length - ownReviewDoneMap.size)}件）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'stuck'}
            onClick={() => setView('stuck')}
            className={`flex-1 min-h-[44px] py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
              view === 'stuck' ? 'bg-amber-500 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            ミス記録（{(mistakeRecords?.length ?? 0) + (stuckMemos?.length ?? 0)}件）
          </button>
        </div>

        {view === 'stuck' ? (
          <StuckPointsView
            problems={problems}
            onOpenProblem={onOpenProblem}
            onOpenExplanationAnchor={onOpenExplanationAnchor}
            selectedMistakes={selectedMistakes}
            onDeleteSelectedMistake={onDeleteSelectedMistake}
            onUpdateSelectedMistakeComment={onUpdateSelectedMistakeComment}
            onUpdateSelectedMistakeQuote={onUpdateSelectedMistakeQuote}
            mistakeRecords={mistakeRecords}
            onAddMistakeRecords={onAddMistakeRecords}
            onDeleteMistakeRecord={onDeleteMistakeRecord}
            stuckMemos={stuckMemos}
            onWriteStuckMemo={onWriteStuckMemo}
            onDeleteStuckMemo={onDeleteStuckMemo}
            onUpdateStuckMemoText={onUpdateStuckMemoText}
            patternDoc={mistakePatternDoc}
            onImportFeedback={onImportMistakeFeedback}
            onImportAnalysisOnly={onImportMistakeAnalysisOnly}
            onDeletePattern={onDeleteMistakePattern}
            mistakeJudgments={mistakeJudgments}
            onSaveMistakeJudgment={onSaveMistakeJudgment}
            museProblemNotesByProblem={museProblemNotesByProblem}
            museRepliesByTargetId={museRepliesByTargetId}
            onAddMuseReply={onAddMuseReply}
            onDeleteMuseReply={onDeleteMuseReply}
            ownReviewProblemIds={ownReviewProblemIds}
            onRequestAddOwnReview={onRequestAddOwnReview}
            onAddOwnReviewDirect={onAddOwnReviewDirect}
          />
        ) : (
          <>
            {/* ヘッダー（v364: 説明文は削除、見出しだけ） */}
            <div className="px-1">
              <h2 className="flex items-center gap-2 font-black text-slate-900 text-xl">
                <PixelIcon name="today" size={32} tile />
                今日のおすすめ問題
              </h2>
              <p className="mt-1 text-xs font-bold text-slate-500">
                巡回のおすすめ問題を解いて、解説を読んで、ミスを残す
              </p>
              <details className="mt-2" data-testid="review-exam-date-fold">
                <summary className="flex min-h-[44px] cursor-pointer items-center text-xs font-bold text-slate-500">補助：試験日の設定{examRemaining !== null ? `（残り${examRemaining}日）` : ''}</summary>
              <label className="mt-2 flex items-center gap-2 text-[11px] font-bold text-slate-500">
                試験日
                <input
                  type="date"
                  value={examDate}
                  data-testid="review-exam-date"
                  onChange={(e) => { setExamDate(e.target.value); saveExamDate(e.target.value || undefined); }}
                  className="min-h-[44px] rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-700"
                />
                {examRemaining !== null && (
                  <span>{examRemaining >= 0 ? `残り${examRemaining}日・期限は残りで切る` : '試験日を過ぎている'}</span>
                )}
              </label>
              </details>
            </div>

            {/* 空の今日画面で止まらない（v41）: おすすめも復習リストも無い時は
                問題一覧から選んで解く／問題を入れる入口を前面に出す。
                巡回のおすすめは、解いてミスを残した後に付く。 */}
            {recommendations.length === 0 && ownReviewItems.length === 0 && (
              <section aria-label="今日の次の一手" data-testid="review-empty-next"
                className="bg-teal-50 rounded-xl border border-teal-200 shadow-2xs p-4 space-y-3">
                <p className="text-sm font-black text-slate-800">
                  {problems.length === 0 ? 'まず問題を入れて解く' : '問題一覧から選んで解く'}
                </p>
                <p className="text-xs font-bold text-slate-500">
                  解いて解説を読んでミスを残すと、巡回がおすすめと提案を付ける。
                </p>
                <div className="flex flex-wrap gap-2">
                  {problems.length > 0 && onOpenProblemList && (
                    <button type="button" data-testid="review-empty-open-problems" onClick={onOpenProblemList}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 active:scale-[0.98] cursor-pointer">
                      問題一覧から選んで解く
                    </button>
                  )}
                  {onOpenProblemIntake && (
                    <button type="button" data-testid="review-empty-add-problem" onClick={onOpenProblemIntake}
                      className={`min-h-[44px] flex-1 min-w-[150px] rounded-full px-4 py-2.5 text-sm font-extrabold active:scale-[0.98] cursor-pointer ${problems.length === 0 ? 'bg-teal-700 text-white hover:bg-teal-800' : 'border border-teal-300 bg-white text-teal-800 hover:bg-teal-100'}`}>
                      問題を入れる
                    </button>
                  )}
                  {onOpenHokudaiImport && (
                    <button type="button" data-testid="review-empty-hokudai" onClick={onOpenHokudaiImport}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full border border-teal-300 bg-white px-4 py-2.5 text-sm font-extrabold text-teal-800 hover:bg-teal-100 active:scale-[0.98] cursor-pointer">
                      北大過去問を取り込む
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* 今日分を全部やった後も止まらない（v42） */}
            {todayAllDone && (
              <section aria-label="今日分の次の一手" data-testid="review-all-done-next"
                className="bg-emerald-50 rounded-xl border border-emerald-200 shadow-2xs p-4 space-y-3">
                <p className="text-sm font-black text-slate-800">今日のおすすめと復習リストはやった</p>
                <p className="text-xs font-bold text-slate-500">
                  次は問題一覧から選んで解く。解いて解説を読んでミスを残すと、巡回が次のおすすめと提案を付ける。
                </p>
                <div className="flex flex-wrap gap-2">
                  {onOpenProblemList && (
                    <button type="button" data-testid="review-all-done-open-problems" onClick={onOpenProblemList}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full bg-teal-700 px-4 py-2.5 text-sm font-extrabold text-white hover:bg-teal-800 active:scale-[0.98] cursor-pointer">
                      問題一覧から選んで解く
                    </button>
                  )}
                  {onOpenProblemIntake && (
                    <button type="button" data-testid="review-all-done-add-problem" onClick={onOpenProblemIntake}
                      className="min-h-[44px] flex-1 min-w-[150px] rounded-full border border-teal-300 bg-white px-4 py-2.5 text-sm font-extrabold text-teal-800 hover:bg-teal-100 active:scale-[0.98] cursor-pointer">
                      問題を入れる
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* 巡回のおすすめ */}
            <div className="bg-white rounded-xl border border-teal-200 shadow-2xs p-4 space-y-3" data-testid="review-recommendations">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-slate-900 text-sm">巡回のおすすめ問題</h3>
                {recDateLabel && (
                  <span className="text-[10px] font-bold text-slate-500">{recDateLabel} の巡回で選出</span>
                )}
                {recommendations.length > 0 && (
                  <span
                    className="text-[10px] font-black text-emerald-600"
                    data-testid="review-recommendations-progress"
                  >
                    {recommendations.length}件中{recommendationDoneMap.size}件やった・残り
                    {recommendations.length - recommendationDoneMap.size}件
                  </span>
                )}
              </div>
              {recommendations.length === 0 ? (
                <p className="text-xs text-slate-500">まだおすすめはない</p>
              ) : (
                <div className="space-y-3">
                  {sortedRecommendations.map((r) => (
                    <RecommendationCard
                      key={r.problemId}
                      recommendation={r}
                      titleFor={(id) =>
                        problemById.get(id)?.title ||
                        recommendations.find((x) => x.problemId === id)?.problemTitle ||
                        recommendations.flatMap((x) => x.related || []).find((x) => x.problemId === id)?.problemTitle ||
                        id
                      }
                      onOpen={(id) => setPeekProblemId(id)}
                      accent="teal"
                      testidPrefix="review-recommendation"
                      done={recommendationDoneMap.get(r.problemId) ?? null}
                      actionState={{
                        memo: memoReservationProblemIds?.has(r.problemId) ?? false,
                        exam: examReservationProblemIds?.has(r.problemId) ?? false,
                        single: singleReservationProblemIds?.has(r.problemId) ?? false,
                        review: ownReviewProblemIds?.has(r.problemId) ?? false,
                      }}
                      onNextAction={
                        onRequestNextAction ? (id) => onRequestNextAction({ id }) : undefined
                      }
                    />
                  ))}
                </div>
              )}
            </div>

            {/* 自分の復習リスト（本人が理由を書いて入れる。おすすめとは分けて置く） */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-3" data-testid="review-own-list">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-extrabold text-slate-900 text-sm">自分の復習リスト</h3>
                {ownReviewItems.length > 0 && (
                  <span className="text-[10px] font-black text-emerald-600" data-testid="review-own-progress">
                    {ownReviewItems.length}問中{ownReviewDoneMap.size}問やった・残り
                    {ownReviewItems.length - ownReviewDoneMap.size}問
                  </span>
                )}
              </div>
              {ownReviewItems.length === 0 ? (
                <p className="text-xs text-slate-500">まだ何も入っていない</p>
              ) : (
                <div className="space-y-2.5">
                  {ownReviewPendingItems.length === 0 && (
                    <p className="text-xs text-slate-500 leading-relaxed" data-testid="review-own-all-done">
                      未完了の項目はありません。やったものは下の「完了」に畳んであります。
                    </p>
                  )}
                  {ownReviewPendingItems.map((it) => {
                    const done = ownReviewDoneMap.get(it.id) ?? null;
                    const prob = problemById.get(it.problemId);
                    return (
                      <div
                        key={it.id}
                        className={`rounded-xl border px-3.5 py-3 ${
                          done ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200'
                        }`}
                        data-testid={`review-own-item-${it.id}`}
                      >
                        {editingOwnId === it.id ? (
                          <div className="space-y-2">
                            <textarea
                              value={ownReasonDraft}
                              onChange={(e) => setOwnReasonDraft(e.target.value)}
                              rows={2}
                              className="w-full text-base sm:text-sm leading-relaxed border border-teal-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-300"
                              data-testid={`review-own-edit-input-${it.id}`}
                            />
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdateOwnReviewReason?.(it.id, ownReasonDraft);
                                  setEditingOwnId(null);
                                }}
                                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-teal-600 text-white text-[11px] font-black cursor-pointer active:scale-95"
                              >
                                保存する
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingOwnId(null)}
                                className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                              >
                                やめる
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className={`font-extrabold text-sm leading-relaxed ${done ? 'text-slate-500' : 'text-slate-800'}`}>
                              {it.reason || prob?.title || it.problemId}
                            </div>
                            <div className="mt-1 flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => setPeekProblemId(it.problemId)}
                                className="min-h-[44px] py-1 text-xs font-black text-teal-700 hover:text-teal-900 underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                                data-testid={`review-own-open-${it.id}`}
                              >
                                {it.reason
                                  ? `${prob?.title || it.problemId}（タップで問題文を開く）`
                                  : 'タップで問題文を開く'}
                              </button>
                              {done && (
                                <span className="text-[10px] font-black text-emerald-600">
                                  やった：{done.dateLabel}の{done.kindLabel}
                                </span>
                              )}
                              <span className="text-[10px] font-bold text-slate-500">
                                {new Date(it.createdAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}に追加
                              </span>
                            </div>
                            <div className="mt-2 flex gap-2 flex-wrap">
                              {onRequestNextAction && (
                                <button
                                  type="button"
                                  onClick={() => onRequestNextAction({ id: it.problemId })}
                                  className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-50 text-[11px] font-black cursor-pointer active:scale-95"
                                  data-testid={`review-own-next-action-${it.id}`}
                                >
                                  <NextActionLabel problemId={it.problemId} />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingOwnId(it.id);
                                  setOwnReasonDraft(it.reason);
                                }}
                                className="min-h-[44px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                              >
                                理由を直す
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                  {ownReviewCompletedItems.length > 0 && (
                    <div className="pt-1">
                      <button
                        type="button"
                        data-testid="review-own-completed-toggle"
                        aria-expanded={showCompletedOwn}
                        onClick={() => setShowCompletedOwn((v) => !v)}
                        className="min-h-[44px] text-[11px] font-extrabold text-slate-500 cursor-pointer flex items-center gap-1.5 px-1 py-1"
                      >
                        完了 {ownReviewCompletedItems.length}件
                        <span className="font-bold text-teal-600">{showCompletedOwn ? '隠す' : '見る'}</span>
                      </button>
                      {showCompletedOwn && (
                        <div className="space-y-2 mt-1.5">
                          {ownReviewCompletedItems.map((it) => {
                            const done = ownReviewDoneMap.get(it.id) ?? null;
                            const prob = problemById.get(it.problemId);
                            return (
                              <div
                                key={it.id}
                                className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-3.5 py-2.5"
                                data-testid={`review-own-completed-item-${it.id}`}
                              >
                                <div className="font-extrabold text-sm leading-relaxed text-slate-500">
                                  {it.reason || prob?.title || it.problemId}
                                </div>
                                <div className="mt-1 flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => setPeekProblemId(it.problemId)}
                                    className="min-h-[44px] text-[11px] font-black text-teal-700 hover:text-teal-900 underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                                    data-testid={`review-own-completed-open-${it.id}`}
                                  >
                                    {it.reason ? `${prob?.title || it.problemId}（タップで問題文を開く）` : 'タップで問題文を開く'}
                                  </button>
                                  {done && (
                                    <span className="text-[10px] font-black text-emerald-600">
                                      やった：{done.dateLabel}の{done.kindLabel}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onReopenOwnReviewItem?.(it.id)}
                                    className="min-h-[44px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                                    data-testid={`review-own-reopen-${it.id}`}
                                  >
                                    未完了に戻す
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>


            {/* 元の問題全体を解き直す提案（v34）: 部分の単位が集まった問題だけ最大3件。
                承認は自分の復習リストへ入れるだけ。今日のおすすめより下に置く。 */}
            {redoProposals.length > 0 && onAddOwnReviewDirect && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-3" data-testid="review-whole-redo">
                <h3 className="font-extrabold text-slate-900 text-sm">元の問題全体を解き直す提案</h3>
                {redoProposals.map(({ problem, reason }) => (
                  <div key={problem.id} className="space-y-1" data-testid={`review-whole-redo-${problem.id}`}>
                    <button type="button" onClick={() => onOpenProblem(problem.id)}
                      className="min-h-[44px] font-bold text-slate-900 text-sm text-left underline decoration-slate-300 underline-offset-2 cursor-pointer">
                      {problem.title || '無題の問題'}
                    </button>
                    <p className="text-xs text-slate-600">{reason}</p>
                    <div className="flex gap-2">
                      <button type="button"
                        onClick={() => onAddOwnReviewDirect(problem, `全体を解き直す: ${reason}`)}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-black cursor-pointer active:scale-95"
                        data-testid={`review-whole-redo-approve-${problem.id}`}>
                        承認して復習リストへ
                      </button>
                      <button type="button"
                        onClick={() => setDismissedRedoIds((prev) => new Set(prev).add(problem.id))}
                        className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-xs font-black cursor-pointer active:scale-95">
                        今回は出さない
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* 卒業承認と直前圧縮（v34）: どちらも畳んで置き、開いた時だけ判断する */}
            {(graduation.length > 0 || compressionSheet) && (
              <details className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4" data-testid="review-graduation-compression">
                <summary className="flex min-h-[44px] items-center cursor-pointer text-sm font-extrabold text-slate-700">
                  補助：卒業承認{graduation.length ? `（${graduation.length}件）` : ''}・直前圧縮
                </summary>
                <div className="mt-3 space-y-4">
                  {graduation.length > 0 && (
                    <div className="space-y-3" data-testid="review-graduation">
                      <p className="text-xs text-slate-500">「分かった」が3回続いた単位。承認すると今日の仕分けから外れる。</p>
                      {graduation.map(({ problem, unit, streak }) => (
                        <div key={unit.id} className="space-y-1" data-testid={`review-graduation-${unit.id}`}>
                          <p className="text-sm font-bold text-slate-900">{unit.prompt}</p>
                          <p className="text-xs text-slate-500">{problem.title}・分かった{streak}回連続</p>
                          <div className="flex gap-2">
                            <button type="button" disabled={!onUpdateProblemSmallUnits}
                              onClick={() => onUpdateProblemSmallUnits?.(problem.id, setSmallUnitStatus(problem.smallUnits, unit.id, 'ok'))}
                              className="min-h-[44px] px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                              data-testid={`review-graduation-approve-${unit.id}`}>
                              卒業させる
                            </button>
                            <button type="button"
                              onClick={() => setDismissedGraduationIds((prev) => new Set(prev).add(unit.id))}
                              className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-xs font-black cursor-pointer active:scale-95">
                              まだ回す
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {compressionSheet && (
                    <div className="space-y-2" data-testid="review-final-compression">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm font-extrabold text-slate-900">直前圧縮（今日解く問題だけ・最大30行）</h4>
                        <button type="button"
                          onClick={async () => {
                            try { await navigator.clipboard.writeText(compressionSheet); setCompressionCopied(true); }
                            catch { setCompressionCopied(false); }
                          }}
                          className="min-h-[44px] px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer active:scale-95"
                          data-testid="review-final-compression-copy">
                          {compressionCopied ? 'コピーした' : 'コピーする'}
                        </button>
                      </div>
                      <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs leading-relaxed text-slate-700">{compressionSheet}</pre>
                    </div>
                  )}
                </div>
              </details>
            )}

            {/* 巡回の復習トピック */}
            {(topicRecommendations.length > 0 || topicHistoryGroups.length > 0) && (
              <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-3" data-testid="review-topics">
                {topicRecommendations.length > 0 && (
                  <>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-extrabold text-slate-900 text-sm">復習トピック</h3>
                      {topicDateLabel && (
                        <span className="text-[10px] font-bold text-slate-500">{topicDateLabel} の巡回で選出</span>
                      )}
                    </div>
                    <div className="space-y-3">
                      {topicRecommendations.map((t) => (
                        <TopicRecommendationItem
                          key={t.name}
                          topic={t}
                          problemTitleFor={topicProblemTitleFor}
                          hasNote={topicNamesWithNotes?.has(t.name) ?? false}
                          onOpenTopicNote={onOpenTopicNote}
                          onPeekProblem={setPeekProblemId}
                        />
                      ))}
                    </div>
                  </>
                )}
                {/* 過去の復習トピック（履歴が1件以上ある時だけボタンを出す） */}
                {topicHistoryGroups.length > 0 && (
                  <>
                    <button
                      type="button"
                      data-testid="review-topic-history-toggle"
                      className="min-h-[44px] w-full text-xs font-bold text-slate-600 border border-slate-200 rounded-lg px-3 py-2 bg-slate-50 cursor-pointer"
                      onClick={() => setShowTopicHistory((v) => !v)}
                    >
                      {showTopicHistory ? '過去のトピックを閉じる' : '過去のトピックを開く'}
                    </button>
                    {showTopicHistory && (
                      <div className="space-y-4" data-testid="review-topic-history">
                        {topicHistoryGroups.map((g) => (
                          <div key={g.topicsUpdatedAt} data-testid="review-topic-history-group">
                            <p className="text-[11px] font-black text-slate-500 mb-1.5">
                              {g.dateLabel} の巡回で選出
                            </p>
                            <div className="space-y-3">
                              {g.topics.map((t) => (
                                <TopicRecommendationItem
                                  key={t.name}
                                  topic={t}
                                  problemTitleFor={topicProblemTitleFor}
                                  hasNote={topicNamesWithNotes?.has(t.name) ?? false}
                                  onOpenTopicNote={onOpenTopicNote}
                                  onPeekProblem={setPeekProblemId}
                                />
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* 補助：小さい単位の仕分け（問題と解説の補助。0件でも節を出す） */}
            {(true) && (
              <details className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4" data-testid="review-small-units">
                <summary className="flex min-h-[44px] items-center cursor-pointer font-black text-slate-900 text-base">補助：小さい単位を仕分ける{smallUnitReviewEntries.length ? `（${smallUnitReviewEntries.length}件）` : ''}</summary>
                <div className="mt-3 space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {smallUnitReviewEntries.length > 0 && (
                    <span className="text-[10px] font-bold text-slate-500">
                      {smallUnitReviewEntries.length}件
                      {smallUnitReviewAll.length > smallUnitReviewEntries.length &&
                        `（ほか${smallUnitReviewAll.length - smallUnitReviewEntries.length}件）`}
                      ・おすすめと復習リストの問題だけ最大20件
                    </span>
                  )}
                </div>
                {lastSortedUnit && (
                  <div className="flex items-center gap-2 flex-wrap rounded-lg bg-slate-50 border border-slate-200 px-3 py-2" data-testid="review-small-unit-undo">
                    <span className="text-[11px] font-bold text-slate-600 min-w-0 flex-1 truncate">
                      仕分けた：{lastSortedUnit.prompt}
                    </span>
                    <button
                      type="button"
                      onClick={undoSortSmallUnit}
                      className="min-h-[44px] shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-black cursor-pointer active:scale-95"
                    >
                      取り消す（直前の仕分けに戻す）
                    </button>
                    {lastSortedUnit.status === 'impossible' && (() => {
                      const parent = problemById.get(lastSortedUnit.problemId);
                      const unit = parent?.smallUnits?.find((u) => u.id === lastSortedUnit.unitId);
                      const prev = parent && unit ? previousGuidanceStep(parent, unit) : undefined;
                      return (
                        <>
                          {prev?.unit && (
                            <span data-testid="review-guidance-previous" className="text-[11px] font-bold text-rose-700">
                              直前 {prev.step.label}：{prev.unit.prompt}
                              {prev.step.conditionChange ? `（条件変化：${prev.step.conditionChange}）` : ''}
                            </span>
                          )}
                          <button type="button" data-testid="review-guidance-open-parent"
                            onClick={() => onOpenProblem(lastSortedUnit.problemId)}
                            className="min-h-[44px] shrink-0 px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black cursor-pointer active:scale-95">
                            {prev ? '直前の設問・元の問題の図へ戻る' : '元の問題の図へ戻る'}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                )}
                <div className="space-y-2.5">
                  {smallUnitReviewEntries.length === 0 && !lastSortedUnit && (
                    <div data-testid="review-small-units-empty">
                      <p className="text-sm font-bold text-slate-500 leading-relaxed">
                        おすすめと復習リストの問題に付いた小さい単位はない。期限だけでは出さない。
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {onOpenProblemIntake && (
                          <button type="button" onClick={onOpenProblemIntake} data-testid="review-empty-add-material"
                            className="min-h-[44px] rounded-full bg-teal-600 px-4 py-2 text-xs font-black text-white cursor-pointer active:scale-95">
                            問題を追加する
                          </button>
                        )}
                        {onOpenHokudaiImport && (
                          <button type="button" onClick={onOpenHokudaiImport} data-testid="review-empty-hokudai-import"
                            className="min-h-[44px] rounded-full bg-white border border-teal-300 px-4 py-2 text-xs font-black text-teal-700 cursor-pointer active:scale-95">
                            北大過去問を取り込む
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  {smallUnitReviewEntries.map(({ problemId, unit, direction, dueAt }) => {
                    const parent = problemById.get(problemId);
                    const entryKey = direction ? `${unit.id}:${direction}` : unit.id;
                    const revealed = revealedUnitIds.has(entryKey);
                    // 化学の双方向: reverse は生成物（答え）を見せて条件（問い）をめくる
                    const shownPrompt = direction === 'reverse' ? (unit.answer || unit.prompt) : unit.prompt;
                    const shownAnswer = direction === 'reverse' ? unit.prompt : unit.answer;
                    const directionLabel = unit.kind === 'separation'
                      ? (direction === 'forward' ? '試薬→沈殿・色' : direction === 'reverse' ? '沈殿・色→試薬' : '')
                      : direction === 'forward' ? '条件→生成物' : direction === 'reverse' ? '生成物→条件' : '';
                    const parentSubject = problemSubject(parent);
                    const unitSubject = effectiveSmallUnitSubject(unit, parentSubject);
                    const kindLabel = smallUnitKindDef(unit.kind)?.label;
                    const subjectKindLabel = unitSubject
                      ? (kindLabel ? `${unitSubject}・${kindLabel}` : unitSubject)
                      : '';
                    const question = smallUnitQuestion(unit, direction, parentSubject);
                    const currentStatus = latestSmallUnitReview(unit, direction)?.status || unit.status;
                    const statusLabel =
                      currentStatus === 'impossible' ? '無理' : currentStatus === 'vague' ? '曖昧'
                      : currentStatus === 'ok' ? '分かった' : '未確認';
                    const historyCount = (unit.reviewHistory || []).length;
                    // 両方向の単位は、もう片向きの状態も並べて片方だけ弱い所を見せる
                    const otherDirectionState = unit.direction === 'both' && direction
                      ? smallUnitDirectionStates(unit).find((d) => d.direction !== direction)
                      : undefined;
                    const otherDirectionLabel = otherDirectionState
                      ? `${otherDirectionState.direction === 'forward' ? '条件→生成物' : '生成物→条件'}：${
                          otherDirectionState.status === 'impossible' ? '無理'
                          : otherDirectionState.status === 'vague' ? '曖昧'
                          : otherDirectionState.status === 'ok' ? '分かった' : '未確認'}`
                      : '';
                    const chemBack = isChemistryCalculationUnit(unit, parentSubject)
                      ? chemistryCalculationBack(unit) : null;
                    const physBack = isPhysicsCalculationUnit(unit, parentSubject)
                      ? physicsCalculationBack(unit) : null;
                    const branch = unit.kind === 'separation' ? separationBranch(unit) : null;
                    const isPhysics = unitSubject === '物理';
                    const earthPin = unitSubject === '地学' ? unit.readingStartPin : undefined;
                    const earthTrapReason = unit.subjectPayload?.axisTrap?.trim() || unit.trap;
                    const requiredPieces = effectiveRequiredPieces(unit, parentSubject);
                    const missedPieces = missedPiecesByEntry[entryKey] || [];
                    const guidanceStep = parent ? guidanceStepForUnit(parent, unit) : undefined;
                    const previousStep = parent ? previousGuidanceStep(parent, unit) : undefined;
                    return (
                      <div
                        key={entryKey}
                        className="rounded-xl border border-slate-200 px-3.5 py-3"
                        data-testid={`review-small-unit-${entryKey}`}
                      >
                        <button
                          type="button"
                          aria-expanded={revealed}
                          onClick={() =>
                            setRevealedUnitIds((prev) => {
                              const next = new Set(prev);
                              if (next.has(entryKey)) next.delete(entryKey);
                              else next.add(entryKey);
                              return next;
                            })
                          }
                          className="min-h-[44px] w-full text-left cursor-pointer"
                        >
                          <span className="flex items-start gap-2">
                            <span className="min-w-0 flex-1 font-extrabold text-sm leading-relaxed text-slate-800">
                              {question && (
                                <span className="mb-0.5 block text-xs font-black text-teal-700" data-testid="review-small-unit-question">
                                  {question}
                                </span>
                              )}
                              {earthPin ? (
                                <span className="relative block overflow-hidden rounded-xl bg-slate-100" data-testid="review-earth-reading-start">
                                  {parent?.problemFile?.data ? (
                                    <img src={parent.problemFile.data} alt={parent.problemFile.name || '地学の図表'} className="block max-h-64 w-full object-contain" />
                                  ) : (
                                    <span className="block h-40" aria-label="地学の図表（画像なし）" />
                                  )}
                                  <span
                                    aria-label="読み始めピン"
                                    className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-rose-500 text-xs font-black text-white shadow"
                                    style={{ left: `${earthPin.x * 100}%`, top: `${earthPin.y * 100}%` }}
                                  >始</span>
                                </span>
                              ) : shownPrompt}
                              {subjectKindLabel && (
                                <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600">{subjectKindLabel}</span>
                              )}
                              {guidanceStep && (
                                <span data-testid="review-guidance-step" className="ml-2 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-black text-indigo-800">
                                  誘導 {guidanceStep.label}{guidanceStep.conditionChange ? `・条件変化：${guidanceStep.conditionChange}` : ''}
                                </span>
                              )}
                              {directionLabel && (
                                <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-800">{directionLabel}</span>
                              )}
                              {otherDirectionState && (
                                <span data-testid="review-small-unit-other-direction"
                                  className={`ml-2 rounded-full px-2 py-0.5 text-[10px] font-black ${
                                    otherDirectionState.status === 'impossible' ? 'bg-rose-100 text-rose-800'
                                    : otherDirectionState.status === 'vague' ? 'bg-amber-100 text-amber-800'
                                    : otherDirectionState.status === 'ok' ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-100 text-slate-600'}`}>
                                  逆向き {otherDirectionLabel}
                                </span>
                              )}
                            </span>
                            <span className="shrink-0 text-[10px] font-black text-slate-500 bg-slate-100 rounded-full px-2 py-0.5">
                              {statusLabel}・期限 {dueAt.slice(5).replace('-', '/')}
                              {historyCount > 0 ? `・履歴${historyCount}回` : ''}
                            </span>
                          </span>
                          {!revealed && (
                            <span className="mt-1 block text-[11px] font-bold text-teal-700">
                              タップで答えと落とし方をめくる
                            </span>
                          )}
                        </button>
                        {parent?.problemFile?.data && !(earthPin && !unit.figureRect) && (
                          <div className="mt-2" data-testid="review-unit-figure">
                            {isPhysics ? (
                              <div data-testid="review-physics-white-diagram">
                                <FigureMaskImage
                                  problemId={problemId}
                                  src={parent.problemFile.data}
                                  alt={parent.problemFile.name || '白図'}
                                  masks={parent.figureMasks}
                                  pins={problemFigurePins(parent.figurePins)}
                                  strokes={parent.figureStrokes}
                                  overlaySrc={parent.answerFigureFile?.data || undefined}
                                  overlayAlt={parent.answerFigureFile?.name || '正解図'}
                                  onChangeAnnotations={onChangeFigureAnnotations}
                                  strokePersistence="volatile"
                                />
                                <p className="mt-1 text-[11px] font-bold text-slate-500">
                                  白図に描いてからめくる。描画は書き捨てで、残したい時だけ「書き込みを残す」で保存する。正解図の重ねは既定で隠れている。
                                </p>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-expanded={revealed}
                                data-testid="review-unit-figure-mask"
                                onClick={() => setRevealedUnitIds((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(entryKey)) next.delete(entryKey); else next.add(entryKey);
                                  return next;
                                })}
                                className="min-h-[44px] relative block w-full overflow-hidden rounded-xl bg-slate-100 cursor-pointer"
                              >
                                <img src={parent.problemFile.data} alt={parent.problemFile.name || '元の問題の図'}
                                  className="block max-h-64 w-full object-contain" />
                                {(unit.figureRect ? [unit.figureRect] : visibleFigureMasks(parent.figureMasks)).map((rect, i) => (
                                  <span key={i} aria-label="この単位の隠す場所"
                                    className={revealed
                                      ? 'absolute rounded-md border-2 border-dashed border-teal-500 bg-transparent'
                                      : 'absolute rounded-md border-2 border-slate-800 bg-slate-800'}
                                    style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }} />
                                ))}
                                {earthPin && (
                                  <span aria-label="読み始めピン"
                                    className="absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-rose-500 text-xs font-black text-white shadow"
                                    style={{ left: `${earthPin.x * 100}%`, top: `${earthPin.y * 100}%` }}>始</span>
                                )}
                              </button>
                            )}
                          </div>
                        )}
                        {revealed && (
                          <div className="mt-2 space-y-1">
                            {chemBack ? (
                              <ol className="space-y-1.5" data-testid="review-chemistry-calculation-back">
                                <li className="text-sm leading-relaxed text-slate-700"><span className="font-black text-teal-700">1 手順 </span>{chemBack.procedure}</li>
                                <li className="text-sm leading-relaxed text-slate-700"><span className="font-black text-teal-700">2 検算 </span>{chemBack.verification}</li>
                                <li className="text-sm leading-relaxed text-rose-600"><span className="font-black">3 落とし方 </span>{chemBack.trap}</li>
                              </ol>
                            ) : physBack ? (
                              <ol className="space-y-1.5" data-testid="review-physics-calculation-back">
                                <li className="text-sm leading-relaxed text-slate-700"><span className="font-black text-teal-700">1 手順 </span>{physBack.procedure}</li>
                                <li className="text-sm leading-relaxed text-slate-700"><span className="font-black text-teal-700">2 単位・次元の検算 </span>{physBack.dimensionCheck}</li>
                                <li className="text-sm leading-relaxed text-rose-600"><span className="font-black">3 落とし方 </span>{physBack.trap}</li>
                                {shownAnswer && <li className="text-sm leading-relaxed text-slate-700">{shownAnswer}</li>}
                              </ol>
                            ) : (
                              <>
                                {branch && (
                                  <p className="text-sm leading-relaxed text-slate-700" data-testid="review-separation-branch">
                                    <span className="font-black text-teal-700">試薬 </span>{branch.reagent}
                                    <span className="font-black text-teal-700"> → 沈殿・色 </span>{branch.outcome}
                                  </p>
                                )}
                                {shownAnswer && (
                                  <p className="text-sm leading-relaxed text-slate-700">{shownAnswer}</p>
                                )}
                                {earthPin ? (
                                  earthTrapReason && (
                                    <p className="text-sm leading-relaxed text-rose-600" data-testid="review-earth-axis-trap">
                                      <span className="font-black">軸・凡例の罠 </span>{earthTrapReason}
                                    </p>
                                  )
                                ) : unit.trap && (
                                  <p className="text-sm leading-relaxed text-rose-600">{unit.trap}</p>
                                )}
                              </>
                            )}
                            {(() => {
                              const chain = earthReadingChain(unit, parentSubject);
                              if (!chain) return null;
                              const failed = earthFailedStep(unit, parentSubject);
                              return (
                                <ol className="space-y-1" data-testid="review-earth-reading-chain">
                                  {chain.map((step, i) => (
                                    <li key={step.key}
                                      className={`text-sm leading-relaxed ${failed === step.key ? 'font-black text-rose-700' : 'text-slate-700'}`}>
                                      <span className="font-black text-teal-700">{i + 1} {step.label} </span>
                                      {step.text}{failed === step.key ? '（前回ここで間違えた・次回優先）' : ''}
                                    </li>
                                  ))}
                                </ol>
                              );
                            })()}
                            <SubjectPayloadView
                              payload={unit.subjectPayload}
                              excludeKeys={chemBack ? ['procedure', 'verification']
                                : physBack ? ['procedure', 'dimensionCheck']
                                : branch ? ['reagent', 'precipitate', 'colorChange']
                                : earthPin ? ['axisTrap'] : []}
                            />
                            {!shownAnswer && !unit.trap && !chemBack && !physBack && (
                              <p className="text-xs text-slate-500">答え・落とし方は未記入</p>
                            )}
                            <div data-testid="review-required-pieces" className="pt-1.5">
                              <p className="text-[11px] font-black text-slate-500">必須ピース（抜けたものに印を付けてから仕分ける）</p>
                              <div className="mt-1 flex gap-1.5 flex-wrap">
                                {requiredPieces.map((piece) => {
                                  const missed = missedPieces.includes(piece);
                                  return (
                                    <button key={piece} type="button" aria-pressed={missed}
                                      data-testid={`review-required-piece-${piece}`}
                                      onClick={() => setMissedPiecesByEntry((prev) => {
                                        const cur = prev[entryKey] || [];
                                        return { ...prev, [entryKey]: missed ? cur.filter((x) => x !== piece) : [...cur, piece] };
                                      })}
                                      className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-black cursor-pointer active:scale-95 ${missed ? 'bg-rose-600 text-white' : 'bg-slate-100 text-slate-700'}`}>
                                      {missed ? '抜けた：' : ''}{piece}
                                    </button>
                                  );
                                })}
                              </div>
                              {missedPieces.length > 0 && (
                                <p className="mt-1 text-[11px] font-bold text-rose-700">抜けたピースは仕分け履歴に残る</p>
                              )}
                            </div>
                            {(previousStep || guidanceStep) && (
                              <div className="pt-1.5">
                                <button type="button" data-testid="review-guidance-previous-toggle"
                                  onClick={() => setPreviousShownByEntry((prev) => ({ ...prev, [entryKey]: !prev[entryKey] }))}
                                  className="min-h-[44px] rounded-full bg-indigo-100 px-3 py-1 text-xs font-black text-indigo-800 cursor-pointer active:scale-95">
                                  {previousStep ? `直前の設問 ${previousStep.step.label} を見る` : '元の問題の図へ戻る'}
                                </button>
                                {previousShownByEntry[entryKey] && previousStep?.unit && (
                                  <p data-testid="review-guidance-previous-unit" className="mt-1 text-sm text-slate-700">
                                    {previousStep.step.label} {previousStep.unit.prompt}
                                    {previousStep.step.conditionChange ? `（条件変化：${previousStep.step.conditionChange}）` : ''}
                                  </p>
                                )}
                                {previousShownByEntry[entryKey] && !previousStep && (
                                  <button type="button" onClick={() => onOpenProblem(problemId)}
                                    className="min-h-[44px] ml-2 text-xs font-black text-teal-700 underline cursor-pointer">問題の図を開く</button>
                                )}
                              </div>
                            )}
                            <div className="flex gap-2 flex-wrap pt-1.5">
                              {(
                                [
                                  { value: 'ok', label: '分かった' },
                                  { value: 'vague', label: '曖昧' },
                                  { value: 'impossible', label: '無理' },
                                ] as { value: SmallUnitStatus; label: string }[]
                              ).map((st) => (
                                <button
                                  key={st.value}
                                  type="button"
                                  disabled={!onUpdateProblemSmallUnits}
                                  onClick={() => sortSmallUnit(problemId, unit.id, shownPrompt, st.value, direction, entryKey)}
                                  className={`min-h-[44px] rounded-full px-3.5 py-1.5 text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40 ${
                                    currentStatus === st.value
                                      ? 'bg-slate-800 text-white'
                                      : 'bg-slate-100 text-slate-700'
                                  }`}
                                >
                                  {st.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => onOpenProblem(problemId)}
                            className="min-h-[44px] text-[11px] font-black text-teal-700 hover:text-teal-900 underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                            data-testid={`review-small-unit-open-parent-${unit.id}`}
                          >
                            問題を開く{parent?.title ? `：${parent.title}` : ''}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                </div>
              </details>
            )}

            {/* 今日やる論述（生物。知識カードの仕分けとは別枠、期限の古い順） */}
            <details className="bg-white rounded-xl border border-emerald-200 shadow-2xs p-4" data-testid="review-today-discourse">
              <summary className="flex min-h-[44px] items-center cursor-pointer font-black text-slate-900 text-base">補助：今日やる論述{todayDiscourse.length ? `（${todayDiscourse.length}件）` : ''}</summary>
              <div className="mt-3 space-y-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[10px] font-bold text-slate-500">おすすめと復習リストの問題だけ最大5件・知識カードの仕分け上限には入らない</span>
              </div>
              {todayDiscourse.length === 0 ? (
                <p className="text-sm font-bold text-slate-500">おすすめと復習リストの問題に付いた論述はない。</p>
              ) : (
                <div className="space-y-2.5">
                  {todayDiscourse.map((entry) => (
                    <div key={entry.unit.id} className="rounded-xl border border-slate-200 px-3.5 py-3"
                      data-testid={`review-today-discourse-${entry.unit.id}`}>
                      <p className="font-extrabold text-sm leading-relaxed text-slate-800">{entry.unit.prompt}</p>
                      <p className="mt-1 text-[11px] font-bold text-slate-500">
                        期限 {entry.dueAt.slice(5).replace('-', '/')}・提出{entry.submissionCount}回
                        {entry.missedKeywords.length > 0 && `・落とした語：${entry.missedKeywords.join('、')}`}
                      </p>
                      {entry.requiredPieces && entry.requiredPieces.length > 0 && (
                        <p className="mt-1 text-[11px] font-bold text-rose-700" data-testid="review-discourse-required-pieces">
                          必須ピース（落とした語から）：{entry.requiredPieces.join('・')}
                        </p>
                      )}
                      <button type="button" onClick={() => onOpenProblem(entry.problemId)}
                        className="min-h-[44px] mt-1.5 text-[11px] font-black text-teal-700 underline decoration-dotted underline-offset-2 cursor-pointer text-left">
                        論述棚を開く{entry.problemTitle ? `：${entry.problemTitle}` : ''}
                      </button>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </details>

            {/* ミス記録への案内 */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-2xs p-4 space-y-2">
              <h3 className="flex items-center gap-2 font-extrabold text-slate-900 text-sm">
                <PixelIcon name="examSet" size={24} />
                詰まった問題は「ミス記録」へ
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                解けなかった問題は、ここには並びません。問題で詰まった時にその場で書くか、
                問題を開いて「ミス記録を書く」から残したメモが、ミス記録側に並びます
                {stuckProblemCount > 0 && (
                  <>（現在 <strong className="text-slate-900">{stuckProblemCount} 件</strong>）</>
                )}
                。
              </p>
              <button
                type="button"
                onClick={() => setView('stuck')}
                className="min-h-[44px] px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
              >
                ミス記録を見る
              </button>
            </div>
          </>
        )}
      </div>

      <ProblemPeekModal
        problem={peekProblem}
        onClose={() => setPeekProblemId(null)}
        onOpenProblem={onOpenProblem}
        onWriteStuckMemo={
          onWriteStuckMemo ? (p) => onWriteStuckMemo(p, 'manual') : undefined
        }
      />
    </div>
  );
}
