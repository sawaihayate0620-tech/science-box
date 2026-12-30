import React, { useEffect, useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { Crosshair, Trash2, X } from 'lucide-react';
import type { MathProblem } from '../types';
import { stuckMemoSourceLabel, type StuckMemo, type StuckMemoSource } from '../lib/stuckMemos';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { RenderMarkdown } from '../lib/math';
import { SUBJECT_MISTAKE_HINTS, subjectOfProblem } from '../lib/subjectPayload';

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
  const [draftProblemId, setDraftProblemId] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);

  // 同じ問題で閉じて開き直しても下書きを消さない。別の問題を開いた時だけ空にする。
  useEffect(() => {
    if (problem && problem.id !== draftProblemId) {
      setDraft('');
      setDraftProblemId(problem.id);
      setSavedFlash(false);
    }
  }, [problem, draftProblemId]);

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
  const subject = subjectOfProblem(problem);
  const hints = subject ? SUBJECT_MISTAKE_HINTS[subject] : ['小問：', '場面：', '落とし方：'];

  const handleSave = () => {
    const text = draft.trim();
    if (!text) return;
    onSave(text);
    setDraft('');
    setSavedFlash(true);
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
            className="shrink-0 w-11 h-11 flex items-center justify-center text-slate-500 hover:text-slate-600 cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1.5" data-testid="stuck-memo-subject-hints">
              {hints.map((hint) => (
                <button key={hint} type="button" onClick={() => setDraft((d) => d.includes(hint) ? d : `${d}${d && !d.endsWith('\n') ? '\n' : ''}${hint}`)} className="min-h-[44px] px-3 py-2 rounded-full bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 cursor-pointer active:scale-95">{hint}</button>
              ))}
              <span className="text-[11px] text-slate-500 self-center">合図は任意。使わなくても保存できる。</span>
            </div>
            <textarea
              data-testid="stuck-memo-input"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setSavedFlash(false); }}
              placeholder={subject ? `${subject}のミスを1行で。合図は任意で、空欄のまま保存しなくてよい` : 'どこで、どう落としたかを1行で'}
              rows={3}
              className="w-full text-base sm:text-sm leading-relaxed border border-amber-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-300 focus:border-amber-300"
            />
            {savedFlash && (
              <p className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2" data-testid="stuck-memo-saved">
                ミス記録を保存しました。巡回が読みます。続けて書くか、閉じて次の問題へ進めます。
              </p>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="stuck-memo-save"
                onClick={handleSave}
                disabled={!draft.trim()}
                className="min-h-[44px] px-4 py-2 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-sm font-extrabold cursor-pointer active:scale-95 transition-all"
              >
                保存する
              </button>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-3 py-2 text-slate-500 hover:text-slate-700 text-sm font-extrabold cursor-pointer"
              >
                閉じる
              </button>
            </div>
          </div>
          <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2" data-testid="stuck-memo-context">
            <summary className="min-h-[44px] flex items-center text-xs font-extrabold text-slate-600 cursor-pointer">問題文と今までのミス記録を見る</summary>
            <div className="mt-3 space-y-3">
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
                      className="min-h-[44px] px-3 py-2 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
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

            </div>
          </details>
        </div>
      </div>
    </div>
  );
}
