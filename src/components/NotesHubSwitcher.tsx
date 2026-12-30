import React, { useState } from 'react';
import type { AppTab } from '../lib/tabOrder';

/** ノート前面（理科の形）。 */
const FRONT_OPTIONS: { id: AppTab; label: string }[] = [
  { id: 'memoExercise', label: '理科演習' },
  { id: 'crossNotes', label: '補助：型メモ' },
  { id: 'myRules', label: '補助：マイルール' },
  { id: 'metaRules', label: '補助：読み方の型' },
  { id: 'principles', label: '補助：用語・図の型' },
  { id: 'solutionDict', label: '補助：手順メモ' },
  { id: 'museNote', label: 'Muse' },
];

/**
 * ノート奥（数学形式）。前面からは完全に消し、ノート奥でも二重に畳む。
 * 「奥を開く」→「旧形式を開く」の2段でだけ出す。データも画面も消していない。
 * 奥の画面を開いている間は開いたまま出す。旧タブ移行（tabOrder）は変えない。
 */
const DEEP_OPTIONS: { id: AppTab; label: string }[] = [
  { id: 'triggerCards', label: '単語帳' },
  { id: 'subconsciousMemo', label: '刷り込み' },
];

export const NOTE_HUB_TAB_IDS = [...FRONT_OPTIONS, ...DEEP_OPTIONS].map((o) => o.id);

export default function NotesHubSwitcher({ current, onSelect }: { current: AppTab; onSelect: (tab: AppTab) => void }) {
  const inDeep = DEEP_OPTIONS.some((o) => o.id === current);
  const [showDeep, setShowDeep] = useState(false);
  const [showLegacy, setShowLegacy] = useState(false);
  const deepOpen = showDeep || inDeep;
  const legacyOpen = showLegacy || inDeep;
  const btn = (o: { id: AppTab; label: string }) => (
    <button
      key={o.id}
      type="button"
      role="tab"
      aria-selected={current === o.id}
      onClick={() => onSelect(o.id)}
      className={`shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-extrabold cursor-pointer transition-all ${current === o.id ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:bg-teal-50'}`}
    >
      {o.label}
    </button>
  );
  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 pt-3" data-testid="notes-hub-switcher">
      <p className="mb-1.5 text-[11px] font-bold text-slate-500" data-testid="notes-hub-guide">
        まず理科演習で問題を解き、解説と比べてミスを残す。型メモ・読み方の型・手順メモは補助。
      </p>
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs" role="tablist" aria-label="ノート内の切り替え">
        <span className="shrink-0 px-2 py-2 text-sm font-black text-slate-800">ノート</span>
        {FRONT_OPTIONS.map(btn)}
        {!deepOpen && (
          <button
            type="button"
            data-testid="notes-hub-open-deep"
            aria-expanded={false}
            onClick={() => setShowDeep(true)}
            className="shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
          >
            奥を開く
          </button>
        )}
        {deepOpen && !legacyOpen && (
          <>
            <button
              type="button"
              data-testid="notes-hub-open-legacy"
              aria-expanded={false}
              onClick={() => setShowLegacy(true)}
              className="shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
            >
              旧形式を開く
            </button>
            <button
              type="button"
              data-testid="notes-hub-close-deep"
              aria-expanded={true}
              onClick={() => setShowDeep(false)}
              className="shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
            >
              奥を閉じる
            </button>
          </>
        )}
        {legacyOpen && (
          <>
            <span className="shrink-0 px-1 py-2 text-[10px] font-black text-slate-400" aria-hidden="true">旧形式</span>
            {DEEP_OPTIONS.map(btn)}
            {!inDeep && (
              <button
                type="button"
                data-testid="notes-hub-close-legacy"
                aria-expanded={true}
                onClick={() => { setShowLegacy(false); setShowDeep(false); }}
                className="shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
              >
                畳む
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
