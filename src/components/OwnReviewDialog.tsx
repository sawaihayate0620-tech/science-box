import React, { useEffect, useState } from 'react';
import { RefreshCcw, X } from 'lucide-react';
import type { MathProblem } from '../types';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { RenderMarkdown } from '../lib/math';

interface OwnReviewDialogProps {
  problem: MathProblem | null;
  onSave: (reason: string) => void;
  onClose: () => void;
}

/**
 * 「復習に入れる」窓（2026-11-27 ユーザー設計・v116）。
 * なぜこれを復習するかを本人が書く。その理由が、今日の復習の
 * 「自分の復習リスト」ではタイトルとして大きく出る。
 */
export default function OwnReviewDialog({ problem, onSave, onClose }: OwnReviewDialogProps) {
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
      data-testid="own-review-dialog"
      className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="復習に入れる"
        className="bg-white w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 px-4 pt-4 pb-3 border-b border-slate-100">
          <div className="flex-1 min-w-0">
            <h3 className="flex items-center gap-1.5 font-extrabold text-slate-900 text-sm sm:text-base">
              <RefreshCcw className="w-4.5 h-4.5 text-teal-600 shrink-0" />
              復習に入れる
            </h3>
            <p className="text-xs font-bold text-slate-500 mt-1 truncate">{problem.title || '（タイトルなし）'}</p>
            <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
              なぜこれを復習するかを書いてください。書いた理由が、今日の復習の「自分の復習リスト」でタイトルとして出ます。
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
          <div className="space-y-2">
            <textarea
              data-testid="own-review-reason-input"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="例：場合分けの境界の決め方があやふや／(1)の結果を(2)に繋ぐ練習をしたい"
              rows={3}
              className="w-full text-base sm:text-sm leading-relaxed border border-teal-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-300 focus:border-teal-300"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="own-review-save"
                onClick={handleSave}
                disabled={!draft.trim()}
                className="px-3.5 py-2 bg-teal-600 hover:bg-teal-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white rounded-lg text-xs font-extrabold cursor-pointer active:scale-95 transition-all"
              >
                復習リストに入れる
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
