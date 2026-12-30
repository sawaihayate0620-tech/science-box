import React from 'react';
import { Crosshair } from 'lucide-react';
import type { MistakeRecord } from '../lib/mistakeRecords';
import MistakeRecordCard from './MistakeRecordCard';

interface MistakeRecordsSectionProps {
  /** この問題に紐づいた実戦ミス記録 */
  records: MistakeRecord[];
  onDelete: (id: string) => void;
}

/** 問題詳細に置く「実戦ミス記録」セクション（記録が無い問題では何も出さない） */
export default function MistakeRecordsSection({ records, onDelete }: MistakeRecordsSectionProps) {
  if (!records || records.length === 0) return null;
  return (
    <div className="bg-white border border-rose-200 rounded-2xl p-4 sm:p-5 space-y-1 shadow-2xs">
      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-lg bg-rose-600 text-white flex items-center justify-center shadow-2xs">
          <Crosshair className="w-4 h-4" />
        </div>
        <div>
          <h4 className="text-xs sm:text-sm font-extrabold text-slate-900">
            実戦ミス記録
            <span className="ml-1.5 text-[10px] bg-rose-100 text-rose-700 font-bold px-1.5 py-0.2 rounded">
              {records.length} 件
            </span>
          </h4>
        </div>
      </div>
      <div className="divide-y divide-slate-100">
        {records.map((r) => (
          <MistakeRecordCard key={r.id} record={r} isLinked onDelete={onDelete} foldable />
        ))}
      </div>
    </div>
  );
}
