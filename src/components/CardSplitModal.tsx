/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { X, Scissors, Check, AlertCircle } from 'lucide-react';
import { HeuristicRuleCard } from '../types';

interface CardSplitModalProps {
  card: HeuristicRuleCard;
  isOpen: boolean;
  onClose: () => void;
  onConfirmSplit: (
    newCard1: Partial<HeuristicRuleCard>,
    newCard2: Partial<HeuristicRuleCard>,
    replaceOriginal: boolean
  ) => void;
}

export function CardSplitModal({
  card,
  isOpen,
  onClose,
  onConfirmSplit,
}: CardSplitModalProps) {
  const [title1, setTitle1] = useState(`${card.title} (前編)`);
  const [content1, setContent1] = useState(card.content.slice(0, Math.floor(card.content.length / 2)));
  
  const [title2, setTitle2] = useState(`${card.title} (後編)`);
  const [content2, setContent2] = useState(card.content.slice(Math.floor(card.content.length / 2)));

  const [replaceOriginal, setReplaceOriginal] = useState(true);

  if (!isOpen) return null;

  const handleConfirm = () => {
    if (!title1.trim() || !title2.trim()) {
      alert('分割後の両方のカードタイトルを入力してください。');
      return;
    }

    onConfirmSplit(
      {
        title: title1.trim(),
        content: content1.trim(),
        themeId: card.themeId,
        relatedProblemIds: [...card.relatedProblemIds],
      },
      {
        title: title2.trim(),
        content: content2.trim(),
        themeId: card.themeId,
        relatedProblemIds: [...card.relatedProblemIds],
      },
      replaceOriginal
    );
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-2xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Scissors className="w-5 h-5 text-amber-400" />
            <h2 className="text-sm sm:text-base font-extrabold">カードの分割</h2>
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
            元カード: <strong className="text-slate-900">{card.title}</strong> の内容を2枚の独立したカードに分割します。
          </div>

          {/* Card 1 */}
          <div className="border border-blue-200 rounded-xl p-3.5 bg-blue-50/30 space-y-2">
            <span className="text-xs font-extrabold text-blue-700">分割カード 1</span>
            <input
              type="text"
              value={title1}
              onChange={(e) => setTitle1(e.target.value)}
              className="w-full text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              placeholder="カード1のタイトル"
            />
            <textarea
              value={content1}
              onChange={(e) => setContent1(e.target.value)}
              rows={4}
              className="w-full text-xs font-mono px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
              placeholder="カード1の本文"
            />
          </div>

          {/* Card 2 */}
          <div className="border border-indigo-200 rounded-xl p-3.5 bg-indigo-50/30 space-y-2">
            <span className="text-xs font-extrabold text-indigo-700">分割カード 2</span>
            <input
              type="text"
              value={title2}
              onChange={(e) => setTitle2(e.target.value)}
              className="w-full text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white"
              placeholder="カード2のタイトル"
            />
            <textarea
              value={content2}
              onChange={(e) => setContent2(e.target.value)}
              rows={4}
              className="w-full text-xs font-mono px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
              placeholder="カード2の本文"
            />
          </div>

          {/* Option: Replace or keep original */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs">
            <span className="font-extrabold text-amber-900 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 text-amber-600" />
              <span>元カードの取り扱い設定</span>
            </span>
            <div className="space-y-1.5 pl-5 text-amber-950 font-medium">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="splitReplace"
                  checked={replaceOriginal}
                  onChange={() => setReplaceOriginal(true)}
                  className="w-3.5 h-3.5 text-blue-600"
                />
                <span>元のカードを分割後の2枚に置き換える（推奨）</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="radio"
                  name="splitReplace"
                  checked={!replaceOriginal}
                  onChange={() => setReplaceOriginal(false)}
                  className="w-3.5 h-3.5 text-blue-600"
                />
                <span>元のカードもそのまま残し、新たに2枚を追加する</span>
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
            className="px-5 py-2 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-all flex items-center gap-1 cursor-pointer active:scale-95"
          >
            <Check className="w-4 h-4" />
            <span>分割を実行</span>
          </button>
        </div>

      </div>
    </div>
  );
}
