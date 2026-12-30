import React, { useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { ChevronRight, ChevronUp, Crosshair, Pencil, Trash2 } from 'lucide-react';
import { RenderMarkdown } from '../lib/math';
import { selectedMistakeSectionLabel, type SelectedMistake } from '../lib/selectedMistakes';

interface SelectedMistakesSectionProps {
  /** この問題の選択式ミス記録 */
  records: SelectedMistake[];
  onDelete: (id: string) => void;
  onUpdateComment: (id: string, comment: string) => void;
  /** 引用文の修正（v365） */
  onUpdateQuote?: (id: string, quoteText: string) => void;
}

/**
 * 問題詳細の気づきメモの下に置く「ミス記録」セクション。
 * 解説から選んだ「ここで間違えた」段落（引用）と、自分のコメントを
 * セットで見せる。記録が無い問題では何も出さない。
 */
export default function SelectedMistakesSection({ records, onDelete, onUpdateComment, onUpdateQuote }: SelectedMistakesSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [commentDraft, setCommentDraft] = useState('');
  // 引用文の修正（v365）
  const [editingQuoteId, setEditingQuoteId] = useState<string | null>(null);
  const [quoteDraft, setQuoteDraft] = useState('');
  // 1件ずつ折りたたみ（v363）: デフォルトは全部閉じて、自分のコメントを題に出す
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const toggleOpen = (id: string) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (!records || records.length === 0) return null;

  const ordered = [...records].sort(
    (a, b) => a.sectionIndex - b.sectionIndex || (a.createdAt < b.createdAt ? -1 : 1)
  );

  return (
    <div className="bg-white border border-indigo-200 rounded-2xl p-4 sm:p-5 space-y-1 shadow-2xs">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-2xs">
          <Crosshair className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
            ミス記録
            <span className="ml-1.5 text-[10px] bg-indigo-100 text-indigo-700 font-bold px-1.5 py-0.2 rounded">
              {records.length} 件
            </span>
          </h4>
        </div>
      </div>
      <div className="divide-y divide-slate-100">
        {ordered.map((r) => {
          const isEditing = editingId === r.id;
          const dateLabel = (r.createdAt || '').slice(0, 10).replace(/-/g, '/');
          const isOpen = openIds.has(r.id) || isEditing || editingQuoteId === r.id;
          if (!isOpen) {
            return (
              <button
                key={r.id}
                type="button"
                data-testid="selected-mistake-toggle"
                aria-expanded={false}
                onClick={() => toggleOpen(r.id)}
                className="w-full flex items-center gap-2 py-2.5 text-left cursor-pointer"
                title="ミス記録を開く"
              >
                <ChevronRight className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="flex-1 min-w-0 text-[13px] font-bold text-slate-800 leading-snug line-clamp-2 break-words">
                  {r.comment && r.comment.trim()
                    ? r.comment.trim()
                    : `コメントなし（${selectedMistakeSectionLabel(r)}）`}
                </span>
                {dateLabel && <span className="text-[9px] font-bold text-slate-500 shrink-0">{dateLabel}</span>}
              </button>
            );
          }
          return (
            <div key={r.id} className="py-3">
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-[9px] font-extrabold bg-indigo-600 text-white px-1.5 py-0.1 rounded">ミス記録</span>
                <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-1 py-0.1 rounded max-w-full truncate">
                  {selectedMistakeSectionLabel(r)}
                </span>
                {dateLabel && <span className="text-[9px] font-bold text-slate-500">{dateLabel}</span>}
                <span className="flex-1" />
                <button
                  type="button"
                  data-testid="selected-mistake-close"
                  aria-expanded={true}
                  onClick={() => toggleOpen(r.id)}
                  className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white text-slate-600 border border-slate-300 flex items-center gap-0.5 cursor-pointer"
                  title="このミス記録を畳む"
                >
                  <ChevronUp className="w-3 h-3" /> 閉じる
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void (async () => {
                      const ok = await confirmDialog({
                        title: 'ミス記録を削除しますか？',
                        message: '解説から選んだこのミス記録を削除します。',
                        confirmText: '削除する',
                        danger: true,
                      });
                      if (ok) onDelete(r.id);
                    })();
                  }}
                  className="px-2 py-0.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                  title="このミス記録を削除する"
                >
                  <Trash2 className="w-3 h-3" /> 削除
                </button>
              </div>

              {/* 引用段落（v365: 後から修正できる） */}
              {editingQuoteId === r.id ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    value={quoteDraft}
                    onChange={(e) => setQuoteDraft(e.target.value)}
                    rows={4}
                    data-testid={`selected-mistake-quote-input-${r.id}`}
                    className="w-full text-[13px] leading-relaxed border border-indigo-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-300"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      data-testid={`selected-mistake-quote-save-${r.id}`}
                      disabled={!quoteDraft.trim()}
                      onClick={() => {
                        onUpdateQuote?.(r.id, quoteDraft);
                        setEditingQuoteId(null);
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      引用を保存する
                    </button>
                    <button
                      type="button"
                      data-testid={`selected-mistake-quote-cancel-${r.id}`}
                      onClick={() => setEditingQuoteId(null)}
                      className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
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
                  <div className="border border-indigo-200 bg-slate-50 rounded-xl px-3 py-2 text-[13px] leading-relaxed text-slate-700">
                    <RenderMarkdown text={r.quoteText} />
                  </div>
                  {onUpdateQuote && (
                    <button
                      type="button"
                      data-testid={`selected-mistake-quote-edit-${r.id}`}
                      onClick={() => {
                        setEditingQuoteId(r.id);
                        setQuoteDraft(r.quoteText || '');
                      }}
                      className="mt-1.5 px-2 py-0.5 bg-white hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                      title="引用文を修正する"
                    >
                      <Pencil className="w-3 h-3" /> 引用を編集
                    </button>
                  )}
                </div>
              )}

              {/* 自分のコメント */}
              {isEditing ? (
                <div className="mt-2 space-y-2">
                  <textarea
                    value={commentDraft}
                    onChange={(e) => setCommentDraft(e.target.value)}
                    placeholder="自分のコメント（任意）：どう間違えたか、正しい段落との違いなど"
                    rows={2}
                    className="w-full text-xs leading-relaxed border border-indigo-200 rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-300 focus:border-indigo-300"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-mistake-comment-save={r.id}
                      onClick={() => {
                        onUpdateComment(r.id, commentDraft);
                        setEditingId(null);
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      保存する
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-500 border border-slate-200 rounded-lg text-[11px] font-extrabold cursor-pointer active:scale-95"
                    >
                      キャンセル
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-2 flex items-start gap-2">
                  <div className="flex-1 min-w-0">
                    {r.comment && r.comment.trim() ? (
                      <p className="text-xs text-slate-700 leading-relaxed break-words">
                        <span className="font-extrabold text-indigo-700">自分のコメント：</span>
                        {r.comment}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-500">コメントなし</p>
                    )}
                  </div>
                  <button
                    type="button"
                    data-mistake-comment-edit={r.id}
                    onClick={() => {
                      setEditingId(r.id);
                      setCommentDraft(r.comment || '');
                    }}
                    className="shrink-0 px-2 py-0.5 bg-white hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                    title="コメントを編集する"
                  >
                    <Pencil className="w-3 h-3" /> コメントを編集
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
