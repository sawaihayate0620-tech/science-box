import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NotebookPen, X } from 'lucide-react';
import SideMemoCard from './SideMemoCard';
import { isSideMemoLocatable } from './SideMemoAnchors';
import type { SideMemo } from '../lib/sideMemos';
import type { MuseSideMemoReply } from '../lib/musePatrol';
import { buildQuestionListItems } from '../lib/questionList';
import type { ChatMessage } from '../types';

interface SideMemoDrawerProps {
  open: boolean;
  problemId: string;
  problemTitle: string;
  /** この問題の付箋メモ（新しい順） */
  memos: SideMemo[];
  /** メモIDごとの巡回返信 */
  repliesByMemoId: Map<string, MuseSideMemoReply[]>;
  /** 追加直後に目立たせて一言入力へ寄せるメモID */
  focusMemoId?: string | null;
  onClose: () => void;
  onUpdateMemo: (id: string, patch: Partial<Pick<SideMemo, 'comment' | 'kind' | 'quoteText'>>) => void;
  onRequestHelp: (id: string) => void;
  /** 外部AIに今聞く（v253〜） */
  onAskExternal?: (memo: SideMemo) => void;
  /** この問題の外部AI質疑応答（横一覧に並べる。v253〜） */
  chatHistory?: ChatMessage[];
  /** 横一覧の外部AI分をタップした時（下の質疑応答へ移動） */
  onOpenExternal?: () => void;
  onCancelHelp?: (id: string) => void;
  onDeleteMemo: (id: string) => void;
  /** 選択範囲の変更（v213〜） */
  onReselect?: (id: string) => void;
  /** 今見えている解説に近い順のメモID（浮きボタンで開いた時。v213〜） */
  orderIds?: string[] | null;
  /** 今見えている解説に付いているメモID */
  visibleIds?: string[];
  /** 引用位置へ飛ぶ */
  onJumpToPosition?: (id: string) => void;
  /** 受信箱の既読基準（返信の初期開閉用） */
  seenAt?: string;
}

/**
 * 付箋メモ一覧（v211〜）。
 * 問題内のメモ一覧（返信の見落とし防止）。浮きボタンから開く（v220〜）。
 * メモ本体は解説文中の差し込みバーからも開ける（SideMemoAnchors）。
 */
export default function SideMemoDrawer({
  open,
  problemId,
  problemTitle,
  memos,
  repliesByMemoId,
  focusMemoId,
  onClose,
  onUpdateMemo,
  onRequestHelp,
  onAskExternal,
  chatHistory,
  onOpenExternal,
  onCancelHelp,
  onDeleteMemo,
  onReselect,
  orderIds,
  visibleIds,
  onJumpToPosition,
  seenAt,
}: SideMemoDrawerProps) {
  const cardRefs = useRef(new Map<string, HTMLDivElement>());
  // 「位置へ」を押せるメモ（引用文の位置を特定できるもの）。特定できないものは
  // 押しても無言で失敗しないよう、押せない表示にする（v219〜）
  const [locatableIds, setLocatableIds] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setLocatableIds(
        new Set(memos.filter((m) => isSideMemoLocatable(problemId, m)).map((m) => m.id))
      );
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, problemId, memos]);

  useEffect(() => {
    if (!open || !focusMemoId) return;
    const el = cardRefs.current.get(focusMemoId);
    if (el) el.scrollIntoView({ block: 'center' });
  }, [open, focusMemoId, memos.length]);

  if (!open) return null;

  const ordered = orderIds
    ? [...memos].sort((a, b) => {
        const ia = orderIds.indexOf(a.id);
        const ib = orderIds.indexOf(b.id);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      })
    : [...memos].sort((a, b) =>
        a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0
      );

  return createPortal(
    <>
      {/* スマホ幅では背景タップで閉じる。広い画面では本文と並ぶので背景なし */}
      <div
        className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
        onClick={onClose}
        data-testid="side-memo-backdrop"
      />
      <aside
        className="fixed top-0 right-0 z-50 h-full w-[88vw] max-w-md lg:w-[420px] bg-white shadow-2xl border-l border-slate-200 flex flex-col no-print"
        data-testid="side-memo-drawer"
        aria-label="付箋メモ"
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-100">
          <div className="w-7 h-7 rounded-lg bg-teal-600 text-white flex items-center justify-center">
            <NotebookPen className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-black text-slate-900">
              質問の一覧
              {(memos.length + (chatHistory?.length || 0)) > 0 && (
                <span className="ml-1.5 text-[10px] bg-teal-100 text-teal-700 font-bold px-1.5 py-0.5 rounded-full">
                  {buildQuestionListItems(memos, chatHistory || []).length}件
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500 truncate">{problemTitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center cursor-pointer active:scale-95"
            aria-label="付箋メモ一覧を閉じる"
            data-testid="side-memo-close"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
          {ordered.length === 0 && (chatHistory?.length || 0) === 0 ? (
            <div
              className="rounded-xl bg-teal-50/70 border border-teal-100 px-3.5 py-3"
              data-testid="side-memo-empty"
            >
              <p className="text-xs font-bold text-slate-700 leading-relaxed">
                まだ質問はありません。
              </p>
              <p className="text-[11px] text-slate-500 leading-relaxed mt-1">
                解説の分からない箇所を文字選択して「助けを呼ぶ」を押すと、Museに聞く（後で見てもらう）か外部AIに聞く（今聞く）かを選べます。
                Muse分はその文の所に付箋メモとして差し込まれ、夜の巡回で返信が付きます。外部AI分は解説の下にまとまります。
              </p>
            </div>
          ) : (
            buildQuestionListItems(ordered, chatHistory || []).map((item) =>
              item.kind === 'external' ? (
                <div
                  key={`external-${item.id}`}
                  className="rounded-xl border border-indigo-200 bg-indigo-50/50 px-2.5 py-2.5 break-words"
                  data-testid={`question-list-external-${item.id}`}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[9px] font-black bg-indigo-600 text-white px-1.5 py-0.5 rounded">
                      外部AI
                    </span>
                    {item.aiModelName && (
                      <span className="text-[9px] font-bold text-indigo-700">{item.aiModelName}</span>
                    )}
                    <span className="flex-1" />
                    {onOpenExternal && (
                      <button
                        type="button"
                        onClick={onOpenExternal}
                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-black cursor-pointer active:scale-95"
                        data-testid={`question-list-external-open-${item.id}`}
                      >
                        下の質疑応答へ
                      </button>
                    )}
                  </div>
                  {item.question && (
                    <p className="mt-1.5 text-[12px] leading-relaxed text-slate-800 whitespace-pre-wrap line-clamp-4">
                      {item.question}
                    </p>
                  )}
                  {item.answer && (
                    <p className="mt-1 text-[11px] leading-relaxed text-slate-500 whitespace-pre-wrap line-clamp-3">
                      {item.answer}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  key={item.memo.id}
                  ref={(el) => {
                    if (el) cardRefs.current.set(item.memo.id, el);
                    else cardRefs.current.delete(item.memo.id);
                  }}
                >
                  <span
                    className="inline-block mb-1 text-[9px] font-black bg-teal-600 text-white px-1.5 py-0.5 rounded"
                    data-testid={`question-list-muse-badge-${item.memo.id}`}
                  >
                    Muse（付箋メモ）
                  </span>
                  <SideMemoCard
                    memo={item.memo}
                    replies={repliesByMemoId.get(item.memo.id) || []}
                    highlighted={item.memo.id === focusMemoId}
                    onUpdateMemo={onUpdateMemo}
                    onRequestHelp={onRequestHelp}
                    onAskExternal={onAskExternal}
                    onCancelHelp={onCancelHelp}
                    onDeleteMemo={onDeleteMemo}
                    onReselect={onReselect}
                    onJumpToPosition={onJumpToPosition}
                    jumpDisabled={locatableIds !== null && !locatableIds.has(item.memo.id)}
                    attachedToVisible={!!visibleIds?.includes(item.memo.id)}
                    repliesUnread={
                      !!seenAt &&
                      (repliesByMemoId.get(item.memo.id) || []).some((r) => r.createdAt > seenAt)
                    }
                  />
                </div>
              )
            )
          )}
        </div>
      </aside>
    </>,
    document.body
  );
}
