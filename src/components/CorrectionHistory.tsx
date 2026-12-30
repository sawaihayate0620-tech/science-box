/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, ChevronUp, ClipboardCheck, ListPlus, ExternalLink, FileText, Image as ImageIcon, List, Loader2, Maximize2, RefreshCw, Trash2, X } from 'lucide-react';
import { ChatMessage, CorrectionMediaRef, CorrectionRecord, FilePayload, MathProblem } from '../types';
import { RenderMarkdown } from '../lib/math';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import CorrectionQASection from './CorrectionQASection';
import {
  CORRECTION_RECORD_QUESTION_TEMPLATES,
  CORRECTION_SECTION_QUESTION_TEMPLATES,
  generateCorrectionRecordAiPrompt,
  generateCorrectionSectionAiPrompt,
} from '../lib/externalAiChatUtils';
import { getExamSectionParts } from '../lib/examSetUtils';
import {
  loadPatrolWriter,
  museCommentProblemKey,
  type MusePatrolRecordComment,
  type MusePatrolReply,
  type MuseRelatedCommentPlacement,
} from '../lib/musePatrol';
import {
  CollapsibleMarkdown,
  splitCommentHeadline,
  CommentHeadlineBlock,
} from './CollapsibleMarkdown';
import { NextActionLabel } from './NextActionLabel';
import VaultPhotoFullscreen from './VaultPhotoFullscreen';
import {
  correctionPhotoLoadErrorMessage,
  type CorrectionPhotoLoadResult,
} from '../lib/correctionStorage';

interface CorrectionHistoryProps {
  records: CorrectionRecord[];
  problems: MathProblem[];
  /** 写真のオンデマンド読み込み（ローカル→Gist の順。失敗理由も返る。v315） */
  onLoadPhotos: (record: CorrectionRecord) => Promise<CorrectionPhotoLoadResult>;
  /** 問題タイトルをタップした時にその問題を開く（任意） */
  onOpenProblem?: (problemId: string) => void;
  /** その問題の「次にどうする？」窓を開く（任意）。両保管庫共通の入口（v185〜） */
  onNextAction?: (problemId: string) => void;
  /** 「取り込み直す」: そのレコードを上書きする再取り込みモーダルを開く（任意） */
  onReimport?: (record: CorrectionRecord) => void;
  /** 「削除」: そのレコードを削除する（確認はこのコンポーネント内で2段階で行う） */
  onDelete?: (record: CorrectionRecord) => void;
  /** Q&Aログの追加・編集・削除時に、更新後のレコード全体を保存する（任意） */
  onUpdateRecord?: (record: CorrectionRecord) => void;
  /** 写真を1枚だけ削除する（実データの書き換え込み）。成功したら true を返す（任意） */
  onDeletePhoto?: (record: CorrectionRecord, photoIndex: number) => Promise<boolean>;
  /** 分けて保存した対のレコードを開く（本番→メモの保管庫 / メモ→本番保管庫）（任意） */
  onOpenLinkedRecord?: (record: CorrectionRecord) => void;
  /**
   * 添削本文・書き起こしからの範囲選択→引用リクエスト。
   * nonce が変わるたびに対象レコードを展開し、その質問欄へ引用をセットする。
   */
  quoteTarget?: { recordId: string; sectionIdx: number | null; quote: string; nonce: number } | null;
  /**
   * カード側「添削履歴を見る」ボタンからのジャンプ指定（インライン表示専用）。
   * nonce が変わるたびに対象レコードを展開し、その問題のセクションへスクロール＋フラッシュする。
   */
  focusTarget?: { recordId: string; problemId?: string; nonce: number } | null;
  /** Muse 巡回が書いた記録への短評（記録IDごと）。保管庫の記録内に表示する */
  museCommentsByRecordId?: Record<string, MusePatrolRecordComment[]>;
  /** 短評の関連リンクから、保管庫内の別の記録・問題へ飛ぶ（任意） */
  onJumpToVaultPart?: (recordId: string, problemId?: string) => void;
  /** 問題ごとの短評（「記録ID::問題ID」キーごと）。各問題のセクションの下に表示する */
  museCommentsByRecordProblem?: Record<string, MusePatrolRecordComment[]>;
  /**
   * 同じ回の関連問題への講評（「記録ID::問題ID」キーごと、v358〜）。
   * 代表の問題の下の本体枠とは別に、関連する問題の下へ細く畳んで出す。
   */
  museRelatedCommentsByRecordProblem?: Record<string, MuseRelatedCommentPlacement[]>;
  /** 短評への返信（短評IDごと） */
  museRepliesByTargetId?: Record<string, MusePatrolReply[]>;
  /** 短評へ返信する（書いた人は端末の「書く人」設定に従う） */
  onAddMuseReply?: (commentId: string, body: string, quote?: string) => void;
  /** 引用返信の合図（選択ツールバーから）。対象の講評の返信欄を開いて引用をセットする */
  museQuoteTarget?: {
    targetType: 'entry' | 'comment' | 'problemNote';
    targetId: string;
    quote: string;
    nonce: number;
  } | null;
}

/** 保管庫の短評への返信入力欄 */
function MuseReplyBox({
  commentId,
  onAdd,
  quoteSignal,
  testIdSuffix = '',
}: {
  commentId: string;
  onAdd: (commentId: string, body: string, quote?: string) => void;
  quoteSignal?: { quote: string; nonce: number } | null;
  /** 同じ講評が複数箇所に出る時（関連側）の testid 重複回避 */
  testIdSuffix?: string;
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
        className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 cursor-pointer"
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
          data-testid={`vault-muse-reply-quote-${commentId}${testIdSuffix}`}
        >
          <div className="flex-1 min-w-0 text-xs leading-relaxed text-slate-500">
            <RenderMarkdown text={quote} />
          </div>
          <button
            type="button"
            onClick={() => setQuote('')}
            className="text-slate-500 hover:text-rose-500 font-black cursor-pointer shrink-0"
            aria-label="引用を外す"
            data-testid={`vault-muse-reply-quote-clear-${commentId}${testIdSuffix}`}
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
        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-[16px] sm:text-sm leading-relaxed text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-300"
        data-testid={`vault-muse-reply-input-${commentId}${testIdSuffix}`}
      />
      <div className="flex gap-2">
        <button
          type="button"
          disabled={!draft.trim()}
          onClick={() => {
            onAdd(commentId, draft, quote.trim() ? quote : undefined);
            setDraft('');
            setQuote('');
            setOpen(false);
          }}
          className="px-3 py-1.5 min-h-[44px] rounded-lg bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95 disabled:opacity-40"
        >
          返信を送る
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="px-3 py-1.5 min-h-[44px] rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
        >
          やめる
        </button>
      </div>
    </div>
  );
}

const MEDIA_STATUS_LABEL: Record<CorrectionRecord['mediaStatus'], string> = {
  none: '写真なし',
  synced: '写真: クラウド保存済み',
  'local-only': '写真: この端末のみ',
  failed: '写真: クラウド保存失敗（この端末には残っています）',
  'failed-lost': '写真: 保存できていません（どこにも残っていません）',
};

function formatDate(iso: string): string {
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

interface PhotoState {
  loading: boolean;
  photos: FilePayload[] | null;
  error: string | null;
}

/** Drive のファイルリンク (drive.google.com/file/d/<id>/...) ならプレビュー用IDを取り出す。それ以外は null */
function extractDriveFileId(url: string | undefined): string | null {
  if (!url) return null;
  const m = url.match(/drive\.google\.com\/file\/d\/([^/?#]+)/);
  return m ? m[1] : null;
}

/** Driveリンクの「開く」ボタン＋（ファイルリンクなら）アプリ内プレビュー */
const DriveLinkBlock: React.FC<{ url: string; label: string }> = ({ url, label }) => {
  const fileId = extractDriveFileId(url);
  return (
    <div className="space-y-2">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-sky-50 border border-sky-300 text-sky-700 text-xs font-black transition-all active:scale-95"
      >
        <ExternalLink className="w-3.5 h-3.5" />
        <span>{label}</span>
      </a>
      {fileId && (
        <iframe
          title={`${label} プレビュー (Google Drive)`}
          src={`https://drive.google.com/file/d/${fileId}/preview`}
          className="w-full h-[420px] rounded-xl border border-slate-200 bg-white"
          loading="lazy"
        />
      )}
    </div>
  );
};

function makeQaMessage(role: 'user' | 'model', text: string, aiModelName?: string): ChatMessage {
  return {
    id: `qa_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    role,
    text,
    timestamp: new Date().toISOString(),
    ...(aiModelName ? { aiModelName } : {}),
    ...(role === 'user' ? { questionType: 'general' as const } : {}),
  };
}

export const CorrectionHistoryList: React.FC<CorrectionHistoryProps> = ({
  records,
  problems,
  onLoadPhotos,
  onOpenProblem,
  focusTarget,
  onReimport,
  onDelete,
  onUpdateRecord,
  onDeletePhoto,
  onOpenLinkedRecord,
  quoteTarget,
  museCommentsByRecordId,
  museCommentsByRecordProblem,
  museRelatedCommentsByRecordProblem,
  onJumpToVaultPart,
  museRepliesByTargetId,
  onAddMuseReply,
  museQuoteTarget,
  onNextAction,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // 最後に開いたレコード（フローティング「閉じる」ボタンの対象）
  const lastExpandedRef = useRef<string | null>(null);
  // 削除の2段階確認（このレコードIDのときだけ確認表示になる）
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  // 「本文をその場で開く」の開閉状態（キー: `${recordId}::${problemId}`）
  const [openTextKeys, setOpenTextKeys] = useState<Set<string>>(new Set());
  // 問題セクションごとの折り畳み状態（キー: `${recordId}::${sectionIdx}`、セッション内のみ保持）
  const [collapsedSectionKeys, setCollapsedSectionKeys] = useState<Set<string>>(new Set());
  // 講評の開閉状態（キー: 表示場所。代表側は講評ID、関連側は場所ごとのキー。
  // 開いたものだけ覚える＝初期は全部畳んである。セッション内のみ保持。v191、場所別はv358）
  const [openMuseCommentIds, setOpenMuseCommentIds] = useState<Set<string>>(new Set());
  const [photoStates, setPhotoStates] = useState<Record<string, PhotoState>>({});
  // 本番保管庫の写真ブロックの開閉（キー: recordId、初期は閉じた状態）
  const [photoOpenIds, setPhotoOpenIds] = useState<Set<string>>(new Set());
  // 問題セクションごとの「写真を見る」の開閉（キー: `${recordId}::${sectionIdx}`、初期は閉）
  const [openPhotoSectionKeys, setOpenPhotoSectionKeys] = useState<Set<string>>(new Set());
  // 写真削除の2段階確認（キー: `${recordId}::${photoIndex}`）と削除中キー
  const [photoDeleteConfirmKey, setPhotoDeleteConfirmKey] = useState<string | null>(null);
  const [photoDeletingKey, setPhotoDeletingKey] = useState<string | null>(null);
  // 保管庫の写真の全画面表示（記録IDと写真の番号。v316）
  const [fullscreenPhoto, setFullscreenPhoto] = useState<{ recordId: string; index: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocusNonceRef = useRef<number>(0);
  // セクション移動（案1）: 右下ボタンから開く移動先リストの開閉
  const [navOpen, setNavOpen] = useState(false);

  // 範囲選択→引用の受け皿（キー: `${recordId}::${sectionIdx | 'record'}`、複数ためられる）
  const [quotes, setQuotes] = useState<Record<string, string[]>>({});
  const lastQuoteNonceRef = useRef<number>(0);
  const quoteKey = (recordId: string, sectionIdx: number | null) =>
    `${recordId}::${sectionIdx === null ? 'record' : sectionIdx}`;

  // Quote request: stash the quote, expand the record, then scroll to its QA box.
  useEffect(() => {
    if (!quoteTarget) return;
    if (lastQuoteNonceRef.current === quoteTarget.nonce) return;
    lastQuoteNonceRef.current = quoteTarget.nonce;
    setQuotes((prev) => {
      const key = quoteKey(quoteTarget.recordId, quoteTarget.sectionIdx);
      const cur = prev[key] || [];
      if (cur.includes(quoteTarget.quote)) return prev;
      return { ...prev, [key]: [...cur, quoteTarget.quote] };
    });
    lastExpandedRef.current = quoteTarget.recordId;
    setExpandedIds((prev) => {
      if (prev.has(quoteTarget.recordId)) return prev;
      const next = new Set(prev);
      next.add(quoteTarget.recordId);
      return next;
    });
    // 引用先のセクションが畳まれていたら開く（質問欄が見えるように）
    if (quoteTarget.sectionIdx !== null) {
      uncollapseSection(quoteTarget.recordId, quoteTarget.sectionIdx);
    }
    const prefix =
      quoteTarget.sectionIdx === null
        ? `correction-${quoteTarget.recordId}-record`
        : `correction-${quoteTarget.recordId}-sec-${quoteTarget.sectionIdx}`;
    setTimeout(() => {
      const root = rootRef.current;
      if (!root) return;
      const el = root.querySelector<HTMLElement>(`[data-testid="${prefix}-qa-root"]`);
      if (!el) return;
      el.style.scrollMarginTop = '84px';
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 450);
  }, [quoteTarget]);

  const removeQuote = (recordId: string, sectionIdx: number | null, index: number) => {
    setQuotes((prev) => {
      const key = quoteKey(recordId, sectionIdx);
      const cur = prev[key];
      if (!cur) return prev;
      const nextList = cur.filter((_, i) => i !== index);
      const next = { ...prev };
      if (nextList.length === 0) delete next[key];
      else next[key] = nextList;
      return next;
    });
  };

  const clearQuotes = (recordId: string, sectionIdx: number | null) => {
    setQuotes((prev) => {
      const key = quoteKey(recordId, sectionIdx);
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  // Focus jump (1/2): expand the target record when a new focus request arrives.
  useEffect(() => {
    if (!focusTarget) return;
    if (lastFocusNonceRef.current === focusTarget.nonce) return;
    lastFocusNonceRef.current = focusTarget.nonce;
    lastExpandedRef.current = focusTarget.recordId;
    setExpandedIds((prev) => {
      if (prev.has(focusTarget.recordId)) return prev;
      const next = new Set(prev);
      next.add(focusTarget.recordId);
      return next;
    });
    // ジャンプ先のセクションが畳まれていたら開く（問題指定がある時だけ）
    if (focusTarget.problemId) {
      uncollapseSectionForProblem(focusTarget.recordId, focusTarget.problemId);
    }
  }, [focusTarget]);

  // Focus jump (2/2): once the target record is rendered expanded, scroll its
  // problem section into view (84px top offset, like SectionJumpNav) and flash it.
  useEffect(() => {
    if (!focusTarget) return;
    if (!expandedIds.has(focusTarget.recordId)) return;
    const raf = requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const el = focusTarget.problemId
        ? root.querySelector<HTMLElement>(
            `[data-testid="correction-section-${focusTarget.recordId}-${focusTarget.problemId}"]`
          )
        : root.querySelector<HTMLElement>(
            `button[data-testid="correction-record-toggle"][data-record-id="${focusTarget.recordId}"]`
          );
      if (!el) return;
      el.style.scrollMarginTop = '84px';
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const prevShadow = el.style.boxShadow;
      const prevTransition = el.style.transition;
      el.style.transition = 'box-shadow 0.3s ease';
      el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
      setTimeout(() => {
        el.style.boxShadow = prevShadow;
        el.style.transition = prevTransition;
      }, 1600);
    });
    return () => cancelAnimationFrame(raf);
  }, [focusTarget, expandedIds]);

  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    problems.forEach((p) => map.set(p.id, p.title || '（無題の問題）'));
    return map;
  }, [problems]);

  const problemById = useMemo(() => {
    const map = new Map<string, MathProblem>();
    problems.forEach((p) => map.set(p.id, p));
    return map;
  }, [problems]);

  const visibleRecords = useMemo(() => {
    return [...records].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }, [records]);

  if (visibleRecords.length === 0) return null;

  const toggleExpand = (id: string) => {
    setNavOpen(false);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else {
        next.add(id);
        lastExpandedRef.current = id;
      }
      return next;
    });
  };

  /** フローティング「閉じる」: 最後に開いたレコードを閉じ、その先頭へ戻る */
  const handleFloatingClose = () => {
    const target =
      lastExpandedRef.current && expandedIds.has(lastExpandedRef.current)
        ? lastExpandedRef.current
        : [...expandedIds].pop();
    if (!target) return;
    toggleExpand(target);
    const remaining = [...expandedIds].filter((id) => id !== target);
    lastExpandedRef.current = remaining.length > 0 ? remaining[remaining.length - 1] : null;
    setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>(`[data-record-anchor="${target}"]`);
      if (el) {
        el.style.scrollMarginTop = '84px';
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 60);
  };

  const textKey = (recordId: string, problemId: string) => `${recordId}::${problemId}`;

  const sectionKey = (recordId: string, sectionIdx: number) => `${recordId}::${sectionIdx}`;

  /** 問題セクションを1問ずつ畳む／開くトグル（レコードの開閉とは独立） */
  const toggleSectionCollapse = (recordId: string, sectionIdx: number) => {
    const key = sectionKey(recordId, sectionIdx);
    setCollapsedSectionKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /** 講評1件の開閉を切り替える（v191） */
  const toggleMuseComment = (commentId: string) => {
    setOpenMuseCommentIds((prev) => {
      const next = new Set(prev);
      if (next.has(commentId)) next.delete(commentId);
      else next.add(commentId);
      return next;
    });
  };

  /** 指定セクションが畳まれていたら開く（チップ・ジャンプ・引用の受け皿から使う） */
  const uncollapseSection = (recordId: string, sectionIdx: number) => {
    const key = sectionKey(recordId, sectionIdx);
    setCollapsedSectionKeys((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  /** 問題IDからセクション番号を引いて、畳まれていたら開く */
  const uncollapseSectionForProblem = (recordId: string, problemId: string) => {
    const rec = records.find((r) => r.id === recordId);
    if (!rec) return;
    const idx = rec.sections.findIndex((s) => s.problemId === problemId);
    if (idx >= 0) uncollapseSection(recordId, idx);
  };

  /** セクション内の「本文を開く／閉じる」トグル（その場で問題文全文を展開する） */
  const toggleProblemText = (recordId: string, problemId: string) => {
    const key = textKey(recordId, problemId);
    setOpenTextKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /** ヘッダーの問題チップ: レコードを展開し、その問題の添削セクションへ移動する */
  const handleChipClick = (recordId: string, problemId: string) => {
    lastExpandedRef.current = recordId;
    setExpandedIds((prev) => {
      if (prev.has(recordId)) return prev;
      const next = new Set(prev);
      next.add(recordId);
      return next;
    });
    // その問題のセクションが畳まれていたら開く（添削が見えるように）
    uncollapseSectionForProblem(recordId, problemId);
    // 描画が落ち着いてから、その問題の添削セクションへスクロールして光らせる
    setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>(
        `[data-testid="correction-section-${recordId}-${problemId}"]`
      );
      if (!el) return;
      el.style.scrollMarginTop = '84px';
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const prevShadow = el.style.boxShadow;
      const prevTransition = el.style.transition;
      el.style.transition = 'box-shadow 0.3s ease';
      el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
      setTimeout(() => {
        el.style.boxShadow = prevShadow;
        el.style.transition = prevTransition;
      }, 1600);
    }, 120);
  };

  // ---- セクション移動（案1: 右下ボタン・開いている記録の中を移動） ----
  // 対象は「最後に開いた、まだ開いている記録」。複数開いている時もこれで決める。
  const navTargetRecordId =
    lastExpandedRef.current && expandedIds.has(lastExpandedRef.current)
      ? lastExpandedRef.current
      : [...expandedIds].pop() || null;
  const navTargetRecord = navTargetRecordId
    ? visibleRecords.find((r) => r.id === navTargetRecordId) || null
    : null;

  interface VaultNavEntry {
    key: string;
    label: string;
    sub?: string;
    selector: string;
    sectionIdx?: number;
    isTop?: boolean;
  }

  const buildNavEntries = (record: CorrectionRecord): VaultNavEntry[] => {
    const entries: VaultNavEntry[] = [];
    entries.push({
      key: 'top',
      label: '記録の先頭',
      selector: `[data-record-anchor="${record.id}"]`,
      isTop: true,
    });
    if (record.kind === 'exam-set' || record.kind === 'single') {
      const hasMemo =
        record.sections.some((s) => getExamSectionParts(s).hasMemo) ||
        !!record.memoOverallText ||
        record.media.some((m) => m.group === 'memo');
      if (hasMemo) {
        entries.push({
          key: 'memo-block',
          label: '設計図評価（答案を見る前）',
          selector: `[data-testid="correction-memo-block-${record.id}"]`,
        });
      }
    }
    if (record.media.length > 0) {
      entries.push({
        key: 'photos',
        label: `写真（${record.media.length}枚）`,
        selector: `[data-nav-anchor="correction-photos-${record.id}"]`,
      });
    }
    record.sections.forEach((section, idx) => {
      const title = section.problemId ? titleById.get(section.problemId) : undefined;
      entries.push({
        key: `section-${idx}`,
        label: `第${idx + 1}問${title ? `: ${title}` : section.heading ? `: ${section.heading.replace(/^第\s*\d+\s*問\s*/, '')}` : ''}`,
        sub: typeof section.score === 'number' ? `${section.score} / 30点` : undefined,
        selector: `[data-nav-anchor="correction-section-${record.id}-${idx}"]`,
        sectionIdx: idx,
      });
    });
    if (record.memoOverallText && record.kind !== 'exam-set' && record.kind !== 'single') {
      entries.push({
        key: 'memo-overall',
        label: '設計図評価のまとめ',
        selector: `[data-nav-anchor="correction-memo-overall-${record.id}"]`,
      });
    }
    if (record.overallText) {
      entries.push({
        key: 'overall',
        label: '全体講評',
        selector: `[data-nav-anchor="correction-overall-${record.id}"]`,
      });
    }
    if (onUpdateRecord) {
      entries.push({
        key: 'record-qa',
        label: '全体への質問',
        selector: `[data-testid="correction-${record.id}-record-qa-root"]`,
      });
    }
    return entries;
  };

  const jumpToNavEntry = (record: CorrectionRecord, entry: VaultNavEntry) => {
    setNavOpen(false);
    if (typeof entry.sectionIdx === 'number') uncollapseSection(record.id, entry.sectionIdx);
    // 畳みを開いた描画が落ち着いてからスクロールする
    setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLElement>(entry.selector);
      if (!el) return;
      el.style.scrollMarginTop = '84px';
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      if (!entry.isTop) {
        const prevShadow = el.style.boxShadow;
        const prevTransition = el.style.transition;
        el.style.transition = 'box-shadow 0.3s ease';
        el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
        setTimeout(() => {
          el.style.boxShadow = prevShadow;
          el.style.transition = prevTransition;
        }, 1600);
      }
    }, 140);
  };

  /** Q&Aログの変更をレコード全体の更新として保存する（sectionIdx=null はレコード全体への質問） */
  const applyQaChange = (
    record: CorrectionRecord,
    sectionIdx: number | null,
    transform: (log: ChatMessage[]) => ChatMessage[]
  ) => {
    if (!onUpdateRecord) return;
    const now = new Date().toISOString();
    if (sectionIdx === null) {
      onUpdateRecord({ ...record, qaLog: transform(record.qaLog || []), updatedAt: now });
    } else {
      const sections = record.sections.map((s, i) =>
        i === sectionIdx ? { ...s, qaLog: transform(s.qaLog || []) } : s
      );
      onUpdateRecord({ ...record, sections, updatedAt: now });
    }
  };

  const qaHandlers = (record: CorrectionRecord, sectionIdx: number | null) => ({
    onAddExchange: (q: string, a: string, model?: string) =>
      applyQaChange(record, sectionIdx, (log) => [
        ...log,
        makeQaMessage('user', q),
        makeQaMessage('model', a, model),
      ]),
    onDeleteMessage: (id: string) =>
      applyQaChange(record, sectionIdx, (log) => log.filter((m) => m.id !== id)),
    onEditMessage: (id: string, text: string) =>
      applyQaChange(record, sectionIdx, (log) => log.map((m) => (m.id === id ? { ...m, text } : m))),
  });

  const handleLoadPhotos = async (record: CorrectionRecord) => {
    setPhotoStates((prev) => ({
      ...prev,
      [record.id]: { loading: true, photos: prev[record.id]?.photos ?? null, error: null },
    }));
    try {
      const result = await onLoadPhotos(record);
      const photos = result.photos;
      setPhotoStates((prev) => ({
        ...prev,
        [record.id]: {
          loading: false,
          photos,
          error:
            photos && photos.length > 0
              ? null
              : correctionPhotoLoadErrorMessage(result.failure ?? 'not-found'),
        },
      }));
    } catch {
      setPhotoStates((prev) => ({
        ...prev,
        [record.id]: {
          loading: false,
          photos: null,
          error: correctionPhotoLoadErrorMessage('fetch-error'),
        },
      }));
    }
  };

  /** 本番保管庫の写真ブロック開閉（写真だけの塊として畳める。開くときに未読なら読み込む） */
  const togglePhotos = (record: CorrectionRecord) => {
    const isOpen = photoOpenIds.has(record.id);
    setPhotoOpenIds((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(record.id);
      else next.add(record.id);
      return next;
    });
    if (!isOpen && !photoStates[record.id]?.photos && !photoStates[record.id]?.loading) {
      void handleLoadPhotos(record);
    }
  };

  /** 問題セクション先頭の「写真を見る」開閉（開くときに未読なら読み込む） */
  const toggleSectionPhotos = (record: CorrectionRecord, sectionIdx: number) => {
    const key = sectionKey(record.id, sectionIdx);
    const isOpen = openPhotoSectionKeys.has(key);
    setOpenPhotoSectionKeys((prev) => {
      const next = new Set(prev);
      if (isOpen) next.delete(key);
      else next.add(key);
      return next;
    });
    if (!isOpen && !photoStates[record.id]?.photos && !photoStates[record.id]?.loading) {
      void handleLoadPhotos(record);
    }
  };

  /** 写真の現在の割り当てを select の値に変換する（未割り当ては ''） */
  const photoAssignValue = (record: CorrectionRecord, ref: CorrectionMediaRef | undefined): string => {
    if (!ref || !ref.group) return '';
    if (ref.group === 'memo') return 'memo';
    if (ref.group === 'other') return 'other';
    // answer: 問題IDで引く。無ければラベルの「第N問」から復元する
    const byId = record.sections.findIndex((s) => s.problemId && ref.problemId && s.problemId === ref.problemId);
    if (byId >= 0) return `answer:${byId}`;
    const m = /第\s*(\d+)\s*問/.exec(ref.label || '');
    if (m) {
      const n = parseInt(m[1], 10) - 1;
      if (n >= 0 && n < record.sections.length) return `answer:${n}`;
    }
    return 'other';
  };

  /** 写真の割り当て変更（メモ／第N問の答案／その他）をレコードに保存する。取り込み済みの写真にも後から付け直せる */
  const handleAssignPhoto = (record: CorrectionRecord, photoIndex: number, value: string) => {
    if (!onUpdateRecord || !value) return;
    const media = record.media.map((ref, i) => {
      if (i !== photoIndex) return ref;
      const base: CorrectionMediaRef = { gistFileName: ref.gistFileName, name: ref.name, byteSize: ref.byteSize };
      if (value === 'memo') return { ...base, group: 'memo' as const, label: 'メモの写真' };
      if (value === 'other') return { ...base, group: 'other' as const, label: 'その他の写真' };
      const m = /^answer:(\d+)$/.exec(value);
      if (m) {
        const si = parseInt(m[1], 10);
        const sec = record.sections[si];
        return {
          ...base,
          group: 'answer' as const,
          label: `第${si + 1}問の答案`,
          ...(sec?.problemId ? { problemId: sec.problemId } : {}),
        };
      }
      return ref;
    });
    onUpdateRecord({ ...record, media, updatedAt: new Date().toISOString() });
  };

  /** 写真を1枚削除する（2段階確認の2段目）。成功したら読み込み済みキャッシュからも取り除く */
  const doDeletePhoto = async (record: CorrectionRecord, photoIndex: number) => {
    if (!onDeletePhoto) return;
    const key = `${record.id}::${photoIndex}`;
    setPhotoDeletingKey(key);
    const ok = await onDeletePhoto(record, photoIndex);
    setPhotoDeletingKey(null);
    setPhotoDeleteConfirmKey(null);
    if (ok) {
      setPhotoStates((prev) => {
        const cur = prev[record.id];
        if (!cur?.photos) return prev;
        return {
          ...prev,
          [record.id]: { ...cur, photos: cur.photos.filter((_, i) => i !== photoIndex) },
        };
      });
    } else {
      setPhotoStates((prev) => ({
        ...prev,
        [record.id]: {
          loading: false,
          photos: prev[record.id]?.photos ?? null,
          error: '写真を削除できませんでした（写真データを読み込めませんでした）',
        },
      }));
    }
  };

  /** 割り当て済み写真のうち、条件に合うものの media インデックス一覧 */
  const assignedPhotoIndexes = (
    record: CorrectionRecord,
    pred: (ref: CorrectionMediaRef) => boolean
  ): number[] =>
    record.media.map((ref, i) => (pred(ref) ? i : -1)).filter((i) => i >= 0);

  /** その問題に割り当てられた答案写真か（問題ID一致、またはラベルの「第N問の答案」） */
  const isAnswerPhotoForSection = (
    ref: CorrectionMediaRef,
    section: CorrectionRecord['sections'][number],
    sectionIdx: number
  ): boolean => {
    if (ref.group !== 'answer') return false;
    if (section.problemId && ref.problemId) return ref.problemId === section.problemId;
    return ref.label === `第${sectionIdx + 1}問の答案`;
  };

  /** 写真の表示用URL（data URLでなければbase64として組み立てる） */
  const photoSrc = (photo: FilePayload): string =>
    photo.data.startsWith('data:')
      ? photo.data
      : `data:${photo.mimeType || 'image/jpeg'};base64,${photo.data}`;

  /** 写真の下に出す全画面ボタン（保管庫の写真だけ。v316） */
  const renderFullscreenButton = (record: CorrectionRecord, photoIndex: number) => (
    <button
      type="button"
      data-testid="correction-photo-fullscreen-open"
      data-record-id={record.id}
      data-photo-index={photoIndex}
      aria-label="この写真を全画面で見る"
      title="全画面で見る"
      onClick={() => setFullscreenPhoto({ recordId: record.id, index: photoIndex })}
      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-lg bg-white hover:bg-teal-50 border border-teal-300 text-teal-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
    >
      <Maximize2 className="w-3.5 h-3.5" />
      <span>全画面で見る</span>
    </button>
  );

  /** 読み込み済み写真から、指定インデックスの写真だけを並べて出す（未読なら読み込みボタン） */
  const renderAssignedPhotos = (
    record: CorrectionRecord,
    photoState: PhotoState | undefined,
    indexes: number[],
    testId: string
  ) => {
    if (indexes.length === 0) return null;
    if (!photoState?.photos) {
      return (
        <button
          type="button"
          onClick={() => handleLoadPhotos(record)}
          disabled={photoState?.loading}
          className="px-3 py-2 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-black transition-all cursor-pointer inline-flex items-center gap-1.5 active:scale-95"
        >
          {photoState?.loading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <ImageIcon className="w-3.5 h-3.5" />
          )}
          <span>写真を見る（{indexes.length}枚）</span>
        </button>
      );
    }
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid={testId}>
        {indexes.map((i) => {
          const photo = photoState.photos?.[i];
          if (!photo) return null;
          return (
            <div key={`${record.id}-assigned-${testId}-${i}`} className="space-y-1">
              <img
                src={photoSrc(photo)}
                alt={photo.name || `写真 ${i + 1}`}
                className="w-full rounded-xl border border-slate-200 bg-white object-contain"
              />
              {renderFullscreenButton(record, i)}
            </div>
          );
        })}
      </div>
    );
  };

  /** 写真1枚分の削除UI（2段階確認）。onDeletePhoto が無い場所では出さない */
  const renderPhotoDelete = (record: CorrectionRecord, photoIndex: number) => {
    if (!onDeletePhoto) return null;
    const key = `${record.id}::${photoIndex}`;
    if (photoDeleteConfirmKey === key) {
      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-rose-600">この写真を削除しますか？</span>
          <button
            type="button"
            data-testid="correction-photo-delete-confirm"
            data-record-id={record.id}
            data-photo-index={photoIndex}
            onClick={() => doDeletePhoto(record, photoIndex)}
            disabled={photoDeletingKey === key}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-black transition-all cursor-pointer active:scale-95"
          >
            {photoDeletingKey === key ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Trash2 className="w-3 h-3" />
            )}
            <span>削除する</span>
          </button>
          <button
            type="button"
            onClick={() => setPhotoDeleteConfirmKey(null)}
            className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 text-[11px] font-black transition-all cursor-pointer active:scale-95"
          >
            やめる
          </button>
        </div>
      );
    }
    return (
      <button
        type="button"
        data-testid="correction-photo-delete"
        data-record-id={record.id}
        data-photo-index={photoIndex}
        onClick={() => setPhotoDeleteConfirmKey(key)}
        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white hover:bg-rose-50 border border-rose-300 text-rose-600 text-[11px] font-black transition-all cursor-pointer active:scale-95"
      >
        <Trash2 className="w-3 h-3" />
        <span>この写真を削除</span>
      </button>
    );
  };

  /**
   * 巡回の短評1件分の表示（本文＋返信＋返信欄）。回全体用と問題別用で共用。
   * v191: 要点つきの講評は最初は要点だけに畳み、問題セクションと同じ形の
   * ボタン（講評を開く／講評を畳む）で開く。開くと本文は全文そのまま出る
   * （「続きを開く」は使わない）。関連・返信まわりも開いた時だけ出す。
   * 要点の無い古い講評は畳むと中身が見えなくなるため、従来通りの表示。
   */
  const renderMuseComment = (
    c: MusePatrolRecordComment,
    opts?: {
      /** 表示場所ごとの開閉キー（関連側）。未指定は講評ID＝代表側・回全体 */
      placementKey?: string;
      /** 関連側で畳んだ時に出す「この問題との関係」メモ */
      relatedNote?: string;
      /** 関連側の細い表示（余白・文字を詰め、要点が無くても畳む） */
      compact?: boolean;
    }
  ) => {
    const { headline, rest } = splitCommentHeadline(c.body);
    const compact = !!opts?.compact;
    // 関連側は要点の無い古い講評でも畳む（同じ本文が複数箇所に全文並ばないように）
    const foldable = !!headline || compact;
    const openKey = opts?.placementKey || c.id;
    const isOpen = !foldable || openMuseCommentIds.has(openKey);
    // testid は代表側を従来のままにし、関連側だけ場所の印を付けて重複を避ける
    const testIdSuffix = opts?.placementKey ? `-${opts.placementKey}` : '';
    return (
    <div key={openKey} className={compact ? 'space-y-0.5' : 'space-y-1'}>
      {foldable ? (
        <div className="flex items-start gap-2">
          <div className={`flex-1 min-w-0 ${compact ? 'pt-1.5 text-[10px]' : 'pt-3 text-[11px]'} font-bold text-indigo-400`}>
            {c.author === 'user' ? '君' : 'Muse'}・{formatDate(c.createdAt)}
          </div>
          <button
            type="button"
            data-testid={`vault-muse-comment-toggle-${c.id}${testIdSuffix}`}
            onClick={() => toggleMuseComment(openKey)}
            aria-expanded={isOpen}
            className={`shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 font-black transition-all cursor-pointer active:scale-95 ${compact ? 'px-2.5 py-1.5 min-h-[44px] text-[11px]' : 'px-3 py-2 min-h-[44px] text-xs'}`}
            title={isOpen ? '講評を畳む（要点だけ残ります）' : '講評を開く'}
          >
            {isOpen ? (
              <ChevronUp className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{isOpen ? '講評を畳む' : '講評を開く'}</span>
          </button>
        </div>
      ) : (
        <div className="text-[11px] font-bold text-indigo-400">
          {c.author === 'user' ? '君' : 'Muse'}・{formatDate(c.createdAt)}
        </div>
      )}
      <div data-quote-container data-muse-quote data-muse-target-type="comment" data-muse-target-id={c.id}>
        {foldable ? (
          <>
            {compact ? (
              <div
                data-testid={`correction-comment-headline-${c.id}${testIdSuffix}`}
                className="mb-1 flex items-start gap-1.5"
              >
                <span className="mt-0.5 inline-block shrink-0 rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-black text-indigo-700">
                  関連
                </span>
                <div className="min-w-0 flex-1 text-[13px] font-black leading-[1.6] text-slate-800">
                  <RenderMarkdown
                    text={headline || (c.body || '').split('\n').find((l) => l.trim() !== '') || ''}
                  />
                </div>
              </div>
            ) : (
              <CommentHeadlineBlock headline={headline!} testId={`correction-comment-headline-${c.id}`} />
            )}
            {compact && opts?.relatedNote && (
              <div className="pl-1 text-[11px] leading-relaxed text-slate-500">
                この問題との関係：{opts.relatedNote}
              </div>
            )}
            {isOpen && (headline ? rest : c.body).trim() !== '' && (
              <div className={compact ? 'text-sm leading-[1.8] text-slate-800' : 'text-[15px] leading-[1.9] text-slate-800'}>
                <RenderMarkdown text={headline ? rest : c.body} />
              </div>
            )}
          </>
        ) : (
          <CollapsibleMarkdown
            text={c.body}
            className="text-[15px] leading-[1.9] text-slate-800"
            testIdPrefix={`muse-comment-${c.id}${testIdSuffix}`}
          />
        )}
      </div>
      {isOpen && (
        <>
      {(c.related || []).length > 0 && (
        <div className="space-y-1 pt-0.5">
          <div className="text-[10px] font-black text-slate-500">関連（タップでその場所へ）</div>
          {(c.related || []).map((rel, relIdx) => (
            <div key={relIdx}>
              <button
                type="button"
                disabled={!onJumpToVaultPart}
                onClick={() => onJumpToVaultPart?.(rel.recordId, rel.problemId)}
                className="text-[11px] font-black text-indigo-600 hover:text-indigo-800 underline decoration-dotted underline-offset-2 cursor-pointer text-left disabled:no-underline disabled:text-slate-500"
                data-testid={`vault-muse-related-${c.id}-${relIdx}${testIdSuffix}`}
              >
                {rel.problemId ? rel.problemTitle || titleById.get(rel.problemId) || rel.problemId : '記録全体'}
              </button>
              {rel.note && <div className="text-[11px] text-slate-500">{rel.note}</div>}
            </div>
          ))}
        </div>
      )}
      {(museRepliesByTargetId?.[c.id] || []).length > 0 && (
        <div className="space-y-1.5 border-l-2 border-indigo-200 pl-3 pt-1">
          {(museRepliesByTargetId?.[c.id] || []).map((r) => (
            <div key={r.id}>
              <div className="text-[11px] font-bold text-slate-500">
                {r.author === 'user' ? '君' : 'Muse'}・{formatDate(r.createdAt)}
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
      )}
      {onAddMuseReply && (
        <MuseReplyBox
          commentId={c.id}
          testIdSuffix={testIdSuffix}
          onAdd={onAddMuseReply}
          quoteSignal={
            museQuoteTarget && museQuoteTarget.targetType === 'comment' && museQuoteTarget.targetId === c.id
              ? { quote: museQuoteTarget.quote, nonce: museQuoteTarget.nonce }
              : null
          }
        />
      )}
        </>
      )}
    </div>
    );
  };

  return (
    <div className="space-y-2.5" ref={rootRef}>
      {visibleRecords.map((record) => {
        const isExpanded = expandedIds.has(record.id);
        const photoState = photoStates[record.id];
        const sectionsToShow = record.sections;
        const titleList = record.problemIds
          .map((id) => titleById.get(id) || '（削除された問題）')
          .join('／');

        return (
          <div key={record.id} data-record-anchor={record.id} className="bg-white rounded-2xl border border-teal-200/80 shadow-2xs overflow-hidden">
            <div
              role="button"
              tabIndex={0}
              onClick={() => toggleExpand(record.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleExpand(record.id);
                }
              }}
              className="w-full text-left p-3.5 sm:p-4 flex items-start gap-3 cursor-pointer hover:bg-teal-50/40 transition-colors"
            >
              <div className="w-8 h-8 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-black text-slate-800">{formatDate(record.createdAt)}</span>
                  <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-teal-600 text-white">
                    {record.kind === 'exam-set' ? '本番セット' : record.kind === 'single' ? '1問演習' : record.sourceExamRecordId ? '本番セットのメモ' : '設計図演習'}
                  </span>
                  {record.kind === 'exam-set' && record.sections.some((sec) => typeof sec.score === 'number') && (
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white">
                      合計 {record.sections.reduce((acc, sec) => acc + (typeof sec.score === 'number' ? sec.score : 0), 0)} / 150点
                    </span>
                  )}
                  {record.kind === 'single' && record.sections.some((sec) => typeof sec.score === 'number') && (
                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-violet-600 text-white">
                      {record.sections.find((sec) => typeof sec.score === 'number')?.score} / 30点
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                      record.mediaStatus === 'synced'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : record.mediaStatus === 'failed'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : record.mediaStatus === 'local-only'
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-slate-50 text-slate-500 border-slate-200'
                    }`}
                  >
                    <ImageIcon className="w-3 h-3 inline -mt-0.5 mr-0.5" />
                    {record.media.length > 0 ? `${record.media.length}枚・` : ''}
                    {MEDIA_STATUS_LABEL[record.mediaStatus]}
                  </span>
                </div>
                {record.problemIds.length > 0 ? (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {record.problemIds.map((pid, chipIdx) =>
                      titleById.has(pid) ? (
                        <button
                          key={`${record.id}-chip-${chipIdx}`}
                          type="button"
                          data-testid="correction-record-problem-chip"
                          data-problem-id={pid}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleChipClick(record.id, pid);
                          }}
                          className="inline-flex items-center gap-1 max-w-full px-2.5 py-1.5 min-h-[44px] rounded-full bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-[11px] font-bold transition-all cursor-pointer active:scale-95"
                          title="この問題の添削へ移動"
                        >
                          <span className="truncate">{titleById.get(pid)}</span>
                          <FileText className="w-3 h-3 shrink-0" />
                        </button>
                      ) : (
                        <span
                          key={`${record.id}-chip-${chipIdx}`}
                          className="inline-flex items-center px-2 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-500 text-[11px] font-bold"
                        >
                          （削除された問題）
                        </span>
                      )
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-slate-500 truncate">{titleList || '（問題未設定）'}</div>
                )}
              </div>
              <button
                type="button"
                data-testid="correction-record-toggle"
                data-record-id={record.id}
                aria-expanded={isExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleExpand(record.id);
                }}
                className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 min-h-[44px] rounded-xl border border-teal-200 bg-white hover:bg-teal-50 text-teal-700 text-[11px] font-black transition-all cursor-pointer active:scale-95"
                title={isExpanded ? 'この添削記録を畳む' : 'この添削記録を開く'}
              >
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
                <span>{isExpanded ? '畳む' : '開く'}</span>
              </button>
            </div>

            {isExpanded && (
              <div className="px-2 sm:px-4 pb-4 pt-1 border-t border-teal-100 space-y-4">
                {(record.memoRecordId || record.sourceExamRecordId) && onOpenLinkedRecord && (
                  <button
                    type="button"
                    data-testid="correction-linked-record-open"
                    data-record-id={record.id}
                    onClick={() => onOpenLinkedRecord(record)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-700 text-xs font-black transition-all cursor-pointer active:scale-95"
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {record.memoRecordId
                        ? '設計図評価は設計図の記録に分けてあります（開く）'
                        : 'この設計図評価の本番セット記録を開く'}
                    </span>
                  </button>
                )}
                {(record.kind === 'exam-set' || record.kind === 'single') &&
                  (() => {
                    // メモ評価は問題ごとに分けず、その回の先頭に1つの塊としてまとめて出す
                    const memoEntries = sectionsToShow
                      .map((section, idx) => ({ section, idx, parts: getExamSectionParts(section) }))
                      .filter((entry) => entry.parts.hasMemo);
                    const memoPhotoIdx = assignedPhotoIndexes(record, (ref) => ref.group === 'memo');
                    if (memoEntries.length === 0 && !record.memoOverallText && memoPhotoIdx.length === 0) return null;
                    return (
                      <div
                        className="rounded-2xl border border-rose-200 bg-rose-50/50 p-3 sm:p-3.5 space-y-3"
                        data-testid={`correction-memo-block-${record.id}`}
                      >
                        <div className="text-xs font-black text-rose-800">設計図評価（答案を見る前・ブラインド）</div>
                        {memoPhotoIdx.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-black text-slate-700">メモの写真（{memoPhotoIdx.length}枚）</div>
                            {renderAssignedPhotos(record, photoState, memoPhotoIdx, `correction-memo-photos-${record.id}`)}
                          </div>
                        )}
                        {memoEntries.map(({ section, idx, parts }) => (
                          <div key={`${record.id}-memo-${idx}`} className="space-y-2">
                            <div className="text-[11px] font-black text-slate-700">
                              {section.heading ||
                                `第${idx + 1}問${section.problemId ? `: ${titleById.get(section.problemId) || ''}` : ''}`}
                            </div>
                            {parts.memoTranscription && (
                              <div
                                className="bg-amber-50/80 border border-amber-200 rounded-xl p-2 sm:p-3"
                                data-quote-container
                                data-correction-quote
                                data-record-id={record.id}
                                data-section-idx={idx}
                              >
                                <div className="text-[10px] font-black text-amber-700 mb-1.5">✍️ メモの書き起こし</div>
                                <div className="text-[15px] leading-[1.9]">
                                  <RenderMarkdown text={parts.memoTranscription} />
                                </div>
                              </div>
                            )}
                            {parts.memoBody && (
                              <div
                                className="text-[15px] leading-[1.9]"
                                data-quote-container
                                data-correction-quote
                                data-record-id={record.id}
                                data-section-idx={idx}
                              >
                                <RenderMarkdown text={parts.memoBody} />
                              </div>
                            )}
                          </div>
                        ))}
                        {record.memoOverallText && (
                          <div className="space-y-2 pt-2 border-t border-rose-200/70">
                            <div className="text-xs font-black text-slate-800">設計図評価のまとめ</div>
                            <div
                              className="text-[15px] leading-[1.9]"
                              data-quote-container
                              data-correction-quote
                              data-record-id={record.id}
                              data-section-idx="record"
                            >
                              <RenderMarkdown text={record.memoOverallText} />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                {record.media.length > 0 && (record.kind === 'exam-set' || record.kind === 'single') && (
                  <div className="space-y-2" data-nav-anchor={`correction-photos-${record.id}`}>
                    <button
                      type="button"
                      data-testid="correction-photos-toggle"
                      data-record-id={record.id}
                      onClick={() => togglePhotos(record)}
                      aria-expanded={photoOpenIds.has(record.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-700 text-xs font-black transition-all cursor-pointer active:scale-95"
                    >
                      {photoState?.loading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5" />
                      )}
                      <span>写真（{record.media.length}枚）</span>
                      {photoOpenIds.has(record.id) ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      <span>{photoOpenIds.has(record.id) ? '畳む' : '開く'}</span>
                    </button>
                    {photoState?.error && <div className="text-[11px] text-rose-600 font-bold">{photoState.error}</div>}
                    {photoOpenIds.has(record.id) &&
                      photoState?.photos &&
                      photoState.photos.length > 0 &&
                      (() => {
                        // 写真は写真だけの塊として、種別（メモ／第N問の答案）ごとに分けて出す
                        const groups: { label: string; items: { photo: FilePayload; index: number }[] }[] = [];
                        photoState.photos.forEach((photo, i) => {
                          const ref = record.media[i];
                          const label =
                            ref?.label ||
                            (ref?.group === 'answer'
                              ? '解答用紙の写真'
                              : ref?.group === 'memo'
                                ? 'メモの写真'
                                : '写真（メモ・解答用紙の区別なし／分ける前の取り込み分）');
                          const found = groups.find((g) => g.label === label);
                          if (found) found.items.push({ photo, index: i });
                          else groups.push({ label, items: [{ photo, index: i }] });
                        });
                        return (
                          <div className="space-y-3">
                            {groups.map((group) => (
                              <div key={`${record.id}-photo-group-${group.label}`} className="space-y-1.5">
                                <div className="text-[11px] font-black text-slate-700">
                                  {group.label}（{group.items.length}枚）
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  {group.items.map(({ photo, index: i }) => (
                                    <div key={`${record.id}-photo-${i}`} className="space-y-1">
                                      <img
                                        src={photoSrc(photo)}
                                        alt={photo.name || `${group.label} ${i + 1}`}
                                        className="w-full rounded-xl border border-slate-200 bg-white object-contain"
                                      />
                                      {renderFullscreenButton(record, i)}
                                      {onUpdateRecord && (
                                        <select
                                          data-testid="correction-photo-assign"
                                          data-record-id={record.id}
                                          data-photo-index={i}
                                          aria-label="この写真の割り当て（メモ／答案）"
                                          value={photoAssignValue(record, record.media[i])}
                                          onChange={(e) => handleAssignPhoto(record, i, e.target.value)}
                                          className="w-full px-2 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700"
                                        >
                                          <option value="">割り当て: 未設定</option>
                                          <option value="memo">メモの写真</option>
                                          {record.sections.map((s, si) => (
                                            <option key={`${record.id}-assign-${si}`} value={`answer:${si}`}>
                                              第{si + 1}問の答案
                                            </option>
                                          ))}
                                          <option value="other">その他の写真</option>
                                        </select>
                                      )}
                                      {renderPhotoDelete(record, i)}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        );
                      })()}
                  </div>
                )}
                {record.media.length > 0 && record.kind !== 'exam-set' && record.kind !== 'single' && (
                  <div className="space-y-2" data-nav-anchor={`correction-photos-${record.id}`}>
                    {!photoState?.photos && (
                      <button
                        type="button"
                        onClick={() => handleLoadPhotos(record)}
                        disabled={photoState?.loading}
                        className="px-3.5 py-2 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 disabled:opacity-60 text-white text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                      >
                        {photoState?.loading ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5" />
                        )}
                        <span>写真を見る（{record.media.length}枚）</span>
                      </button>
                    )}
                    {photoState?.error && <div className="text-[11px] text-rose-600 font-bold">{photoState.error}</div>}
                    {photoState?.photos && photoState.photos.length > 0 && (() => {
                      // 写真を取り込み種別ごとに分けて表示する（メモと解答用紙を混ぜない）。
                      // 種別は media 参照の並び（写真と同じ順）に保存されている。
                      // 種別が無い旧記録の写真は「区別なし」として1グループにまとめる。
                      const groups: { label: string; items: { photo: FilePayload; index: number }[] }[] = [];
                      photoState.photos.forEach((photo, i) => {
                        const ref = record.media[i];
                        const label =
                          ref?.label ||
                          (ref?.group === 'answer'
                            ? '解答用紙の写真'
                            : ref?.group === 'memo'
                              ? 'メモの写真'
                              : record.kind === 'exam-set'
                                ? '写真（メモ・解答用紙の区別なし／分ける前の取り込み分）'
                                : 'メモの写真');
                        const found = groups.find((g) => g.label === label);
                        if (found) found.items.push({ photo, index: i });
                        else groups.push({ label, items: [{ photo, index: i }] });
                      });
                      return (
                        <div className="space-y-3">
                          {groups.map((group) => (
                            <div key={`${record.id}-photo-group-${group.label}`} className="space-y-1.5">
                              <div className="text-[11px] font-black text-slate-700">
                                {group.label}（{group.items.length}枚）
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {group.items.map(({ photo, index: i }) => (
                                  <div key={`${record.id}-photo-${i}`} className="space-y-1">
                                    <img
                                      src={photoSrc(photo)}
                                      alt={photo.name || `${group.label} ${i + 1}`}
                                      className="w-full rounded-xl border border-slate-200 bg-white object-contain"
                                    />
                                    {renderFullscreenButton(record, i)}
                                    {renderPhotoDelete(record, i)}
                                  </div>
                                ))}
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                )}
                {sectionsToShow.length === 0 && !record.overallText && !record.memoOverallText && (
                  <div className="text-xs text-slate-600 leading-relaxed">
                    <RenderMarkdown text={record.rawText} />
                  </div>
                )}
                {sectionsToShow.map((section, idx) => {
                  const headingText =
                    section.heading ||
                    `第${idx + 1}問${section.problemId ? `: ${titleById.get(section.problemId) || ''}` : ''}`;
                  const sectionProblem =
                    section.problemId && problemById.has(section.problemId)
                      ? problemById.get(section.problemId)
                      : undefined;
                  const isTextOpen =
                    !!section.problemId && openTextKeys.has(textKey(record.id, section.problemId));
                  const problemText = sectionProblem
                    ? extractEffectiveProblemText(sectionProblem) || sectionProblem.problemText || ''
                    : '';
                  const isSectionCollapsed = collapsedSectionKeys.has(sectionKey(record.id, idx));
                  const answerPhotoIdxs =
                    record.kind === 'exam-set' || record.kind === 'single'
                      ? assignedPhotoIndexes(record, (ref) => isAnswerPhotoForSection(ref, section, idx))
                      : [];
                  const isPhotoOpen = openPhotoSectionKeys.has(sectionKey(record.id, idx));
                  return (
                  <div
                    key={`${record.id}-sec-${idx}`}
                    className="space-y-2"
                    data-nav-anchor={`correction-section-${record.id}-${idx}`}
                    data-testid={
                      section.problemId
                        ? `correction-section-${record.id}-${section.problemId}`
                        : undefined
                    }
                  >
                    <div className="text-xs font-black text-slate-800 flex flex-wrap items-center gap-1.5">
                      <span>{headingText}</span>
                      {typeof section.score === 'number' && (
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white">
                          {section.score} / 30点
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {sectionProblem && !isSectionCollapsed && (
                        <>
                        <button
                          type="button"
                          data-testid="correction-section-text-toggle"
                          data-problem-id={section.problemId}
                          onClick={() => toggleProblemText(record.id, section.problemId)}
                          aria-expanded={isTextOpen}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border text-xs font-black transition-all cursor-pointer active:scale-95 ${
                            isTextOpen
                              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-white'
                              : 'bg-white hover:bg-teal-50 border-teal-300 text-teal-700'
                          }`}
                          title={isTextOpen ? '問題文を閉じる' : '問題文をこの場で開く（ページは変わりません）'}
                        >
                          <FileText className="w-3.5 h-3.5 shrink-0" />
                          <span>{isTextOpen ? '本文を閉じる' : '本文を開く'}</span>
                        </button>
                        {onOpenProblem && (
                          <button
                            type="button"
                            data-testid="correction-section-open-problem"
                            data-problem-id={section.problemId}
                            onClick={() => onOpenProblem(section.problemId)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-teal-600 hover:bg-teal-700 border border-teal-600 text-white text-xs font-black transition-all cursor-pointer active:scale-95"
                            title="問題タブでこの問題の解説を開く"
                          >
                            <BookOpen className="w-3.5 h-3.5 shrink-0" />
                            <span>問題解説を開く</span>
                          </button>
                        )}
                        {onNextAction && (
                          <button
                            type="button"
                            data-testid="correction-section-next-action"
                            data-problem-id={section.problemId}
                            onClick={() => onNextAction(section.problemId)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 border border-indigo-600 text-white text-xs font-black transition-all cursor-pointer active:scale-95"
                            title="この問題を次にどうするか決める（設計図演習・本番セットの予約ボックス／復習ボックス／そのまま）"
                          >
                            <ListPlus className="w-3.5 h-3.5 shrink-0" />
                            <span><NextActionLabel problemId={section.problemId} /></span>
                          </button>
                        )}
                        </>
                      )}
                      {answerPhotoIdxs.length > 0 && !isSectionCollapsed && (
                        <button
                          type="button"
                          data-testid="correction-section-photos-toggle"
                          data-record-id={record.id}
                          data-section-idx={idx}
                          onClick={() => toggleSectionPhotos(record, idx)}
                          aria-expanded={isPhotoOpen}
                          className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl border text-xs font-black transition-all cursor-pointer active:scale-95 ${
                            isPhotoOpen
                              ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-white'
                              : 'bg-white hover:bg-teal-50 border-teal-300 text-teal-700'
                          }`}
                          title={isPhotoOpen ? 'この問題の写真を閉じる' : 'この問題に割り当てた写真をここで開く'}
                        >
                          <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                          <span>{isPhotoOpen ? '写真を閉じる' : `写真を見る（${answerPhotoIdxs.length}枚）`}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="correction-section-collapse-toggle"
                        data-record-id={record.id}
                        data-section-idx={idx}
                        onClick={() => toggleSectionCollapse(record.id, idx)}
                        aria-expanded={!isSectionCollapsed}
                        className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 text-xs font-black transition-all cursor-pointer active:scale-95"
                        title={isSectionCollapsed ? 'この問題を開く' : 'この問題を畳む（見出しだけ残ります）'}
                      >
                        {isSectionCollapsed ? (
                          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{isSectionCollapsed ? 'この問題を開く' : 'この問題を畳む'}</span>
                      </button>
                    </div>
                    {!isSectionCollapsed && (
                      <>
                    {isPhotoOpen && answerPhotoIdxs.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-black text-slate-700">答案の写真（{answerPhotoIdxs.length}枚）</div>
                        {renderAssignedPhotos(
                          record,
                          photoState,
                          answerPhotoIdxs,
                          `correction-section-photos-${record.id}-${section.problemId || idx}`
                        )}
                      </div>
                    )}
                    {sectionProblem && isTextOpen && (
                      <div
                        data-testid="correction-section-problem-text"
                        data-problem-id={section.problemId}
                        className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/90 text-slate-900 leading-relaxed font-sans text-sm sm:text-base shadow-2xs"
                      >
                        {problemText ? (
                          <RenderMarkdown text={problemText} />
                        ) : (
                          <p className="text-slate-500 italic">（問題文テキストが登録されていません）</p>
                        )}
                      </div>
                    )}
                    {record.kind === 'exam-set' || record.kind === 'single' ? (
                      <>
                        {(() => {
                          const parts = getExamSectionParts(section);
                          const renderPart = (
                            kindLabel: string,
                            transcriptionLabel: string,
                            transcription: string,
                            body: string
                          ) => (
                            <div className="space-y-2">
                              <div className="inline-block text-[11px] font-black text-white bg-rose-600 px-2 py-0.5 rounded-md">
                                {kindLabel}
                              </div>
                              {transcription && (
                                <div
                                  className="bg-amber-50/80 border border-amber-200 rounded-xl p-2 sm:p-3"
                                  data-quote-container
                                  data-correction-quote
                                  data-record-id={record.id}
                                  data-section-idx={idx}
                                >
                                  <div className="text-[10px] font-black text-amber-700 mb-1.5">{transcriptionLabel}</div>
                                  <div className="text-[15px] leading-[1.9]">
                                    <RenderMarkdown text={transcription} />
                                  </div>
                                </div>
                              )}
                              {body && (
                                <div
                                  className="text-[15px] leading-[1.9]"
                                  data-quote-container
                                  data-correction-quote
                                  data-record-id={record.id}
                                  data-section-idx={idx}
                                >
                                  <RenderMarkdown text={body} />
                                </div>
                              )}
                            </div>
                          );
                          // メモ評価は回の先頭の塊にまとめて出すので、ここでは採点だけ出す
                          return (
                            <>
                              {parts.hasGrading &&
                                renderPart('採点（答案）', '✍️ 答案の書き起こし', parts.gradingTranscription, parts.gradingBody)}
                            </>
                          );
                        })()}
                      </>
                    ) : (
                      <>
                        {section.transcription && (
                          <div
                            className="bg-amber-50/80 border border-amber-200 rounded-xl p-2 sm:p-3"
                            data-quote-container
                            data-correction-quote
                            data-record-id={record.id}
                            data-section-idx={idx}
                          >
                            <div className="text-[10px] font-black text-amber-700 mb-1.5">✍️ メモの書き起こし</div>
                            <div className="text-[15px] leading-[1.9]">
                              <RenderMarkdown text={section.transcription} />
                            </div>
                          </div>
                        )}
                        {section.body && (
                          <div
                            className="text-[15px] leading-[1.9]"
                            data-quote-container
                            data-correction-quote
                            data-record-id={record.id}
                            data-section-idx={idx}
                          >
                            <RenderMarkdown text={section.body} />
                          </div>
                        )}
                      </>
                    )}
                    {onUpdateRecord && (
                      <CorrectionQASection
                        title="この添削への質問"
                        qaLog={section.qaLog}
                        templates={CORRECTION_SECTION_QUESTION_TEMPLATES}
                        buildPrompt={(q, badge, quoteList) =>
                          generateCorrectionSectionAiPrompt({
                            problem: sectionProblem || null,
                            section,
                            overallText: record.overallText,
                            question: q,
                            templateBadge: badge,
                            quotes: quoteList,
                          })
                        }
                        quotes={quotes[quoteKey(record.id, idx)] || []}
                        onRemoveQuote={(i) => removeQuote(record.id, idx, i)}
                        onClearQuotes={() => clearQuotes(record.id, idx)}
                        {...qaHandlers(record, idx)}
                        testIdPrefix={`correction-${record.id}-sec-${idx}`}
                      />
                    )}
                      </>
                    )}
                    {section.problemId &&
                      (museCommentsByRecordProblem?.[
                        museCommentProblemKey(record.id, section.problemId)
                      ] || []).length > 0 && (
                        <div
                          className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-3"
                          data-testid={`muse-problem-comments-${record.id}-${section.problemId}`}
                        >
                          <div className="text-xs font-black text-indigo-800">
                            Museからの講評（巡回）・この問題
                          </div>
                          {(
                            museCommentsByRecordProblem?.[
                              museCommentProblemKey(record.id, section.problemId)
                            ] || []
                          ).map((c) => renderMuseComment(c))}
                        </div>
                      )}
                    {section.problemId &&
                      (museRelatedCommentsByRecordProblem?.[
                        museCommentProblemKey(record.id, section.problemId)
                      ] || []).length > 0 && (
                        <div
                          className="space-y-1.5 rounded-lg border border-indigo-100/80 bg-white/60 px-2.5 py-2"
                          data-testid={`muse-related-comments-${record.id}-${section.problemId}`}
                        >
                          <div className="text-[11px] font-black text-indigo-700">
                            Museからの講評・この問題に関連{' '}
                            {(museRelatedCommentsByRecordProblem?.[
                              museCommentProblemKey(record.id, section.problemId)
                            ] || []).length}
                            件
                          </div>
                          {(
                            museRelatedCommentsByRecordProblem?.[
                              museCommentProblemKey(record.id, section.problemId)
                            ] || []
                          ).map((placement) =>
                            renderMuseComment(placement.comment, {
                              placementKey: `related-${section.problemId}-${placement.comment.id}`,
                              relatedNote: placement.note,
                              compact: true,
                            })
                          )}
                        </div>
                      )}
                  </div>
                  );
                })}
                {record.memoOverallText && record.kind !== 'exam-set' && record.kind !== 'single' && (
                  <div className="space-y-2" data-nav-anchor={`correction-memo-overall-${record.id}`}>
                    <div className="text-xs font-black text-slate-800">設計図評価のまとめ</div>
                    <div
                      className="text-[15px] leading-[1.9]"
                      data-quote-container
                      data-correction-quote
                      data-record-id={record.id}
                      data-section-idx="record"
                    >
                      <RenderMarkdown text={record.memoOverallText} />
                    </div>
                  </div>
                )}
                {record.overallText && (
                  <div className="space-y-2" data-nav-anchor={`correction-overall-${record.id}`}>
                    <div className="text-xs font-black text-slate-800">全体講評</div>
                    <div
                      className="text-[15px] leading-[1.9]"
                      data-quote-container
                      data-correction-quote
                      data-record-id={record.id}
                      data-section-idx="record"
                    >
                      <RenderMarkdown text={record.overallText} />
                    </div>
                  </div>
                )}

                {(museCommentsByRecordId?.[record.id] || []).filter((c) => !c.problemId).length > 0 && (
                  <div className="space-y-2 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-3">
                    <div className="text-xs font-black text-indigo-800">Museからの講評（巡回）・回全体</div>
                    {(museCommentsByRecordId?.[record.id] || [])
                      .filter((c) => !c.problemId)
                      .map((c) => renderMuseComment(c))}
                    <p className="text-[11px] text-slate-500">採点のやり直しではなく、その回の解き方と過去の記録・ミス記録とのつながりを見た講評です。問題ごとの講評は各問題のところにあります。</p>
                  </div>
                )}

                {onUpdateRecord && (
                  <CorrectionQASection
                    title="全体への質問"
                    qaLog={record.qaLog}
                    templates={CORRECTION_RECORD_QUESTION_TEMPLATES}
                    buildPrompt={(q, badge, quoteList) =>
                      generateCorrectionRecordAiPrompt({
                        record,
                        problems,
                        question: q,
                        templateBadge: badge,
                        quotes: quoteList,
                      })
                    }
                    quotes={quotes[quoteKey(record.id, null)] || []}
                    onRemoveQuote={(i) => removeQuote(record.id, null, i)}
                    onClearQuotes={() => clearQuotes(record.id, null)}
                    {...qaHandlers(record, null)}
                    testIdPrefix={`correction-${record.id}-record`}
                  />
                )}

                {record.driveUrl ? (
                  <DriveLinkBlock url={record.driveUrl} label="原稿を開く（Drive・原寸）" />
                ) : null}

                {(onReimport || onDelete) && (
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    {onReimport && deleteConfirmId !== record.id && (
                      <>
                        <button
                          type="button"
                          data-testid="correction-reimport-button"
                          onClick={() => onReimport(record)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-teal-50 border border-teal-300 text-teal-700 text-xs font-black transition-all cursor-pointer active:scale-95"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>取り込み直す</span>
                        </button>
                        <span className="text-[11px] text-slate-500">新しい返信でこの記録を上書きします（写真・日時はそのまま残ります）</span>
                      </>
                    )}
                    {onDelete && deleteConfirmId !== record.id && (
                      <button
                        type="button"
                        data-testid="correction-delete-button"
                        onClick={() => setDeleteConfirmId(record.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-rose-50 border border-rose-300 text-rose-600 text-xs font-black transition-all cursor-pointer active:scale-95 ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>削除</span>
                      </button>
                    )}
                    {onDelete && deleteConfirmId === record.id && (
                      <>
                        <span className="text-[11px] font-bold text-rose-600">この記録を削除しますか？（写真も一緒に消えます・元に戻せません）</span>
                        <button
                          type="button"
                          data-testid="correction-delete-confirm-button"
                          onClick={() => { setDeleteConfirmId(null); onDelete(record); }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-700 border border-rose-600 text-white text-xs font-black transition-all cursor-pointer active:scale-95"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>削除する</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteConfirmId(null)}
                          className="inline-flex items-center px-3.5 py-2 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-slate-600 text-xs font-black transition-all cursor-pointer active:scale-95"
                        >
                          <span>やめる</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
      {expandedIds.size > 0 && (
        <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40 flex flex-col items-end gap-2">
          {navTargetRecord && (
            <div className="relative">
              <button
                type="button"
                data-testid="correction-section-nav-btn"
                data-record-id={navTargetRecord.id}
                onClick={() => setNavOpen((v) => !v)}
                className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-teal-700 hover:bg-teal-800 text-white border border-teal-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer"
                title="セクションへ移動（開いている記録の中を移動）"
                aria-label="セクションへ移動"
                aria-expanded={navOpen}
              >
                {navOpen ? <X className="w-5 h-5 sm:w-6 sm:h-6" /> : <List className="w-5 h-5 sm:w-6 sm:h-6" />}
              </button>
              {navOpen && (
                <div
                  data-testid="correction-section-nav-panel"
                  data-record-id={navTargetRecord.id}
                  className="absolute right-[calc(100%+10px)] bottom-0 z-50 w-72 max-w-[78vw] max-h-[62vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2"
                >
                  <div className="px-2 pt-1.5 pb-1 text-[10px] font-extrabold text-slate-500">
                    セクションへ移動（タップでジャンプ）
                  </div>
                  <div className="px-2 pb-1 text-[10px] text-slate-500 leading-relaxed">
                    {formatDate(navTargetRecord.createdAt)}の記録が対象です
                    {expandedIds.size > 1 ? '（最後に開いた記録）' : ''}
                  </div>
                  {buildNavEntries(navTargetRecord).map((entry) => (
                    <button
                      key={entry.key}
                      type="button"
                      data-testid="correction-section-nav-item"
                      data-nav-key={entry.key}
                      data-record-id={navTargetRecord.id}
                      onClick={() => jumpToNavEntry(navTargetRecord, entry)}
                      className="w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
                    >
                      <span className="flex-1 min-w-0 text-xs font-extrabold text-slate-700 truncate">{entry.label}</span>
                      {entry.sub && (
                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-600 text-white shrink-0">{entry.sub}</span>
                      )}
                      <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            data-testid="correction-floating-close"
            onClick={() => {
              setNavOpen(false);
              handleFloatingClose();
            }}
            className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-teal-600 text-white text-xs font-black shadow-lg shadow-teal-600/25 hover:bg-teal-700 active:scale-95 transition-all cursor-pointer"
          >
            <X className="w-4 h-4" />
            閉じる
          </button>
        </div>
      )}
      {fullscreenPhoto &&
        (() => {
          const record = records.find((r) => r.id === fullscreenPhoto.recordId);
          const loaded = photoStates[fullscreenPhoto.recordId]?.photos;
          if (!record || !loaded || loaded.length === 0) return null;
          return (
            <VaultPhotoFullscreen
              photos={loaded.map((photo, i) => ({
                src: photoSrc(photo),
                alt: photo.name || `写真 ${i + 1}`,
                label: record.media[i]?.label || photo.name || `写真 ${i + 1}`,
              }))}
              initialIndex={fullscreenPhoto.index}
              onClose={() => setFullscreenPhoto(null)}
            />
          );
        })()}
    </div>
  );
};

export default CorrectionHistoryList;
