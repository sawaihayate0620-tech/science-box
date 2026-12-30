import React, { useEffect, useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { Crosshair, Trash2, X } from 'lucide-react';
import type { MathProblem } from '../types';
import { stuckMemoSourceLabel, type StuckMemo, type StuckMemoSource } from '../lib/stuckMemos';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { RenderMarkdown } from '../lib/math';

interface StuckMemoDialogProps {
  problem: MathProblem | null;
  /** 書く入口（演習で詰まった時 / あとから追加） */
  source: StuckMemoSource;
  /** この問題に付いている既存のメモ（新しい順） */
  memos: StuckMemo[];
  onSave: (text: string) => void;
  onDeleteMemo: (memoId: string) => void;
  onClose: () => void;
}

/**
 * ミス記録を書く窓。どの入口から開いても同じ形:
 * 問題文を大きく同じ窓に出し、その問題に付いた既存のメモを見ながら、
 * 新しいメモを1件足せる。保存すると問題は「ミス記録」側に並ぶ。
 */
export default function StuckMemoDialog({
  problem,
  source,
  memos,
  onSave,
  onDeleteMemo,
  onClose,
}: StuckMemoDialogProps) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    setDraft('');
  }, [problem?.id]);

  useEffect(() => {
    if (!problem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [problem, onClose]);

  if (!problem) return null;
  const problemText = (extractEffectiveProblemText(problem) || problem.problemText || '').trim();

  const handleSave = () => {
    const text = draft.trim();
    if (!text) return;
    onSave(text);
    setDraft('');
  };

  return (
    <div
      data-testid="stuck-memo-dialog"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ミス記録を書く"
        className="bg-white w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 px-4 pt-4 pb-3 border-b border-slate-100">
          <div className="flex-1 min-w-0">
            <h3 className="flex items-center gap-1.5 font-extrabold text-slate-900 text-sm sm:text-base">
              <Crosshair className="w-4.5 h-4.5 text-amber-500 shrink-0" />
              ミス記録を書く
            </h3>
            <p className="text-xs font-bold text-slate-500 mt-1 truncate">{problem.title || '（タイトルなし）'}</p>
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              どこで・どう詰まったかを自分の言葉で。書いた問題は「ミス記録」に並び、巡回も読みます。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 p-1.5 text-slate-500 hover:text-slate-600 cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          {problemText && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-base leading-relaxed text-slate-800">
              <RenderMarkdown text={problemText} />
            </div>
          )}
          {memos.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-extrabold text-slate-500">この問題のミス記録（{memos.length} 件）</div>
              {memos.map((m) => (
                <div key={m.id} className="border-l-2 border-amber-300 pl-2.5 py-0.5">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-[9px] font-extrabold bg-amber-500 text-white px-1.5 py-0.1 rounded">
                      {stuckMemoSourceLabel(m.source)}
                    </span>
                    <span className="text-[9px] font-bold text-slate-500">
                      {(m.createdAt || '').slice(0, 10).replace(/-/g, '/')}
                    </span>
                    <span className="flex-1" />
                    <button
                      type="button"
                      data-stuck-memo-delete={m.id}
                      onClick={() => {
                        void (async () => {
                          const ok = await confirmDialog({
                            title: 'ミス記録を削除しますか？',
                            message: 'このメモを削除します。',
                            confirmText: '削除する',
                            danger: true,
                          });
                          if (ok) onDeleteMemo(m.id);
                        })();
                      }}
                      className="px-2 py-0.5 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
                      title="このメモを削除する"
                    >
                      <Trash2 className="w-3 h-3" /> 削除
                    </button>
                  </div>
                  <p className="mt-1 text-[13px] leading-relaxed text-slate-700 whitespace-pre-wrap break-words">{m.text}</p>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <textarea
              data-testid="stuck-memo-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={
                source === 'exercise'
                  ? '例：(2) で、(1) の結果をどう使うか見えなかった／条件を式に直す所で止まった'
                  : '例：場合分けの境界でいつも迷う／最初の一手が出なかった'
              }
              rows={3}
              className="w-full text-base sm:text-sm leading-relaxed border border-amber-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-300 focus:border-amber-300"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="stuck-memo-save"
                onClick={handleSave}
                disabled={!draft.trim()}
                className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
              >
                保存する
              </button>
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-2 text-slate-500 hover:text-slate-700 text-xs font-extrabold cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
