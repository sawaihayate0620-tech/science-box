/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express governing permissions and
 * limitations under the License.
 */

import React, { memo, useState, useCallback, useEffect, useRef } from 'react';
import { 
  Sparkles, 
  Star, 
  Lightbulb, 
  MessageSquare, 
  BookOpen, 
  ArrowUpRight,
  Image as ImageIcon,
  Maximize2,
  Edit3,
  Check,
  X,
  Camera,
  Trash2,
  Loader2,
  RefreshCw,
  Folder,
  ChevronDown
} from 'lucide-react';
import { ExtractedPrinciple } from '../lib/principleExtractor';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { parseProblemFields } from '../lib/tagUtils';
import { RenderMarkdown, renderBoldAndMathInline } from '../lib/math';
import { FilePayload } from '../types';
import { compressAndResizeImage, extractImageFileFromClipboard } from '../lib/imageUtils';
import { getFolderColorConfig } from '../lib/folderStorage';
import { NextActionLabel } from './NextActionLabel';

export interface PrincipleFolderBadge {
  id: string;
  name: string;
  color?: string;
}

interface PrincipleCardItemProps {
  item: ExtractedPrinciple;
  onOpenProblem: (problemId: string) => void;
  onOpenImageLightbox?: (imgData: string, title: string) => void;
  onUpdateMemo?: (problemId: string, memoText: string, memoFile?: FilePayload | null) => void;
  /** 学習ステータスを1つ進める（問題一覧のバッジと同じ処理） */
  onCycleMasteryStatus?: (problemId: string) => void;
  /** 予約ボックス・復習ボックスのどれかに登録済みか（印用） */
  isInOwnReview?: boolean;
  /** 「次にどうする？」窓を開く（窓は App 側が開く。旧「復習に入れる」） */
  onRequestAddOwnReview?: (problemId: string) => void;
  folderItems?: PrincipleFolderBadge[];
  onFolderClick?: (folderId: string) => void;
  forceExpandAll?: boolean | null;
}

export const PrincipleCardItem = memo(function PrincipleCardItem({
  item,
  onOpenProblem,
  onOpenImageLightbox,
  onUpdateMemo,
  onCycleMasteryStatus,
  isInOwnReview,
  onRequestAddOwnReview,
  folderItems,
  onFolderClick,
  forceExpandAll,
}: PrincipleCardItemProps) {
  const parsedFields = parseProblemFields(item.field);

  // Direct Inline Editing State
  const [isEditingMemo, setIsEditingMemo] = useState(false);
  const [editText, setEditText] = useState(item.insightMemo || '');
  const [justSaved, setJustSaved] = useState(false);

  // Keep edit state synced with prop updates when not actively editing
  useEffect(() => {
    if (!isEditingMemo) {
      setEditText(item.insightMemo || '');
    }
  }, [item.insightMemo, isEditingMemo]);

  // Start editing
  const handleStartEdit = useCallback(() => {
    setEditText(item.insightMemo || '');
    setIsEditingMemo(true);
  }, [item.insightMemo]);

  // Cancel editing
  const handleCancelEdit = useCallback(() => {
    setEditText(item.insightMemo || '');
    setIsEditingMemo(false);
  }, [item.insightMemo]);

  // "他でも使える手順" is collapsed by default as requested; one-tap to expand
  const [isPrinciplesExpanded, setIsPrinciplesExpanded] = useState(false);

  // Sync if parent triggers bulk expand/collapse
  useEffect(() => {
    if (forceExpandAll !== undefined && forceExpandAll !== null) {
      setIsPrinciplesExpanded(forceExpandAll);
    }
  }, [forceExpandAll]);

  // Save memo
  const handleSaveMemo = useCallback(() => {
    if (onUpdateMemo) {
      onUpdateMemo(item.problemId, editText, null);
    }
    setIsEditingMemo(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 2000);
  }, [onUpdateMemo, item.problemId, editText]);

  return (
    <div
      id={`principle-card-${item.problemId}`}
      data-problem-id={item.problemId}
      className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-4 sm:p-5 transition-all hover:shadow-sm hover:border-blue-200 flex flex-col justify-between space-y-3.5"
    >
      {/* Card Top Metadata & Navigation Action */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="text-[10px] sm:text-[11px] font-bold bg-slate-100 text-slate-700 px-2 py-0.5 rounded-md truncate max-w-[180px]">
            {item.university}
          </span>
          {parsedFields.map((fieldTag, fIdx) => (
            <span key={fIdx} className="text-[10px] sm:text-[11px] font-bold bg-blue-50 text-blue-700 px-2 py-0.5 rounded-md">
              {fieldTag}
            </span>
          ))}
          {/* Assigned Folder Badges */}
          {folderItems && folderItems.map((f) => {
            const colorCfg = getFolderColorConfig(f.color);
            return (
              <button
                key={f.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onFolderClick?.(f.id);
                }}
                className={`text-[10px] sm:text-[11px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 transition-all ${
                  onFolderClick ? 'cursor-pointer hover:opacity-85 active:scale-95' : ''
                } ${colorCfg.badgeBg} ${colorCfg.badgeText} border ${colorCfg.badgeBorder}`}
                title={onFolderClick ? `フォルダ「${f.name}」で絞り込み` : f.name}
              >
                <Folder className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate max-w-[120px]">{f.name}</span>
              </button>
            );
          })}
          {item.isWeak && (
            <span className="text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 px-1.5 py-0.2 rounded-md flex items-center gap-0.5">
              <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
              <span>弱点</span>
            </span>
          )}
        </div>

        {/* Jump to Problem Studio Button */}
        <button
          type="button"
          id={`open-problem-btn-${item.problemId}`}
          onClick={() => onOpenProblem(item.problemId)}
          className="min-h-[44px] text-[11px] sm:text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-xl transition-all flex items-center gap-1 cursor-pointer active:scale-95"
        >
          <span>本問の解説を開く</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 操作行: ステータス変更 / 復習登録 / メモ（問題詳細・問題一覧と同じ仕組みへ配線） */}
      {(onCycleMasteryStatus || onRequestAddOwnReview || onUpdateMemo) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {onCycleMasteryStatus && (() => {
            const status = getMasteryStatus({ masteryStatus: item.masteryStatus });
            const cfg = MASTERY_CONFIGS[status];
            return (
              <button
                type="button"
                data-testid={`principle-mastery-${item.problemId}`}
                onClick={() => onCycleMasteryStatus(item.problemId)}
                className={`min-h-[44px] text-[11px] font-extrabold px-2.5 py-1 rounded-full border flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95 ${cfg.badgeClass}`}
                title={`習得状況: ${cfg.label}（タップで「未挑戦 ➔ 出来なかった ➔ できた」を切り替え）`}
              >
                <span className="font-mono font-black">{cfg.symbol}</span>
                <span>{cfg.shortLabel}</span>
              </button>
            );
          })()}
          {onRequestAddOwnReview && (
            <button
              type="button"
              data-testid={`principle-own-review-${item.problemId}`}
              onClick={() => onRequestAddOwnReview(item.problemId)}
              className={`min-h-[44px] text-[11px] font-extrabold px-2.5 py-1 rounded-full border flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95 ${
                isInOwnReview
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                  : 'border-indigo-300 bg-white text-indigo-600 hover:bg-indigo-50'
              }`}
            >
              <NextActionLabel problemId={item.problemId} />
              {isInOwnReview && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />}
            </button>
          )}
          {onUpdateMemo && (
            <button
              type="button"
              data-testid={`principle-memo-btn-${item.problemId}`}
              onClick={() => {
                setIsPrinciplesExpanded(true);
                handleStartEdit();
              }}
              className="min-h-[44px] text-[11px] font-extrabold px-2.5 py-1 rounded-full border border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50 flex items-center gap-1 transition-all cursor-pointer shadow-2xs active:scale-95"
            >
              <Edit3 className="w-3 h-3" />
              <span>{item.insightMemo ? 'メモを編集' : 'メモを書く'}</span>
            </button>
          )}
        </div>
      )}

      {/* 1. Problem Statement Section (問題文の再掲) */}
      <div className="bg-slate-50/90 rounded-xl border border-slate-200/80 p-3 sm:p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-1.5 text-slate-700">
            <BookOpen className="w-3.5 h-3.5 text-slate-500 flex-shrink-0" />
            <h4 className="font-extrabold text-[11px] sm:text-xs text-slate-800 tracking-tight">
              📝 対象問題: {item.problemTitle}
            </h4>
          </div>
        </div>

        {/* Problem Statement Text with KaTeX Render */}
        {item.problemText ? (
          <div className="text-slate-800 text-xs leading-relaxed font-sans max-h-56 overflow-y-auto pr-1">
            <RenderMarkdown text={item.problemText} />
          </div>
        ) : (
          <p className="text-xs text-slate-500 italic">
            （問題文が未設定です）
          </p>
        )}
      </div>

      {/* 2. Collapsible Principle, Breakthrough & Insight Memo: 各問題ごとに手順・読み始め・メモを一括折りたたみ */}
      <div className="space-y-2">
        <button
          type="button"
          id={`principle-toggle-btn-${item.problemId}`}
          onClick={() => setIsPrinciplesExpanded((prev) => !prev)}
          className={`w-full min-h-[44px] flex items-center justify-between p-2.5 sm:p-3 rounded-xl transition-all cursor-pointer text-left select-none active:scale-[0.99] border ${
            isPrinciplesExpanded
              ? 'bg-blue-50/90 border-blue-200 text-blue-950 shadow-2xs'
              : 'bg-slate-50/80 hover:bg-blue-50/60 border-slate-200/90 hover:border-blue-200 text-slate-800'
          }`}
          title={isPrinciplesExpanded ? 'タップして手順・読み始め・メモを折りたたむ' : 'タップして手順・読み始め・メモを表示する'}
          aria-expanded={isPrinciplesExpanded}
        >
          <div className="flex items-center space-x-2 min-w-0">
            <div className={`p-1.5 rounded-lg transition-colors shrink-0 ${
              isPrinciplesExpanded ? 'bg-blue-600 text-white shadow-2xs' : 'bg-blue-100 text-blue-700'
            }`}>
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap min-w-0">
              <span className="font-extrabold text-xs sm:text-sm text-slate-900 tracking-tight">
                手順・読み始め・メモ
              </span>
              <span className={`text-[10px] sm:text-[10.5px] font-bold px-2 py-0.5 rounded-full transition-all shrink-0 ${
                isPrinciplesExpanded
                  ? 'bg-blue-200/70 text-blue-800'
                  : 'bg-amber-100 text-amber-800 border border-amber-300/70 shadow-2xs'
              }`}>
                {isPrinciplesExpanded ? '展開中' : 'タップで表示（想起テスト）'}
              </span>
              {!isPrinciplesExpanded && (
                <div className="hidden sm:flex items-center gap-1 text-[10px] text-slate-500">
                  <span className="bg-slate-200/60 text-slate-600 px-1.5 py-0.2 rounded font-medium">手順</span>
                  {item.breakthroughText && item.breakthroughText !== item.principlesText && (
                    <span className="bg-amber-100/70 text-amber-700 px-1.5 py-0.2 rounded font-medium">読み始め</span>
                  )}
                  {item.insightMemo && (
                    <span className="bg-emerald-100/70 text-emerald-700 px-1.5 py-0.2 rounded font-medium">気づきメモ</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 shrink-0 ml-2">
            <span className="text-[11px] hidden xs:inline text-slate-600 font-bold">
              {isPrinciplesExpanded ? '一括折りたたみ' : '一気に開く'}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 transition-transform duration-200 ${
                isPrinciplesExpanded ? 'rotate-180 text-blue-600' : ''
              }`}
            />
          </div>
        </button>

        {isPrinciplesExpanded && (
          <div className="space-y-3 pt-1 animate-in fade-in slide-in-from-top-1 duration-150">
            {/* 2-A. 他でも使える手順 */}
            <div className="space-y-1.5">
              <div className="flex items-center space-x-1.5 text-blue-700">
                <Sparkles className="w-3.5 h-3.5 text-blue-600 flex-shrink-0" />
                <h5 className="font-extrabold text-[11px] sm:text-xs text-blue-900 tracking-tight">
                  他でも使える手順
                </h5>
              </div>
              <div className="bg-gradient-to-r from-blue-50/60 to-slate-50/40 border border-blue-200/60 p-3 sm:p-3.5 rounded-xl text-xs sm:text-sm leading-relaxed text-slate-800 shadow-2xs">
                <RenderMarkdown text={item.principlesText} />
              </div>
            </div>

            {/* 2-B. 読み始め・着眼点 */}
            {item.breakthroughText && item.breakthroughText !== item.principlesText && (
              <div className="space-y-1.5">
                <div className="flex items-center space-x-1.5 text-amber-800">
                  <Lightbulb className="w-3.5 h-3.5 text-amber-600 flex-shrink-0" />
                  <h5 className="font-bold text-[11px] sm:text-xs text-amber-950">
                    読み始め・着眼点
                  </h5>
                </div>
                <div className="bg-amber-50/70 border border-amber-200/60 p-2.5 sm:p-3 rounded-xl text-xs text-slate-800 leading-relaxed">
                  <RenderMarkdown text={item.breakthroughText} />
                </div>
              </div>
            )}

            {/* 2-C. 僕の気づきメモ */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-1.5 text-emerald-800">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                  <h5 className="font-bold text-[11px] sm:text-xs text-emerald-950">
                    僕の気づきメモ
                  </h5>
                  {justSaved && (
                    <span className="text-[10px] font-bold text-emerald-600 bg-emerald-100/80 px-1.5 py-0.2 rounded animate-fade-in flex items-center gap-0.5">
                      <Check className="w-2.5 h-2.5" /> 保存しました
                    </span>
                  )}
                </div>

                {/* Edit / Add Button */}
                {onUpdateMemo && !isEditingMemo && (
                  <button
                    type="button"
                    onClick={handleStartEdit}
                    className="min-h-[44px] text-[10.5px] font-bold text-emerald-700 hover:text-emerald-900 hover:bg-emerald-100/70 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-lg transition-colors flex items-center gap-1 cursor-pointer active:scale-95"
                    title="この問題の気づきメモを直接編集"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>{item.insightMemo ? 'メモを編集' : '＋ メモを書く'}</span>
                  </button>
                )}
              </div>

              {/* View Mode */}
              {!isEditingMemo ? (
                item.insightMemo ? (
                  <div className="bg-emerald-50/60 border border-emerald-200/70 p-2.5 sm:p-3 rounded-xl text-xs text-emerald-950 leading-relaxed font-sans space-y-2 group">
                    <div className="overflow-x-auto">
                      <RenderMarkdown text={item.insightMemo} />
                    </div>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-dashed border-slate-200 rounded-xl p-2.5 text-center text-slate-500 text-xs">
                    <span className="text-[11px]">気づきメモはまだありません。</span>{' '}
                    {onUpdateMemo && (
                      <button
                        type="button"
                        onClick={handleStartEdit}
                        className="text-emerald-600 font-bold hover:underline cursor-pointer text-[11px] inline-flex items-center gap-0.5"
                      >
                        <Edit3 className="w-2.5 h-2.5" />
                        <span>今すぐ書く</span>
                      </button>
                    )}
                  </div>
                )
              ) : (
                /* Direct Editing Mode */
                <div className="bg-white border-2 border-emerald-400 rounded-xl p-3 shadow-md space-y-2.5 animate-fade-in">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-emerald-900 flex items-center justify-between">
                      <span>気づき・教訓メモを入力（Markdown・LaTeX数式対応）:</span>
                    </label>
                    <textarea
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      rows={4}
                      placeholder="この問題で得た気づきや定石メモを入力..."
                      className="w-full text-xs font-sans text-slate-800 bg-emerald-50/25 p-2.5 rounded-lg border border-emerald-200 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 leading-relaxed resize-y placeholder:text-slate-500"
                      autoFocus
                    />
                  </div>

                  {/* Controls Toolbar: Save / Cancel */}
                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleCancelEdit}
                      className="min-h-[44px] px-2.5 py-1 text-slate-500 hover:text-slate-700 hover:bg-slate-100 text-xs font-bold rounded-lg transition-colors cursor-pointer"
                    >
                      キャンセル
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveMemo}
                      className="min-h-[44px] px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold rounded-lg shadow-2xs transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>メモを保存</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Footer date info */}
      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[10px] text-slate-500">
        <span>登録日: {new Date(item.createdAt).toLocaleDateString()}</span>
        <span className="text-slate-500 font-medium truncate max-w-[220px]">
          問題ID: {item.problemId.slice(0, 8)}...
        </span>
      </div>
    </div>
  );
});
