import React, { useMemo, useState } from 'react';
import type { MathProblem } from '../types';
import { buildTransferPractice, isOrderCorrect } from '../lib/transferPractice';

type Mode = 'variant' | 'hidden-guidance' | 'causal' | 'combined';

const MODES: { value: Mode; label: string }[] = [
  { value: 'variant', label: '条件を変える' },
  { value: 'hidden-guidance', label: '誘導の順序を隠す' },
  { value: 'causal', label: '因果でつなぐ' },
  { value: 'combined', label: '組み合わせて使う' },
];

/**
 * 未見問題へ移す練習（v32）。問題画面の中で、解いた問題の材料を使って解く。
 * 入力はこの場限りで保存しない。詰まった所は既存のミス記録へ残し、巡回が読む。
 */
export default function TransferPracticeSection({
  problem,
  onWriteMistake,
}: {
  problem: MathProblem;
  onWriteMistake?: (problem: MathProblem) => void;
}) {
  const practice = useMemo(() => buildTransferPractice(problem), [problem]);
  const [mode, setMode] = useState<Mode>('variant');
  const [baseUnitId, setBaseUnitId] = useState(practice.units[0]?.id || '');
  const [changedCondition, setChangedCondition] = useState(practice.conditionSeeds[0]?.text || '');
  const [variantAnswer, setVariantAnswer] = useState('');
  const [variantRevealed, setVariantRevealed] = useState(false);
  const [stepOrder, setStepOrder] = useState<string[]>([]);
  const [stepChecked, setStepChecked] = useState(false);
  const [pieceOrder, setPieceOrder] = useState<string[]>([]);
  const [causalReason, setCausalReason] = useState('');
  const [pieceChecked, setPieceChecked] = useState(false);
  const [combinedAnswer, setCombinedAnswer] = useState('');
  const [combinedRevealed, setCombinedRevealed] = useState(false);

  const baseUnit = practice.units.find((u) => u.id === baseUnitId) || practice.units[0];
  const stepCorrect = isOrderCorrect(stepOrder, practice.steps.map((s) => s.id));
  const pieceCorrect = isOrderCorrect(pieceOrder, practice.causalPieces);

  const toggleOrder = (
    value: string,
    order: string[],
    setOrder: React.Dispatch<React.SetStateAction<string[]>>,
    resetCheck: () => void,
  ) => {
    resetCheck();
    setOrder(order.includes(value) ? order.filter((v) => v !== value) : [...order, value]);
  };

  return (
    <details className="rounded-2xl border border-teal-200 bg-teal-50/60" data-testid="transfer-practice-section">
      <summary className="cursor-pointer px-4 py-3 text-sm font-black text-teal-900">
        未見問題へ移す練習（条件を変える・誘導を隠す・因果でつなぐ・組み合わせる）
      </summary>
      <div className="space-y-3 px-4 pb-4">
        <p className="text-xs font-bold text-slate-600">
          解いた問題の材料で、初めて見る形にして解く。入力はこの場限り。詰まった所はミス記録に残すと巡回が読む。
        </p>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="未見問題へ移す練習の種類">
          {MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="tab"
              aria-selected={mode === m.value}
              data-testid={`transfer-mode-${m.value}`}
              onClick={() => setMode(m.value)}
              className={`min-h-[40px] rounded-full px-3 py-1.5 text-xs font-black ${mode === m.value ? 'bg-teal-700 text-white' : 'bg-white text-slate-600 border border-slate-200'}`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {practice.units.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600" data-testid="transfer-empty">
            まだ材料がない。問題を解いて解説を読み、ミスを残すと、巡回が小さい単位や誘導の候補を出す。承認した材料でここを解ける。
          </p>
        ) : mode === 'variant' ? (
          <div className="space-y-2" data-testid="transfer-variant">
            <label className="block text-xs font-black text-slate-600">
              元にする設問
              <select
                value={baseUnit?.id || ''}
                onChange={(e) => { setBaseUnitId(e.target.value); setVariantRevealed(false); }}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800"
                data-testid="transfer-variant-base"
              >
                {practice.units.map((u) => <option key={u.id} value={u.id}>{u.prompt}</option>)}
              </select>
            </label>
            <textarea
              value={changedCondition}
              onChange={(e) => setChangedCondition(e.target.value)}
              rows={2}
              placeholder="変える条件を1つ書く（例：対照を入れ替える、過不足を逆にする、軸の向きを変える）"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              data-testid="transfer-variant-condition"
            />
            <textarea
              value={variantAnswer}
              onChange={(e) => setVariantAnswer(e.target.value)}
              rows={4}
              placeholder="変わらないもの／最初に崩れる所／解き直す順を書いてから確かめる"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              data-testid="transfer-variant-answer"
            />
            <button
              type="button"
              disabled={!changedCondition.trim() || !variantAnswer.trim()}
              onClick={() => setVariantRevealed(true)}
              className="min-h-[44px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-black text-white disabled:opacity-40"
              data-testid="transfer-variant-reveal"
            >
              元の答えと落とし方で確かめる
            </button>
            {variantRevealed && baseUnit && (
              <div className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm text-slate-700" data-testid="transfer-variant-check">
                {baseUnit.answer && <p><span className="font-black">元の答え：</span>{baseUnit.answer}</p>}
                {baseUnit.trap && <p className="text-rose-700"><span className="font-black">落とし方：</span>{baseUnit.trap}</p>}
                <p className="text-xs font-bold text-slate-500">条件を変えても残る所と、崩れる所を分けて言えたかを見る。</p>
              </div>
            )}
          </div>
        ) : mode === 'hidden-guidance' ? (
          <div className="space-y-2" data-testid="transfer-hidden-guidance">
            {practice.hiddenSteps.length < 2 ? (
              <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                誘導が2段以上ある問題で使える。今は段が足りない。
              </p>
            ) : (
              <>
                <p className="text-xs font-bold text-slate-600">小問の順序を隠した。解く順に押す。前の結果を次で使う所を見る。</p>
                <div className="space-y-1.5">
                  {practice.hiddenSteps.map((step) => {
                    const at = stepOrder.indexOf(step.id);
                    return (
                      <button
                        key={step.id}
                        type="button"
                        data-testid={`transfer-step-${step.id}`}
                        onClick={() => toggleOrder(step.id, stepOrder, setStepOrder, () => setStepChecked(false))}
                        className={`flex min-h-[44px] w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-bold ${at >= 0 ? 'border-teal-600 bg-teal-700 text-white' : 'border-slate-200 bg-white text-slate-800'}`}
                      >
                        <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-700">{at >= 0 ? at + 1 : '?'}</span>
                        <span>{step.prompt}</span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={stepOrder.length !== practice.steps.length}
                  onClick={() => setStepChecked(true)}
                  className="min-h-[44px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-black text-white disabled:opacity-40"
                  data-testid="transfer-step-check"
                >
                  順序を確かめる
                </button>
                {stepChecked && (
                  <div className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm text-slate-700" data-testid="transfer-step-result">
                    <p className="font-black">{stepCorrect ? '順序が合った' : '順序が違う。切れた所をミス記録へ'}</p>
                    <ol className="mt-1 list-decimal space-y-0.5 pl-5">
                      {practice.steps.map((step) => (
                        <li key={step.id}>
                          {step.label} {step.prompt}
                          {step.conditionChange ? <span className="font-bold text-rose-700">（条件変化：{step.conditionChange}）</span> : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </>
            )}
          </div>
        ) : mode === 'causal' ? (
          <div className="space-y-2" data-testid="transfer-causal">
            <p className="text-xs font-bold text-slate-600">
              必要な要素を、原因から結果へつながる順に押す。{practice.causalUnit ? `元：${practice.causalUnit.prompt}` : ''}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {practice.shuffledPieces.map((piece) => {
                const at = pieceOrder.indexOf(piece);
                return (
                  <button
                    key={piece}
                    type="button"
                    data-testid={`transfer-piece-${piece}`}
                    onClick={() => toggleOrder(piece, pieceOrder, setPieceOrder, () => setPieceChecked(false))}
                    className={`min-h-[44px] rounded-full border px-3 py-1.5 text-sm font-black ${at >= 0 ? 'border-teal-600 bg-teal-700 text-white' : 'border-slate-200 bg-white text-slate-800'}`}
                  >
                    {at >= 0 ? `${at + 1}. ` : ''}{piece}
                  </button>
                );
              })}
            </div>
            <textarea
              value={causalReason}
              onChange={(e) => setCausalReason(e.target.value)}
              rows={3}
              placeholder="矢印の理由を書く（なぜ次が起きるか。要素を並べるだけで終わらせない）"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
              data-testid="transfer-causal-reason"
            />
            <button
              type="button"
              disabled={pieceOrder.length !== practice.causalPieces.length || !causalReason.trim()}
              onClick={() => setPieceChecked(true)}
              className="min-h-[44px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-black text-white disabled:opacity-40"
              data-testid="transfer-causal-check"
            >
              つながりを確かめる
            </button>
            {pieceChecked && (
              <div className="rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm text-slate-700" data-testid="transfer-causal-result">
                <p className="font-black">{pieceCorrect ? '元の順序と合った' : '元の順序と違う。理由の矢印が通るか解説で見る'}</p>
                <p className="mt-1 font-bold">{practice.causalPieces.join(' → ')}</p>
                {practice.causalUnit?.answer && <p className="mt-1"><span className="font-black">答え：</span>{practice.causalUnit.answer}</p>}
                {practice.causalUnit?.trap && <p className="text-rose-700"><span className="font-black">落とし方：</span>{practice.causalUnit.trap}</p>}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2" data-testid="transfer-combined">
            {practice.combinedUnits.length < 2 ? (
              <p className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
                小さい単位が2件以上ある問題で使える。今は材料が足りない。
              </p>
            ) : (
              <>
                <div className="grid gap-2 sm:grid-cols-2">
                  {practice.combinedUnits.map((unit, i) => (
                    <div key={unit.id} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-800">
                      <span className="mr-1 rounded-full bg-teal-100 px-2 py-0.5 text-xs font-black text-teal-800">{i + 1}</span>
                      {unit.prompt}
                    </div>
                  ))}
                </div>
                <textarea
                  value={combinedAnswer}
                  onChange={(e) => setCombinedAnswer(e.target.value)}
                  rows={4}
                  placeholder="2つを同時に使う解き方を書く（どちらを先に決め、結果をどう渡すか）"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                  data-testid="transfer-combined-answer"
                />
                <button
                  type="button"
                  disabled={!combinedAnswer.trim()}
                  onClick={() => setCombinedRevealed(true)}
                  className="min-h-[44px] rounded-xl bg-teal-700 px-4 py-2 text-sm font-black text-white disabled:opacity-40"
                  data-testid="transfer-combined-reveal"
                >
                  2つの答えと落とし方で確かめる
                </button>
                {combinedRevealed && (
                  <div className="space-y-2 rounded-xl border border-teal-200 bg-white px-3 py-2 text-sm text-slate-700" data-testid="transfer-combined-check">
                    {practice.combinedUnits.map((unit) => (
                      <div key={unit.id}>
                        <p className="font-black">{unit.prompt}</p>
                        {unit.answer && <p>答え：{unit.answer}</p>}
                        {unit.trap && <p className="text-rose-700">落とし方：{unit.trap}</p>}
                      </div>
                    ))}
                    <p className="text-xs font-bold text-slate-500">片方の結果をもう片方へ渡す所を言えたかを見る。</p>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {onWriteMistake && (
          <button
            type="button"
            onClick={() => onWriteMistake(problem)}
            className="min-h-[44px] rounded-xl border border-rose-200 bg-white px-4 py-2 text-sm font-black text-rose-700"
            data-testid="transfer-write-mistake"
          >
            詰まった所をミス記録に残す
          </button>
        )}
      </div>
    </details>
  );
}
