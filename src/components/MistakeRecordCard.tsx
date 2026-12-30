import React, { useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { ArrowRight, ChevronRight, ChevronUp, Trash2 } from 'lucide-react';
import type { MathProblem } from '../types';
import {
  MISTAKE_DROPPED_LAYER_LABELS,
  MISTAKE_KIND_LABELS,
  MISTAKE_SOURCE_KIND_LABELS,
  subjectMistakeCategoryDef,
  type MistakeRecord,
} from '../lib/mistakeRecords';

interface MistakeRecordCardProps {
  record: MistakeRecord;
  /** 紐づいた問題（未紐づけ・問題が見つからない場合は undefined） */
  problem?: MathProblem;
  /** 問題詳細など、紐づいていることが文脈で明らかな場所では true（未紐づけバッジを出さない） */
  isLinked?: boolean;
  onOpenProblem?: (id: string) => void;
  onDelete?: (id: string) => void;
  /** 1件ずつ折りたたみ、自分のコメント（whatWrong）を題に出す（v363、問題画面用） */
  foldable?: boolean;
}

const KIND_BADGE_CLASS: Record<MistakeRecord['kind'], string> = {
  signal: 'bg-rose-50 text-rose-700 border-rose-100',
  strategy: 'bg-orange-50 text-orange-700 border-orange-100',
  calculation: 'bg-amber-50 text-amber-700 border-amber-100',
  misread: 'bg-purple-50 text-purple-700 border-purple-100',
  time: 'bg-sky-50 text-sky-700 border-sky-100',
  other: 'bg-slate-100 text-slate-600 border-slate-200',
};

/** 本番ミス記録1件の表示（詰まりどころの一覧と問題詳細で共用） */
export default function MistakeRecordCard({ record, problem, isLinked, onOpenProblem, onDelete, foldable = false }: MistakeRecordCardProps) {
  const linked = isLinked ?? !!problem;
  const dateLabel = (record.occurredAt || record.createdAt.slice(0, 10)).replace(/-/g, '/');
  const [isOpen, setIsOpen] = useState(false);

  if (foldable && !isOpen) {
    return (
      <button
        type="button"
        data-testid="mistake-record-toggle"
        aria-expanded={false}
        onClick={() => setIsOpen(true)}
        className="min-h-[44px] w-full flex items-center gap-2 py-2.5 px-1 text-left cursor-pointer"
        title="本番ミス記録を開く"
      >
        <ChevronRight className="w-4 h-4 text-rose-500 shrink-0" />
        <span className="flex-1 min-w-0 text-[13px] font-bold text-slate-800 leading-snug line-clamp-2 break-words">
          {record.whatWrong && record.whatWrong.trim()
            ? record.whatWrong.trim()
            : record.problemTitle || '（コメントなし）'}
        </span>
        <span className="text-[9px] font-bold text-slate-500 shrink-0">{dateLabel}</span>
      </button>
    );
  }

  return (
    <div className="py-3 px-1">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[9px] font-extrabold bg-rose-600 text-white px-1.5 py-0.1 rounded">本番ミス</span>
            <span className="text-[9px] font-bold bg-slate-100 text-slate-600 px-1 py-0.1 rounded">
              {MISTAKE_SOURCE_KIND_LABELS[record.sourceKind]}
              {record.sourceName ? `：${record.sourceName}` : ''}
            </span>
            <span className={`text-[9px] font-extrabold border px-1 py-0.1 rounded ${KIND_BADGE_CLASS[record.kind]}`}>
              {MISTAKE_KIND_LABELS[record.kind]}
            </span>
            {record.subquestionLabel && (
              <span className="text-[9px] font-extrabold bg-amber-50 text-amber-700 border border-amber-100 px-1 py-0.1 rounded">小問 {record.subquestionLabel}</span>
            )}
            {record.droppedLayer && (
              <span className="text-[9px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-100 px-1 py-0.1 rounded">
                落ちた層：{MISTAKE_DROPPED_LAYER_LABELS[record.droppedLayer]}
              </span>
            )}
            {record.subjectCategory && (
              <span className="text-[9px] font-extrabold bg-teal-50 text-teal-700 border border-teal-100 px-1 py-0.1 rounded">
                {record.subject || subjectMistakeCategoryDef(record.subjectCategory)?.subject}・{subjectMistakeCategoryDef(record.subjectCategory)?.label}
              </span>
            )}
            <span className="text-[9px] font-bold text-slate-500">{dateLabel}</span>
            {!linked && (
              <span className="text-[9px] font-extrabold bg-slate-100 text-slate-500 border border-dashed border-slate-300 px-1 py-0.1 rounded">
                未紐づけ
              </span>
            )}
          </div>

          <div className="mt-1.5 text-[13px] font-bold text-slate-800 leading-snug break-words">
            {problem ? problem.title || record.problemTitle : record.problemTitle || '（問題名なし）'}
          </div>
          {problem && record.problemTitle && record.problemTitle !== problem.title && (
            <div className="text-[10px] text-slate-500 mt-0.5 break-words">記録上の名前：{record.problemTitle}</div>
          )}

          {record.whatWrong && (
            <p className="text-xs text-slate-700 leading-relaxed mt-1 break-words">{record.whatWrong}</p>
          )}
          {([
            ['場面', record.scene], ['落とし方', record.droppingWay], ['連鎖の切れた場所', record.chainBreak],
            ['対照との差', record.bioControlDifference],
            ['変数表', [record.bioVariableChanged && `変えた：${record.bioVariableChanged}`, record.bioVariableMatched && `そろえた：${record.bioVariableMatched}`, record.bioVariableMeasured && `測った：${record.bioVariableMeasured}`].filter(Boolean).join('／')],
            ['読み始め', record.earthReadingStart], ['軸の罠', record.earthAxisTrap],
          ] as [string, string|undefined][]).filter(([,v])=>v).map(([label,v])=>(
            <p key={label} className="text-xs text-slate-600 leading-relaxed mt-0.5 break-words">
              <span className="font-extrabold text-slate-700">{label}：</span>{v}
            </p>
          ))}
          {record.shouldHave && (
            <p className="text-xs text-slate-600 leading-relaxed mt-0.5 break-words">
              <span className="font-extrabold text-teal-700">本当は：</span>
              {record.shouldHave}
            </p>
          )}
          {record.relatedSignals.length > 0 && (
            <div className="flex items-center gap-1 mt-1.5 flex-wrap">
              {record.relatedSignals.map((s) => (
                <span key={s} className="text-[9px] font-bold bg-indigo-50 text-indigo-600 px-1 py-0.1 rounded">
                  合図：{s}
                </span>
              ))}
            </div>
          )}
          {!linked && record.field && (
            <div className="text-[10px] text-slate-500 mt-1">分野：{record.field}</div>
          )}
        </div>

        <div className="flex flex-col gap-1 shrink-0">
          {foldable && (
            <button
              type="button"
              data-testid="mistake-record-close"
              aria-expanded={true}
              onClick={() => setIsOpen(false)}
              className="min-h-[44px] px-2 py-0.5 rounded-full text-[10px] font-black bg-white text-slate-600 border border-slate-300 flex items-center gap-0.5 cursor-pointer"
              title="この本番ミス記録を畳む"
            >
              <ChevronUp className="w-3 h-3" /> 閉じる
            </button>
          )}
          {problem && onOpenProblem && (
            <button
              type="button"
              data-testid="mistake-record-open"
              onClick={() => onOpenProblem(problem.id)}
              className="min-h-[44px] px-3 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-[11px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
            >
              問題を開く <ArrowRight className="w-3 h-3" />
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => {
                void (async () => {
                  const ok = await confirmDialog({
                    title: 'ミス記録を削除しますか？',
                    message: 'この本番ミス記録を削除します。',
                    confirmText: '削除する',
                    danger: true,
                  });
                  if (ok) onDelete(record.id);
                })();
              }}
              className="min-h-[44px] px-2 py-1 bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 rounded-md text-[10px] font-extrabold flex items-center gap-0.5 cursor-pointer active:scale-95"
              title="このミス記録を削除する"
            >
              <Trash2 className="w-3 h-3" /> 削除
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
