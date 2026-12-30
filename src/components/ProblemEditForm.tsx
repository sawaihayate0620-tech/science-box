/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Edit3, Check, X, BookOpen, Layers, School, Folder } from 'lucide-react';
import { MathProblem, ProblemFolder, ScienceSubject, SubjectPayload } from '../types';
import MultiSelectTagPicker from './MultiSelectTagPicker';
import MultiSelectFolderPicker from './MultiSelectFolderPicker';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import { getProblemFolderIds } from '../lib/folderUtils';
import { SourcePicker } from './SourcePicker';
import { SubjectPayloadInputs } from './SubjectPayloadFields';
import {
  SCIENCE_SUBJECTS,
  buildSubjectPayload,
  subjectFromFields,
  type SubjectPayloadKey,
} from '../lib/subjectPayload';

interface ProblemEditFormProps {
  problem: MathProblem;
  tags: string[];
  sources?: string[];
  problems?: MathProblem[];
  folders?: ProblemFolder[];
  onOpenSourceManagement?: () => void;
  onSave: (data: {
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderId?: string | null;
    folderIds?: string[];
    subjectPayload?: SubjectPayload;
  }) => void;
  onCancel: () => void;
}

export default function ProblemEditForm({
  problem,
  tags,
  sources,
  problems = [],
  folders = [],
  onOpenSourceManagement,
  onSave,
  onCancel,
}: ProblemEditFormProps) {
  // Completely isolated local state to ensure 60fps zero-latency typing
  const [title, setTitle] = useState(problem.title || '');
  const [university, setUniversity] = useState(problem.university || '');
  const [fields, setFields] = useState<string[]>(() => parseProblemFields(problem.field));
  const [problemText, setProblemText] = useState(problem.problemText || '');
  const [folderIds, setFolderIds] = useState<string[]>(() => getProblemFolderIds(problem));
  const [isSavedFlash, setIsSavedFlash] = useState(false);
  // 科目別の任意項目。科目は分野タグから引き、無ければここで選べる（選ばなくても保存できる）
  const [chosenSubject, setChosenSubject] = useState<ScienceSubject | undefined>(problem.subjectPayload?.subject);
  const [payloadValues, setPayloadValues] = useState<Partial<Record<SubjectPayloadKey, string>>>(
    () => ({ ...(problem.subjectPayload || {}) }),
  );
  const payloadSubject = subjectFromFields(fields) ?? chosenSubject;

  const handleSave = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const finalTitle = title.trim() || problem.title;
    const finalUniversity = university.trim() || problem.university;
    const finalField = serializeProblemFields(fields);
    
    onSave({
      title: finalTitle,
      university: finalUniversity,
      field: finalField,
      problemText,
      folderId: folderIds[0] || null,
      folderIds,
      subjectPayload: buildSubjectPayload(payloadSubject, payloadValues, problem.subjectPayload),
    });
  };

  return (
    <form
      onSubmit={handleSave}
      id="problem-edit-form"
      className="bg-slate-50 p-4 sm:p-5 rounded-2xl border border-blue-200 shadow-2xs space-y-3.5 animate-fadeIn"
    >
      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
        <div className="flex items-center space-x-2">
          <span className="p-1 bg-blue-100 text-blue-700 rounded-lg flex items-center justify-center">
            <Edit3 className="w-4 h-4" />
          </span>
          <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm">問題情報の編集</h4>
        </div>
        <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">
          編集モード（高速入力）
        </span>
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label htmlFor="edit-problem-text-textarea" className="block text-xs font-bold text-slate-700">
            問題文（LaTeX・数式対応） 📝
          </label>
          <span className="text-[10px] text-slate-500 font-sans">
            $式$ でインライン数式、$$式$$ で別行立て数式
          </span>
        </div>
        <textarea
          id="edit-problem-text-textarea"
          rows={4}
          value={problemText}
          onChange={(e) => setProblemText(e.target.value)}
          className="w-full text-base sm:text-sm p-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-sans leading-relaxed transition-all resize-y"
          placeholder="問題文のテキストを入力してください..."
        />
      </div>

      <div>
        <label htmlFor="edit-title-input" className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
          <BookOpen className="w-3.5 h-3.5 text-slate-500" />
          <span>タイトル（一覧表示用）</span>
        </label>
        <input
          id="edit-title-input"
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="w-full text-base sm:text-sm p-2.5 rounded-xl border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all font-sans"
          placeholder="問題の一覧タイトル"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <SourcePicker
            id="edit-university-input"
            value={university}
            onChange={setUniversity}
            availableSources={sources}
            problems={problems}
            onOpenManagement={onOpenSourceManagement}
            placeholder="例: 北海道大学 2025年 化学第1問"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-slate-500" />
            <span>理科の分野・テーマ</span>
          </label>
          <MultiSelectTagPicker
            selectedTags={fields}
            onChange={(newTags) => setFields(newTags)}
            availableTags={tags}
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center gap-1">
            <Folder className="w-3.5 h-3.5 text-slate-500" />
            <span>所属フォルダ（複数選択可）</span>
          </label>
          <MultiSelectFolderPicker
            selectedFolderIds={folderIds}
            onChange={setFolderIds}
            availableFolders={folders}
            placeholder="フォルダを選択（複数可）"
          />
        </div>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white px-3 py-2" data-testid="problem-subject-payload-optional">
        <summary className="min-h-[44px] flex items-center text-xs font-bold text-slate-700 cursor-pointer">科目別の項目（任意・空でもよい）</summary>
        <div className="mt-2">
        {payloadSubject ? (
          <SubjectPayloadInputs
            subject={payloadSubject}
            values={payloadValues}
            onChange={(key, value) => setPayloadValues((prev) => ({ ...prev, [key]: value }))}
            idPrefix="edit-subject-payload"
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {SCIENCE_SUBJECTS.map((subject) => (
              <button
                key={subject}
                type="button"
                onClick={() => setChosenSubject(subject)}
                className="min-h-[44px] rounded-full bg-slate-100 px-3 py-2 text-xs font-bold text-slate-600 cursor-pointer"
              >
                {subject}の項目を足す
              </button>
            ))}
          </div>
        )}
        </div>
      </details>

      <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-200">
        <button
          type="button"
          id="cancel-problem-edit-btn"
          onClick={onCancel}
          className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-200 hover:bg-slate-300 transition-all cursor-pointer min-h-[44px] flex items-center gap-1"
        >
          <X className="w-3.5 h-3.5" />
          <span>キャンセル</span>
        </button>

        <button
          type="submit"
          id="save-problem-edit-btn"
          className="px-5 py-2 rounded-xl text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 transition-all cursor-pointer min-h-[44px] flex items-center gap-1.5 active:scale-95"
        >
          <Check className="w-4 h-4" />
          <span>保存する 💾</span>
        </button>
      </div>

      {/* 浮きピル（v198〜左下、v201〜右下へ移動。常時表示。動作は下のボタンと
          完全に同じ: 保存する = handleSave、キャンセル = onCancel。
          縦並びの順序は v198 のまま（上がキャンセル・下が保存する）。
          右下の段はスクロール↑↓列（高さ約152px）の上に重ねるため 13.25rem 段
          （左下時代の 10.75rem 段だと保存ピルがスクロール列と約20px重なる） */}
      <div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+13.25rem)] right-4 sm:right-6 md:right-8 z-40 flex flex-col items-end gap-2 no-print">
        <button
          type="button"
          data-testid="problem-edit-floating-cancel"
          onClick={onCancel}
          className="min-h-[44px] flex items-center gap-1.5 px-3.5 py-2.5 rounded-full bg-white text-slate-600 border border-slate-300 text-xs font-black shadow-lg hover:bg-slate-50 active:scale-95 transition-all cursor-pointer"
        >
          <X className="w-4 h-4" />
          <span>キャンセル</span>
        </button>
        <button
          type="button"
          data-testid="problem-edit-floating-save"
          onClick={() => handleSave()}
          className="min-h-[44px] flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-blue-600 text-white text-xs font-black shadow-lg shadow-blue-600/25 hover:bg-blue-700 active:scale-95 transition-all cursor-pointer"
        >
          <Check className="w-4 h-4" />
          <span>問題を保存</span>
        </button>
      </div>
    </form>
  );
}
