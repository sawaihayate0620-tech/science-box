import React, { useState } from 'react';
import type { AppTab } from '../lib/tabOrder';

/** ノート前面（理科の形）。 */
const FRONT_OPTIONS: { id: AppTab; label: string }[] = [
  { id: 'crossNotes', label: '経験則' },
  { id: 'myRules', label: 'マイルール' },
  { id: 'metaRules', label: 'メタ解法' },
  { id: 'principles', label: '定石' },
  { id: 'solutionDict', label: '解法メモ' },
  { id: 'museNote', label: 'Muse' },
];

/**
 * ノート奥（数学形式）。前面からは消し、「奥を開く」でだけ出す（v14 大胆化）。
 * データも画面も消していない。奥の画面を開いている間は開いたまま出す。
 */
const DEEP_OPTIONS: { id: AppTab; label: string }[] = [
  { id: 'memoExercise', label: '演習' },
  { id: 'triggerCards', label: '単語帳' },
  { id: 'subconsciousMemo', label: '刷り込み' },
];

export const NOTE_HUB_TAB_IDS = [...FRONT_OPTIONS, ...DEEP_OPTIONS].map((o) => o.id);

export default function NotesHubSwitcher({ current, onSelect }: { current: AppTab; onSelect: (tab: AppTab) => void }) {
  const inDeep = DEEP_OPTIONS.some((o) => o.id === current);
  const [showDeep, setShowDeep] = useState(false);
  const deepOpen = showDeep || inDeep;
  const btn = (o: { id: AppTab; label: string }) => (
    <button
      key={o.id}
      type="button"
      role="tab"
      aria-selected={current === o.id}
      onClick={() => onSelect(o.id)}
      className={`shrink-0 rounded-xl px-3 py-2 text-xs font-extrabold cursor-pointer transition-all ${current === o.id ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:bg-teal-50'}`}
    >
      {o.label}
    </button>
  );
  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 pt-3" data-testid="notes-hub-switcher">
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs" role="tablist" aria-label="ノート内の切り替え">
        <span className="shrink-0 px-2 py-2 text-sm font-black text-slate-800">ノート</span>
        {FRONT_OPTIONS.map(btn)}
        {!deepOpen && (
          <button
            type="button"
            data-testid="notes-hub-open-deep"
            aria-expanded={false}
            onClick={() => setShowDeep(true)}
            className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
          >
            奥を開く
          </button>
        )}
        {deepOpen && (
          <>
            <span className="shrink-0 px-1 py-2 text-[10px] font-black text-slate-400" aria-hidden="true">奥</span>
            {DEEP_OPTIONS.map(btn)}
            {!inDeep && (
              <button
                type="button"
                data-testid="notes-hub-close-deep"
                aria-expanded={true}
                onClick={() => setShowDeep(false)}
                className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold text-slate-400 hover:bg-slate-50 cursor-pointer transition-all"
              >
                奥を閉じる
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
