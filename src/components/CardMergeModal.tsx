/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Layers, Check, AlertCircle } from 'lucide-react';
import { HeuristicRuleCard } from '../types';

interface CardMergeModalProps {
  cardsToMerge: HeuristicRuleCard[];
  isOpen: boolean;
  onClose: () => void;
  onConfirmMerge: (
    mergedCard: Partial<HeuristicRuleCard>,
    deleteSources: boolean
  ) => void;
}

export function CardMergeModal({
  cardsToMerge,
  isOpen,
  onClose,
  onConfirmMerge,
}: CardMergeModalProps) {
  const defaultTitle = cardsToMerge.map((c) => c.title).join(' ＆ ');
  const defaultContent = cardsToMerge.map((c) => `### ${c.title}\n${c.content}`).join('\n\n---\n\n');
  const allProblems = Array.from(new Set(cardsToMerge.flatMap((c) => c.relatedProblemIds || [])));

  const [title, setTitle] = useState(defaultTitle);
  const [content, setContent] = useState(defaultContent);
  const [deleteSources, setDeleteSources] = useState(true);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (!title.trim() || !content.trim()) {
      alert('統合後のタイトルと本文を入力してください。');
      return;
    }

    onConfirmMerge(
      {
        title: title.trim(),
        content: content.trim(),
        themeId: cardsToMerge[0]?.themeId || null,
        relatedProblemIds: allProblems,
      },
      deleteSources
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-2xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm sm:text-base font-extrabold">
              カードの統合 ({cardsToMerge.length}枚)
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-500 hover:text-white transition-colors cursor-pointer"
           aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-600">
            選択された以下のカードを1枚にまとめます：
            <ul className="list-disc list-inside mt-1 font-bold text-slate-800">
              {cardsToMerge.map((c) => (
                <li key={c.id}>{c.title}</li>
              ))}
            </ul>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700">統合後のタイトル</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder="統合後のタイトルを入力"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-700">統合後の本文（Markdown / 数式）</label>
            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={8}
              className="w-full text-xs font-mono px-3 py-2.5 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 leading-relaxed"
              placeholder="統合後の本文を入力"
            />
          </div>

          {/* Option: Delete or keep sources */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
            <span className="font-extrabold text-amber-900 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-amber-600" />
              <span>統合元のカードの取り扱い設定</span>
            </span>
            <div className="space-y-1.5 pl-5 text-amber-950 font-medium">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="mergeDelete"
                  checked={deleteSources}
                  onChange={() => setDeleteSources(true)}
                  className="w-3.5 h-3.5 text-blue-600"
                />
                <span>統合元のカード（{cardsToMerge.length}枚）を削除して1枚にまとめる</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="mergeDelete"
                  checked={!deleteSources}
                  onChange={() => setDeleteSources(false)}
                  className="w-3.5 h-3.5 text-blue-600"
                />
                <span>統合元のカードも削除せずそのまま残す</span>
              </label>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-all flex items-center gap-1 cursor-pointer active:scale-95"
          >
            <Check className="w-4 h-4" />
            <span>統合を実行</span>
          </button>
        </div>

      </div>
    </div>
  );
}
