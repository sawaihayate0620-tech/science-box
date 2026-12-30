/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * 経験則ノート詳細のおすすめブロック（AI不使用・ローカル類似度計算）
 * - この経験則が効いた問題：既存問題の突破口テキストとの一致による「実績」表示
 * - 練習セット：未挑戦・要復習の問題から、問題文とタグだけで選定。
 *   突破口・解法などのネタバレ情報は一切表示しない。
 */

import React, { memo, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Dumbbell, ExternalLink, History, ListPlus } from 'lucide-react';
import type { CrossProblemNote, MathProblem } from '../types';
import { RenderMarkdown } from '../lib/math';
import { parseProblemFields } from '../lib/tagUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { problemExcerpt, recommendProblemsForNote } from '../lib/similarityUtils';
import { NextActionLabel } from './NextActionLabel';

interface NoteProblemRecommendationsProps {
  note: CrossProblemNote;
  problems: MathProblem[];
  onOpenProblem: (problemId: string) => void;
  /** 「次にどうする？」窓を開く（任意。窓は App 側が開く。v204〜） */
  onNextAction?: (problemId: string) => void;
  /** 予約ボックス／復習ボックスのどれかに登録済みの問題ID（ボタンの印用） */
  nextActionRegisteredIds?: Set<string>;
}

export const NoteProblemRecommendations = memo(function NoteProblemRecommendations({
  note,
  problems,
  onOpenProblem,
  onNextAction,
  nextActionRegisteredIds,
}: NoteProblemRecommendationsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const recs = useMemo(() => recommendProblemsForNote(note, problems), [note, problems]);

  const renderRow = (p: MathProblem, reasons: string[], badge?: string) => {
    const status = getMasteryStatus(p);
    // 概要は問題文そのものの冒頭抜粋のみ（突破口などのネタバレは含まない）
    const excerpt = problemExcerpt(p);
    const nextActionRegistered = nextActionRegisteredIds?.has(p.id) ?? false;
    return (
      <div
        key={p.id}
        className="p-2.5 rounded-lg bg-white border border-slate-200 space-y-2"
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {badge && (
              <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded">
                {badge}
              </span>
            )}
            <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.2 rounded">
              {MASTERY_CONFIGS[status].symbol} {MASTERY_CONFIGS[status].label}
            </span>
            {p.university && <span className="text-[10px] font-bold text-slate-500">{p.university}</span>}
            {parseProblemFields(p.field)
              .slice(0, 3)
              .map((t, i) => (
                <span key={i} className="text-[10px] font-bold bg-blue-50 text-blue-700 px-1.5 py-0.2 rounded">
                  {t}
                </span>
              ))}
          </div>
          <p className="text-xs font-bold text-slate-900 line-clamp-1">{p.title || '無題の問題'}</p>
          {excerpt && (
            <div className="line-clamp-2 overflow-hidden">
              <RenderMarkdown
                text={excerpt}
                className="text-[11px] leading-relaxed text-slate-600 font-sans"
              />
            </div>
          )}
          {reasons.length > 0 && <p className="text-[10px] text-slate-500">{reasons.join(' ／ ')}</p>}
        </div>
        <div className="flex items-center justify-between gap-2">
          {onNextAction ? (
            <button
              type="button"
              data-testid={`note-rec-next-action-${p.id}`}
              onClick={() => onNextAction(p.id)}
              className={`px-2 py-1.5 rounded-lg border text-[10px] font-extrabold flex items-center gap-1 transition-all active:scale-95 cursor-pointer touch-manipulation shadow-2xs ${
                nextActionRegistered
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 hover:bg-indigo-100'
                  : 'bg-white hover:bg-indigo-50 border-slate-200 hover:border-indigo-300 text-slate-500 hover:text-indigo-700'
              }`}
              title="この問題を次にどうするか決める（設計図演習・本番セットの予約ボックス／復習ボックス／そのまま）"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <span><NextActionLabel problemId={p.id} /></span>
              {nextActionRegistered && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />}
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={() => onOpenProblem(p.id)}
            className="shrink-0 text-[11px] font-extrabold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all cursor-pointer active:scale-95"
          >
            <span>問題を開く</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="border border-emerald-200 rounded-xl overflow-hidden bg-emerald-50/30 shadow-2xs">
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-3.5 py-2.5 bg-emerald-50/70 hover:bg-emerald-50 flex items-center justify-between text-xs font-extrabold text-emerald-950 transition-colors cursor-pointer"
      >
        <span className="flex items-center gap-1.5">
          <Dumbbell className="w-4 h-4 text-emerald-600" />
          <span>
            この経験則のおすすめ問題（実績{recs.proven.length}問・練習{recs.practice.length}問）
          </span>
        </span>
        {isOpen ? (
          <ChevronDown className="w-4 h-4 text-slate-500" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-500" />
        )}
      </button>

      {isOpen && (
        <div className="p-3 space-y-4">
          <section>
            <h6 className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1 mb-1.5">
              <History className="w-3.5 h-3.5 text-emerald-600" />
              この経験則が効いた問題（実績）
            </h6>
            {recs.proven.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                読み始めの内容がこのノートと一致する問題はまだ見つかりませんでした。
              </p>
            ) : (
              <div className="space-y-1.5">
                {recs.proven.map((r) =>
                  renderRow(
                    r.problem,
                    r.reasons.filter((x) => x !== '手動で紐付け済み'),
                    r.isManuallyLinked ? '紐付け済み' : undefined
                  )
                )}
              </div>
            )}
          </section>

          <section>
            <h6 className="text-[11px] font-extrabold text-slate-700 flex items-center gap-1 mb-1.5">
              <Dumbbell className="w-3.5 h-3.5 text-emerald-600" />
              練習セット（未挑戦・要復習から選定）
            </h6>
            <p className="text-[10px] text-slate-500 mb-1.5">
              選定は問題文と分野タグだけに基づきます。読み始めなどのネタバレ情報は表示していません。
            </p>
            {recs.practice.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                問題文・タグが一致する未挑戦／要復習の問題は見つかりませんでした。
              </p>
            ) : (
              <div className="space-y-1.5">
                {recs.practice.map((r) => renderRow(r.problem, r.reasons))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
});

export default NoteProblemRecommendations;
