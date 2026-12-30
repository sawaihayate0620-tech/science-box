import React, { useState } from 'react';
import type { MathProblem, SmallUnit, SmallUnitStatus } from '../types';
import { createSmallUnit, deleteSmallUnit, setSmallUnitStatus, visibleSmallUnits } from '../lib/smallUnits';

interface Props {
  problem: MathProblem;
  onChange: (problemId: string, units: SmallUnit[]) => void;
}

const STATUS: { value: SmallUnitStatus; label: string }[] = [
  { value: 'ok', label: '分かった' },
  { value: 'vague', label: '曖昧' },
  { value: 'impossible', label: '無理' },
];

export default function SmallUnitsSection({ problem, onChange }: Props) {
  const [prompt, setPrompt] = useState('');
  const [answer, setAnswer] = useState('');
  const [trap, setTrap] = useState('');
  const units = visibleSmallUnits(problem.smallUnits);

  const add = () => {
    if (!prompt.trim()) return;
    onChange(problem.id, [...(problem.smallUnits || []), createSmallUnit(problem.id, prompt, answer, trap)]);
    setPrompt(''); setAnswer(''); setTrap('');
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-baseline justify-between">
        <h3 className="text-sm font-bold text-slate-800">小さい単位</h3>
        <span className="text-xs text-slate-500">{units.length}件</span>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="問い1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="答え1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <input value={trap} onChange={(e) => setTrap(e.target.value)} placeholder="落とし方1行" className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        <button type="button" onClick={add} disabled={!prompt.trim()} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">足す</button>
      </div>
      {units.length > 0 && (
        <ul className="mt-3 divide-y divide-slate-100">
          {units.map((u) => (
            <li key={u.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="font-bold text-slate-800">{u.prompt}</p>
                  {u.answer && <p className="mt-0.5 text-slate-600">{u.answer}</p>}
                  {u.trap && <p className="mt-0.5 text-rose-600">{u.trap}</p>}
                </div>
                <button type="button" aria-label="小さい単位を削除" onClick={() => onChange(problem.id, deleteSmallUnit(problem.smallUnits, u.id))} className="shrink-0 text-xs text-slate-400">削除</button>
              </div>
              <div className="mt-2 flex gap-2">
                {STATUS.map((s) => (
                  <button key={s.value} type="button" onClick={() => onChange(problem.id, setSmallUnitStatus(problem.smallUnits, u.id, s.value))}
                    className={`rounded-full px-3 py-1 text-xs font-bold ${u.status === s.value ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600'}`}>
                    {s.label}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
