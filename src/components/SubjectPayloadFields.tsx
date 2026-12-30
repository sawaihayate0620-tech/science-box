import React from 'react';
import type { ScienceSubject, SubjectPayload } from '../types';
import {
  SUBJECT_PAYLOAD_CHOICES,
  SUBJECT_PAYLOAD_FIELDS,
  subjectPayloadEntries,
  type SubjectPayloadKey,
} from '../lib/subjectPayload';

/** 値がある時だけ出す科目別項目の一覧。無ければ何も描かない。 */
export function SubjectPayloadView({ payload, className = '', excludeKeys = [] }: {
  payload?: SubjectPayload; className?: string; excludeKeys?: SubjectPayloadKey[];
}) {
  const entries = subjectPayloadEntries(payload).filter((entry) => !excludeKeys.includes(entry.key));
  if (entries.length === 0) return null;
  return (
    <dl className={`flex flex-wrap gap-x-4 gap-y-1 text-sm ${className}`}>
      {entries.map((entry) => (
        <div key={entry.key} className="flex min-w-0 items-baseline gap-1.5">
          <dt className="shrink-0 text-xs font-bold text-slate-500">{entry.label}</dt>
          <dd className="min-w-0 text-slate-700">{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface InputsProps {
  subject: ScienceSubject;
  values: Partial<Record<SubjectPayloadKey, string>>;
  onChange: (key: SubjectPayloadKey, value: string) => void;
  idPrefix: string;
}

/** 科目の任意項目の入力。どれも空のままでよい。生物は対照との差・論述キーワードを含む。 */
export function SubjectPayloadInputs({ subject, values, onChange, idPrefix }: InputsProps) {
  return (
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {SUBJECT_PAYLOAD_FIELDS[subject].map((def) => (
        <div key={def.key}>
          <label htmlFor={`${idPrefix}-${def.key}`} className="mb-1 block text-xs font-bold text-slate-600">
            {def.label}（任意）
          </label>
          {SUBJECT_PAYLOAD_CHOICES[def.key] ? (
            <select
              id={`${idPrefix}-${def.key}`}
              value={values[def.key] || ''}
              onChange={(e) => onChange(def.key, e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm"
            >
              <option value="">{def.label}なし</option>
              {SUBJECT_PAYLOAD_CHOICES[def.key]!.map((field) => <option key={field} value={field}>{field}</option>)}
            </select>
          ) : (
            <input
              id={`${idPrefix}-${def.key}`}
              type="text"
              value={values[def.key] || ''}
              onChange={(e) => onChange(def.key, e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base sm:text-sm"
              placeholder={`${def.label}を1行で`}
            />
          )}
        </div>
      ))}
    </div>
  );
}
