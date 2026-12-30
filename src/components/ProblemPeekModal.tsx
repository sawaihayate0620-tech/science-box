import React, { useEffect } from 'react';
import { ArrowRight, Crosshair, X } from 'lucide-react';
import type { MathProblem } from '../types';
import { RenderMarkdown } from '../lib/math';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { parseProblemFields } from '../lib/tagUtils';
import SubjectSolvingFlow from './SubjectSolvingFlow';

interface ProblemPeekModalProps {
  problem: MathProblem | null;
  onClose: () => void;
  /** 「開いて解く」: 問題の詳細（問題文→図→解説）画面へ移動する */
  onOpenProblem: (id: string) => void;
  /** 「ミス記録を書く」（任意） */
  onWriteStuckMemo?: (problem: MathProblem) => void;
}

// 問題文の文字サイズは復習カード・メモ演習の問題文に合わせる
const PROBLEM_TEXT_CLASS = 'space-y-2 font-sans text-base leading-[1.9] text-slate-900';

/**
 * 問題文を「その場で」開く小さな窓。
 * 他のタブへ移動せず、今いる画面の上に問題文だけを出す。
 * 解説まで読みたい時は、中のボタンから初めて移動する
 * （2026-11-26 ユーザー決定: 問題名タップで即移動はしない）。
 */
export default function ProblemPeekModal({
  problem,
  onClose,
  onOpenProblem,
  onWriteStuckMemo,
}: ProblemPeekModalProps) {
  useEffect(() => {
    if (!problem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [problem, onClose]);

  if (!problem) return null;
  const fullText = (extractEffectiveProblemText(problem) || problem.problemText || '').trim();

  return (
    <div
      data-testid="problem-peek-modal"
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-900/50 p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="問題文"
        className="bg-white w-full max-w-3xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-2 px-4 pt-4 pb-3 border-b border-slate-100">
          <div className="flex-1 min-w-0">
            <h3 className="font-extrabold text-slate-900 text-sm sm:text-base leading-snug">
              {problem.title || '（タイトルなし）'}
            </h3>
            <div className="flex items-center gap-1 mt-1.5 flex-wrap">
              {problem.university && (
                <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">{problem.university}</span>
              )}
              {parseProblemFields(problem.field).slice(0, 3).map((t) => (
                <span key={t} className="text-[10px] font-bold bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded">{t}</span>
              ))}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-600 cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {fullText ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
              <RenderMarkdown text={fullText} className={PROBLEM_TEXT_CLASS} />
            </div>
          ) : (
            <p className="text-xs text-slate-500">問題文が登録されていません。</p>
          )}
          {/* 問題の図（v46）: 今日のおすすめ・復習から開いても、物理の図・地学の図表・
              生物の実験図・化学の装置/グラフが無いと解けない。素の図だけ出し、
              隠す場所・ピン・正解図は出さない（図は問題の一部、道具は補助）。 */}
          {problem.problemFile?.data && (
            <figure className="mt-3 rounded-2xl border border-slate-200 bg-white p-3" data-testid="problem-peek-figure">
              <img
                src={problem.problemFile.data}
                alt={problem.problemFile.name || problem.title || '問題の図'}
                className="mx-auto max-h-[60vh] w-auto max-w-full rounded-lg object-contain"
              />
              <figcaption className="mt-1 text-center text-[11px] font-bold text-slate-500">問題の図</figcaption>
            </figure>
          )}
          <div className="mt-3">
            <SubjectSolvingFlow problem={problem} />
          </div>
        </div>

        <div className="flex items-center gap-2 px-4 py-3 border-t border-slate-100 flex-wrap">
          <button
            type="button"
            data-testid="problem-peek-open-explanation"
            onClick={() => {
              onOpenProblem(problem.id);
              onClose();
            }}
            className="min-h-[44px] flex-1 min-w-[140px] justify-center px-4 py-2.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-sm font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
          >
            開いて解く <ArrowRight className="w-3.5 h-3.5" />
          </button>
          {onWriteStuckMemo && (
            <button
              type="button"
              data-testid="problem-peek-write-stuck"
              onClick={() => {
                onWriteStuckMemo(problem);
                onClose();
              }}
              className="min-h-[44px] flex-1 min-w-[140px] justify-center px-4 py-2.5 bg-white hover:bg-amber-50 text-slate-700 hover:text-amber-700 border border-slate-300 rounded-xl text-sm font-extrabold flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
            >
              <Crosshair className="w-3.5 h-3.5" /> ミス記録を書く
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] ml-auto px-3 py-2 text-slate-500 hover:text-slate-700 text-sm font-extrabold cursor-pointer"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  );
}
