/**
 * ノートごとの「書き込み許可」トグル（v199〜）。
 *
 * 経験則ノートとマイルールの読み画面で共用する。ON にしたノート
 * （CrossProblemNote.directWriteAllowed === true）へのノート提案は、
 * 受信箱での承認を待たずにアプリが自動で反映する（自動反映の判定は
 * lib/noteProposals.ts、実行は App 側）。OFF の間は従来通り提案→承認制。
 * 切り替えは通常のノート保存（onSaveNote）を通し、本文など他の項目は保持する。
 */
import React from 'react';
import { PenLine } from 'lucide-react';
import type { CrossProblemNote } from '../types';

interface DirectWriteToggleProps {
  note: CrossProblemNote;
  onSaveNote: (note: CrossProblemNote) => void;
  /** テスト用IDの接頭辞（crossnote / myrules） */
  testIdPrefix: string;
}

export default function DirectWriteToggle({ note, onSaveNote, testIdPrefix }: DirectWriteToggleProps) {
  const allowed = note.directWriteAllowed === true;
  return (
    <div
      data-testid={`${testIdPrefix}-direct-write-row`}
      className="flex items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-xl px-3.5 py-2.5 shadow-2xs"
    >
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
          <PenLine className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>巡回・Museが直接書き込める</span>
          {allowed && (
            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70">
              書き込み可
            </span>
          )}
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed mt-0.5">
          {allowed
            ? 'このノートへの提案は、承認しなくても自動で反映されます'
            : 'OFFの間は、提案が来てから承認する形（提案→承認制）です'}
        </p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={allowed}
        aria-label="巡回・Museが直接書き込める"
        data-testid={`${testIdPrefix}-direct-write-toggle`}
        data-state={allowed ? 'on' : 'off'}
        onClick={() =>
          onSaveNote({
            ...note,
            directWriteAllowed: !allowed,
            updatedAt: new Date().toISOString(),
          })
        }
        className={`relative shrink-0 w-11 h-6 rounded-full transition-colors cursor-pointer ${
          allowed ? 'bg-emerald-500' : 'bg-slate-300'
        }`}
      >
        <span
          className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
            allowed ? 'left-[22px]' : 'left-0.5'
          }`}
        />
      </button>
    </div>
  );
}
