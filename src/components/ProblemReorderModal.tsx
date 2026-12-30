import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, Undo2, X } from 'lucide-react';
import { MathProblem } from '../types';

interface ProblemReorderModalProps {
  problems: MathProblem[];
  onApply: (problemIds: string[]) => void;
  onClose: () => void;
}

/**
 * 演習セット（15分メモ / 本番セット）の問題の順番だけを入れ替える専用モーダル。
 * 誤タップ対策（ユーザー決定 2026-11-22「案1改」）:
 * - カード上の小さいボタンではなく、タイトルだけの専用リストで操作する（全問が1画面に収まりスクロールでズレない）
 * - 上へ/下へボタンは 48px 以上・文字付き・ボタン同士を離す
 * - 「完了」を押すまで呼び出し側には反映しない（キャンセルで破棄、元に戻すで直前の操作を取り消し）
 */
export default function ProblemReorderModal({ problems, onApply, onClose }: ProblemReorderModalProps) {
  const originalIds = useMemo(() => problems.map((p) => p.id), [problems]);
  const [draftIds, setDraftIds] = useState<string[]>(originalIds);
  const [history, setHistory] = useState<string[][]>([]);
  const [lastMovedId, setLastMovedId] = useState<string | null>(null);

  const problemById = useMemo(() => new Map(problems.map((p) => [p.id, p])), [problems]);
  const isChanged = draftIds.some((id, i) => id !== originalIds[i]);

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= draftIds.length) return;
    setHistory((prev) => [...prev, draftIds]);
    const next = [...draftIds];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setDraftIds(next);
    setLastMovedId(moved);
  };

  const handleUndo = () => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      setDraftIds(prev[prev.length - 1]);
      return prev.slice(0, -1);
    });
    setLastMovedId(null);
  };

  const handleApply = () => {
    onApply(draftIds);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-fadeIn">
      <div className="bg-white rounded-3xl max-w-xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black">問題の順番を変える</h3>
            <p className="text-xs text-slate-300 mt-0.5">「完了」を押すまで、元の画面には反映されません</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 flex items-center justify-center rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer shrink-0"
            title="キャンセル"
            aria-label="キャンセル"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 sm:p-4 space-y-2.5 overflow-y-auto">
          {draftIds.map((id, index) => {
            const problem = problemById.get(id);
            if (!problem) return null;
            const isMoved = id === lastMovedId;
            return (
              <div
                key={id}
                className={`flex items-center gap-3 p-3 rounded-2xl border transition-all ${
                  isMoved ? 'border-blue-400 bg-blue-50 ring-2 ring-blue-200' : 'border-slate-200 bg-white'
                }`}
              >
                <span className="text-xs font-black px-2.5 py-1.5 rounded-lg bg-slate-900 text-white shrink-0">
                  第{index + 1}問
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-800 line-clamp-2">{problem.title}</p>
                  <p className="text-[11px] text-slate-500 font-bold mt-0.5 truncate">
                    {problem.university}
                    {problem.field ? ` ・ ${problem.field}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button
                    type="button"
                    onClick={() => move(index, -1)}
                    disabled={index === 0}
                    className="min-w-[72px] min-h-[48px] px-3 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 disabled:hover:border-slate-300 disabled:hover:bg-white text-slate-800 text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 touch-manipulation"
                    aria-label={`第${index + 1}問を上へ`}
                  >
                    <ArrowUp className="w-4 h-4" />
                    <span>上へ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => move(index, 1)}
                    disabled={index === draftIds.length - 1}
                    className="min-w-[72px] min-h-[48px] px-3 rounded-xl bg-white border-2 border-slate-300 hover:border-blue-400 hover:bg-blue-50 disabled:opacity-25 disabled:hover:border-slate-300 disabled:hover:bg-white text-slate-800 text-sm font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 touch-manipulation"
                    aria-label={`第${index + 1}問を下へ`}
                  >
                    <ArrowDown className="w-4 h-4" />
                    <span>下へ</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="p-3 sm:p-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={history.length === 0}
            className="min-h-[48px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-40 text-slate-700 text-sm font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 touch-manipulation"
          >
            <Undo2 className="w-4 h-4" />
            <span>元に戻す</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-sm font-bold transition-all cursor-pointer active:scale-95 touch-manipulation"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="min-h-[48px] px-5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-black shadow-md transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 ml-auto touch-manipulation"
          >
            <Check className="w-4 h-4 stroke-[3]" />
            <span>{isChanged ? 'この順番で完了' : '完了'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
