/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, memo, useCallback, useEffect, useRef } from 'react';
import {
  Sparkles,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  School,
  ArrowRight,
  Zap,
  PenLine,
} from 'lucide-react';
import { MathProblem, ProblemFolder } from '../types';
import { RenderMarkdown } from '../lib/math';
import PixelIcon from './PixelIcon';

export interface MetaRuleItem {
  problemId: string;
  problemTitle: string;
  problemText: string;
  university: string;
  field: string;
  fields: string[];
  metaRule: string;
  strategyAndBreakthrough?: string;
  createdAt: string;
  index: number;
  folderIds: string[];
  problem: MathProblem;
}

interface MetaRuleCardItemProps {
  item: MetaRuleItem;
  folderMap: Map<string, ProblemFolder>;
  isHighlighted: boolean;
  isSavedCrossNote: boolean;
  isSavedMemo: boolean;
  isSavedSolutionDict: boolean;
  onSelectProblem: (problemId: string) => void;
  onSaveToCrossNotes?: (item: MetaRuleItem) => void;
  onAddToProblemMemo?: (item: MetaRuleItem) => void;
  onSaveToSolutionDict?: (item: MetaRuleItem) => void;
}

export const MetaRuleCardItem = memo(function MetaRuleCardItem({
  item,
  folderMap,
  isHighlighted,
  isSavedCrossNote,
  isSavedMemo,
  isSavedSolutionDict,
  onSelectProblem,
  onSaveToCrossNotes,
  onAddToProblemMemo,
  onSaveToSolutionDict,
}: MetaRuleCardItemProps) {
  const [isExpandedStrat, setIsExpandedStrat] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const saveMenuRef = useRef<HTMLDivElement>(null);

  // 保存先メニューは外側タップ・Escapeで閉じる
  useEffect(() => {
    if (!saveMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (saveMenuRef.current && !saveMenuRef.current.contains(e.target as Node)) {
        setSaveMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSaveMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [saveMenuOpen]);

  const toggleStrategy = useCallback(() => {
    setIsExpandedStrat((prev) => !prev);
  }, []);

  return (
    <div
      id={`meta-rule-card-${item.problemId}`}
      data-meta-rule-card="true"
      data-problem-id={item.problemId}
      className={`bg-white rounded-2xl border transition-all duration-300 ${
        isHighlighted
          ? 'border-purple-500 ring-4 ring-purple-200/90 shadow-lg scale-[1.005]'
          : 'border-slate-200/90 shadow-2xs hover:shadow-md'
      }`}
    >
      {/* Card Header (Zero-Pill Typography) */}
      <div className="px-4 sm:px-5 py-3 bg-slate-50/80 border-b border-slate-200/70 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span className="font-mono font-bold text-xs text-indigo-600 bg-indigo-50 border border-indigo-200/60 px-2 py-0.5 rounded-md shrink-0">
            #{item.index}
          </span>
          <div className="flex items-center gap-1.5 text-xs text-slate-600 font-medium min-w-0 flex-wrap">
            {item.university && (
              <span className="font-bold text-slate-800 flex items-center gap-1 shrink-0">
                <School className="w-3.5 h-3.5 text-blue-600" />
                <span>{item.university}</span>
              </span>
            )}
            <span aria-hidden="true" className="text-slate-300">·</span>
            <div className="flex items-center gap-1">
              {item.fields.map((f, fIdx) => (
                <span
                  key={fIdx}
                  className="text-[11px] bg-indigo-50 text-indigo-700 font-bold px-2 py-0.5 rounded-full border border-indigo-200/60"
                >
                  {f}
                </span>
              ))}
            </div>
            {item.folderIds && item.folderIds.length > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <div className="flex items-center gap-1">
                  {item.folderIds.map((fId) => {
                    const f = folderMap.get(fId);
                    if (!f) return null;
                    return (
                      <span
                        key={fId}
                        className="inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-full font-bold bg-amber-50 text-amber-900 border border-amber-200/70"
                      >
                        <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: f.color || '#f59e0b' }} />
                        <span>{f.name}</span>
                      </span>
                    );
                  })}
                </div>
              </>
            )}
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="text-slate-900 font-extrabold min-w-0 break-words">{item.problemTitle}</span>
          </div>
        </div>

      </div>

      {/* Card Body: Meta Solution Rule */}
      <div className="p-4 sm:p-5 space-y-3">
        <div className="min-w-0 space-y-1">
            <span className="text-xs font-black text-purple-950 flex items-center gap-1">
              <PixelIcon name="metaRules" size={16} /><span>抽象化メタ解法ルール（普遍的テクニック）</span>
            </span>
            <div 
              className="meta-rule-body text-xs sm:text-sm text-slate-800 leading-relaxed font-sans bg-purple-50/40 p-3.5 rounded-xl border border-purple-100 max-w-full break-words"
              data-quote-container
              data-problem-id={item.problemId}
            >
              <RenderMarkdown text={item.metaRule} />
            </div>

            {/* 下の操作行: 左に保存、反対側（右）に解説へ飛ぶ。カード全体タップでは飛ばない */}
            <div className="flex items-center justify-between gap-2 pt-1.5">
            {(onSaveToCrossNotes || onAddToProblemMemo || onSaveToSolutionDict) ? (
              <div ref={saveMenuRef} className="relative">
                <button
                  type="button"
                  data-testid="meta-rule-save-btn"
                  aria-expanded={saveMenuOpen}
                  aria-haspopup="menu"
                  onClick={() => setSaveMenuOpen((v) => !v)}
                  className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border shadow-2xs ${
                    isSavedCrossNote || isSavedMemo || isSavedSolutionDict
                      ? 'bg-emerald-600 text-white border-emerald-600 font-black'
                      : 'bg-white hover:bg-slate-50 text-slate-800 border-slate-300'
                  }`}
                >
                  <PixelIcon name="inbox" size={16} />
                  <span>{isSavedCrossNote || isSavedMemo || isSavedSolutionDict ? '保存済み' : '保存'}</span>
                  {saveMenuOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
                {saveMenuOpen && (
                  <div role="menu" data-testid="meta-rule-save-menu" className="absolute left-0 top-full mt-1 z-20 min-w-[200px] bg-white rounded-xl border border-slate-200 shadow-lg p-1 space-y-0.5">
                    {onSaveToCrossNotes && (
                      <button type="button" role="menuitem" data-testid="meta-rule-save-cross-notes" onClick={() => { setSaveMenuOpen(false); onSaveToCrossNotes(item); }} className="w-full min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold text-amber-900 hover:bg-amber-50 flex items-center gap-2 cursor-pointer text-left">
                        <span className="flex-1">経験則ノートに保存</span>
                        {isSavedCrossNote && <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-600" />}
                      </button>
                    )}
                    {onAddToProblemMemo && (
                      <button type="button" role="menuitem" data-testid="meta-rule-save-memo" onClick={() => { setSaveMenuOpen(false); onAddToProblemMemo(item); }} className="w-full min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold text-emerald-900 hover:bg-emerald-50 flex items-center gap-2 cursor-pointer text-left">
                        <span className="flex-1">気づきメモに貼り付け</span>
                        {isSavedMemo && <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-600" />}
                      </button>
                    )}
                    {onSaveToSolutionDict && (
                      <button type="button" role="menuitem" data-testid="meta-rule-save-solution-dict" onClick={() => { setSaveMenuOpen(false); onSaveToSolutionDict(item); }} className="w-full min-h-[44px] px-3 py-2 rounded-lg text-xs font-bold text-orange-900 hover:bg-orange-50 flex items-center gap-2 cursor-pointer text-left">
                        <span className="flex-1">解法辞典に保存</span>
                        {isSavedSolutionDict && <Check className="w-3.5 h-3.5 stroke-[3] text-emerald-600" />}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : <span />}
            <button
              type="button"
              data-testid="meta-rule-open-explanation-btn"
              onClick={() => onSelectProblem(item.problemId)}
              className="min-h-[44px] text-xs font-extrabold px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-2xs transition-all flex items-center gap-1 cursor-pointer active:scale-95"
              title="この問題の解説画面へジャンプ"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>解説へ飛ぶ</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            </div>
        </div>

        {/* Collapsible Strategy Section: 段階表示 (問題の再掲 → 初手戦略の準備) */}
        {item.strategyAndBreakthrough && (
          <div className="border-t border-slate-100 pt-2.5">
            <button
              type="button"
              onClick={toggleStrategy}
              className="text-xs font-bold text-amber-800 hover:text-amber-950 flex items-center gap-1.5 cursor-pointer py-1.5 px-2.5 rounded-xl hover:bg-amber-50/80 transition-colors"
            >
              <Zap className="w-3.5 h-3.5 text-amber-600 fill-current" />
              <PixelIcon name="crossNotes" size={16} /><span>初手・本番戦略の一歩を見る</span>
              {isExpandedStrat ? (
                <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>

            {isExpandedStrat && (
              <div className="mt-2.5 space-y-3 animate-in fade-in duration-200">
                {/* 1. 問題の再掲（コンパクトな引用枠） */}
                <div className="bg-slate-50/90 rounded-xl p-3 sm:p-3.5 border border-indigo-300/60 space-y-1.5 shadow-2xs">
                  <div className="flex items-center justify-between text-[11px] font-bold text-indigo-900 border-b border-slate-200/70 pb-1">
                    <span className="flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                      <PixelIcon name="problems" size={16} /><span>問題の再掲</span>
                    </span>
                    <span className="text-[10px] text-slate-500 font-mono">
                      #{item.index} {item.university}
                    </span>
                  </div>
                  {item.problemText && item.problemText.trim().length > 0 ? (
                    <div className="meta-rule-body text-xs sm:text-sm text-slate-800 leading-relaxed font-sans max-h-56 overflow-y-auto pr-1 scrollbar-thin max-w-full break-words">
                      <RenderMarkdown text={item.problemText} />
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic py-1">
                      （問題文テキスト未登録：画像等の問題です。「解説へ飛ぶ」から全体を確認できます）
                    </p>
                  )}
                </div>

                {/* 2. 初手戦略の準備（本番戦略・初手の一歩） */}
                <div className="bg-amber-50/70 rounded-xl p-3 sm:p-3.5 border border-amber-200/80 space-y-1.5 shadow-2xs">
                  <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-950 border-b border-amber-200/60 pb-1">
                    <Zap className="w-3.5 h-3.5 text-amber-600 fill-current" />
                    <PixelIcon name="crossNotes" size={16} /><span>初手戦略の準備・初手の一歩</span>
                  </div>
                  <div className="meta-rule-body text-xs sm:text-sm text-amber-950 leading-relaxed font-sans max-w-full break-words">
                    <RenderMarkdown text={item.strategyAndBreakthrough} />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
