import React, { useState } from 'react';
import type { MathProblem, SmallUnit, SmallUnitDirection, SmallUnitKind, SmallUnitStatus } from '../types';
import {
  SMALL_UNIT_KINDS, canManuallyAddSmallUnit, chemistryCalculationBack, createSmallUnit, deleteSmallUnit, effectiveSmallUnitSubject, isChemistryCalculationUnit,
  isPhysicsCalculationUnit, physicsCalculationBack, problemSubject, setReadingStartPin,
  setSmallUnitDirection, setSmallUnitKind, setSmallUnitStatus, setSmallUnitSubjectPayload,
  effectiveRequiredPieces, sanitizeRequiredPieces, smallUnitDirectionStates, smallUnitDueAt, smallUnitKindDef, visibleSmallUnits,
} from '../lib/smallUnits';
import { SubjectPayloadInputs, SubjectPayloadView } from './SubjectPayloadFields';
import { buildSubjectPayload, type SubjectPayloadKey } from '../lib/subjectPayload';
import { effectiveGuidanceChain } from '../lib/guidanceChain';

interface Props {
  problem: MathProblem;
  onChange: (problemId: string, units: SmallUnit[]) => void;
}

const DIRECTIONS: { value: SmallUnitDirection | undefined; label: string }[] = [
  { value: undefined, label: '方向なし' },
  { value: 'forward', label: '条件→生成物' },
  { value: 'reverse', label: '生成物→条件' },
  { value: 'both', label: '両方向' },
];
const directionLabel = (d?: SmallUnitDirection) =>
  d === 'forward' ? '条件→生成物' : d === 'reverse' ? '生成物→条件' : d === 'both' ? '両方向' : '';

const STATUS: { value: SmallUnitStatus; label: string }[] = [
  { value: 'ok', label: '分かった' },
  { value: 'vague', label: '曖昧' },
  { value: 'impossible', label: '無理' },
];
const statusLabel = (status: SmallUnitStatus) =>
  status === 'ok' ? '分かった' : status === 'vague' ? '曖昧'
  : status === 'impossible' ? '無理' : '未確認';
// 向きごとの弱さが見える色。無理=赤、曖昧=黄、未確認=灰、分かった=緑
const directionChipClass = (status: SmallUnitStatus) =>
  status === 'impossible' ? 'bg-rose-100 text-rose-800'
  : status === 'vague' ? 'bg-amber-100 text-amber-800'
  : status === 'ok' ? 'bg-emerald-100 text-emerald-800'
  : 'bg-slate-100 text-slate-600';

export default function SmallUnitsSection({ problem, onChange }: Props) {
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [trap, setTrap] = useState('');
  const [direction, setDirection] = useState<SmallUnitDirection | undefined>(undefined);
  const [kind, setKind] = useState<SmallUnitKind | undefined>(undefined);
  const [payloadValues, setPayloadValues] = useState<Partial<Record<SubjectPayloadKey, string>>>({});
  const [requiredPiecesText, setRequiredPiecesText] = useState('');
  const [guidanceOrderText, setGuidanceOrderText] = useState('');
  const [conditionChange, setConditionChange] = useState('');
  const [pinX, setPinX] = useState('');
  const [pinY, setPinY] = useState('');
  const [editingPayloadId, setEditingPayloadId] = useState<string | null>(null);
  const [pinDrafts, setPinDrafts] = useState<Record<string, { x: string; y: string }>>({});
  const [editPayloadValues, setEditPayloadValues] = useState<Partial<Record<SubjectPayloadKey, string>>>({});
  const units = visibleSmallUnits(problem.smallUnits);
  const guidanceChain = effectiveGuidanceChain(problem);
  const subject = problemSubject(problem);

  const add = () => {
    if (!prompt.trim()) return;
    onChange(problem.id, [...(problem.smallUnits || []), createSmallUnit(
      problem.id, prompt, answer, trap,
      buildSubjectPayload(subject, payloadValues),
      subject === '化学' ? direction : undefined,
      {
        subject, kind,
        ...(subject === '地学' && pinX.trim() && pinY.trim()
          ? { readingStartPin: { x: Number(pinX) / 100, y: Number(pinY) / 100 } }
          : {}),
        ...(sanitizeRequiredPieces(requiredPiecesText) ? { requiredPieces: sanitizeRequiredPieces(requiredPiecesText) } : {}),
        ...(Number(guidanceOrderText) >= 1 ? { guidanceOrder: Number(guidanceOrderText) } : {}),
        ...(conditionChange.trim() ? { conditionChange: conditionChange.trim() } : {}),
      },
    )]);
    setPrompt(''); setAnswer(''); setTrap(''); setPayloadValues({}); setDirection(undefined); setKind(undefined); setPinX(''); setPinY(''); setRequiredPiecesText(''); setGuidanceOrderText(''); setConditionChange('');
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-sm font-bold text-slate-800">小さい単位</h3>
        <span className="text-xs text-slate-500">{units.length}件</span>
      </div>
      {guidanceChain.length > 0 && (
        <div data-testid="guidance-chain" className="mb-3 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2">
          <p className="text-xs font-black text-indigo-800">大問の誘導・設問連鎖</p>
          <ol className="mt-1 space-y-0.5">
            {guidanceChain.map((step) => {
              const linked = step.unitId ? units.find((u) => u.id === step.unitId) : undefined;
              return (
                <li key={step.id} className="text-sm text-slate-700">
                  <span className="font-black text-indigo-700">{step.label}</span>{' '}
                  {linked?.prompt || ''}
                  {step.conditionChange ? <span className="font-bold text-rose-600">（条件変化：{step.conditionChange}）</span> : null}
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {!canManuallyAddSmallUnit(subject) ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-600" data-testid="small-unit-figure-only-note">
          {subject}の小さい単位は手では作らない。解けなかった問題の図から切った候補を、候補箱で承認して作る。既にある単位の仕分けと直しはそのままできる。
        </p>
      ) : (
      <>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="問い1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="答え1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={trap} onChange={(e) => setTrap(e.target.value)} placeholder="落とし方1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <button type="button" onClick={add} disabled={!prompt.trim()} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">足す</button>
      </div>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row">
        <input value={requiredPiecesText} onChange={(e) => setRequiredPiecesText(e.target.value)}
          placeholder="必須ピース2〜4個（、区切り。空なら科目の既定）"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={guidanceOrderText} onChange={(e) => setGuidanceOrderText(e.target.value)}
          type="number" min="1" placeholder="誘導の順序"
          className="w-28 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={conditionChange} onChange={(e) => setConditionChange(e.target.value)}
          placeholder="条件変化1行"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
      </div>
      {subject && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500">種類</span>
          <button type="button" onClick={() => setKind(undefined)}
            className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${kind === undefined ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
            種類なし
          </button>
          {SMALL_UNIT_KINDS[subject].map((k) => (
            <button key={k.value} type="button" onClick={() => setKind(k.value)}
              className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${kind === k.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {k.label}
            </button>
          ))}
        </div>
      )}
      {subject === '化学' && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500">めくる方向</span>
          {DIRECTIONS.map((d) => (
            <button key={d.label} type="button" onClick={() => setDirection(d.value)}
              className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${direction === d.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
              {d.label}
            </button>
          ))}
        </div>
      )}
      {subject === '地学' && (
        <div className="mt-2 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500">読み始めピン（任意・左上から%）</span>
          <input aria-label="読み始めピン 横%" type="number" min="0" max="100" value={pinX} onChange={(e) => setPinX(e.target.value)} placeholder="横%" className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          <input aria-label="読み始めピン 縦%" type="number" min="0" max="100" value={pinY} onChange={(e) => setPinY(e.target.value)} placeholder="縦%" className="w-24 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </div>
      )}
      {subject && (
        <div className="mt-2">
          <SubjectPayloadInputs subject={subject} values={payloadValues} idPrefix="small-unit-payload"
            onChange={(key, value) => setPayloadValues((prev) => ({ ...prev, [key]: value }))} />
        </div>
      )}
      </>
      )}
      {units.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100">
          {units.map((u) => (
            <li key={u.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="font-bold text-slate-800">{u.prompt}
                    {(effectiveSmallUnitSubject(u, subject) || smallUnitKindDef(u.kind)) && (
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-black text-slate-600">
                        {[effectiveSmallUnitSubject(u, subject), smallUnitKindDef(u.kind)?.label].filter(Boolean).join('・')}
                      </span>
                    )}
                    {directionLabel(u.direction) && (
                      <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-black text-teal-800">{directionLabel(u.direction)}</span>
                    )}
                  </p>
                  {u.answer && <p className="mt-0.5 text-slate-600">{u.answer}</p>}
                  {u.trap && <p className="mt-0.5 text-rose-600">{u.trap}</p>}
                  <p className="mt-0.5 text-xs font-bold text-slate-500">
                    必須ピース：{effectiveRequiredPieces(u, subject).join('・')}
                    {u.guidanceOrder ? `／誘導 (${u.guidanceOrder})` : ''}
                    {u.conditionChange ? `／条件変化：${u.conditionChange}` : ''}
                  </p>
                  {u.readingStartPin && (
                    <p className="mt-0.5 text-xs font-bold text-rose-600">
                      読み始めピン 横{Math.round(u.readingStartPin.x * 100)}%・縦{Math.round(u.readingStartPin.y * 100)}%
                      {(u.readingStartPinHistory || []).length > 1
                        ? `・履歴${(u.readingStartPinHistory || []).length}回（${(u.readingStartPinHistory || []).map((h) => `${Math.round(h.x * 100)},${Math.round(h.y * 100)}`).join(' → ')}）`
                        : ''}
                    </p>
                  )}
                  {subject === '地学' && u.readingStartPin && (
                    <span className="mt-1 flex items-center gap-1.5 flex-wrap">
                      <input aria-label="ピンを移す 横%" type="number" min="0" max="100" placeholder="横%"
                        value={pinDrafts[u.id]?.x ?? ''}
                        onChange={(e) => setPinDrafts((prev) => ({ ...prev, [u.id]: { x: e.target.value, y: prev[u.id]?.y ?? '' } }))}
                        className="min-h-[44px] w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs" />
                      <input aria-label="ピンを移す 縦%" type="number" min="0" max="100" placeholder="縦%"
                        value={pinDrafts[u.id]?.y ?? ''}
                        onChange={(e) => setPinDrafts((prev) => ({ ...prev, [u.id]: { x: prev[u.id]?.x ?? '', y: e.target.value } }))}
                        className="min-h-[44px] w-20 rounded-lg border border-slate-200 px-2 py-1 text-xs" />
                      <button type="button"
                        disabled={!pinDrafts[u.id]?.x.trim() || !pinDrafts[u.id]?.y.trim()}
                        onClick={() => onChange(problem.id, setReadingStartPin(problem.smallUnits, u.id,
                          { x: Number(pinDrafts[u.id].x) / 100, y: Number(pinDrafts[u.id].y) / 100 }))}
                        className="rounded-full bg-rose-100 px-3 py-1 text-xs font-bold text-rose-800 disabled:opacity-40">
                        ピンを移す（履歴に残る）
                      </button>
                    </span>
                  )}
                  {isPhysicsCalculationUnit(u, subject) && !physicsCalculationBack(u) && (
                    <p className="mt-0.5 text-xs font-bold text-amber-700">
                      物理計算の裏（手順・単位と次元の検算・落とし方）が揃うまで今日の仕分けに出ない
                    </p>
                  )}
                  {isChemistryCalculationUnit(u, subject) && !chemistryCalculationBack(u) && (
                    <p className="mt-0.5 text-xs font-bold text-amber-700">
                      化学計算の裏3段（手順・検算・落とし方）が揃うまで今日の仕分けに出ない
                    </p>
                  )}
                  {u.direction ? (
                    <p className="mt-1 flex flex-wrap gap-1.5" data-testid="small-unit-direction-states">
                      {smallUnitDirectionStates(u).map((d) => (
                        <span key={d.direction}
                          className={`rounded-full px-2 py-0.5 text-[11px] font-black ${directionChipClass(d.status)}`}>
                          {directionLabel(d.direction)}：{statusLabel(d.status)}・次回 {d.dueAt.slice(5).replace('-', '/')}
                          {d.historyCount > 0 ? `・${d.historyCount}回` : ''}
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[11px] font-bold text-slate-400">
                      次回 {smallUnitDueAt(u).replace(/-/g, '/')}
                      {(u.reviewHistory || []).length > 0 ? `・仕分け履歴${(u.reviewHistory || []).length}回` : ''}
                    </p>
                  )}
                  <SubjectPayloadView payload={u.subjectPayload} className="mt-1" />
                </div>
                <button type="button" aria-label="小さい単位を削除" onClick={() => onChange(problem.id, deleteSmallUnit(problem.smallUnits, u.id))} className="shrink-0 text-xs text-slate-400">削除</button>
              </div>
              {u.direction === 'both' ? (
                smallUnitDirectionStates(u).map((d) => (
                  <div key={d.direction} className="mt-2 flex items-center gap-2 flex-wrap">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${directionChipClass(d.status)}`}>
                      {directionLabel(d.direction)}
                    </span>
                    {STATUS.map((s) => (
                      <button key={s.value} type="button"
                        onClick={() => onChange(problem.id, setSmallUnitStatus(problem.smallUnits, u.id, s.value, { direction: d.direction }))}
                        className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${d.status === s.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                ))
              ) : (
                <div className="mt-2 flex gap-2">
                  {STATUS.map((s) => (
                    <button key={s.value} type="button"
                      onClick={() => onChange(problem.id, setSmallUnitStatus(problem.smallUnits, u.id, s.value,
                        u.direction === 'forward' || u.direction === 'reverse'
                          ? { direction: u.direction } : undefined))}
                      className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${u.status === s.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                      {s.label}
                    </button>
                  ))}
                </div>
              )}
              {subject && (
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-500">種類</span>
                  <button type="button"
                    onClick={() => onChange(problem.id, setSmallUnitKind(problem.smallUnits, u.id, undefined, subject))}
                    className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${u.kind === undefined ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    種類なし
                  </button>
                  {SMALL_UNIT_KINDS[subject].map((k) => (
                    <button key={k.value} type="button"
                      onClick={() => onChange(problem.id, setSmallUnitKind(problem.smallUnits, u.id, k.value, subject))}
                      className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${u.kind === k.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                      {k.label}
                    </button>
                  ))}
                </div>
              )}
              {subject === '化学' && (
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-slate-500">方向</span>
                  {DIRECTIONS.map((d) => (
                    <button key={d.label} type="button"
                      onClick={() => onChange(problem.id, setSmallUnitDirection(problem.smallUnits, u.id, d.value))}
                      className={`min-h-[44px] rounded-full px-3 py-1 text-xs font-bold ${u.direction === d.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                      {d.label}
                    </button>
                  ))}
                </div>
              )}
              {subject && (
                editingPayloadId === u.id ? (
                  <div className="mt-2">
                    <SubjectPayloadInputs subject={subject} values={editPayloadValues} idPrefix={`small-unit-payload-${u.id}`}
                      onChange={(key, value) => setEditPayloadValues((prev) => ({ ...prev, [key]: value }))} />
                    <div className="mt-2 flex gap-2">
                      <button type="button" className="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-white"
                        onClick={() => { onChange(problem.id, setSmallUnitSubjectPayload(problem.smallUnits, u.id, buildSubjectPayload(subject, editPayloadValues, u.subjectPayload))); setEditingPayloadId(null); }}>
                        保存
                      </button>
                      <button type="button" className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600"
                        onClick={() => setEditingPayloadId(null)}>
                        やめる
                      </button>
                    </div>
                  </div>
                ) : (
                  <button type="button" className="mt-2 text-xs text-slate-400"
                    onClick={() => { setEditingPayloadId(u.id); setEditPayloadValues({ ...(u.subjectPayload || {}) }); }}>
                    科目の項目を直す
                  </button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
