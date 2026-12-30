/**
 * 経験則ノート／マイルールの切り替え（v322〜）。
 * 両画面の上に常に出し、1タップで行き来できるようにする。
 * 以前は一覧の中の小さい「マイルールへ／経験則ノートへ」ボタンだけだった。
 */
import React from 'react';
import { BookOpen, Pin } from 'lucide-react';

interface NotesTabSwitcherProps {
  current: 'crossNotes' | 'myRules';
  onGoToNotes?: () => void;
  onGoToMyRules?: () => void;
}

export default function NotesTabSwitcher({
  current,
  onGoToNotes,
  onGoToMyRules,
}: NotesTabSwitcherProps) {
  const base =
    'flex-1 min-h-[44px] px-3 py-2 rounded-full text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer';
  const active = 'bg-blue-700 text-white shadow-sm';
  const inactive = 'text-slate-600 hover:bg-slate-100';
  return (
    <div
      data-testid="notes-tab-switcher"
      className="sticky top-5 z-20 mt-3 mb-3 bg-white/95 backdrop-blur border border-slate-200 rounded-full p-1 shadow-2xs flex items-center gap-1"
      role="tablist"
      aria-label="経験則ノートとマイルールの切り替え"
    >
      <button
        type="button"
        role="tab"
        aria-selected={current === 'crossNotes'}
        data-testid={current === 'myRules' ? 'myrules-goto-notes-btn' : 'notes-switch-crossnotes-btn'}
        onClick={current === 'crossNotes' ? undefined : onGoToNotes}
        className={`${base} ${current === 'crossNotes' ? active : inactive}`}
      >
        <BookOpen className="w-4 h-4 shrink-0" />
        <span>経験則ノート</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={current === 'myRules'}
        data-testid={current === 'crossNotes' ? 'crossnote-goto-myrules-btn' : 'notes-switch-myrules-btn'}
        onClick={current === 'myRules' ? undefined : onGoToMyRules}
        className={`${base} ${current === 'myRules' ? 'bg-amber-500 text-white shadow-sm' : inactive}`}
      >
        <Pin className="w-4 h-4 shrink-0" />
        <span>マイルール</span>
      </button>
    </div>
  );
}
