import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { MISTAKE_RISK_THRESHOLD, type MistakeJudgment } from '../lib/mistakeJudgments';
import type { MistakePatternDoc } from '../lib/mistakePatterns';

interface MistakeRiskSectionProps {
  /** 現在有効な判定（版・ハッシュ照合済み）。null なら何も出さない */
  judgment: MistakeJudgment | null;
  doc: MistakePatternDoc | null;
}

/**
 * 問題詳細に出る「ミスりそう」表示。
 * 取り込んだ判定用パターンと照らした内部AI判定で、当たったパターンが
 * ある問題にだけ出す。当たったパターン名（状況）と確率を併記する。
 */
export default function MistakeRiskSection({ judgment, doc }: MistakeRiskSectionProps) {
  if (!judgment || !doc || !judgment.risky) return null;
  const patternById = new Map(doc.patterns.map((p) => [p.id, p]));
  const hits = judgment.matches.filter((m) => m.probability >= MISTAKE_RISK_THRESHOLD);
  if (hits.length === 0) return null;

  return (
    <div data-mistake-risk-section="" className="bg-rose-50 rounded-2xl border border-rose-200 shadow-2xs p-4 space-y-2.5">
      <h4 className="flex items-center gap-2 font-extrabold text-rose-800 text-sm">
        <AlertTriangle className="w-4.5 h-4.5 text-rose-500" />
        ミスりそう（AI判定）
      </h4>
      <p className="text-[11px] text-rose-700/80 leading-relaxed">
        取り込んだミスパターンと照らして、この問題には君がミスる状況が含まれていると判定されました。
      </p>
      <div className="space-y-1.5">
        {hits.map((m) => {
          const pattern = patternById.get(m.patternId);
          return (
            <div key={m.patternId} className="bg-white/80 border border-rose-100 rounded-lg px-2.5 py-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-slate-800">{pattern?.situation || '（パターン）'}</span>
                <span className="text-[10px] font-extrabold bg-rose-600 text-white px-1.5 py-0.1 rounded">
                  {Math.round(m.probability * 100)}%
                </span>
              </div>
              {pattern && (pattern.condition || pattern.mistakeForm) && (
                <div className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
                  {pattern.condition && <span>条件：{pattern.condition}</span>}
                  {pattern.condition && pattern.mistakeForm && <span>／</span>}
                  {pattern.mistakeForm && <span>ミスの形：{pattern.mistakeForm}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[10px] text-rose-400">
        判定：{new Date(judgment.judgedAt).toLocaleString('ja-JP')}／パターン取り込み：{new Date(doc.importedAt).toLocaleString('ja-JP')}
      </p>
    </div>
  );
}
