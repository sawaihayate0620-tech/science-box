import React from 'react';
import type { MathProblem } from '../types';
import { subjectSolvingFlow } from '../lib/subjectFlow';

/**
 * 問題文の直後に出す科目別の解く順（v40）。
 * 次の一手だけを示し、解説・答え・採点観点は出さない。
 * 科目ごとの詰まりやすい入口（計算用紙・論述提出・図）への
 * ボタンは、呼び出し側が渡した時だけ出す。
 */
export default function SubjectSolvingFlow({
  problem,
  onOpenScratchpad,
  onOpenDiscourse,
  onScrollToFigure,
  discourseLabel = '論述を書いて提出する',
}: {
  problem: MathProblem;
  onOpenScratchpad?: () => void;
  onOpenDiscourse?: () => void;
  onScrollToFigure?: () => void;
  discourseLabel?: string;
}) {
  const flow = subjectSolvingFlow(problem);
  if (!flow) return null;
  return (
    <section
      className="rounded-2xl border border-slate-200 bg-white px-4 py-3"
      data-testid="subject-solving-flow"
      aria-label={`${flow.subject}の解く順`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-black text-slate-800">{flow.subject}の解く順</h3>
        {flow.chartType && (
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
            図表の型：{flow.chartType}
          </span>
        )}
        <span className="ml-auto flex flex-wrap gap-1.5">
          {(flow.subject === '化学' || flow.subject === '物理') && onOpenScratchpad && (
            <button type="button" onClick={onOpenScratchpad} data-testid="subject-flow-scratchpad"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 cursor-pointer active:scale-95">
              {flow.subject === '化学' ? '計算用紙を開く' : '白図用の計算用紙を開く'}
            </button>
          )}
          {flow.subject === '生物' && onOpenDiscourse && (
            <button type="button" onClick={onOpenDiscourse} data-testid="subject-flow-discourse"
              className="min-h-[44px] rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-extrabold text-teal-800 cursor-pointer active:scale-95">
              {discourseLabel}
            </button>
          )}
          {flow.hasFigure && onScrollToFigure && (
            <button type="button" onClick={onScrollToFigure} data-testid="subject-flow-figure"
              className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-extrabold text-slate-700 cursor-pointer active:scale-95">
              {{ '化学': '装置図・グラフを見る', '生物': '実験図・経路図を見る', '物理': '問題の図で白図を描く', '地学': '図表の読み始めを見る' }[flow.subject]}
            </button>
          )}
        </span>
      </div>
      <ol className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-700">
        {flow.steps.map((step, i) => (
          <React.Fragment key={step}>
            {i > 0 && <span aria-hidden className="text-slate-400">→</span>}
            <li className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1">{step}</li>
          </React.Fragment>
        ))}
      </ol>
      {flow.figureMissingNotice && (
        <p className="mt-2 text-[11px] font-bold text-slate-500" data-testid="subject-flow-figure-missing">
          {flow.figureMissingNotice}
        </p>
      )}
    </section>
  );
}
