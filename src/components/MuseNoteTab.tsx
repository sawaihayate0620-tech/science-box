/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import ProblemPeekModal from './ProblemPeekModal';
import FoldBar from './FoldBar';
import { Bot, Check, ChevronDown, ChevronRight, ChevronUp, List, Plus, Trash2, X } from 'lucide-react';
import type { CorrectionRecord, MathProblem } from '../types';
import { RenderMarkdown, renderBoldAndMathInline } from '../lib/math';
import { problemTextExcerpt } from '../lib/problemExcerpt';
import {
  countSameTitleProblems,
  problemFingerprint,
  problemFingerprintLabel,
} from '../lib/problemFingerprint';
import {
  buildPatrolDashboardRows,
  buildSolvedProblemIds,
  countRecommendationFields,
  loadDashboardCheckedIds,
  saveDashboardCheckedIds,
} from '../lib/patrolDashboard';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import {
  buildUserInbox,
  countUnseenRecords,
  findRecommendationDone,
  loadPatrolWriter,
  savePatrolWriter,
  type MusePatrolAuthor,
  type MusePatrolCommentRelated,
  type MusePatrolDoc,
  type MusePatrolHealthLog,
  type MusePatrolIssueDraft,
  type MusePatrolProblemNote,
  type MusePatrolRecommendation,
  type MusePatrolReply,
  type MuseInboxKind,
  type MuseUserInboxItem,
} from '../lib/musePatrol';
import {
  buildIssueDraftMarkdown,
  findSimilarIssueDraft,
  isAbnormalPatrolEnd,
  parsePatternCards,
  patrolHealthNote,
  type PatrolHealthAssessment,
} from '../lib/patrolExtras';
import {
  buildPatrolInbox,
  clearPatrolSession,
  countPatrolDocChanges,
  loadPatrolSession,
  runPatrolPreSendCheck,
  savePatrolSession,
  subscribePatrolSessionChanges,
  textSimilarity,
  REC_THEME_REASON_SIMILARITY_THRESHOLD,
  type PatrolCheckIssue,
  type PatrolInboxItem,
  type PatrolSession,
} from '../lib/patrolSession';
import {
  CollapsibleMarkdown,
  splitCommentHeadline,
  CommentHeadlineBlock,
} from './CollapsibleMarkdown';
import {
  parsePatrolImport,
  importPlanCount,
  type PatrolImportPlan,
} from '../lib/musePatrolImport';
import { NextActionLabel } from './NextActionLabel';

interface MuseNoteTabProps {
  doc: MusePatrolDoc | null;
  /** 保管庫＋本番保管庫の全記録 */
  records: CorrectionRecord[];
  problems: MathProblem[];
  repliesByTargetId: Record<string, MusePatrolReply[]>;
  onAddEntry: (body: string, author: MusePatrolAuthor) => void;
  onSetPatternsText: (text: string) => void;
  onSetInstructionsText: (text: string) => void;
  onAddRecordComment: (
    recordId: string,
    body: string,
    author: MusePatrolAuthor,
    problem?: { problemId: string; problemTitle?: string },
    related?: MusePatrolCommentRelated[]
  ) => void;
  onSetRecommendations: (
    recs: Array<{ problemId: string; problemTitle: string; reason: string; kind: 'weakness' | 'similar' }>
  ) => void;
  onOpenProblem?: (problemId: string) => void;
  /** 受信箱の付箋メモ返信から、その問題を開いて付箋メモ引き出しも開く（v211〜） */
  onOpenSideMemoProblem?: (problemId: string) => void;
  /** 短評の各問題から、その記録の保管庫（その問題の添削の場所）へ飛ぶ（任意） */
  onOpenVaultPart?: (recordId: string, problemId?: string) => void;
  /** ミス記録の目印から解説の該当箇所へ（v417） */
  onOpenExplanationAnchor?: (problemId: string, anchor: { explanationSectionTitle?: string; explanationQuote?: string }) => void;
  /** 講評の各問題から「次にどうする？」窓を開く（任意。App が持つ共通ダイアログへ） */
  onRequestNextAction?: (problemId: string) => void;
  onAddProblemNote: (problemId: string, body: string, author: MusePatrolAuthor, problemTitle?: string, anchor?: { explanationSectionTitle?: string; explanationQuote?: string }) => void;
  onDeleteProblemNote: (noteId: string) => void;
  onAddTalkMessage: (body: string, author: MusePatrolAuthor) => void;
  onDeleteTalkMessage: (messageId: string) => void;
  onAddReply: (
    targetType: 'entry' | 'comment' | 'problemNote',
    targetId: string,
    body: string,
    author: MusePatrolAuthor,
    quote?: string
  ) => void;
  /** 引用返信の合図（選択ツールバーから）。対象の返信欄を開いて引用をセットする */
  museQuoteTarget?: {
    targetType: 'entry' | 'comment' | 'problemNote';
    targetId: string;
    quote: string;
    nonce: number;
  } | null;
  onDeleteEntry: (entryId: string) => void;
  onDeleteComment: (commentId: string) => void;
  onDeleteReply: (replyId: string) => void;
  onMarkPatrolDone: (seenRecordAt: string | null) => void;
  /** 巡回モード（v125）: Gist 同期の操作。App 側の useGistSync から渡す */
  onPullFromCloud?: () => Promise<boolean>;
  onPushToCloud?: (options?: { force?: boolean }) => Promise<boolean>;
  onToggleAutoSync?: (enabled: boolean) => void;
  autoSyncEnabled?: boolean;
  syncStatus?: string;
  /** 巡回ダッシュボード（v126, Issue #13）のバッジ用: ミス記録（選択式＋実戦）がある問題IDの集合 */
  mistakeProblemIds?: Set<string>;
  /** 巡回ダッシュボードのバッジ用: 詰まりメモがある問題IDの集合 */
  stuckMemoProblemIds?: Set<string>;
  /** Issue下書き（v127, Issue #24）を追加する */
  onAddIssueDraft?: (
    draft: { title: string; scene: string; repro: string; expected: string },
    author: MusePatrolAuthor
  ) => void;
  /** Issue下書きを削除する（墓標つき） */
  onDeleteIssueDraft?: (draftId: string) => void;
  /** 巡回ヘルスチェック（v127, Issue #25）を1件追加する */
  onAddPatrolHealthLog?: (log: Omit<MusePatrolHealthLog, 'id' | 'createdAt'>) => void;
  /** 受信箱の種類を既読にする（v208〜） */
  onMarkInboxSeen?: (kind: MuseInboxKind) => void;
  /** 受信箱の提案行から経験則ノートの受信箱へ飛ぶ（v208〜） */
  onGoToCrossNotes?: () => void;
  /** 受信箱のおすすめ行から今日の復習へ飛ぶ（v208〜） */
  onGoToReview?: () => void;
}

/**
 * 講評フォームの型（v127, Issue #18）: 4部構成＋質問の節の見出しだけを用意する。
 * v125 の送信前チェックの「質問の節」判定（見出し行）に当たる形にしてある。
 */
export const COMMENT_BODY_SCAFFOLD = [
  '## 詰まった瞬間の再構成',
  '',
  '## なぜそうなったか',
  '',
  '## 他の記録・ミス記録とのつながり',
  '',
  '## 次はどうする（案）',
  '',
  '## 質問',
  '',
].join('\n');

const EMPTY_PROBLEM_ID_SET: Set<string> = new Set();

/**
 * 選んだ問題の問題文プレビュー（v126, Issue #11）。
 * 識別表示（大学・分野／冒頭／#ハッシュ）＋全文をスクロール可能な枠で出す。
 */
export function ProblemStatementPreview({
  problem,
  testId,
}: {
  problem: MathProblem;
  testId?: string;
}) {
  const fullText = (extractEffectiveProblemText(problem) || problem.problemText || '').trim();
  return (
    <div className="rounded-lg border border-indigo-200 bg-white px-3 py-2 space-y-1.5" data-testid={testId}>
      <div className="text-[10px] font-black text-slate-500">{problemFingerprintLabel(problem)}</div>
      <div className="max-h-48 overflow-y-auto rounded-md bg-slate-50 border border-slate-200 px-2.5 py-2 text-[12px] leading-relaxed text-slate-700">
        {fullText ? (
          <RenderMarkdown text={fullText} />
        ) : (
          <span className="text-slate-500">問題文がありません</span>
        )}
      </div>
    </div>
  );
}

/**
 * 巡回パネルの問題候補ボタン（v126, Issue #11）。
 * 1行目=題名（ID）＋同名バッジ、2行目=識別表示（大学・分野／冒頭／#ハッシュ）。
 */
export function ProblemCandidateButton({
  problem,
  title,
  sameTitleCount,
  onPick,
  testId,
  disabled,
  badge,
}: {
  problem: MathProblem;
  title: string;
  sameTitleCount: number;
  onPick: () => void;
  testId?: string;
  disabled?: boolean;
  badge?: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className="block w-full text-left px-3 py-1.5 rounded-lg bg-white border border-slate-200 cursor-pointer hover:border-indigo-300 disabled:opacity-40"
      data-testid={testId}
    >
      <span className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
        <span className="truncate">＋ {title ? `${title}（${problem.id}）` : problem.id}</span>
        {sameTitleCount > 1 && (
          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
            同名 {sameTitleCount}件
          </span>
        )}
        {badge && (
          <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-black">
            {badge}
          </span>
        )}
      </span>
      <span className="block mt-0.5 text-[10px] font-bold text-slate-500 truncate">
        {problemFingerprintLabel(problem)}
      </span>
    </button>
  );
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ja-JP', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function kindLabel(kind: CorrectionRecord['kind']): string {
  return kind === 'exam-set' ? '本番セット' : kind === 'single' ? '単問演習' : '15・20分メモ';
}

const textareaClass =
  'w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-300';

export function AuthorBadge({ author }: { author: MusePatrolAuthor }) {
  return author === 'muse' ? (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-black">
      <Bot className="w-3 h-3" />
      Muse
    </span>
  ) : (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-[10px] font-black">
      君
    </span>
  );
}

/** 返信1件分の入力欄（対象ごとに独立した下書きを持つ） */
export function ReplyBox({
  targetType,
  targetId,
  author,
  onAddReply,
  quoteSignal,
}: {
  targetType: 'entry' | 'comment' | 'problemNote';
  targetId: string;
  author: MusePatrolAuthor;
  onAddReply: MuseNoteTabProps['onAddReply'];
  quoteSignal?: { quote: string; nonce: number } | null;
}) {
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [quote, setQuote] = useState('');
  useEffect(() => {
    if (quoteSignal && quoteSignal.quote) {
      setQuote(quoteSignal.quote);
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteSignal?.nonce]);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center px-3 py-1.5 rounded-lg border border-indigo-200 bg-white text-[11px] font-black text-indigo-600 hover:bg-indigo-50 cursor-pointer active:scale-95"
      >
        返信する
      </button>
    );
  }
  return (
    <div className="space-y-1.5">
      {quote && (
        <div
          className="flex items-start gap-2 border-l-2 border-indigo-300 bg-indigo-50/60 rounded-r-lg px-2.5 py-1.5"
          data-testid={`muse-reply-quote-${targetId}`}
        >
          <div className="flex-1 min-w-0 text-xs leading-relaxed text-slate-500">
            <RenderMarkdown text={quote} />
          </div>
          <button
            type="button"
            onClick={() => setQuote('')}
            className="text-slate-500 hover:text-rose-500 font-black cursor-pointer shrink-0"
            aria-label="引用を外す"
            data-testid={`muse-reply-quote-clear-${targetId}`}
          >
            ×
          </button>
        </div>
      )}
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={2}
        placeholder="返信を書く"
        className={textareaClass}
        data-testid={`muse-reply-input-${targetId}`}
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={() => {
            onAddReply(targetType, targetId, draft, author, quote.trim() ? quote : undefined);
            setDraft('');
            setQuote('');
            setOpen(false);
          }}
          className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95 disabled:opacity-40"
        >
          返信を送る
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
        >
          やめる
        </button>
      </div>
    </div>
  );
}

export function ReplyList({
  replies,
  onDeleteReply,
  confirmDeleteId,
  setConfirmDeleteId,
}: {
  replies: MusePatrolReply[];
  onDeleteReply: (id: string) => void;
  confirmDeleteId: string | null;
  setConfirmDeleteId: (id: string | null) => void;
}) {
  if (replies.length === 0) return null;
  return (
    <div className="mt-2 space-y-2 border-l-2 border-slate-200 pl-3">
      {replies.map((r) => (
        <div key={r.id} className="space-y-0.5">
          <div className="flex items-center gap-2">
            <AuthorBadge author={r.author} />
            <span className="text-[11px] font-bold text-slate-500">{formatDate(r.createdAt)}</span>
            {confirmDeleteId === r.id ? (
              <span className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    onDeleteReply(r.id);
                  }}
                  className="px-2 py-0.5 rounded-md bg-rose-600 text-white text-[10px] font-black cursor-pointer"
                >
                  消す
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-2 py-0.5 rounded-md bg-white border border-slate-300 text-slate-600 text-[10px] font-black cursor-pointer"
                >
                  やめる
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(r.id)}
                className="text-slate-300 hover:text-rose-500 cursor-pointer"
                aria-label="返信を削除"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            )}
          </div>
          {r.quote && (
            <div className="border-l-2 border-indigo-300 bg-indigo-50/60 rounded-r-lg px-2.5 py-1.5 text-xs leading-relaxed text-slate-500">
              <RenderMarkdown text={r.quote} />
            </div>
          )}
          <div className="text-sm leading-[1.8] text-slate-700">
            <RenderMarkdown text={r.body} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Museのミスノート: 巡回 Muse と颯の双方向ノート。
 * - パターン一覧（Muse が毎回更新する生きたリスト）
 * - 巡回の記録（Muse の日記エントリ）
 * - 君からのコメント（颯の書き込み欄）
 * - 記録への短評は保管庫の各記録の中にも表示される
 * どちらが書いたかは「書いた人」バッジで区別され、エントリ・短評には
 * 両方から返信できる。書き込み欄は巡回 Muse がブラウザ操作で使う前提の
 * 単純なフォームにしてある。
 */
export const MuseNoteTab: React.FC<MuseNoteTabProps> = ({
  doc,
  records,
  problems,
  repliesByTargetId,
  onAddEntry,
  onSetPatternsText,
  onSetInstructionsText,
  onAddRecordComment,
  onAddProblemNote,
  onDeleteProblemNote,
  onAddTalkMessage,
  onDeleteTalkMessage,
  onSetRecommendations,
  onOpenProblem,
  onOpenSideMemoProblem,
  onOpenVaultPart,
  onOpenExplanationAnchor,
  onRequestNextAction,
  onAddReply,
  onDeleteEntry,
  onDeleteComment,
  onDeleteReply,
  onMarkPatrolDone,
  museQuoteTarget,
  onPullFromCloud,
  onPushToCloud,
  onToggleAutoSync,
  autoSyncEnabled,
  syncStatus,
  mistakeProblemIds,
  stuckMemoProblemIds,
  onAddIssueDraft,
  onDeleteIssueDraft,
  onAddPatrolHealthLog,
  onMarkInboxSeen,
  onGoToCrossNotes,
  onGoToReview,
}) => {
  const quoteSignalFor = (tt: 'entry' | 'comment' | 'problemNote', tid: string) =>
    museQuoteTarget && museQuoteTarget.targetType === tt && museQuoteTarget.targetId === tid
      ? { quote: museQuoteTarget.quote, nonce: museQuoteTarget.nonce }
      : null;
  const [writer, setWriter] = useState<MusePatrolAuthor>(() => loadPatrolWriter());
  // 問題名タップでは移動せず、その場で問題文を開く（解説へは窓の中のボタンから）
  const [peekProblemId, setPeekProblemId] = useState<string | null>(null);
  const peekProblem = useMemo(
    () => (peekProblemId ? problems.find((p) => p.id === peekProblemId) ?? null : null),
    [peekProblemId, problems]
  );
  const [entryDraft, setEntryDraft] = useState('');
  const [importText, setImportText] = useState('');
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  // UI整理 段階2（v281）: 末尾の書き込み作業台（巡回書き込みパネル）は畳んでおく。
  const [workbenchOpen, setWorkbenchOpen] = useState(false);
  const [importPlan, setImportPlan] = useState<PatrolImportPlan | null>(null);
  const [importDone, setImportDone] = useState('');

  const computeImportPlan = (text: string): PatrolImportPlan => {
    const ctx = {
      recordIds: new Set(records.map((r) => r.id)),
      recordProblemIds: new Map(
        records.map((r) => [r.id, new Set((r.problemIds || []).filter(Boolean))])
      ),
      problemIds: new Set(problems.map((p) => p.id)),
      problemTitleById,
      problemFieldById: fieldByProblemId,
    };
    return parsePatrolImport(text, ctx);
  };

  const handleImportCheck = () => {
    setImportPlan(computeImportPlan(importText));
    setImportDone('');
  };

  // 即時チェック（v127, Issue #16）: 貼った瞬間にも検証を走らせ、プレビューを出す
  useEffect(() => {
    if (!importText.trim()) {
      setImportPlan(null);
      return;
    }
    const t = window.setTimeout(() => {
      setImportPlan(computeImportPlan(importText));
    }, 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importText, records, problems]);

  const handleImportApply = () => {
    if (!importPlan) return;
    const plan = importPlan;
    plan.diaryEntries.forEach((b) => onAddEntry(b, writer));
    plan.recordComments.forEach((c) =>
      onAddRecordComment(
        c.recordId,
        c.body,
        writer,
        c.problemId
          ? { problemId: c.problemId, problemTitle: problemTitleById.get(c.problemId) || '' }
          : undefined,
        c.related
      )
    );
    plan.problemNotes.forEach((n) =>
      onAddProblemNote(n.problemId, n.body, writer, problemTitleById.get(n.problemId) || '', n)
    );
    if (plan.patternsText !== undefined) onSetPatternsText(plan.patternsText);
    if (plan.instructionsText !== undefined) onSetInstructionsText(plan.instructionsText);
    if (plan.recommendations) {
      onSetRecommendations(
        plan.recommendations.map((r) => ({
          problemId: r.problemId,
          problemTitle: r.problemTitle,
          displayTitle: r.displayTitle,
          reason: r.reason,
          kind: r.kind,
          related: r.related,
        }))
      );
    }
    const parts: string[] = [];
    if (plan.recordComments.length) parts.push(`講評${plan.recordComments.length}件`);
    if (plan.problemNotes.length) parts.push(`書き込み${plan.problemNotes.length}件`);
    if (plan.diaryEntries.length) parts.push(`日記${plan.diaryEntries.length}件`);
    if (plan.patternsText !== undefined) parts.push('パターン差し替え');
    if (plan.instructionsText !== undefined)
      parts.push(`手順書を第${(doc?.instructionsVersion || 0) + 1}版に差し替え`);
    if (plan.recommendations) parts.push(`おすすめ${plan.recommendations.length}問に差し替え`);
    setImportDone(`取り込みました：${parts.join('・')}。最後に同期で送信してください。`);
    setImportText('');
    setImportPlan(null);
  };
  const [userDraft, setUserDraft] = useState('');
  const [patternsDraft, setPatternsDraft] = useState<string | null>(null);
  // パターンカードの開閉（v209〜。初期は全部畳んで見出し中心に並べる）
  const [openPatternIdx, setOpenPatternIdx] = useState<Set<number>>(new Set());
  const [commentRecordId, setCommentRecordId] = useState('');
  const [commentProblemId, setCommentProblemId] = useState('');
  // 講評の型（v127, Issue #18）: 最初から見出しだけ入れておく
  const [commentDraft, setCommentDraft] = useState(COMMENT_BODY_SCAFFOLD);
  const [commentRelated, setCommentRelated] = useState<MusePatrolCommentRelated[]>([]);
  const [relRecordId, setRelRecordId] = useState('');
  const [relProblemId, setRelProblemId] = useState('');
  const [relNote, setRelNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [recSearch, setRecSearch] = useState('');
  // 巡回書き込みパネル内のフォーム切り替え: 演習の記録への講評 / ミス記録への書き込み
  const [lowerView, setLowerView] = useState<'comments' | 'problemNotes'>('comments');
  // Museタブの表示切り替え: 講評 / 日記 / トーク / パターン / ミス記録への書き込み
  const [mainView, setMainView] = useState<'comments' | 'diary' | 'talk' | 'patterns' | 'pnotes'>('comments');
  // 表示切り替えでその種類を受信箱の既読にする（v208〜）
  const changeMainView = (view: typeof mainView) => {
    setMainView(view);
    if (view === 'comments') onMarkInboxSeen?.('comments');
    else if (view === 'diary') onMarkInboxSeen?.('entries');
    else if (view === 'talk') onMarkInboxSeen?.('talk');
  };
  const userInboxItems = useMemo(() => buildUserInbox(doc), [doc]);
  const openUserInboxItem = (item: MuseUserInboxItem) => {
    if (item.kind === 'comments') {
      changeMainView('comments');
      if (item.recordId) {
        setOpenGroupIds((prev) => new Set(prev).add(item.recordId as string));
        setLastOpenedGroupId(item.recordId);
        scrollToAnchor(`muse-comment-group-${item.recordId}`);
      }
    } else if (item.kind === 'entries') {
      changeMainView('diary');
    } else if (item.kind === 'talk') {
      changeMainView('talk');
      scrollToAnchor('muse-talk-section');
    } else if (item.kind === 'proposals') {
      onGoToCrossNotes?.();
    } else if (item.kind === 'sideMemo') {
      if (item.problemId) onOpenSideMemoProblem?.(item.problemId);
    } else if (item.kind === 'recommendations') {
      onMarkInboxSeen?.('recommendations');
      onGoToReview?.();
    }
  };
  // 講評の右下ボタン（開いている回の中を移動する。保管庫のセクション移動と同じ形）
  const [commentNavOpen, setCommentNavOpen] = useState(false);
  // 浮きボタンの対象になる回（最後に開いた回。保管庫と同じ）
  const [lastOpenedGroupId, setLastOpenedGroupId] = useState<string | null>(null);
  // 短評グループの開閉（デフォルトは全部畳む。保管庫と同じ形）
  const [openGroupIds, setOpenGroupIds] = useState<Set<string>>(new Set());
  // 講評グループ内で開いている問題（キーは recordId::problemId、回全体は recordId::__overall。
  // デフォルトは全部閉じ、題（要点行／問題名）だけ並べる）
  const [openCommentProblemKeys, setOpenCommentProblemKeys] = useState<Set<string>>(new Set());
  // 日記で開いているエントリ（デフォルトは全部閉じ、日付＋1行目だけ並べる）
  const [openEntryIds, setOpenEntryIds] = useState<Set<string>>(new Set());
  const [pnoteSearch, setPnoteSearch] = useState('');
  const [pnoteProblemId, setPnoteProblemId] = useState('');
  const [pnoteDraft, setPnoteDraft] = useState('');
  // Museとのトーク（全体の相談・質問用）
  const [talkDraft, setTalkDraft] = useState('');
  const [talkShowOlder, setTalkShowOlder] = useState(false);
  // Issue下書き（v127, Issue #24）
  const [issueDraftTitle, setIssueDraftTitle] = useState('');
  const [issueDraftScene, setIssueDraftScene] = useState('');
  const [issueDraftRepro, setIssueDraftRepro] = useState('');
  const [issueDraftExpected, setIssueDraftExpected] = useState('');
  const [issueDraftCopiedId, setIssueDraftCopiedId] = useState('');
  const [recDraft, setRecDraft] = useState<MusePatrolRecommendation[] | null>(null);
  const [relatedSearch, setRelatedSearch] = useState<Record<string, string>>({});
  // 照合チェック（v126, Issue #11）: 問題を選んだらリセットし、チェックするまで追加不可
  const [commentVerified, setCommentVerified] = useState(false);
  const [pnoteVerified, setPnoteVerified] = useState(false);
  // おすすめ行の問題文プレビュー（v126, Issue #11: プレビュー表示のみ）
  const [recPreviewProblemId, setRecPreviewProblemId] = useState('');
  // 巡回ダッシュボード（v126, Issue #13）
  const [dashboardOpen, setDashboardOpen] = useState(true);
  const [dashboardExpandedIds, setDashboardExpandedIds] = useState<Set<string>>(new Set());
  const [dashboardCheckedIds, setDashboardCheckedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    setDashboardCheckedIds(loadDashboardCheckedIds(doc?.lastSeenRecordAt ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc?.lastSeenRecordAt]);
  const toggleDashboardChecked = (recordId: string) => {
    setDashboardCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      saveDashboardCheckedIds(doc?.lastSeenRecordAt ?? null, next);
      return next;
    });
  };
  const toggleDashboardExpanded = (recordId: string) =>
    setDashboardExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recordId)) next.delete(recordId);
      else next.add(recordId);
      return next;
    });

  // 講評の右下ボタンから: 開いている回の中の場所へ飛ぶ（保管庫のセクション移動と同じ動き）
  const flashElement = (el: HTMLElement) => {
    const prevShadow = el.style.boxShadow;
    const prevTransition = el.style.transition;
    el.style.transition = 'box-shadow 0.3s ease';
    el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
    setTimeout(() => {
      el.style.boxShadow = prevShadow;
      el.style.transition = prevTransition;
    }, 1600);
  };
  const jumpWithinCommentGroup = (recordId: string, anchor: string | null) => {
    setCommentNavOpen(false);
    // 畳んである問題・回全体へ飛ぶ時は、先にそれを開く（保管庫のセクション移動と同じ）
    if (anchor && (anchor.startsWith('problem-') || anchor === 'overall')) {
      const pid = anchor === 'overall' ? '__overall' : anchor.slice('problem-'.length);
      setOpenCommentProblemKeys((prev) => {
        const key = `${recordId}::${pid}`;
        if (prev.has(key)) return prev;
        const next = new Set(prev);
        next.add(key);
        return next;
      });
    }
    setTimeout(() => {
      const groupEl = document.querySelector<HTMLElement>(`[data-testid="muse-comment-group-${recordId}"]`);
      if (!groupEl) return;
      const target = anchor
        ? groupEl.querySelector<HTMLElement>(`[data-comment-anchor="${anchor}"]`)
        : groupEl;
      if (!target) return;
      target.style.scrollMarginTop = '84px';
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      flashElement(target);
    }, 60);
  };

  /** 講評グループ内で問題（または回全体）を1つだけ畳む／開く */
  const toggleCommentProblemCollapse = (recordId: string, problemId: string) => {
    const key = `${recordId}::${problemId}`;
    setOpenCommentProblemKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /** 日記エントリを1件だけ畳む／開く */
  const toggleEntryOpen = (entryId: string) => {
    setOpenEntryIds((prev) => {
      const next = new Set(prev);
      if (next.has(entryId)) next.delete(entryId);
      else next.add(entryId);
      return next;
    });
  };

  /**
   * 畳んだ講評の題: 本文中の「要点：」で始まる行（最初に見つかった講評のもの）。
   * 無ければ fallback（問題名／回全体への一言）をそのまま題にする。
   */
  const commentFoldTitle = (
    comments: Array<{ body: string }>,
    fallback: string
  ): string => {
    for (const c of comments) {
      for (const rawLine of (c.body || '').split('\n')) {
        const line = rawLine.trim().replace(/^[#>\-\s]+/, '').replace(/^\*\*/, '');
        const m = line.match(/^要点[：:]\s*(.+?)\**$/);
        if (m && m[1].trim()) return `要点：${m[1].trim()}`;
      }
    }
    return fallback;
  };

  /** 日記の畳んだ行に出す1行目（見出し記号などは落として素の文だけ） */
  const entryFirstLine = (body: string): string => {
    for (const rawLine of (body || '').split('\n')) {
      const line = rawLine.trim().replace(/^[#>\-\s]+/, '').replace(/\*\*/g, '');
      if (line) return line;
    }
    return '（本文なし）';
  };

  /** 浮き「閉じる」: 対象の回を閉じ、その先頭へ戻る（保管庫の浮き「閉じる」と同じ） */
  const closeCommentGroupAndReturn = (recordId: string) => {
    const remaining = [...openGroupIds].filter((id) => id !== recordId);
    setOpenGroupIds(new Set(remaining));
    setLastOpenedGroupId(remaining.length > 0 ? remaining[remaining.length - 1] : null);
    setCommentNavOpen(false);
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`[data-testid="muse-comment-group-${recordId}"]`);
      if (el) {
        el.style.scrollMarginTop = '84px';
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const changeWriter = (next: MusePatrolAuthor) => {
    setWriter(next);
    savePatrolWriter(next);
  };

  const problemTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of problems) {
      map.set(p.id, (p as any).title || (p.problemText || '').slice(0, 24) || p.id);
    }
    return map;
  }, [problems]);
  const problemById = useMemo(() => {
    const map = new Map<string, MathProblem>();
    for (const p of problems) map.set(p.id, p);
    return map;
  }, [problems]);
  // 書き込みグループで問題文を開いている問題
  const [pnoteProblemOpenIds, setPnoteProblemOpenIds] = useState<Set<string>>(new Set());
  const togglePnoteProblem = (problemId: string) =>
    setPnoteProblemOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(problemId)) next.delete(problemId);
      else next.add(problemId);
      return next;
    });

  const recordLabel = (r: CorrectionRecord): string => {
    const titles = (r.problemIds || [])
      .map((id) => problemTitleById.get(id) || id)
      .slice(0, 3)
      .join(' / ');
    return `${formatDate(r.createdAt)}・${kindLabel(r.kind)}${titles ? `・${titles}` : ''}`;
  };

  const sortedRecords = useMemo(
    () => [...records].sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1)),
    [records]
  );
  const unseenCount = useMemo(() => countUnseenRecords(records, doc), [records, doc]);

  // ---- 巡回ダッシュボード（v126, Issue #13）＋おすすめ候補ボード（#19）の導出 ----
  const commentedRecordIds = useMemo(
    () => new Set((doc?.recordComments || []).map((c) => c.recordId)),
    [doc]
  );
  const dashboardRows = useMemo(
    () =>
      buildPatrolDashboardRows(
        records,
        doc?.lastSeenRecordAt ?? null,
        mistakeProblemIds ?? EMPTY_PROBLEM_ID_SET,
        stuckMemoProblemIds ?? EMPTY_PROBLEM_ID_SET,
        commentedRecordIds
      ),
    [records, doc, mistakeProblemIds, stuckMemoProblemIds, commentedRecordIds]
  );
  const dashboardRemaining = dashboardRows.filter(
    (row) => !row.hasComment && !dashboardCheckedIds.has(row.record.id)
  ).length;
  /** 解いた記録がある問題（おすすめ候補から外す） */
  const solvedProblemIds = useMemo(() => buildSolvedProblemIds(records), [records]);
  /** 前回のおすすめのうち「やった」になっていない問題（残せるのはあと1回） */
  const carryoverUndoneIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of doc?.recommendations || []) {
      if (!findRecommendationDone(r, records, doc?.recommendationsUpdatedAt)) set.add(r.problemId);
    }
    return set;
  }, [doc, records]);
  const fieldByProblemId = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of problems) map.set(p.id, p.field || '');
    return map;
  }, [problems]);
  const recFieldCounts = useMemo(
    () => (recDraft ? countRecommendationFields(recDraft, fieldByProblemId) : null),
    [recDraft, fieldByProblemId]
  );
  const sameTitleCountFor = (p: MathProblem): number =>
    countSameTitleProblems(problems, problemTitleById.get(p.id) || p.title || '');
  /** select の option 用: 題名（ID）＋識別表示の要約（大学・分野／#ハッシュ／同名件数） */
  const problemOptionLabel = (pid: string): string => {
    const p = problemById.get(pid);
    const title = problemTitleById.get(pid);
    if (!p) return title ? `${title}（${pid}）` : pid;
    const fp = problemFingerprint(p);
    const head = [fp.university, fp.field].filter(Boolean).join('・');
    const same = sameTitleCountFor(p);
    return `${title ? `${title}（${pid}）` : pid}｜${head ? `${head} ` : ''}#${fp.hash}${same > 1 ? `・同名${same}件` : ''}`;
  };

  const newestRecordAt = sortedRecords.length > 0 ? sortedRecords[0].createdAt || null : null;
  // パターンカード（v209〜。鮮度は v127, Issue #23 の導出をカードに統合）
  const patternCards = useMemo(() => {
    if (!doc?.patternsText) return [];
    const ref = newestRecordAt ? new Date(newestRecordAt) : new Date();
    return parsePatternCards(doc.patternsText, Number.isNaN(ref.getTime()) ? new Date() : ref);
  }, [doc?.patternsText, newestRecordAt]);
  // Issue下書きの重複注意（v127, Issue #24）: 既存の下書き同士だけを照合する
  const issueDraftSimilar: MusePatrolIssueDraft | null = useMemo(
    () =>
      issueDraftTitle.trim()
        ? findSimilarIssueDraft(doc?.issueDrafts || [], issueDraftTitle)
        : null,
    [doc?.issueDrafts, issueDraftTitle]
  );
  // トークの返信待ち（最後の発言が君）— 切り替えボタンに印を出すため
  const talkMessagesAll = doc?.talkMessages || [];
  const talkWaitingTop =
    talkMessagesAll.length > 0 && talkMessagesAll[talkMessagesAll.length - 1].author === 'user';

  // ---- 巡回モード（v125, Issue #10）＋未対応Inbox（#14）＋送信前チェック（#12） ----
  const [patrolSession, setPatrolSession] = useState<PatrolSession | null>(() => loadPatrolSession());
  useEffect(() => subscribePatrolSessionChanges(() => setPatrolSession(loadPatrolSession())), []);
  const [patrolBusy, setPatrolBusy] = useState(false);
  const [patrolNotice, setPatrolNotice] = useState('');
  const [patrolConflict, setPatrolConflict] = useState(false);
  const [checkResult, setCheckResult] = useState<{
    errors: PatrolCheckIssue[];
    warnings: PatrolCheckIssue[];
  } | null>(null);
  // 巡回ヘルスチェック（v127, Issue #25）: 終了フローでの送信試行・競合・記録済みフラグ
  const patrolPushAttemptsRef = React.useRef(0);
  const patrolBlockedRef = React.useRef(false);
  const healthLogRecordedRef = React.useRef(false);
  const [healthLogsOpen, setHealthLogsOpen] = useState(false);

  const inboxItems = useMemo(() => buildPatrolInbox(doc), [doc]);
  const patrolChangeCount = patrolSession ? countPatrolDocChanges(patrolSession.baseline, doc) : 0;

  const scrollToAnchor = (id: string) => {
    window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  /** Inbox・チェック結果の行から対象の表示箇所へ飛ぶ */
  const jumpToPatrolTarget = (targetType: string, targetId?: string) => {
    if (targetType === 'talk' || targetId === 'talk') {
      setMainView('talk');
      scrollToAnchor('muse-talk-section');
      return;
    }
    if (targetType === 'inbox') {
      scrollToAnchor('muse-patrol-inbox');
      return;
    }
    if (!targetId) return;
    setMainView('pnotes');
    if (targetType === 'comment') {
      setLowerView('comments');
      const c = (doc?.recordComments || []).find((x) => x.id === targetId);
      if (c) {
        setOpenGroupIds((prev) => new Set(prev).add(c.recordId));
        setLastOpenedGroupId(c.recordId);
      }
      scrollToAnchor(`muse-anchor-comment-${targetId}`);
    } else if (targetType === 'problemNote') {
      setLowerView('problemNotes');
      scrollToAnchor(`muse-anchor-problemNote-${targetId}`);
    } else if (targetType === 'recommendation') {
      setWorkbenchOpen(true);
      scrollToAnchor('muse-patrol-panel');
    } else {
      scrollToAnchor(`muse-anchor-entry-${targetId}`);
    }
  };

  const jumpToInboxItem = (item: PatrolInboxItem) => {
    if (item.kind === 'talk') {
      jumpToPatrolTarget('talk');
    } else if (item.kind === 'entry') {
      jumpToPatrolTarget('entry', item.id);
    } else {
      jumpToPatrolTarget(item.targetType, item.targetId);
    }
  };

  const handleStartPatrol = async () => {
    if (!onPullFromCloud || patrolBusy) return;
    setPatrolBusy(true);
    setPatrolNotice('');
    setPatrolConflict(false);
    setCheckResult(null);
    patrolPushAttemptsRef.current = 0;
    patrolBlockedRef.current = false;
    healthLogRecordedRef.current = false;
    // 前回セッションが終了されずに残っていたら、異常として1件記録する（v127, Issue #25）
    const existingSession = loadPatrolSession();
    try {
      const ok = await onPullFromCloud();
      if (!ok) {
        setPatrolNotice('受信に失敗したため、巡回を開始しませんでした。同期の状態を確認してから、もう一度押してください。');
        return;
      }
      // 受信で doc が差し替わるため、開始時点の控えは localStorage に保存済みの最新 doc から取る
      let baseline = doc;
      try {
        const raw = localStorage.getItem('science_muse_patrol');
        if (raw) baseline = JSON.parse(raw) as MusePatrolDoc;
      } catch {
        /* doc を使う */
      }
      if (!baseline) {
        setPatrolNotice('巡回データが読み込めなかったため、巡回を開始しませんでした。');
        return;
      }
      if (existingSession && onAddPatrolHealthLog) {
        const assessment: PatrolHealthAssessment = {
          blocked: false,
          pushAttempts: 0,
          inboxRemaining: buildPatrolInbox(baseline).length,
          unseenRemaining: countUnseenRecords(records, baseline),
          leftoverSession: true,
        };
        onAddPatrolHealthLog({
          endedAt: new Date().toISOString(),
          ok: false,
          pushAttempts: 0,
          blocked: false,
          changeCount: countPatrolDocChanges(existingSession.baseline, baseline),
          inboxRemaining: assessment.inboxRemaining,
          unseenRemaining: assessment.unseenRemaining,
          note: patrolHealthNote(assessment),
        });
      }
      const wasEnabled = autoSyncEnabled ?? true;
      if (wasEnabled) onToggleAutoSync?.(false);
      savePatrolSession({
        startedAt: new Date().toISOString(),
        baseline,
        autoSyncWasEnabled: wasEnabled,
      });
      setPatrolNotice('巡回を開始しました。自動Pushはロック中です。終わったら「巡回を終了」を押してください。');
    } finally {
      setPatrolBusy(false);
    }
  };

  const runCheckNow = (docOverride?: MusePatrolDoc | null) => {
    if (!patrolSession) return null;
    const target = docOverride === undefined ? doc : docOverride;
    const inbox = buildPatrolInbox(target);
    const result = runPatrolPreSendCheck(patrolSession.baseline, target, inbox.length);
    setCheckResult(result);
    return result;
  };

  /** 巡回ヘルスチェック（v127, Issue #25）: 終了時点の異常判定の材料 */
  const buildHealthAssessment = (): PatrolHealthAssessment => ({
    blocked: patrolBlockedRef.current,
    pushAttempts: patrolPushAttemptsRef.current,
    inboxRemaining: buildPatrolInbox(doc).length,
    unseenRemaining: countUnseenRecords(records, doc),
    // 開始日と終了日が違うセッションは「終了されずに残っていた」扱い
    leftoverSession: patrolSession
      ? new Date(patrolSession.startedAt).toDateString() !== new Date().toDateString()
      : false,
  });

  /**
   * 異常があった回だけ、送信の前にヘルスチェックを1件記録する（送信に同梱するため）。
   * 記録したら doc の保存が Push に間に合うよう少し待つ。記録した場合は true。
   */
  const recordHealthLogBeforePush = async (): Promise<void> => {
    if (healthLogRecordedRef.current || !onAddPatrolHealthLog || !patrolSession) return;
    const assessment: PatrolHealthAssessment = {
      ...buildHealthAssessment(),
      pushAttempts: patrolPushAttemptsRef.current + 1,
    };
    if (!isAbnormalPatrolEnd(assessment)) return;
    healthLogRecordedRef.current = true;
    onAddPatrolHealthLog({
      endedAt: new Date().toISOString(),
      ok: false,
      pushAttempts: assessment.pushAttempts,
      blocked: assessment.blocked,
      changeCount: countPatrolDocChanges(patrolSession.baseline, doc),
      inboxRemaining: assessment.inboxRemaining,
      unseenRemaining: assessment.unseenRemaining,
      note: patrolHealthNote(assessment),
    });
    await new Promise((r) => window.setTimeout(r, 400));
  };

  const finishPatrolWithPush = async () => {
    if (!patrolSession || !onPushToCloud) return;
    setPatrolBusy(true);
    try {
      await recordHealthLogBeforePush();
      // 巡回モードの終了でも見た印と最終巡回日時を進める（v128）。
      // 旧来は下部の手動ボタンでしか進まず、巡回モードで終わると
      // lastPatrolAt が古いまま残ることがあった。送信に同梱されるよう少し待つ
      onMarkPatrolDone(newestRecordAt);
      await new Promise((r) => window.setTimeout(r, 400));
      patrolPushAttemptsRef.current += 1;
      const ok = await onPushToCloud();
      if (ok) {
        if (patrolSession.autoSyncWasEnabled) onToggleAutoSync?.(true);
        clearPatrolSession();
        setCheckResult(null);
        setPatrolConflict(false);
        patrolPushAttemptsRef.current = 0;
        patrolBlockedRef.current = false;
        healthLogRecordedRef.current = false;
        setPatrolNotice('送信が完了し、巡回を終了しました。');
      } else {
        // 上書き防止（競合）で止まった可能性。強制上書きは出さず、合体→再送の導線だけ出す
        patrolBlockedRef.current = true;
        setPatrolConflict(true);
        setPatrolNotice('');
      }
    } finally {
      setPatrolBusy(false);
    }
  };

  const handleEndPatrol = async () => {
    if (!patrolSession || patrolBusy) return;
    const result = runCheckNow();
    if (!result) return;
    if (result.errors.length > 0) return; // 要修正がある間は送信へ進めない
    if (result.warnings.length > 0) return; // 警告は結果欄の「このまま送信」で進める
    await finishPatrolWithPush();
  };

  const handleMergeAndResend = async () => {
    if (!patrolSession || !onPullFromCloud || patrolBusy) return;
    setPatrolBusy(true);
    try {
      const pulled = await onPullFromCloud();
      if (!pulled) {
        setPatrolNotice('受信に失敗しました。同期の状態を確認してから、もう一度押してください。');
        return;
      }
      setPatrolConflict(false);
      // 合体後の doc で再チェック（保存済みの最新 doc を読み直して実行する）
      window.setTimeout(() => {
        let latest = doc;
        try {
          const raw = localStorage.getItem('science_muse_patrol');
          if (raw) latest = JSON.parse(raw) as MusePatrolDoc;
        } catch {
          /* doc を使う */
        }
        const result = runCheckNow(latest);
        if (result && result.errors.length === 0 && result.warnings.length === 0) {
          void finishPatrolWithPush();
        } else {
          setPatrolNotice('合体しました。送信前チェックの結果を確認してから、もう一度終了してください。');
        }
      }, 400);
    } finally {
      setPatrolBusy(false);
    }
  };

  const entriesDesc = useMemo(
    () => [...(doc?.entries || [])].sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1)),
    [doc]
  );
  const museEntries = entriesDesc.filter((e) => e.author !== 'user');
  const userEntries = entriesDesc.filter((e) => e.author === 'user');
  const commentsDesc = useMemo(
    () => [...(doc?.recordComments || [])].sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1)),
    [doc]
  );
  const recordById = useMemo(() => {
    const map = new Map<string, CorrectionRecord>();
    for (const r of records) map.set(r.id, r);
    return map;
  }, [records]);

  const deleteButton = (id: string, onDelete: () => void) =>
    confirmDeleteId === id ? (
      <span className="inline-flex items-center gap-1.5">
        <span className="text-[11px] font-bold text-rose-600">消しますか？</span>
        <button
          type="button"
          onClick={() => {
            setConfirmDeleteId(null);
            onDelete();
          }}
          className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-black cursor-pointer active:scale-95"
        >
          消す
        </button>
        <button
          type="button"
          onClick={() => setConfirmDeleteId(null)}
          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
        >
          やめる
        </button>
      </span>
    ) : (
      <button
        type="button"
        onClick={() => setConfirmDeleteId(id)}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-300 text-[11px] font-bold cursor-pointer active:scale-95"
      >
        <Trash2 className="w-3 h-3" />
        削除
      </button>
    );

  const entryCard = (e: (typeof entriesDesc)[number], withAnchor = true) => (
    <div key={e.id} id={withAnchor ? `muse-anchor-entry-${e.id}` : undefined} className="rounded-xl border border-slate-200 px-3.5 py-3 scroll-mt-24" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' } as React.CSSProperties}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-2">
          <AuthorBadge author={e.author} />
          <span className="text-[11px] font-black text-slate-500">{formatDate(e.createdAt)}</span>
        </span>
        {deleteButton(e.id, () => onDeleteEntry(e.id))}
      </div>
      <div data-quote-container data-muse-quote data-muse-target-type="entry" data-muse-target-id={e.id}>
        <CollapsibleMarkdown text={e.body} className="text-[15px] leading-[1.9]" testIdPrefix={`muse-entry-${e.id}`} />
      </div>
      <ReplyList
        replies={repliesByTargetId[e.id] || []}
        onDeleteReply={onDeleteReply}
        confirmDeleteId={confirmDeleteId}
        setConfirmDeleteId={setConfirmDeleteId}
      />
      <div className="mt-1.5">
        <ReplyBox targetType="entry" targetId={e.id} author={writer} onAddReply={onAddReply} quoteSignal={quoteSignalFor('entry', e.id)} />
      </div>
    </div>
  );

  /** 日記1件: デフォルトは日付＋1行目だけの1行リスト。タップで全文（返信含む）を開く */
  const diaryEntryCard = (e: (typeof entriesDesc)[number]) => {
    const isOpen = openEntryIds.has(e.id);
    return (
      <div key={e.id} id={`muse-anchor-entry-${e.id}`} className="scroll-mt-24">
        <button
          type="button"
          onClick={() => toggleEntryOpen(e.id)}
          aria-expanded={isOpen}
          data-testid={`muse-entry-toggle-${e.id}`}
          className="w-full flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-left cursor-pointer hover:bg-slate-50 active:scale-[0.99]"
        >
          <span className="shrink-0 text-[11px] font-black text-slate-500">{formatDate(e.createdAt)}</span>
          <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-slate-700">
            {entryFirstLine(e.body)}
          </span>
          {(repliesByTargetId[e.id] || []).length > 0 && (
            <span className="shrink-0 text-[10px] font-black text-slate-500">
              返信{(repliesByTargetId[e.id] || []).length}件
            </span>
          )}
          {isOpen ? (
            <ChevronUp className="w-4 h-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" />
          )}
        </button>
        {isOpen && <div className="mt-1.5">{entryCard(e, false)}</div>}
      </div>
    );
  };

  const commentCard = (c: (typeof commentsDesc)[number]) => (
    <div key={c.id} id={`muse-anchor-comment-${c.id}`} className="rounded-xl border border-slate-200 px-3.5 py-3 scroll-mt-24" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' } as React.CSSProperties}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-2">
          <AuthorBadge author={c.author} />
          <span className="text-[11px] font-bold text-slate-500">{formatDate(c.createdAt)}</span>
        </span>
        {deleteButton(c.id, () => onDeleteComment(c.id))}
      </div>
      <div data-quote-container data-muse-quote data-muse-target-type="comment" data-muse-target-id={c.id}>
        {(() => {
          const { headline, rest } = splitCommentHeadline(c.body);
          if (!headline) {
            return (
              <CollapsibleMarkdown text={c.body} className="text-[15px] leading-[1.9]" testIdPrefix={`muse-comment-${c.id}`} alwaysOpen />
            );
          }
          return (
            <>
              <CommentHeadlineBlock headline={headline} testId={`muse-comment-headline-${c.id}`} />
              {rest.trim() !== '' && (
                <CollapsibleMarkdown text={rest} className="text-[15px] leading-[1.9]" testIdPrefix={`muse-comment-${c.id}`} alwaysOpen />
              )}
            </>
          );
        })()}
      </div>
      {(c.related || []).length > 0 && (
        <div className="mt-1.5 space-y-1">
          <div className="text-[10px] font-black text-slate-500">関連（タップで保管庫のその場所へ）</div>
          {(c.related || []).map((rel, relIdx) => {
            const relRec = recordById.get(rel.recordId);
            return (
              <div key={relIdx}>
                <button
                  type="button"
                  disabled={!onOpenVaultPart}
                  onClick={() => onOpenVaultPart?.(rel.recordId, rel.problemId)}
                  className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 underline decoration-dotted underline-offset-2 cursor-pointer text-left disabled:no-underline disabled:text-slate-500"
                  data-testid={`muse-comment-related-${c.id}-${relIdx}`}
                >
                  {relRec ? `${formatDate(relRec.createdAt)}の記録` : '記録'}
                  {rel.problemId ? `：${rel.problemTitle || problemTitleById.get(rel.problemId) || rel.problemId}` : '（記録全体）'}
                </button>
                {rel.note && <div className="text-[11px] text-slate-500">{rel.note}</div>}
              </div>
            );
          })}
        </div>
      )}
      <ReplyList
        replies={repliesByTargetId[c.id] || []}
        onDeleteReply={onDeleteReply}
        confirmDeleteId={confirmDeleteId}
        setConfirmDeleteId={setConfirmDeleteId}
      />
      <div className="mt-1.5">
        <ReplyBox targetType="comment" targetId={c.id} author={writer} onAddReply={onAddReply} quoteSignal={quoteSignalFor('comment', c.id)} />
      </div>
    </div>
  );

  /** 短評を「記録 →（回全体 → 問題ごと）」に並べ替えた表示用グループ */
  const commentGroups = useMemo(() => {
    const byRecord = new Map<string, typeof commentsDesc>();
    for (const c of doc?.recordComments || []) {
      const arr = byRecord.get(c.recordId) || [];
      arr.push(c);
      byRecord.set(c.recordId, arr);
    }
    const groups: Array<{
      record: CorrectionRecord | undefined;
      recordId: string;
      overall: typeof commentsDesc;
      byProblem: Array<{ problemId: string; title: string; comments: typeof commentsDesc }>;
    }> = [];
    for (const [recordId, comments] of byRecord) {
      const rec = recordById.get(recordId);
      const overall = comments.filter((c) => !c.problemId);
      const problemMap = new Map<string, typeof commentsDesc>();
      for (const c of comments) {
        if (!c.problemId) continue;
        const arr = problemMap.get(c.problemId) || [];
        arr.push(c);
        problemMap.set(c.problemId, arr);
      }
      const order = rec?.problemIds || [];
      const allIds = [...order];
      for (const pid of problemMap.keys()) {
        if (!allIds.includes(pid)) allIds.push(pid);
      }
      const byProblem = allIds.map((problemId) => ({
        problemId,
        title:
          problemTitleById.get(problemId) ||
          problemMap.get(problemId)?.[0]?.problemTitle ||
          problemId,
        comments: problemMap.get(problemId) || [],
      }));
      groups.push({ record: rec, recordId, overall, byProblem });
    }
    groups.sort((a, b) =>
      (b.record?.createdAt || '') < (a.record?.createdAt || '')
        ? -1
        : (b.record?.createdAt || '') > (a.record?.createdAt || '')
          ? 1
          : 0
    );
    return groups;
  }, [doc, recordById, problemTitleById]);

  const problemNoteGroups = useMemo(() => {
    const byProblem = new Map<string, MusePatrolProblemNote[]>();
    for (const n of doc?.problemNotes || []) {
      const arr = byProblem.get(n.problemId) || [];
      arr.push(n);
      byProblem.set(n.problemId, arr);
    }
    const groups = Array.from(byProblem.entries()).map(([problemId, notes]) => ({
      problemId,
      title: problemTitleById.get(problemId) || notes[0]?.problemTitle || problemId,
      notes: [...notes].sort((a, b) => ((a.createdAt || '') < (b.createdAt || '') ? 1 : -1)),
    }));
    groups.sort((a, b) =>
      (b.notes[0]?.createdAt || '') < (a.notes[0]?.createdAt || '')
        ? -1
        : (b.notes[0]?.createdAt || '') > (a.notes[0]?.createdAt || '')
          ? 1
          : 0
    );
    return groups;
  }, [doc, problemTitleById]);

  const pnoteSearchResults = useMemo(() => {
    const q = pnoteSearch.trim().toLowerCase();
    if (!q) return [];
    return problems
      .filter((p) => p.id !== pnoteProblemId)
      .filter((p) => {
        const title = (problemTitleById.get(p.id) || '').toLowerCase();
        return title.includes(q) || p.id.toLowerCase().includes(q) || (p.problemText || '').toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [pnoteSearch, pnoteProblemId, problems, problemTitleById]);

  const problemNoteCard = (n: MusePatrolProblemNote) => (
    <div key={n.id} id={`muse-anchor-problemNote-${n.id}`} className="rounded-xl border border-slate-200 px-3.5 py-3 scroll-mt-24" data-testid={`muse-pnote-${n.id}`}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="inline-flex items-center gap-2">
          <AuthorBadge author={n.author} />
          <span className="text-[11px] font-bold text-slate-500">{formatDate(n.createdAt)}</span>
        </span>
        {deleteButton(n.id, () => onDeleteProblemNote(n.id))}
      </div>
      <div data-quote-container data-muse-quote data-muse-target-type="problemNote" data-muse-target-id={n.id}>
        <CollapsibleMarkdown text={n.body} className="text-[15px] leading-[1.9]" testIdPrefix={`muse-pnote-body-${n.id}`} />
      </div>
      {(n.explanationQuote?.trim() || n.explanationSectionTitle?.trim()) && onOpenExplanationAnchor && (
        <button
          type="button"
          data-testid={`muse-pnote-anchor-${n.id}`}
          onClick={() => onOpenExplanationAnchor(n.problemId, n)}
          className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white rounded-md text-[11px] font-extrabold cursor-pointer active:scale-95"
        >
          解説の該当箇所へ
        </button>
      )}
      <ReplyList
        replies={repliesByTargetId[n.id] || []}
        onDeleteReply={onDeleteReply}
        confirmDeleteId={confirmDeleteId}
        setConfirmDeleteId={setConfirmDeleteId}
      />
      <div className="mt-1.5">
        <ReplyBox targetType="problemNote" targetId={n.id} author={writer} onAddReply={onAddReply} quoteSignal={quoteSignalFor('problemNote', n.id)} />
      </div>
    </div>
  );

  const recSearchResults = useMemo(() => {
    const q = recSearch.trim().toLowerCase();
    if (!q || recDraft === null) return [];
    const stagedIds = new Set(recDraft.map((r) => r.problemId));
    return problems
      .filter((p) => !stagedIds.has(p.id))
      // 解いた記録がある問題は候補に出さない（v126, Issue #19）
      .filter((p) => !solvedProblemIds.has(p.id))
      .filter((p) => {
        const title = (problemTitleById.get(p.id) || '').toLowerCase();
        return title.includes(q) || p.id.toLowerCase().includes(q) || (p.problemText || '').toLowerCase().includes(q);
      })
      .slice(0, 8);
  }, [recSearch, recDraft, problems, problemTitleById, solvedProblemIds]);

  /** 検索に当たったのに「解いた記録あり」で候補から外した件数 */
  const recSearchExcludedSolvedCount = useMemo(() => {
    const q = recSearch.trim().toLowerCase();
    if (!q || recDraft === null) return 0;
    const stagedIds = new Set(recDraft.map((r) => r.problemId));
    return problems
      .filter((p) => !stagedIds.has(p.id) && solvedProblemIds.has(p.id))
      .filter((p) => {
        const title = (problemTitleById.get(p.id) || '').toLowerCase();
        return title.includes(q) || p.id.toLowerCase().includes(q) || (p.problemText || '').toLowerCase().includes(q);
      }).length;
  }, [recSearch, recDraft, problems, problemTitleById, solvedProblemIds]);

  return (
    <div className="w-full p-1.5 sm:p-5 md:p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-slate-100 bg-slate-50/50">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-indigo-600" />
              <h2 className="text-xs sm:text-sm font-extrabold text-slate-800">Muse</h2>
            </div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-500">
              <span>いま書いている人:</span>
              <button
                type="button"
                onClick={() => changeWriter('user')}
                className={`px-2.5 py-1 rounded-full cursor-pointer active:scale-95 ${writer === 'user' ? 'bg-amber-500 text-white' : 'bg-white border border-slate-300 text-slate-500'}`}
                data-testid="muse-patrol-writer-user"
              >
                君
              </button>
              <button
                type="button"
                onClick={() => changeWriter('muse')}
                className={`px-2.5 py-1 rounded-full cursor-pointer active:scale-95 ${writer === 'muse' ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-300 text-slate-500'}`}
                data-testid="muse-patrol-writer-muse"
              >
                Muse
              </button>
            </div>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] font-bold text-slate-500">
            <span>最終巡回: {formatDate(doc?.lastPatrolAt)}</span>
            <span className={unseenCount > 0 ? 'text-indigo-600' : undefined}>
              まだ見ていない記録: {unseenCount}件
            </span>
          </div>
        </div>

        <div className="p-3 sm:p-4 space-y-6">
          {/* 君宛て受信箱（v208〜）: 巡回・Muse から君への新着を1か所に集める。
              既存の未対応Inbox（君→巡回の未返事）とは逆向きで別物 */}
          {userInboxItems.length === 0 ? (
            <p className="text-[11px] font-bold text-slate-500 px-1" data-testid="muse-user-inbox-empty">
              受信箱：新着なし
            </p>
          ) : (
          <section className="rounded-xl border border-indigo-200 bg-white px-3.5 py-3" data-testid="muse-user-inbox">
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">
              受信箱
              {userInboxItems.some((i) => i.unread) && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-indigo-600 text-white text-[10px] font-black" data-testid="muse-user-inbox-unread">
                  新着あり
                </span>
              )}
            </h3>
            {(
              <div className="space-y-1.5">
                {userInboxItems.map((item, idx) => (
                  <button
                    key={`${item.kind}-${item.recordId || idx}`}
                    type="button"
                    onClick={() => openUserInboxItem(item)}
                    className="block w-full text-left rounded-lg border border-slate-200 px-2.5 py-2 cursor-pointer hover:bg-slate-50"
                    data-testid={`muse-user-inbox-item-${item.kind}`}
                  >
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-black">{item.label}</span>
                      <span className="text-[11px] font-bold text-slate-700">{item.title}</span>
                      {item.unread && <span className="w-2 h-2 rounded-full bg-indigo-600" data-testid={`muse-user-inbox-dot-${item.kind}`} />}
                      <span className="ml-auto text-[10px] font-bold text-slate-500">{formatDate(item.createdAt)}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
          )}

          {/* 巡回モード（v125, Issue #10）: 受信1回→自動Pushロック→送信1回を仕組み化 */}
          <section className="rounded-xl border border-indigo-300 overflow-hidden" data-testid="muse-patrol-mode">
            {patrolSession ? (
              <div className="bg-indigo-600 text-white px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs font-black">● 巡回中</span>
                <span className="text-[11px] font-bold" data-testid="muse-patrol-change-count">
                  未送信の変更 {patrolChangeCount}件
                </span>
                <span className="text-[11px] font-bold opacity-80">
                  {formatDate(patrolSession.startedAt)} 開始 ・ 自動Pushはロック中
                </span>
              </div>
            ) : (
              <div className="bg-indigo-50 px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-xs font-black text-slate-700">巡回モード</span>
                <span className="text-[11px] font-bold text-slate-500">
                  開始すると受信を1回だけ行い、自動Pushをロックします（巡回 Muse 用）
                </span>
              </div>
            )}
            <div className="px-3.5 py-3 space-y-2.5 bg-white">
              {!patrolSession ? (
                <button
                  type="button"
                  disabled={patrolBusy || !onPullFromCloud}
                  onClick={() => void handleStartPatrol()}
                  className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                  data-testid="muse-patrol-start"
                >
                  {patrolBusy ? '受信中…' : '巡回を開始'}
                </button>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={patrolBusy}
                      onClick={() => runCheckNow()}
                      className="px-3.5 py-2 rounded-xl bg-white border border-indigo-300 text-indigo-700 text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                      data-testid="muse-patrol-check"
                    >
                      送信前チェック
                    </button>
                    <button
                      type="button"
                      disabled={patrolBusy}
                      onClick={() => void handleEndPatrol()}
                      className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                      data-testid="muse-patrol-end"
                    >
                      {patrolBusy ? '送信中…' : '巡回を終了（送信1回）'}
                    </button>
                  </div>
                  {syncStatus === 'syncing' && (
                    <p className="text-[11px] font-bold text-slate-500">同期中です…</p>
                  )}
                  {patrolConflict && (
                    <div className="rounded-lg bg-amber-50 border border-amber-300 px-3 py-2.5 space-y-2" data-testid="muse-patrol-conflict">
                      <p className="text-[11px] font-bold text-amber-900 leading-relaxed">
                        送信が上書き防止で止まりました。強制上書きはしません。まず最新データを受信して変更を合体（スマートマージ）し、もう一度チェックしてから送信し直してください。
                      </p>
                      <button
                        type="button"
                        disabled={patrolBusy}
                        onClick={() => void handleMergeAndResend()}
                        className="px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                        data-testid="muse-patrol-merge-resend"
                      >
                        受信し直して混ぜる
                      </button>
                    </div>
                  )}
                  {checkResult && (
                    <div className="space-y-1.5" data-testid="muse-patrol-check-result">
                      {checkResult.errors.length === 0 && checkResult.warnings.length === 0 ? (
                        <p className="text-[11px] font-black text-emerald-700">送信前チェック: 問題なし</p>
                      ) : (
                        <>
                          {checkResult.errors.map((issue, i) => (
                            <button
                              key={`e-${i}`}
                              type="button"
                              onClick={() => jumpToPatrolTarget(issue.targetType || '', issue.targetId)}
                              className="block w-full text-left text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
                            >
                              ⛔ 要修正: {issue.message}
                            </button>
                          ))}
                          {checkResult.warnings.map((issue, i) => (
                            <button
                              key={`w-${i}`}
                              type="button"
                              onClick={() => jumpToPatrolTarget(issue.targetType || '', issue.targetId)}
                              className="block w-full text-left text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 cursor-pointer"
                            >
                              ⚠️ 警告: {issue.message}
                            </button>
                          ))}
                          {checkResult.errors.length === 0 && checkResult.warnings.length > 0 && (
                            <button
                              type="button"
                              disabled={patrolBusy}
                              onClick={() => void finishPatrolWithPush()}
                              className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                              data-testid="muse-patrol-send-anyway"
                            >
                              このまま送信して終了
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
              {patrolNotice && (
                <p className="text-[11px] font-bold text-slate-600" data-testid="muse-patrol-notice">{patrolNotice}</p>
              )}
            </div>

            {/* 未対応Inbox（v125, Issue #14）: 君の書き込みで未返事のものを横断表示 */}
            <div id="muse-patrol-inbox" className="px-3.5 py-3 bg-white border-t border-slate-100 scroll-mt-24">
              {inboxItems.length === 0 ? (
                <p className="text-[11px] font-bold text-slate-500" data-testid="muse-patrol-inbox-empty">未対応Inbox：未対応なし</p>
              ) : (
                <>
              <h4 className="text-[11px] font-black text-slate-700 mb-1.5">
                未対応Inbox（{inboxItems.length}件）
              </h4>
              {(
                <div className="space-y-1.5">
                  {inboxItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => jumpToInboxItem(item)}
                      className="block w-full text-left rounded-lg border border-slate-200 px-2.5 py-1.5 cursor-pointer hover:bg-slate-50"
                      data-testid={`muse-patrol-inbox-item-${item.id}`}
                    >
                      <span className="flex items-center gap-1.5 flex-wrap">
                        {item.isQuestion && (
                          <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">質問</span>
                        )}
                        <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black">
                          {item.kind === 'talk'
                            ? `トーク未返事 ${item.count}件`
                            : item.kind === 'entry'
                              ? '君からのコメント'
                              : '返信'}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500">{formatDate(item.createdAt)}</span>
                      </span>
                      <span className="block mt-0.5 text-[11px] font-bold text-slate-700 truncate">
                        {(item.body || '').replace(/\s+/g, ' ').slice(0, 60)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
              <p className="mt-1.5 text-[10px] font-bold text-slate-500">
                返信すると自動でこの一覧から消えます。
              </p>
                </>
              )}
            </div>
          </section>

          {/* 表示切り替え: 講評 / 日記 / トーク / パターン / ミス記録への書き込み */}
          <div className="flex bg-white border border-slate-200 rounded-xl p-1 shadow-2xs" role="tablist" aria-label="Museタブの表示切り替え">
            <button
              type="button"
              role="tab"
              aria-selected={mainView === 'comments'}
              onClick={() => changeMainView('comments')}
              data-testid="muse-main-view-comments"
              className={`flex-1 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                mainView === 'comments' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              講評
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === 'diary'}
              onClick={() => changeMainView('diary')}
              data-testid="muse-main-view-diary"
              className={`flex-1 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                mainView === 'diary' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              日記
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === 'talk'}
              onClick={() => changeMainView('talk')}
              data-testid="muse-main-view-talk"
              className={`flex-1 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                mainView === 'talk' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              トーク
              {talkWaitingTop && (
                <span className="ml-1.5 inline-block w-2 h-2 rounded-full bg-amber-500 align-middle" data-testid="muse-talk-dot" />
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === 'patterns'}
              onClick={() => changeMainView('patterns')}
              data-testid="muse-main-view-patterns"
              className={`flex-1 py-2 rounded-lg text-xs font-extrabold cursor-pointer transition-all ${
                mainView === 'patterns' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              パターン
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mainView === 'pnotes'}
              onClick={() => changeMainView('pnotes')}
              data-testid="muse-main-view-pnotes"
              className={`flex-1 py-2 px-0.5 rounded-lg text-[11px] leading-[1.25] font-extrabold cursor-pointer transition-all ${
                mainView === 'pnotes' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
              }`}
            >
              Museのミス記録
            </button>
          </div>

          {mainView === 'comments' && (
            <>
          {/* 今日の巡回（v126, Issue #13）: 未見記録を古い順に。保管庫の往復をなくす専用ビュー */}
          <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 px-3.5 py-3" data-testid="muse-dashboard">
            <button
              type="button"
              onClick={() => setDashboardOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
              aria-expanded={dashboardOpen}
              data-testid="muse-dashboard-toggle"
            >
              <span className="text-xs sm:text-sm font-black text-slate-800">
                今日の巡回{dashboardRows.length > 0 ? `（未見 ${dashboardRows.length}件）` : ''}
              </span>
              <span className="text-[11px] font-black text-indigo-600">{dashboardOpen ? '閉じる' : '開く'}</span>
            </button>
            {dashboardOpen && (
              <>
                {dashboardRows.length === 0 ? (
                  <p className="mt-2 text-[11px] sm:text-xs text-slate-500" data-testid="muse-dashboard-empty">
                    今日は対応なし
                  </p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <p className="text-[11px] font-bold text-slate-500" data-testid="muse-dashboard-progress">
                      {dashboardRemaining === 0
                        ? '全部読み終わりました'
                        : `読み終わり ${dashboardRows.length - dashboardRemaining}件 ／ あと ${dashboardRemaining}件`}
                    </p>
                    {dashboardRows.map((row) => {
                      const done = row.hasComment || dashboardCheckedIds.has(row.record.id);
                      const expanded = dashboardExpandedIds.has(row.record.id);
                      return (
                        <div
                          key={row.record.id}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 space-y-1.5"
                          data-testid={`muse-dashboard-row-${row.record.id}`}
                        >
                          <div className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              checked={done}
                              disabled={row.hasComment}
                              onChange={() => toggleDashboardChecked(row.record.id)}
                              className="mt-0.5 w-4 h-4 shrink-0 accent-indigo-600"
                              aria-label="読み終えた"
                              data-testid={`muse-dashboard-check-${row.record.id}`}
                            />
                            <button
                              type="button"
                              onClick={() => toggleDashboardExpanded(row.record.id)}
                              className="flex-1 min-w-0 text-left cursor-pointer"
                              aria-expanded={expanded}
                            >
                              <span className={`block text-xs font-black ${done ? 'text-slate-500' : 'text-slate-700'}`}>
                                {formatDate(row.record.createdAt)}・{kindLabel(row.record.kind)}・全{row.problemIds.length}問
                                {row.hasComment && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px] font-black">
                                    講評あり
                                  </span>
                                )}
                              </span>
                              <span className="mt-1 flex flex-wrap gap-1">
                                {row.mistakeProblemCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-black">
                                    ミス記録あり {row.mistakeProblemCount}問
                                  </span>
                                )}
                                {row.stuckProblemCount > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                                    詰まりメモあり {row.stuckProblemCount}問
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-black">
                                  {expanded ? '閉じる' : '問題を開く'}
                                </span>
                              </span>
                            </button>
                          </div>
                          {expanded && (
                            <div className="space-y-1 pl-6">
                              {row.problemIds.map((pid, pIdx) => {
                                const prob = problemById.get(pid);
                                return (
                                  <div key={pid} className="flex items-center gap-2 rounded-md bg-slate-50 border border-slate-200 px-2 py-1.5">
                                    <span className="flex-1 min-w-0">
                                      <span className="block text-[11px] font-bold text-slate-700 truncate">
                                        第{pIdx + 1}問：{problemTitleById.get(pid) || pid}
                                      </span>
                                      {prob && (
                                        <span className="block text-[10px] font-bold text-slate-500 truncate">
                                          {problemFingerprintLabel(prob)}
                                        </span>
                                      )}
                                    </span>
                                    {onOpenProblem && prob && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenProblem(pid)}
                                        className="shrink-0 px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[10px] font-black cursor-pointer active:scale-95"
                                        data-testid={`muse-dashboard-open-${row.record.id}-${pid}`}
                                      >
                                        解説を開く
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </section>

            </>
          )}

          {mainView === 'patterns' && (
            <>
          {/* パターン一覧（更新式） */}
          <section>
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">いまのミスパターン一覧</h3>
            {patternsDraft === null ? (
              <>
                {patternCards.length > 0 ? (
                  <div className="space-y-2" data-testid="muse-pattern-freshness">
                    {patternCards.map((card, i) => {
                      const open = openPatternIdx.has(i);
                      const preview = (card.action || card.body).replace(/\s+/g, ' ').trim();
                      return (
                        <div
                          key={i}
                          data-testid={`muse-pattern-card-${i}`}
                          className={`rounded-xl border px-3.5 py-3 ${
                            card.stale
                              ? 'bg-slate-50 border-slate-200 opacity-60'
                              : 'bg-white border-indigo-200 shadow-2xs'
                          }`}
                        >
                          <button
                            type="button"
                            data-testid={`muse-pattern-card-toggle-${i}`}
                            aria-expanded={open}
                            onClick={() =>
                              setOpenPatternIdx((prev) => {
                                const next = new Set(prev);
                                if (next.has(i)) next.delete(i);
                                else next.add(i);
                                return next;
                              })
                            }
                            className="w-full text-left cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 flex-wrap">
                              <span className={`${open ? "text-[19px]" : "text-[17px]"} font-black text-slate-900`}>
                                {card.title}
                              </span>
                              {card.count > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-white border border-indigo-100 text-indigo-700 text-[10px] font-black">
                                  {card.lastDateLabel ? `最後 ${card.lastDateLabel}` : '日付なし'} ／ 出現 {card.count}回
                                </span>
                              )}
                              {card.stale && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                                  消す候補
                                </span>
                              )}
                              <span className="ml-auto text-slate-500">
                                {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                              </span>
                            </span>
                            {!open && preview && (
                              <span className="block mt-1.5 text-[15px] font-bold leading-relaxed text-slate-500 truncate">
                                {preview}
                              </span>
                            )}
                          </button>
                          {open && card.body && (
                            <div
                              data-testid={`muse-pattern-card-body-${i}`}
                              className="mt-3.5 space-y-[22px]"
                            >
                              {card.action && (
                                <div
                                  data-testid={`muse-pattern-card-action-${i}`}
                                  className="rounded-r-xl border-l-[5px] border-[#5b4bc4] bg-[#f1efff] px-4 py-3.5"
                                >
                                  <p className="text-[12px] font-black tracking-[0.2em] text-[#5b4bc4]">対策</p>
                                  <div className="mt-1 text-[18px] font-black leading-[1.65] text-[#1c1c28]">
                                    <RenderMarkdown text={card.action} className="space-y-2 font-sans text-[#1c1c28] [&_*]:text-[#1c1c28]" />
                                  </div>
                                </div>
                              )}
                              <div className="space-y-4 px-0.5">
                                {(
                                  [
                                    ['出る場面', card.scene, 'text-[#5b4bc4]'],
                                    ['ミスの形', card.mistakeForm, 'text-[#5b4bc4]'],
                                    ['最新', card.latest, 'text-[#5b4bc4]'],
                                  ] as const
                                )
                                  .filter(([, text]) => text)
                                  .map(([label, text, chip]) => (
                                    <div key={label}>
                                      <p>
                                        <span className={`text-[12px] font-black tracking-[0.2em] ${chip}`}>
                                          {label}
                                        </span>
                                      </p>
                                      <div className="mt-1 text-[16px] leading-[1.7] text-slate-800">
                                        <RenderMarkdown text={text} />
                                      </div>
                                    </div>
                                  ))}
                              </div>
                              {card.restBody && (
                                <div className="text-[14px] leading-[2] text-slate-700">
                                  <RenderMarkdown text={card.restBody} />
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <p className="text-[10px] font-bold text-slate-500">
                      鮮度はパターン一覧の文章中の日付から数えた目安です（14日以上出ていないものが「消す候補」）。
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] sm:text-xs text-slate-500">まだパターンは書かれていません。記録が溜まって、繰り返し出る形が見えたらここに整理されます。</p>
                )}
                <button
                  type="button"
                  onClick={() => setPatternsDraft(doc?.patternsText || '')}
                  className="mt-2 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                >
                  パターン一覧を編集する
                </button>
              </>
            ) : (
              <div className="space-y-2">
                <textarea
                  value={patternsDraft}
                  onChange={(e) => setPatternsDraft(e.target.value)}
                  rows={10}
                  placeholder={'1パターンにつき「出る場面／ミスの形／対策／最新」の4行で書く（1件300字まで）'}
                  className={textareaClass}
                  data-testid="muse-patrol-patterns-input"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onSetPatternsText(patternsDraft);
                      setPatternsDraft(null);
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95"
                  >
                    <Check className="w-3.5 h-3.5" />
                    保存する
                  </button>
                  <button
                    type="button"
                    onClick={() => setPatternsDraft(null)}
                    className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-xs font-black cursor-pointer active:scale-95"
                  >
                    やめる
                  </button>
                </div>
              </div>
            )}
          </section>

            </>
          )}

          {mainView === 'diary' && (
            <>
          {/* 巡回の記録（Muse の日記） */}
          <section>
            {museEntries.length === 0 ? (
              <p className="text-[11px] font-bold text-slate-500 px-1">巡回の記録：まだエントリがありません。</p>
            ) : (
              <>
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">巡回の記録（新しい順）</h3>
            {(
              <div className="space-y-1.5">{museEntries.map(diaryEntryCard)}</div>
            )}
              </>
            )}
          </section>

            </>
          )}

{mainView === 'comments' && (
          <section>
            {commentGroups.length === 0 ? (
              <p className="text-[11px] font-bold text-slate-500 px-1">記録への講評：まだ講評がありません。</p>
            ) : (
              <>
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">記録への講評（記録ごと）</h3>
            {(
              <div className="space-y-4">
                {commentGroups.map((g) => (
                  <div
                    key={g.recordId}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 space-y-2.5"
                    style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' } as React.CSSProperties}
                    data-testid={`muse-comment-group-${g.recordId}`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const willOpen = !openGroupIds.has(g.recordId);
                        setOpenGroupIds((prev) => {
                          const next = new Set(prev);
                          if (next.has(g.recordId)) next.delete(g.recordId);
                          else next.add(g.recordId);
                          return next;
                        });
                        if (willOpen) setLastOpenedGroupId(g.recordId);
                        else setCommentNavOpen(false);
                      }}
                      className="w-full block text-left cursor-pointer"
                      data-testid={`muse-comment-group-toggle-${g.recordId}`}
                      aria-expanded={openGroupIds.has(g.recordId)}
                    >
                      <span className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="inline-flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-black text-slate-700">
                            {g.record ? formatDate(g.record.createdAt) : '（記録が見つかりません）'}
                          </span>
                          {g.record && (
                            <span className="text-[10px] font-black bg-teal-600 text-white px-1.5 py-0.5 rounded">
                              {kindLabel(g.record.kind)}
                            </span>
                          )}
                        </span>
                        <span className="inline-flex items-baseline gap-2">
                          {g.record && (
                            <span className="text-[10px] font-black text-slate-500">全{(g.record.problemIds || []).length}問</span>
                          )}
                          <span className="text-[10px] font-black text-slate-500">
                            講評{g.overall.length + g.byProblem.reduce((n, pg) => n + pg.comments.length, 0)}件
                          </span>
                          <span className="text-[10px] font-black text-indigo-500">
                            {openGroupIds.has(g.recordId) ? '閉じる' : '開く'}
                          </span>
                        </span>
                      </span>
                      {g.record && (g.record.problemIds || []).length > 0 && (
                        <span className="mt-1.5 flex flex-wrap gap-1">
                          {(g.record.problemIds || []).map((pid) => (
                            <span
                              key={pid}
                              className="inline-flex items-center text-[10px] font-bold text-teal-700 bg-teal-50 border border-teal-200 rounded-full px-2 py-0.5 leading-snug"
                            >
                              {problemTitleById.get(pid) || pid}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                    {openGroupIds.has(g.recordId) && (
                    <>
                    {g.overall.length > 0 && (() => {
                      const overallOpen = openCommentProblemKeys.has(`${g.recordId}::__overall`);
                      const overallTitle = commentFoldTitle(g.overall, '回全体への一言');
                      return (
                      <div className="space-y-1.5" data-comment-anchor="overall">
                        <button
                          type="button"
                          onClick={() => toggleCommentProblemCollapse(g.recordId, '__overall')}
                          aria-expanded={overallOpen}
                          data-testid={`muse-comment-overall-collapse-${g.recordId}`}
                          className="w-full flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left cursor-pointer hover:bg-slate-50 active:scale-[0.99]"
                        >
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] font-black leading-snug text-slate-800">{overallTitle}</span>
                            {overallTitle !== '回全体への一言' && (
                              <span className="mt-0.5 block text-[10px] font-bold text-slate-500">回全体への一言</span>
                            )}
                          </span>
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-black text-indigo-600">
                            {overallOpen ? '閉じる' : '開く'}
                            {overallOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                        {overallOpen && g.overall.map(commentCard)}
                      </div>
                      );
                    })()}
                    {g.byProblem.map((pg, pgIdx) => {
                      const problemOpen = openCommentProblemKeys.has(`${g.recordId}::${pg.problemId}`);
                      const foldTitle = commentFoldTitle(pg.comments, pg.title);
                      return (
                      <div key={pg.problemId} className="space-y-1.5" data-testid={`muse-comment-problem-${pg.problemId}`} data-comment-anchor={`problem-${pg.problemId}`}>
                        <button
                          type="button"
                          onClick={() => toggleCommentProblemCollapse(g.recordId, pg.problemId)}
                          aria-expanded={problemOpen}
                          data-testid={`muse-comment-problem-collapse-${g.recordId}-${pg.problemId}`}
                          className="w-full flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left cursor-pointer hover:bg-slate-50 active:scale-[0.99]"
                          title={problemOpen ? 'この問題を畳む（題だけ残ります）' : 'この問題の講評を開く'}
                        >
                          <span className="flex-1 min-w-0">
                            <span className="block text-[13px] font-black leading-snug text-slate-800">{foldTitle}</span>
                            {foldTitle !== pg.title && (
                              <span className="mt-0.5 block text-[10px] font-bold text-slate-500">
                                第{pgIdx + 1}問：{pg.title}
                              </span>
                            )}
                          </span>
                          {pg.comments.length > 1 && (
                            <span className="shrink-0 text-[10px] font-black text-slate-500">講評{pg.comments.length}件</span>
                          )}
                          <span className="shrink-0 inline-flex items-center gap-1 text-[11px] font-black text-indigo-600">
                            {problemOpen ? '閉じる' : '開く'}
                            {problemOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </span>
                        </button>
                        {problemOpen && (
                          <>
                            <div className="flex items-center gap-2 flex-wrap">
                              {onRequestNextAction ? (
                                <button
                                  type="button"
                                  onClick={() => onRequestNextAction(pg.problemId)}
                                  className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                                  data-testid={`muse-comment-problem-link-${pg.problemId}`}
                                >
                                  第{pgIdx + 1}問：{pg.title}（タップで「次にどうする」を開く）
                                </button>
                              ) : (
                                <div className="text-[11px] font-black text-indigo-600">第{pgIdx + 1}問：{pg.title}</div>
                              )}
                            </div>
                            {onOpenVaultPart && (
                              <div>
                                <button
                                  type="button"
                                  onClick={() => onOpenVaultPart(g.recordId, pg.problemId)}
                                  className="text-[10px] font-black bg-white border border-indigo-300 text-indigo-700 px-2 py-1 rounded-lg cursor-pointer active:scale-95"
                                  data-testid={`muse-comment-goto-vault-${g.recordId}-${pg.problemId}`}
                                >
                                  保管庫の添削を見る
                                </button>
                              </div>
                            )}
                            {pg.comments.map(commentCard)}
                            {onRequestNextAction && (
                              <button
                                type="button"
                                onClick={() => onRequestNextAction(pg.problemId)}
                                className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95"
                                data-testid={`muse-comment-next-action-${g.recordId}-${pg.problemId}`}
                              >
                                <NextActionLabel problemId={pg.problemId} />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                      );
                    })}
                    </>
                    )}
                  </div>
                ))}
              </div>
            )}
              </>
            )}
          </section>
          )}

          {mainView === 'pnotes' && (
          <section>
            {problemNoteGroups.length === 0 ? (
              <p className="text-[11px] font-bold text-slate-500 px-1">Museのミス記録：まだ記録がありません。</p>
            ) : (
              <>
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">Museのミス記録（問題ごと）</h3>
            <p className="text-[11px] sm:text-xs text-slate-500 mb-2 leading-relaxed">
              君のミス記録があるかどうかに関係なく、巡回が独自の視点で問題ごとに書く記録です。講評とは別物で、詰まった瞬間の再構成・なぜそうなったか（分からなければ質問）・他のミス記録とのつながり・次はどうする（案）を、添削のように数式も使って書きます。ミス記録タブでも、君の記録と分けて表示されます。
            </p>
            {(
              <div className="space-y-4">
                {problemNoteGroups.map((g) => (
                  <div
                    key={g.problemId}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 space-y-2.5"
                    style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 240px' } as React.CSSProperties}
                    data-testid={`muse-pnote-group-${g.problemId}`}
                  >
                    {(() => {
                      const prob = problemById.get(g.problemId);
                      if (!prob) {
                        return <div className="text-[11px] font-black text-indigo-600">{g.title}</div>;
                      }
                      const isOpen = pnoteProblemOpenIds.has(g.problemId);
                      const fullText = (extractEffectiveProblemText(prob) || prob.problemText || '').trim();
                      return (
                        <div>
                          <button
                            type="button"
                            onClick={() => togglePnoteProblem(g.problemId)}
                            className="w-full flex items-start justify-between gap-2 text-left cursor-pointer"
                            data-testid={`muse-pnote-problem-toggle-${g.problemId}`}
                            aria-expanded={isOpen}
                          >
                            <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-800 leading-relaxed">
                              {renderBoldAndMathInline(problemTextExcerpt(prob))}
                            </span>
                            <span className="shrink-0 text-[11px] font-black text-indigo-600 mt-0.5">
                              {isOpen ? '△ 閉じる' : '▽ 問題文を開く'}
                            </span>
                          </button>
                          {isOpen && (
                            <div className="mt-2" data-testid={`muse-pnote-problem-${g.problemId}`}>
                              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[13px] leading-relaxed text-slate-700">
                                <RenderMarkdown text={fullText} />
                              </div>
                              {onOpenProblem && (
                                <button
                                  type="button"
                                  onClick={() => onOpenProblem(g.problemId)}
                                  className="mt-2 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                                  data-testid={`muse-pnote-open-${g.problemId}`}
                                >
                                  解説を開く
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {g.notes.map(problemNoteCard)}
                  </div>
                ))}
              </div>
            )}
              </>
            )}
          </section>
          )}

{mainView === 'pnotes' && (
            <>
          {/* 君からのコメント */}
          <section className="rounded-xl border border-amber-200 bg-amber-50/50 px-3.5 py-3">
            <h3 className="text-xs sm:text-sm font-black text-slate-800 mb-2">君からのコメント</h3>
            <p className="text-[11px] text-slate-500 mb-2">
              ここに書いたものは「君」の名前で残り、次の巡回で Muse が読みます。巡回への注文（次はここを見てほしい等）もここへ。
            </p>
            <div className="space-y-2">
              <textarea
                value={userDraft}
                onChange={(e) => setUserDraft(e.target.value)}
                rows={3}
                placeholder="Museへのコメントを書く"
                className={textareaClass}
                data-testid="muse-patrol-user-input"
              />
              <button
                type="button"
                disabled={!userDraft.trim()}
                onClick={() => {
                  onAddEntry(userDraft, 'user');
                  setUserDraft('');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-amber-500 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                data-testid="muse-patrol-user-add"
              >
                <Plus className="w-3.5 h-3.5" />
                コメントを追加
              </button>
            </div>
            {userEntries.length > 0 && <div className="mt-3 space-y-3">{userEntries.map((e) => entryCard(e))}</div>}
          </section>

          {/* 巡回書き込みパネル */}
          <section id="muse-patrol-panel" className="scroll-mt-24">
            <FoldBar
              label="巡回の書き込み（作業台）"
              summary={`手順書・一括取り込み・講評と書き込みのフォーム（いま書いている人: ${writer === 'muse' ? 'Muse' : '君'}）`}
              open={workbenchOpen}
              onToggle={() => setWorkbenchOpen((v) => !v)}
              testid="muse-workbench-fold"
            />
            {workbenchOpen && (
            <div className="mt-2 rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 px-3.5 py-3 space-y-4">

            {/* 手順書（内蔵版）: 巡回は毎回これを正として読む。差し替えは一括取り込みから */}
            <div
              className="space-y-2 rounded-xl bg-white/70 border border-indigo-100 px-3 py-2.5"
              data-testid="muse-patrol-instructions"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-black text-slate-600">手順書（巡回用）</span>
                {doc?.instructionsText ? (
                  <span className="text-[11px] font-bold text-slate-500">
                    第{doc.instructionsVersion}版
                    {doc.instructionsUpdatedAt
                      ? ` ・ ${doc.instructionsUpdatedAt.slice(0, 10)} 更新`
                      : ''}
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-slate-500">まだ取り込まれていません</span>
                )}
              </div>
              {doc?.instructionsText ? (
                <>
                  <p className="text-[11px] text-slate-500">
                    巡回は毎回、最初にこれを読む（保存済みスキルより優先）。差し替えは下の一括取り込みで instructionsText を渡す。
                  </p>
                  <button
                    type="button"
                    onClick={() => setInstructionsOpen((v) => !v)}
                    className="px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-700 text-[11px] font-black cursor-pointer active:scale-95"
                    data-testid="muse-patrol-instructions-toggle"
                  >
                    {instructionsOpen ? '全文を閉じる' : '全文を開く'}
                  </button>
                  {instructionsOpen && (
                    <div className="rounded-lg bg-white border border-slate-200 px-3 py-2">
                      <RenderMarkdown text={doc.instructionsText} />
                    </div>
                  )}
                </>
              ) : (
                <p className="text-[11px] text-slate-500">
                  下の一括取り込みで instructionsText を渡すと、ここに手順書の最新版が入り、巡回は次の巡回からそれを読む。
                </p>
              )}
            </div>

            {/* 一括取り込み（v123）: 巡回が用意した JSON をまとめて追加する */}
            <div className="space-y-2 rounded-xl bg-white/70 border border-indigo-100 px-3 py-2.5">
              <label className="block text-[11px] font-black text-slate-600">
                一括取り込み（講評・書き込み・日記・パターン・おすすめ・手順書を JSON でまとめて追加）
              </label>
              <textarea
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setImportPlan(null);
                  setImportDone('');
                }}
                rows={6}
                placeholder='{"recordComments":[{"recordId":"...","problemId":"...","body":"..."}],"problemNotes":[],"diary":"...","recommendations":[]}'
                className={textareaClass}
                data-testid="muse-patrol-import-input"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!importText.trim()}
                  onClick={handleImportCheck}
                  className="px-3.5 py-2 rounded-xl bg-white border border-indigo-300 text-indigo-700 text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                  data-testid="muse-patrol-import-check"
                >
                  内容を確認
                </button>
                {importPlan && importPlanCount(importPlan) > 0 && (
                  <button
                    type="button"
                    onClick={handleImportApply}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95"
                    data-testid="muse-patrol-import-apply"
                  >
                    <Check className="w-3.5 h-3.5" />
                    この内容で取り込む
                  </button>
                )}
              </div>
              {importPlan && (
                <div className="space-y-1 text-[11px] leading-relaxed" data-testid="muse-patrol-import-preview">
                  {importPlan.recordComments.map((c, i) => (
                    <p key={`ic${i}`} className="text-slate-600">
                      講評：
                      {recordById.get(c.recordId) ? recordLabel(recordById.get(c.recordId)!) : c.recordId}
                      {c.problemId ? `／${problemTitleById.get(c.problemId) || c.problemId}` : '／回全体'}
                      {c.related && c.related.length ? `（関連${c.related.length}件）` : ''}
                      {' — '}
                      {c.body.split('\n')[0].slice(0, 40)}
                    </p>
                  ))}
                  {importPlan.problemNotes.map((n, i) => (
                    <p key={`in${i}`} className="text-slate-600">
                      書き込み：{problemTitleById.get(n.problemId) || n.problemId}
                      {' — '}
                      {n.body.split('\n')[0].slice(0, 40)}
                    </p>
                  ))}
                  {importPlan.diaryEntries.map((b, i) => (
                    <p key={`id${i}`} className="text-slate-600">
                      日記：{b.split('\n')[0].slice(0, 40)}
                    </p>
                  ))}
                  {importPlan.patternsText !== undefined && (
                    <p className="text-slate-600">パターン一覧を差し替え（{importPlan.patternsText.length}文字）</p>
                  )}
                  {importPlan.instructionsText !== undefined && (
                    <p className="text-slate-600">
                      手順書を第{(doc?.instructionsVersion || 0) + 1}版に差し替え（{importPlan.instructionsText.length}文字）
                    </p>
                  )}
                  {importPlan.recommendations && (
                    <p className="text-slate-600">
                      おすすめを{importPlan.recommendations.length}問に差し替え：
                      {importPlan.recommendations.map((r) => problemTitleById.get(r.problemId) || r.problemId).join('、')}
                    </p>
                  )}
                  {importPlanCount(importPlan) === 0 && importPlan.errors.length === 0 && (
                    <p className="text-slate-500">取り込める項目がありません。</p>
                  )}
                  {importPlan.errors.map((e, i) => (
                    <p key={`ie${i}`} className="font-bold text-rose-600">
                      {e}
                    </p>
                  ))}
                  {(importPlan.warnings || []).map((w, i) => (
                    <p key={`iw${i}`} className="font-bold text-amber-700" data-testid="muse-patrol-import-warning">
                      ⚠️ {w}
                    </p>
                  ))}
                </div>
              )}
              {importDone && (
                <p className="text-[11px] font-bold text-emerald-700" data-testid="muse-patrol-import-done">
                  {importDone}
                </p>
              )}
            </div>

            {/* Issue下書き（v127, Issue #24）: 巡回中の気づきをその場で下書きに残す */}
            <div className="space-y-2 rounded-xl bg-white/70 border border-indigo-100 px-3 py-2.5" data-testid="muse-issue-drafts">
              <label className="block text-[11px] font-black text-slate-600">
                Issue下書き（アプリの不具合・改善点の気づきを、その場で GitHub Issue 用の下書きに残す）
              </label>
              <input
                value={issueDraftTitle}
                onChange={(e) => setIssueDraftTitle(e.target.value)}
                placeholder="タイトル（[巡回AI] は自動で付きます）"
                className={textareaClass}
                data-testid="muse-issue-draft-title"
              />
              <textarea
                value={issueDraftScene}
                onChange={(e) => setIssueDraftScene(e.target.value)}
                rows={2}
                placeholder="起きた場面（どの画面・何をしていた時か。記録の全文は書かず、IDと日付で指す）"
                className={textareaClass}
                data-testid="muse-issue-draft-scene"
              />
              <textarea
                value={issueDraftRepro}
                onChange={(e) => setIssueDraftRepro(e.target.value)}
                rows={2}
                placeholder="再現条件"
                className={textareaClass}
                data-testid="muse-issue-draft-repro"
              />
              <textarea
                value={issueDraftExpected}
                onChange={(e) => setIssueDraftExpected(e.target.value)}
                rows={2}
                placeholder="期待する挙動"
                className={textareaClass}
                data-testid="muse-issue-draft-expected"
              />
              {issueDraftSimilar && (
                <p className="text-[11px] font-bold text-amber-700" data-testid="muse-issue-draft-duplicate-warning">
                  ⚠️ 似たタイトルの下書きがあります：「{issueDraftSimilar.title}」
                </p>
              )}
              <button
                type="button"
                disabled={!issueDraftTitle.trim() || !onAddIssueDraft}
                onClick={() => {
                  onAddIssueDraft?.(
                    {
                      title: issueDraftTitle,
                      scene: issueDraftScene,
                      repro: issueDraftRepro,
                      expected: issueDraftExpected,
                    },
                    writer
                  );
                  setIssueDraftTitle('');
                  setIssueDraftScene('');
                  setIssueDraftRepro('');
                  setIssueDraftExpected('');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                data-testid="muse-issue-draft-add"
              >
                <Plus className="w-3.5 h-3.5" />
                下書きを残す
              </button>
              {(doc?.issueDrafts || []).length > 0 && (
                <div className="space-y-1.5">
                  {(doc?.issueDrafts || []).map((d) => (
                    <div
                      key={d.id}
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 space-y-1"
                      data-testid={`muse-issue-draft-item-${d.id}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-700 truncate">{d.title}</span>
                        <span className="text-[10px] font-bold text-slate-500 shrink-0">{formatDate(d.createdAt)}</span>
                      </div>
                      {(d.scene || d.repro || d.expected) && (
                        <p className="text-[11px] font-bold text-slate-500 truncate">
                          {[d.scene, d.repro, d.expected].filter(Boolean).join(' ／ ')}
                        </p>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const md = buildIssueDraftMarkdown(d);
                            if (navigator.clipboard?.writeText) {
                              void navigator.clipboard.writeText(md).catch(() => {});
                            }
                            setIssueDraftCopiedId(d.id);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-indigo-300 text-indigo-700 text-[11px] font-black cursor-pointer active:scale-95"
                          data-testid={`muse-issue-draft-copy-${d.id}`}
                        >
                          {issueDraftCopiedId === d.id ? 'コピーしました' : 'コピー（GitHub用）'}
                        </button>
                        {deleteButton(`issuedraft-${d.id}`, () => onDeleteIssueDraft?.(d.id))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 巡回ログ（v127, Issue #25）: 異常があった回だけ自動で残る */}
            {(doc?.patrolHealthLogs || []).length > 0 && (
              <div className="space-y-1.5 rounded-xl bg-white/70 border border-indigo-100 px-3 py-2.5" data-testid="muse-patrol-health-logs">
                <button
                  type="button"
                  onClick={() => setHealthLogsOpen((v) => !v)}
                  className="text-[11px] font-black text-slate-600 cursor-pointer"
                  data-testid="muse-patrol-health-logs-toggle"
                >
                  巡回ログ（異常のみ・{(doc?.patrolHealthLogs || []).length}件）{healthLogsOpen ? ' ▲' : ' ▼'}
                </button>
                {healthLogsOpen && (
                  <div className="space-y-1">
                    {[...(doc?.patrolHealthLogs || [])].reverse().map((h) => (
                      <p key={h.id} className="text-[11px] font-bold text-slate-600">
                        {formatDate(h.endedAt || h.createdAt)}：{h.note || '異常あり'}
                        （送信試行{h.pushAttempts}回・変更{h.changeCount}件・未対応{h.inboxRemaining}件・未見{h.unseenRemaining}件）
                      </p>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label className="block text-[11px] font-black text-slate-600">日記エントリを追加</label>
              <textarea
                value={entryDraft}
                onChange={(e) => setEntryDraft(e.target.value)}
                rows={5}
                placeholder="今日見た記録の範囲と気づいたことを書く（長さは自由。数式も使える）"
                className={textareaClass}
                data-testid="muse-patrol-entry-input"
              />
              <button
                type="button"
                disabled={!entryDraft.trim()}
                onClick={() => {
                  onAddEntry(entryDraft, writer);
                  setEntryDraft('');
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                エントリを追加
              </button>
            </div>

            <div className="flex bg-white border border-slate-200 rounded-xl p-1" role="tablist" aria-label="巡回書き込みパネルのフォーム切り替え">
              <button
                type="button"
                role="tab"
                aria-selected={lowerView === 'comments'}
                onClick={() => setLowerView('comments')}
                data-testid="muse-patrol-form-comments"
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                  lowerView === 'comments' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                講評を書く
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={lowerView === 'problemNotes'}
                onClick={() => setLowerView('problemNotes')}
                data-testid="muse-patrol-form-pnotes"
                className={`flex-1 py-1.5 rounded-lg text-[11px] font-extrabold cursor-pointer transition-all ${
                  lowerView === 'problemNotes' ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                Museのミス記録を書く
              </button>
            </div>

            {lowerView === 'comments' && (
            <div className="space-y-2">
              <label className="block text-[11px] font-black text-slate-600">
                記録への講評を追加（問題ごとに書く。長さは自由、数式も使える）
              </label>
              <select
                value={commentRecordId}
                onChange={(e) => {
                  setCommentRecordId(e.target.value);
                  setCommentProblemId('');
                  setCommentVerified(false);
                }}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm text-slate-800"
                data-testid="muse-patrol-comment-record-select"
              >
                <option value="">対象の記録を選ぶ</option>
                {sortedRecords.slice(0, 40).map((r) => (
                  <option key={r.id} value={r.id}>
                    {recordLabel(r)}
                  </option>
                ))}
              </select>
              <select
                value={commentProblemId}
                onChange={(e) => {
                  setCommentProblemId(e.target.value);
                  setCommentVerified(false);
                }}
                disabled={!commentRecordId}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm text-slate-800 disabled:opacity-40"
                data-testid="muse-patrol-comment-problem-select"
              >
                <option value="">回全体への一言</option>
                {Array.from(
                  new Set(
                    (recordById.get(commentRecordId)?.problemIds || []).filter(Boolean)
                  )
                ).map((pid) => (
                  <option key={pid} value={pid}>
                    {problemOptionLabel(pid)}
                  </option>
                ))}
              </select>
              {commentProblemId && problemById.get(commentProblemId) && (
                <div className="space-y-1.5" data-testid="muse-patrol-comment-verify-box">
                  <ProblemStatementPreview
                    problem={problemById.get(commentProblemId)!}
                    testId="muse-patrol-comment-preview"
                  />
                  <label className="flex items-center gap-2 text-[11px] font-black text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={commentVerified}
                      onChange={(e) => setCommentVerified(e.target.checked)}
                      className="w-4 h-4 accent-indigo-600"
                      data-testid="muse-patrol-comment-verify"
                    />
                    問題文が材料と一致している
                  </label>
                </div>
              )}
              <textarea
                value={commentDraft}
                onChange={(e) => setCommentDraft(e.target.value)}
                rows={4}
                placeholder={
                  commentProblemId
                    ? '何が起きたかを具体的に、場面から書く。過去とのつながり／変化／ミス記録に残すべき箇所。理由が記録から分からなければ、推測せず質問として書く。次はどうするは「案」として書く'
                    : '回全体への講評を書く'
                }
                className={textareaClass}
                data-testid="muse-patrol-comment-input"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setCommentDraft('')}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                  data-testid="muse-patrol-comment-clear-scaffold"
                >
                  空に戻す（型を消す）
                </button>
                <button
                  type="button"
                  onClick={() => setCommentDraft(COMMENT_BODY_SCAFFOLD)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                  data-testid="muse-patrol-comment-restore-scaffold"
                >
                  型を入れ直す
                </button>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 space-y-2">
                <div className="text-[11px] font-black text-slate-600">関連（過去の記録・問題へのリンク。触れたら必ず付ける）</div>
                {commentRelated.map((rel, relIdx) => (
                  <div key={relIdx} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-600">
                      {recordById.get(rel.recordId) ? `${formatDate(recordById.get(rel.recordId)!.createdAt)}の記録` : rel.recordId}
                      {rel.problemId ? (rel.problemTitle ? `：${rel.problemTitle}（${rel.problemId}）` : `：${rel.problemId}`) : '（記録全体）'}
                      {rel.note ? ` — ${rel.note}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCommentRelated((prev) => prev.filter((_, i) => i !== relIdx))}
                      className="text-rose-500 font-black cursor-pointer"
                      data-testid={`muse-patrol-comment-related-remove-${relIdx}`}
                    >
                      外す
                    </button>
                  </div>
                ))}
                <select
                  value={relRecordId}
                  onChange={(e) => {
                    setRelRecordId(e.target.value);
                    setRelProblemId('');
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm text-slate-800"
                  data-testid="muse-patrol-comment-related-record"
                >
                  <option value="">関連づける記録を選ぶ</option>
                  {sortedRecords.slice(0, 40).map((r) => (
                    <option key={r.id} value={r.id}>
                      {recordLabel(r)}
                    </option>
                  ))}
                </select>
                <select
                  value={relProblemId}
                  onChange={(e) => setRelProblemId(e.target.value)}
                  disabled={!relRecordId}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm text-slate-800 disabled:opacity-40"
                  data-testid="muse-patrol-comment-related-problem"
                >
                  <option value="">記録全体</option>
                  {Array.from(new Set((recordById.get(relRecordId)?.problemIds || []).filter(Boolean))).map((pid) => (
                    <option key={pid} value={pid}>
                      {problemOptionLabel(pid)}
                    </option>
                  ))}
                </select>
                <input
                  value={relNote}
                  onChange={(e) => setRelNote(e.target.value)}
                  placeholder="何が同じか・どう繋がるか（任意）"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm text-slate-800"
                  data-testid="muse-patrol-comment-related-note"
                />
                <button
                  type="button"
                  disabled={!relRecordId}
                  onClick={() => {
                    setCommentRelated((prev) => [
                      ...prev,
                      {
                        recordId: relRecordId,
                        ...(relProblemId
                          ? { problemId: relProblemId, problemTitle: problemTitleById.get(relProblemId) || '' }
                          : {}),
                        ...(relNote.trim() ? { note: relNote.trim() } : {}),
                      },
                    ]);
                    setRelRecordId('');
                    setRelProblemId('');
                    setRelNote('');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white border border-indigo-300 text-indigo-700 text-[11px] font-black cursor-pointer active:scale-95 disabled:opacity-40"
                  data-testid="muse-patrol-comment-related-add"
                >
                  関連を追加
                </button>
              </div>
              <button
                type="button"
                disabled={
                  !commentRecordId ||
                  !commentDraft.trim() ||
                  commentDraft.trim() === COMMENT_BODY_SCAFFOLD.trim() ||
                  (!!commentProblemId && !commentVerified)
                }
                onClick={() => {
                  onAddRecordComment(
                    commentRecordId,
                    commentDraft,
                    writer,
                    commentProblemId
                      ? {
                          problemId: commentProblemId,
                          problemTitle: problemTitleById.get(commentProblemId) || '',
                        }
                      : undefined,
                    commentRelated.length > 0 ? commentRelated : undefined
                  );
                  setCommentDraft(COMMENT_BODY_SCAFFOLD);
                  setCommentRelated([]);
                  setCommentVerified(false);
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                data-testid="muse-patrol-comment-add"
              >
                <Plus className="w-3.5 h-3.5" />
                講評を追加
              </button>
            </div>
            )}

            {lowerView === 'problemNotes' && (
            <div className="space-y-2">
              <label className="block text-[11px] font-black text-slate-600">
                Museのミス記録を追加（問題ごと。長さは自由、数式も使える）
              </label>
              <input
                value={pnoteSearch}
                onChange={(e) => setPnoteSearch(e.target.value)}
                placeholder="問題を検索して選ぶ（タイトル・問題文・ID）"
                className={textareaClass}
                data-testid="muse-patrol-pnote-search"
              />
              {pnoteSearchResults.length > 0 && (
                <div className="space-y-1">
                  {pnoteSearchResults.map((p) => (
                    <ProblemCandidateButton
                      key={p.id}
                      problem={p}
                      title={problemTitleById.get(p.id) || ''}
                      sameTitleCount={sameTitleCountFor(p)}
                      onPick={() => {
                        setPnoteProblemId(p.id);
                        setPnoteSearch('');
                        setPnoteVerified(false);
                      }}
                      testId={`muse-patrol-pnote-add-${p.id}`}
                    />
                  ))}
                </div>
              )}
              {pnoteProblemId && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-white border border-indigo-200 px-3 py-2">
                    <span className="text-xs font-black text-slate-700 truncate">
                      対象：{problemTitleById.get(pnoteProblemId) ? `${problemTitleById.get(pnoteProblemId)}（${pnoteProblemId}）` : pnoteProblemId}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPnoteProblemId('');
                        setPnoteVerified(false);
                      }}
                      className="text-[11px] font-black text-rose-500 cursor-pointer shrink-0"
                    >
                      外す
                    </button>
                  </div>
                  {problemById.get(pnoteProblemId) && (
                    <div data-testid="muse-patrol-pnote-verify-box">
                      <ProblemStatementPreview
                        problem={problemById.get(pnoteProblemId)!}
                        testId="muse-patrol-pnote-preview"
                      />
                      <label className="mt-1.5 flex items-center gap-2 text-[11px] font-black text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={pnoteVerified}
                          onChange={(e) => setPnoteVerified(e.target.checked)}
                          className="w-4 h-4 accent-indigo-600"
                          data-testid="muse-patrol-pnote-verify"
                        />
                        問題文が材料と一致している
                      </label>
                    </div>
                  )}
                </div>
              )}
              <textarea
                value={pnoteDraft}
                onChange={(e) => setPnoteDraft(e.target.value)}
                rows={8}
                placeholder="詰まった瞬間の再構成／なぜそうなったか（分からなければ質問として書く）／他のミス記録とのつながり／次はどうする（案）。添削のように見出しや数式を使ってよい"
                className={textareaClass}
                data-testid="muse-patrol-pnote-input"
              />
              <button
                type="button"
                disabled={!pnoteProblemId || !pnoteDraft.trim() || !pnoteVerified}
                onClick={() => {
                  onAddProblemNote(pnoteProblemId, pnoteDraft, writer, problemTitleById.get(pnoteProblemId) || '');
                  setPnoteDraft('');
                  setPnoteVerified(false);
                }}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                data-testid="muse-patrol-pnote-submit"
              >
                <Plus className="w-3.5 h-3.5" />
                書き込みを追加
              </button>
            </div>
            )}

            <div className="space-y-2">
              <label className="block text-[11px] font-black text-slate-600">
                次のおすすめを入れ替える（最大5問：全部、弱点に刺さる問題から選ぶ）
              </label>
              {recDraft === null ? (
                <button
                  type="button"
                  onClick={() =>
                    setRecDraft(
                      (doc?.recommendations || []).map((r) => ({
                        ...r,
                        related: (r.related || []).map((x) => ({ ...x })),
                      }))
                    )
                  }
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                  data-testid="muse-patrol-rec-edit-open"
                >
                  おすすめを編集する（現在 {(doc?.recommendations || []).length}問）
                </button>
              ) : (
                <div className="space-y-2">
                  <input
                    value={recSearch}
                    onChange={(e) => setRecSearch(e.target.value)}
                    placeholder="問題を検索して追加（タイトル・問題文・ID）"
                    className={textareaClass}
                    data-testid="muse-patrol-rec-search"
                  />
                  {recSearchExcludedSolvedCount > 0 && (
                    <p className="text-[11px] font-bold text-slate-500" data-testid="muse-patrol-rec-solved-excluded">
                      解いた記録あり {recSearchExcludedSolvedCount}件を候補から除外
                    </p>
                  )}
                  {recSearchResults.length > 0 && (
                    <div className="space-y-1">
                      {recSearchResults.map((p) => (
                        <ProblemCandidateButton
                          key={p.id}
                          problem={p}
                          title={problemTitleById.get(p.id) || ''}
                          sameTitleCount={sameTitleCountFor(p)}
                          disabled={recDraft.length >= 5}
                          badge={carryoverUndoneIds.has(p.id) ? '前回の未消化（残せるのはあと1回）' : undefined}
                          onPick={() =>
                            setRecDraft([
                              ...recDraft,
                              {
                                problemId: p.id,
                                problemTitle: problemTitleById.get(p.id) || '',
                                reason: '',
                                kind: 'weakness',
                                related: [],
                                createdAt: '',
                              },
                            ])
                          }
                          testId={`muse-patrol-rec-add-${p.id}`}
                        />
                      ))}
                    </div>
                  )}
                  {recFieldCounts && recDraft.length > 0 && (
                    <div className="space-y-0.5" data-testid="muse-patrol-rec-field-counts">
                      <p className="text-[11px] font-bold text-slate-500">
                        分野の内訳：
                        {recFieldCounts.counts.map((c) => `${c.field} ${c.count}問`).join(' ／ ')}
                      </p>
                      {recFieldCounts.overFields.length > 0 && (
                        <p className="text-[11px] font-black text-amber-700" data-testid="muse-patrol-rec-field-warning">
                          ⚠️ 同じ分野が3問以上あります（{recFieldCounts.overFields.join('、')}）。同じ分野は2問までが決まりです
                        </p>
                      )}
                    </div>
                  )}
                  {recDraft.map((r, i) => (
                    <div key={r.problemId} className="rounded-lg bg-white border border-slate-200 px-2.5 py-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-black text-slate-700 truncate">
                            {problemTitleById.get(r.problemId) || r.problemTitle || r.problemId}
                          </span>
                          {carryoverUndoneIds.has(r.problemId) && (
                            <span
                              className="shrink-0 px-1.5 py-0.5 rounded-full bg-indigo-100 text-indigo-700 text-[10px] font-black"
                              data-testid={`muse-patrol-rec-carryover-${r.problemId}`}
                            >
                              前回の未消化（残せるのはあと1回）
                            </span>
                          )}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          {problemById.get(r.problemId) && (
                            <button
                              type="button"
                              onClick={() =>
                                setRecPreviewProblemId((prev) => (prev === r.problemId ? '' : r.problemId))
                              }
                              className="text-[11px] font-black text-indigo-600 cursor-pointer"
                              data-testid={`muse-patrol-rec-preview-toggle-${r.problemId}`}
                            >
                              {recPreviewProblemId === r.problemId ? '問題文を閉じる' : '問題文を確認'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setRecDraft(recDraft.filter((_, j) => j !== i))}
                            className="text-[11px] font-black text-rose-500 cursor-pointer"
                          >
                            外す
                          </button>
                        </span>
                      </div>
                      {problemById.get(r.problemId) && (
                        <div className="text-[10px] font-bold text-slate-500 truncate">
                          {problemFingerprintLabel(problemById.get(r.problemId)!)}
                        </div>
                      )}
                      {recPreviewProblemId === r.problemId && problemById.get(r.problemId) && (
                        <ProblemStatementPreview
                          problem={problemById.get(r.problemId)!}
                          testId={`muse-patrol-rec-preview-${r.problemId}`}
                        />
                      )}
                      <div className="flex gap-2">
                        <select
                          value={r.kind}
                          onChange={(e) =>
                            setRecDraft(
                              recDraft.map((x, j) =>
                                j === i
                                  ? { ...x, kind: e.target.value === 'similar' ? 'similar' : 'weakness' }
                                  : x
                              )
                            )
                          }
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[16px] sm:text-xs text-slate-700"
                          data-testid={`muse-patrol-rec-kind-${r.problemId}`}
                        >
                          <option value="weakness">弱点</option>
                          <option value="similar">類題</option>
                        </select>
                        <input
                          value={r.reason}
                          onChange={(e) =>
                            setRecDraft(recDraft.map((x, j) => (j === i ? { ...x, reason: e.target.value } : x)))
                          }
                          placeholder="理由を1行で"
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[16px] sm:text-xs text-slate-700"
                          data-testid={`muse-patrol-rec-reason-${r.problemId}`}
                        />
                      </div>
                      <input
                        value={r.displayTitle || ''}
                        onChange={(e) =>
                          setRecDraft(recDraft.map((x, j) => (j === i ? { ...x, displayTitle: e.target.value } : x)))
                        }
                        placeholder="テーマ：どういう問題か一言で（例：過不足を見抜く反応計算）"
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[16px] sm:text-xs text-slate-700"
                        data-testid={`muse-patrol-rec-theme-${r.problemId}`}
                      />
                      {(r.displayTitle || '').trim() &&
                        (r.reason || '').trim() &&
                        textSimilarity(r.displayTitle || '', r.reason || '') >=
                          REC_THEME_REASON_SIMILARITY_THRESHOLD && (
                          <p
                            className="text-[11px] font-black text-amber-700"
                            data-testid={`muse-patrol-rec-similar-${r.problemId}`}
                          >
                            ⚠️ テーマと理由が似すぎています（テーマは問題の内容だけ、理由は弱点への刺さり方を書く）
                          </p>
                        )}
                      <div className="space-y-1">
                        <div className="text-[10px] font-black text-slate-500">関連（選んだ根拠・複数可）</div>
                        {(r.related || []).map((rel) => (
                          <div key={rel.problemId} className="flex items-center gap-1.5">
                            <span className="text-[11px] font-extrabold text-slate-600 truncate max-w-[40%]">
                              {problemTitleById.get(rel.problemId) || rel.problemTitle ? `${problemTitleById.get(rel.problemId) || rel.problemTitle}（${rel.problemId}）` : rel.problemId}
                            </span>
                            <input
                              value={rel.note}
                              onChange={(e) =>
                                setRecDraft(
                                  recDraft.map((x, j) =>
                                    j === i
                                      ? {
                                          ...x,
                                          related: (x.related || []).map((y) =>
                                            y.problemId === rel.problemId ? { ...y, note: e.target.value } : y
                                          ),
                                        }
                                      : x
                                  )
                                )
                              }
                              placeholder="根拠（例：11/24メモ演習・数え上げの漏れ）"
                              className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[16px] sm:text-[11px] text-slate-700"
                              data-testid={`muse-patrol-rec-related-note-${r.problemId}-${rel.problemId}`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setRecDraft(
                                  recDraft.map((x, j) =>
                                    j === i
                                      ? { ...x, related: (x.related || []).filter((y) => y.problemId !== rel.problemId) }
                                      : x
                                  )
                                )
                              }
                              className="text-[11px] font-black text-rose-500 cursor-pointer shrink-0"
                            >
                              外す
                            </button>
                          </div>
                        ))}
                        <input
                          value={relatedSearch[r.problemId] || ''}
                          onChange={(e) => setRelatedSearch({ ...relatedSearch, [r.problemId]: e.target.value })}
                          placeholder="関連する問題を検索して追加"
                          className="w-full rounded-lg border border-dashed border-slate-300 bg-white px-2 py-1 text-[16px] sm:text-[11px] text-slate-700"
                          data-testid={`muse-patrol-rec-related-search-${r.problemId}`}
                        />
                        {(relatedSearch[r.problemId] || '').trim() &&
                          problems
                            .filter((p) => p.id !== r.problemId && !(r.related || []).some((y) => y.problemId === p.id))
                            .filter((p) => {
                              const q = (relatedSearch[r.problemId] || '').trim().toLowerCase();
                              const title = (problemTitleById.get(p.id) || '').toLowerCase();
                              return title.includes(q) || p.id.toLowerCase().includes(q) || (p.problemText || '').toLowerCase().includes(q);
                            })
                            .slice(0, 5)
                            .map((p) => (
                              <ProblemCandidateButton
                                key={p.id}
                                problem={p}
                                title={problemTitleById.get(p.id) || ''}
                                sameTitleCount={sameTitleCountFor(p)}
                                onPick={() =>
                                  setRecDraft(
                                    recDraft.map((x, j) =>
                                      j === i
                                        ? {
                                            ...x,
                                            related: [
                                              ...(x.related || []),
                                              { problemId: p.id, problemTitle: problemTitleById.get(p.id) || '', note: '' },
                                            ],
                                          }
                                        : x
                                    )
                                  )
                                }
                                testId={`muse-patrol-rec-related-add-${r.problemId}-${p.id}`}
                              />
                            ))}
                      </div>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSetRecommendations(
                          recDraft.map((r) => ({
                            problemId: r.problemId,
                            problemTitle: r.problemTitle,
                            displayTitle: (r.displayTitle || '').trim() || undefined,
                            reason: r.reason,
                            kind: r.kind,
                            related: (r.related || []).map((x) => ({
                              problemId: x.problemId,
                              problemTitle: x.problemTitle,
                              note: x.note,
                            })),
                          }))
                        );
                        setRecDraft(null);
                        setRecSearch('');
                      }}
                      className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95"
                      data-testid="muse-patrol-rec-save"
                    >
                      <Check className="w-3.5 h-3.5" />
                      おすすめを保存（入れ替え）
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRecDraft(null);
                        setRecSearch('');
                      }}
                      className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-xs font-black cursor-pointer active:scale-95"
                    >
                      やめる
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <button
                type="button"
                disabled={unseenCount === 0}
                onClick={() => onMarkPatrolDone(newestRecordAt)}
                className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-white border border-indigo-300 text-indigo-700 text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                data-testid="muse-patrol-mark-done-button"
              >
                <Check className="w-3.5 h-3.5" />
                巡回を記録する（見た印を最新まで進める）
              </button>
              <p className="text-[11px] text-slate-500">
                講評とエントリを書き終えたら最後に押す。まだ見ていない記録が0件の時は押せません（新しい記録が無い日は何も書かず、印も進めません）。
              </p>
            </div>
            </div>
            )}
          </section>
            </>
          )}

          {mainView === 'talk' && (
            <>
          {/* Museとのトーク（個別の問題ではなく、全体の話・相談用） */}
          {(() => {
            const talkAll = doc?.talkMessages || [];
            const talkWaiting = talkAll.length > 0 && talkAll[talkAll.length - 1].author === 'user';
            const talkHidden = talkShowOlder ? 0 : Math.max(0, talkAll.length - 20);
            const talkVisible = talkAll.slice(talkHidden);
            return (
              <section id="muse-talk-section" className="rounded-xl border border-indigo-200 bg-indigo-50/40 px-3.5 py-3 scroll-mt-24" data-testid="muse-talk-section">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-xs sm:text-sm font-black text-slate-800">Museとのトーク</h3>
                  {talkWaiting && (
                    <span className="text-[10px] font-black text-amber-700 border border-amber-400 rounded-full px-2 py-0.5" data-testid="muse-talk-waiting">
                      返信待ち
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mb-2">
                  個別の問題ではなく、全体の相談・質問のための場所です。返事は次の巡回の時に付きます。急ぐ時は「Museを呼ぶ」からチャットを開いて声をかけてください。
                </p>
                <a
                  href="https://muse.ai"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95 mb-3"
                  data-testid="muse-talk-call"
                >
                  Museを呼ぶ（チャットを別タブで開く）
                </a>
                {talkAll.length === 0 ? (
                  <p className="text-[11px] sm:text-xs text-slate-500">まだやり取りがありません。</p>
                ) : (
                  <div className="space-y-2">
                    {talkHidden > 0 && (
                      <button
                        type="button"
                        onClick={() => setTalkShowOlder(true)}
                        className="w-full px-3 py-2 rounded-xl bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                        data-testid="muse-talk-show-older"
                      >
                        前のやり取りを開く（あと{talkHidden}件）
                      </button>
                    )}
                    {talkVisible.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-xl border px-3.5 py-3 ${m.author === 'user' ? 'border-amber-300 bg-amber-50/60' : 'border-indigo-200 bg-white'}`}
                        data-testid={`muse-talk-msg-${m.id}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="inline-flex items-center gap-2">
                            <AuthorBadge author={m.author} />
                            <span className="text-[11px] font-black text-slate-500">{formatDate(m.createdAt)}</span>
                          </span>
                          {m.author === writer && deleteButton(m.id, () => onDeleteTalkMessage(m.id))}
                        </div>
                        {m.problemId && (
                          <button
                            type="button"
                            onClick={() => onOpenProblem?.(m.problemId as string)}
                            className="mb-1.5 px-2 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 text-[10px] font-black cursor-pointer active:scale-95"
                            data-testid={`muse-talk-problem-${m.id}`}
                          >
                            問題：{problemTitleById.get(m.problemId) || m.problemTitle || m.problemId}
                          </button>
                        )}
                        <CollapsibleMarkdown text={m.body} className="text-[15px] leading-[1.9]" testIdPrefix={`muse-talk-body-${m.id}`} />
                      </div>
                    ))}
                  </div>
                )}
                <div className="mt-3 space-y-2">
                  <textarea
                    value={talkDraft}
                    onChange={(e) => setTalkDraft(e.target.value)}
                    rows={3}
                    placeholder="全体の相談・質問を書く"
                    className={textareaClass}
                    data-testid="muse-talk-input"
                  />
                  <button
                    type="button"
                    disabled={!talkDraft.trim()}
                    onClick={() => {
                      onAddTalkMessage(talkDraft, writer);
                      setTalkDraft('');
                    }}
                    className="inline-flex items-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer active:scale-95 disabled:opacity-40"
                    data-testid="muse-talk-send"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    送る（{writer === 'muse' ? 'Muse' : '君'}として）
                  </button>
                </div>
              </section>
            );
          })()}
            </>
          )}

          {mainView === 'comments' && (() => {
            // 浮きボタンの対象は「開いている回」のうち最後に開いた回（保管庫と同じ）
            const activeGroupId =
              lastOpenedGroupId && openGroupIds.has(lastOpenedGroupId)
                ? lastOpenedGroupId
                : openGroupIds.size > 0
                  ? [...openGroupIds][openGroupIds.size - 1]
                  : null;
            const activeGroup = activeGroupId
              ? commentGroups.find((g) => g.recordId === activeGroupId)
              : undefined;
            if (!activeGroup) return null;
            return (
            <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40 flex flex-col items-end gap-2">
              <div className="relative">
                <button
                  type="button"
                  data-testid="muse-comment-nav-btn"
                  onClick={() => setCommentNavOpen((v) => !v)}
                  className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-indigo-500 hover:bg-indigo-600 text-white border border-indigo-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer"
                  title="講評内を移動（開いている回の中）"
                  aria-label="講評内を移動"
                  aria-expanded={commentNavOpen}
                >
                  {commentNavOpen ? <X className="w-5 h-5 sm:w-6 sm:h-6" /> : <List className="w-5 h-5 sm:w-6 sm:h-6" />}
                </button>
                {commentNavOpen && (
                  <div
                    data-testid="muse-comment-nav-panel"
                    className="absolute right-[calc(100%+10px)] bottom-0 z-50 w-72 max-w-[78vw] max-h-[62vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2"
                  >
                    <div className="px-2 pt-1.5 pb-1 text-[10px] font-extrabold text-slate-500">
                      講評内を移動（タップでジャンプ）
                    </div>
                    <div className="px-2 pb-1 text-[10px] font-bold text-slate-500" data-testid="muse-comment-nav-target">
                      {activeGroup.record ? `${formatDate(activeGroup.record.createdAt)}の回が対象です` : '開いている回が対象です'}
                    </div>
                    <button
                      type="button"
                      data-testid="muse-comment-nav-top"
                      onClick={() => jumpWithinCommentGroup(activeGroup.recordId, null)}
                      className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
                    >
                      <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-700 truncate">記録の先頭</span>
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                    </button>
                    {activeGroup.overall.length > 0 && (
                      <button
                        type="button"
                        data-testid="muse-comment-nav-item-overall"
                        onClick={() => jumpWithinCommentGroup(activeGroup.recordId, 'overall')}
                        className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
                      >
                        <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-700 truncate">回全体への一言</span>
                        <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                      </button>
                    )}
                    {activeGroup.byProblem.map((pg, pgIdx) =>
                      pg.comments.length > 0 ? (
                        <button
                          key={pg.problemId}
                          type="button"
                          data-testid={`muse-comment-nav-item-problem-${pg.problemId}`}
                          onClick={() => jumpWithinCommentGroup(activeGroup.recordId, `problem-${pg.problemId}`)}
                          className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
                        >
                          <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-700 truncate">
                            第{pgIdx + 1}問: {pg.title}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                        </button>
                      ) : null
                    )}
                  </div>
                )}
              </div>
              <button
                type="button"
                data-testid="muse-comment-floating-close"
                onClick={() => closeCommentGroupAndReturn(activeGroup.recordId)}
                className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-indigo-600 text-white text-xs font-black shadow-lg shadow-indigo-600/25 hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer"
              >
                <X className="w-4 h-4" />
                閉じる
              </button>
            </div>
            );
          })()}

        </div>
      </div>
      {onOpenProblem && (
        <ProblemPeekModal
          problem={peekProblem}
          onClose={() => setPeekProblemId(null)}
          onOpenProblem={onOpenProblem}
        />
      )}
    </div>
  );
};

export default MuseNoteTab;
