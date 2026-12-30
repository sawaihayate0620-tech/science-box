import React from 'react';
import type { AppTab } from '../lib/tabOrder';

const OPTIONS: { id: AppTab; label: string }[] = [
  { id: 'crossNotes', label: '経験則' },
  { id: 'myRules', label: 'マイルール' },
  { id: 'metaRules', label: 'メタ解法' },
  { id: 'principles', label: '定石' },
  { id: 'solutionDict', label: '解法メモ' },
  { id: 'triggerCards', label: '単語帳' },
  { id: 'subconsciousMemo', label: '刷り込み' },
  { id: 'memoExercise', label: '演習' },
  { id: 'museNote', label: 'Muse' },
];

export const NOTE_HUB_TAB_IDS = OPTIONS.map((o) => o.id);

export default function NotesHubSwitcher({ current, onSelect }: { current: AppTab; onSelect: (tab: AppTab) => void }) {
  return (
    <div className="w-full max-w-6xl mx-auto px-3 sm:px-5 pt-3" data-testid="notes-hub-switcher">
      <div className="flex gap-1.5 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs" role="tablist" aria-label="ノート内の切り替え">
        <span className="shrink-0 px-2 py-2 text-sm font-black text-slate-800">ノート</span>
        {OPTIONS.map((o) => (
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
        ))}
      </div>
    </div>
  );
}
