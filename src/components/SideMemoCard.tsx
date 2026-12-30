import React, { useState } from 'react';
import { ChevronDown, ChevronUp, LifeBuoy, MapPin, Pencil, Scissors, Trash2 } from 'lucide-react';
import { confirmDialog } from './ui/confirm-dialog';
import { RenderMarkdown } from '../lib/math';
import {
  isSideMemoHelpCancelled,
  isSideMemoHelpPending,
  SIDE_MEMO_KIND_LABELS,
  type SideMemo,
  type SideMemoKind,
} from '../lib/sideMemos';
import type { MuseSideMemoReply } from '../lib/musePatrol';

export interface SideMemoCardProps {
  memo: SideMemo;
  replies: MuseSideMemoReply[];
  /** 追加直後などに目立たせる */
  highlighted?: boolean;
  onUpdateMemo: (id: string, patch: Partial<Pick<SideMemo, 'comment' | 'kind' | 'quoteText'>>) => void;
  onRequestHelp: (id: string) => void;
  /** 外部AIに今聞く（v253〜）。引用を質問欄へ送る。無ければタイプ選択は出さない */
  onAskExternal?: (memo: SideMemo) => void;
  /** 助け依頼の取り消し（依頼中のみ表示。v213〜） */
  onCancelHelp?: (id: string) => void;
  onDeleteMemo: (id: string) => void;
  /** 選択範囲の変更（v213〜）。押すと解説に戻って選び直す */
  onReselect?: (id: string) => void;
  /** 引用位置へ飛ぶ（引き出し一覧から。v213〜） */
  onJumpToPosition?: (id: string) => void;
  /** 引用文の位置を特定できず「位置へ」を押せない（無言で失敗させない。v219〜） */
  jumpDisabled?: boolean;
  /** 今見えている解説に付いているメモか（引き出しで先頭・印付け。v213〜） */
  attachedToVisible?: boolean;
  /** 未読の返信があるか（返信の初期開閉: 未読は開く・既読は畳む。v213〜） */
  repliesUnread?: boolean;
  /**
   * 下の別のメモと重なりそうなため折りたたむ（v213〜）。
   * 本体（コメント・助けボタン）と返信を畳み、「続きを開く」で展開できる。
   */
  autoFold?: boolean;
}

const KIND_ORDER: SideMemoKind[] = ['wakaranai', 'gimon', 'kizuki'];

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
}

/**
 * 付箋メモのカード1枚（v211〜、v213で引き出しと位置の横の展開で共用）。
 * 引用・一言・種類・「助けを呼ぶ」を持ち、巡回の返信は
 * メモへの返信としてカードの下にぶら下がる。
 */
export default function SideMemoCard({
  memo,
  replies,
  highlighted,
  onUpdateMemo,
  onRequestHelp,
  onAskExternal,
  onCancelHelp,
  onDeleteMemo,
  onReselect,
  onJumpToPosition,
  jumpDisabled,
  attachedToVisible,
  repliesUnread,
  autoFold,
}: SideMemoCardProps) {
  const [bodyOverride, setBodyOverride] = useState<boolean | null>(null);
  const [repliesOverride, setRepliesOverride] = useState<boolean | null>(null);
  const bodyOpen = bodyOverride ?? !autoFold;
  const repliesOpen = repliesOverride ?? (!!repliesUnread && !autoFold);
  const [draft, setDraft] = useState<string | null>(null);
  // 引用文の修正（v365）
  const [quoteDraft, setQuoteDraft] = useState<string | null>(null);
  // 質問タイプの選択中（v253〜）
  const [choosingType, setChoosingType] = useState(false);
  const comment = draft ?? memo.comment;
  const dirty = comment !== memo.comment;
  const pending = isSideMemoHelpPending(memo, replies.map((r) => r.createdAt));
  const answered = !!memo.helpRequestedAt && !pending && !isSideMemoHelpCancelled(memo);

  return (
    <div
      className={`rounded-xl border px-2.5 py-2.5 break-words ${
        highlighted ? 'border-teal-400 bg-teal-50/60' : 'border-slate-200 bg-white'
      }`}
      data-testid={`side-memo-card-${memo.id}`}
    >
      <div className="flex items-center gap-1 flex-wrap">
        {KIND_ORDER.map((kind) => (
          <button
            key={kind}
            type="button"
            onClick={() => onUpdateMemo(memo.id, { kind })}
            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border cursor-pointer active:scale-95 ${
              memo.kind === kind
                ? 'bg-teal-600 text-white border-teal-600'
                : 'bg-white text-slate-500 border-slate-200'
            }`}
            data-testid={`side-memo-kind-${memo.id}-${kind}`}
          >
            {SIDE_MEMO_KIND_LABELS[kind]}
          </button>
        ))}
        {memo.sectionTitle && (
          <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded max-w-[40%] truncate">
            {memo.sectionTitle}
          </span>
        )}
        {memo.source === 'chat' && (
          <span
            className="text-[9px] font-bold bg-violet-100 text-violet-700 px-1.5 py-0.5 rounded"
            data-testid={`side-memo-source-${memo.id}`}
          >
            保存された質疑応答ノート
          </span>
        )}
        {attachedToVisible && (
          <span
            className="text-[9px] font-black bg-teal-600 text-white px-1.5 py-0.5 rounded"
            data-testid={`side-memo-visible-chip-${memo.id}`}
          >
            今見えている所
          </span>
        )}
        <span className="text-[9px] font-bold text-slate-500">{formatDate(memo.createdAt)}</span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => {
            void (async () => {
              const ok = await confirmDialog({
                title: '付箋メモを削除しますか？',
                message:
                  'この引用カードと一言メモを削除します。巡回の返信は残りますが、表示されなくなります。',
                confirmText: '削除する',
                danger: true,
              });
              if (ok) onDeleteMemo(memo.id);
            })();
          }}
          className="px-2 py-0.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
          data-testid={`side-memo-delete-${memo.id}`}
        >
          <Trash2 className="w-3 h-3" /> 削除
        </button>
      </div>

      {quoteDraft !== null ? (
        <div className="mt-2 space-y-2">
          <textarea
            value={quoteDraft}
            onChange={(e) => setQuoteDraft(e.target.value)}
            rows={4}
            data-testid={`side-memo-quote-input-${memo.id}`}
            className="w-full text-[13px] leading-relaxed border border-teal-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-300"
          />
          <p className="text-[11px] font-bold text-slate-500">
            引用を大きく変えると、解説内の印が付かなくなることがあります
          </p>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              data-testid={`side-memo-quote-save-${memo.id}`}
              disabled={!quoteDraft.trim()}
              onClick={() => {
                onUpdateMemo(memo.id, { quoteText: quoteDraft });
                setQuoteDraft(null);
              }}
              className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-black cursor-pointer active:scale-95"
            >
              引用を保存する
            </button>
            <button
              type="button"
              data-testid={`side-memo-quote-cancel-${memo.id}`}
              onClick={() => setQuoteDraft(null)}
              className="px-3 py-1.5 bg-white border border-slate-300 text-slate-600 rounded-lg text-[11px] font-black cursor-pointer active:scale-95"
            >
              キャンセル
            </button>
            {!quoteDraft.trim() && (
              <span className="text-[11px] font-bold text-rose-600">引用は空にできません</span>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <div className="border-l-4 border-teal-300 bg-slate-50 rounded-r-xl px-3 py-2 text-[13px] leading-relaxed text-slate-700">
            <RenderMarkdown text={memo.quoteText} />
          </div>
          <button
            type="button"
            data-testid={`side-memo-quote-edit-${memo.id}`}
            onClick={() => setQuoteDraft(memo.quoteText || '')}
            className="mt-1.5 px-2 py-0.5 bg-white hover:bg-teal-50 text-slate-500 hover:text-teal-700 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
            title="引用文を修正する"
          >
            <Pencil className="w-3 h-3" /> 引用を編集
          </button>
        </div>
      )}
      <div className="mt-1.5 flex flex-wrap gap-1.5">
      {onJumpToPosition && (
        <button
          type="button"
          disabled={jumpDisabled}
          onClick={() => onJumpToPosition(memo.id)}
          className={
            jumpDisabled
              ? 'px-2.5 py-1 rounded-lg bg-slate-200 text-slate-500 text-[11px] font-black flex items-center gap-1 cursor-not-allowed'
              : 'px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-black flex items-center gap-1 cursor-pointer active:scale-95'
          }
          data-testid={`side-memo-jump-${memo.id}`}
          title={jumpDisabled ? '引用文の位置が見つかりません' : undefined}
        >
          <MapPin className="w-3 h-3" /> {jumpDisabled ? '位置が見つかりません' : '位置へ'}
        </button>
      )}
      {onReselect && (
        <button
          type="button"
          onClick={() => onReselect(memo.id)}
          className="mt-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-300 text-teal-700 text-[11px] font-black flex items-center gap-1 cursor-pointer active:scale-95"
          data-testid={`side-memo-reselect-${memo.id}`}
        >
          <Scissors className="w-3 h-3" /> 範囲を変更
        </button>
      )}
      </div>

      {autoFold && (
        <button
          type="button"
          onClick={() => setBodyOverride(!bodyOpen)}
          className="mt-1.5 px-2.5 py-1 rounded-lg bg-teal-50 border border-teal-200 text-teal-700 text-[11px] font-black flex items-center gap-1 cursor-pointer active:scale-95"
          data-testid={`side-memo-fold-toggle-${memo.id}`}
        >
          {bodyOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          {bodyOpen ? '折りたたむ' : '続きを開く（下のメモと重なるため畳んでいます）'}
        </button>
      )}
      <div className={bodyOpen ? '' : 'hidden'}>
      <textarea
        value={comment}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (dirty) {
            onUpdateMemo(memo.id, { comment });
            setDraft(null);
          }
        }}
        rows={2}
        placeholder="どこが・なぜ分からないか一言（書かなくてもOK）"
        className="mt-2 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs leading-relaxed text-slate-800 focus:outline-none focus:border-teal-400"
        data-testid={`side-memo-comment-${memo.id}`}
      />
      {dirty && (
        <button
          type="button"
          onClick={() => {
            onUpdateMemo(memo.id, { comment });
            setDraft(null);
          }}
          className="mt-1 px-3 py-1 rounded-lg bg-teal-600 text-white text-[11px] font-black cursor-pointer active:scale-95"
          data-testid={`side-memo-comment-save-${memo.id}`}
        >
          一言を保存
        </button>
      )}

      <div className="mt-2 flex flex-wrap items-center gap-2">
        {pending ? (
          <>
            <span
              className="px-2.5 py-1.5 rounded-lg bg-amber-100 text-amber-800 text-[11px] font-black"
              data-testid={`side-memo-pending-${memo.id}`}
            >
              助けを依頼中（次の巡回で返信）
            </span>
            {onCancelHelp && (
              <button
                type="button"
                onClick={() => onCancelHelp(memo.id)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
                data-testid={`side-memo-cancel-help-${memo.id}`}
              >
                取り消す
              </button>
            )}
          </>
        ) : choosingType && onAskExternal ? (
          <>
            <span className="text-[11px] font-black text-slate-600">どちらに聞く？</span>
            <button
              type="button"
              onClick={() => {
                if (dirty) {
                  onUpdateMemo(memo.id, { comment });
                  setDraft(null);
                }
                setChoosingType(false);
                onRequestHelp(memo.id);
              }}
              className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-[11px] font-black cursor-pointer active:scale-95"
              data-testid={`side-memo-ask-claude-${memo.id}`}
            >
              Museに聞く（後で）
            </button>
            <button
              type="button"
              onClick={() => {
                if (dirty) {
                  onUpdateMemo(memo.id, { comment });
                  setDraft(null);
                }
                setChoosingType(false);
                onAskExternal({ ...memo, comment });
              }}
              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black cursor-pointer active:scale-95"
              data-testid={`side-memo-ask-external-${memo.id}`}
            >
              外部AIに聞く（今）
            </button>
            <button
              type="button"
              onClick={() => setChoosingType(false)}
              className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-600 text-[11px] font-black cursor-pointer active:scale-95"
              data-testid={`side-memo-ask-cancel-${memo.id}`}
            >
              やめる
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              if (onAskExternal) {
                setChoosingType(true);
                return;
              }
              if (dirty) {
                onUpdateMemo(memo.id, { comment });
                setDraft(null);
              }
              onRequestHelp(memo.id);
            }}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer active:scale-95"
            data-testid={`side-memo-help-${memo.id}`}
          >
            <LifeBuoy className="w-3.5 h-3.5" />
            {answered ? 'もう一度助けを呼ぶ' : '助けを呼ぶ'}
          </button>
        )}
        {answered && <span className="text-[10px] font-black text-emerald-600">回答済み</span>}
      </div>

      </div>

      {replies.length > 0 && (
        <div className="mt-2.5" data-testid={`side-memo-replies-${memo.id}`}>
          <button
            type="button"
            onClick={() => setRepliesOverride(!repliesOpen)}
            className="flex items-center gap-1 text-[11px] font-black text-indigo-600 cursor-pointer active:scale-95"
            data-testid={`side-memo-replies-toggle-${memo.id}`}
          >
            {repliesOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            巡回のMuseからの返信 {replies.length}件
            {repliesUnread && (
              <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" aria-label="未読" />
            )}
          </button>
          <div className={repliesOpen ? 'mt-1.5 space-y-2' : 'hidden'}>
          {replies.map((reply) => (
            <div
              key={reply.id}
              className="ml-3 border-l-4 border-indigo-300 bg-indigo-50/60 rounded-r-xl px-3 py-2"
              data-testid={`side-memo-reply-${reply.id}`}
            >
              <p className="text-[10px] font-black text-indigo-600 mb-1">
                巡回のMuseからの返信
                {reply.createdAt ? ` ・ ${formatDate(reply.createdAt)}` : ''}
              </p>
              <div className="text-[13px] leading-[1.85] text-slate-800">
                <RenderMarkdown text={reply.body} />
              </div>
            </div>
          ))}
          </div>
        </div>
      )}
    </div>
  );
}
