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

import React, { memo, useState, useRef } from 'react';
import {
  FileText,
  Lightbulb,
  ExternalLink,
  Edit3,
  Check,
  X,
  Camera,
  Trash2,
  Maximize2,
  Calendar,
  Folder,
  Tag,
  Star,
  Zap,
  Loader2,
  BookOpen,
  ArrowRight,
  School,
  Flame,
  ClipboardPaste,
  Image as ImageIcon,
  Heart,
} from 'lucide-react';
import { MathProblem, FilePayload } from '../types';
import { FolderBadgeInfo, CardMathSnippetPreview } from './ProblemCardItem';
import { parseProblemFields } from '../lib/tagUtils';
import { extractEffectiveProblemText } from '../lib/problemUtils';
import { RenderMarkdown, renderBoldAndMathInline } from '../lib/math';
import { compressAndResizeImage, extractImageFileFromClipboard } from '../lib/imageUtils';
import { getFolderColorConfig } from '../lib/folderStorage';

export interface InsightMemoCardItemProps {
  prob: MathProblem;
  folderItems?: FolderBadgeInfo[];
  searchTokens?: string[];
  onOpenProblem: (problemId: string) => void;
  onUpdateMemo?: (problemId: string, memoText: string, memoFile?: FilePayload | null) => void;
  onOpenLightbox?: (data: string, title: string) => void;
  onToggleWeak?: (problemId: string) => void;
  onToggleFavorite?: (problemId: string) => void;
  onStartQuiz?: (prob: MathProblem) => void;
  onFilterByUniversity?: (univ: string) => void;
  onFilterByField?: (field: string) => void;
}

function areInsightMemoCardPropsEqual(prev: InsightMemoCardItemProps, next: InsightMemoCardItemProps): boolean {
  if (prev.prob !== next.prob) {
    if (
      prev.prob.id !== next.prob.id ||
      prev.prob.title !== next.prob.title ||
      prev.prob.problemText !== next.prob.problemText ||
      prev.prob.insightMemo !== next.prob.insightMemo ||
      prev.prob.isWeak !== next.prob.isWeak ||
      prev.prob.isFavorite !== next.prob.isFavorite ||
      prev.prob.university !== next.prob.university ||
      prev.prob.field !== next.prob.field
    ) {
      return false;
    }
  }

  const prevFoldersKey = (prev.folderItems || []).map(f => `${f.id}:${f.name}`).join(';');
  const nextFoldersKey = (next.folderItems || []).map(f => `${f.id}:${f.name}`).join(';');
  if (prevFoldersKey !== nextFoldersKey) return false;

  if ((prev.searchTokens || []).join('|') !== (next.searchTokens || []).join('|')) return false;

  // Callbacks
  if (prev.onToggleFavorite !== next.onToggleFavorite) return false;
  if (prev.onToggleWeak !== next.onToggleWeak) return false;
  if (prev.onOpenProblem !== next.onOpenProblem) return false;
  if (prev.onUpdateMemo !== next.onUpdateMemo) return false;

  return true;
}

function InsightMemoCardItemInternal({
  prob,
  folderItems = [],
  searchTokens = [],
  onOpenProblem,
  onUpdateMemo,
  onOpenLightbox,
  onToggleWeak,
  onToggleFavorite,
  onStartQuiz,
  onFilterByUniversity,
  onFilterByField,
}: InsightMemoCardItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(prob.insightMemo || '');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccessNotice, setSaveSuccessNotice] = useState(false);

  const fields = parseProblemFields(prob.field);
  const effectiveProblemText = extractEffectiveProblemText(prob);
  const problemSnippet = effectiveProblemText.length > 130
    ? effectiveProblemText.slice(0, 130) + '…'
    : effectiveProblemText;

  // Formatted date
  const formattedDate = (() => {
    try {
      if (!prob.createdAt) return '';
      const d = new Date(prob.createdAt);
      if (isNaN(d.getTime())) return '';
      return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
    } catch {
      return '';
    }
  })();

  const handleStartEdit = () => {
    setEditText(prob.insightMemo || '');
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setEditText(prob.insightMemo || '');
    setIsEditing(false);
  };

  const handleSaveEdit = async () => {
    if (!onUpdateMemo) return;
    setIsSaving(true);
    try {
      onUpdateMemo(prob.id, editText.trim(), null);
      setSaveSuccessNotice(true);
      setTimeout(() => setSaveSuccessNotice(false), 2000);
      setIsEditing(false);
    } catch (err) {
      console.error('Failed to update memo:', err);
      alert('メモの保存に失敗しました');
    } finally {
      setIsSaving(false);
    }
  };

  const hasMemoText = !!prob.insightMemo && prob.insightMemo.trim().length > 0;

  return (
    <div
      id={`memo-card-${prob.id}`}
      onClick={(e) => {
        if (isEditing) return;
        if ((e.target as HTMLElement).closest('button, a, input, textarea, select')) return;
        onOpenProblem(prob.id);
      }}
      className="bg-white rounded-3xl border border-amber-200/90 shadow-2xs hover:shadow-md hover:border-amber-300 transition-all duration-200 overflow-hidden flex flex-col group h-full cursor-pointer"
    >
      {/* Card Header (Metadata) */}
      <div className="bg-gradient-to-r from-amber-50/90 via-amber-50/40 to-white px-4 sm:px-5 py-3 border-b border-amber-100 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {/* Note Ribbon Badge */}
          <span className="inline-flex items-center gap-1 text-[11px] font-black text-amber-800">
            <Lightbulb className="w-3 h-3 fill-current" />
            <span>気づきメモ</span>
          </span>

          {/* University Source Badge */}
          {prob.university && (
            <button
              type="button"
              onClick={() => onFilterByUniversity?.(prob.university)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer border border-slate-200/80"
              title="この大学・模試で絞り込み"
            >
              <School className="w-3 h-3 text-slate-500" />
              <span className="truncate max-w-[140px] sm:max-w-[200px]">{prob.university}</span>
            </button>
          )}

          {/* Field Tags */}
          {fields.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => onFilterByField?.(f)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 transition-colors cursor-pointer border border-blue-100"
              title={`分野「${f}」で絞り込み`}
            >
              <Tag className="w-2.5 h-2.5 text-blue-500" />
              <span>{f}</span>
            </button>
          ))}

          {/* Folder Badges */}
          {folderItems.map((folder) => {
            const colorCfg = getFolderColorConfig(folder.color);
            return (
              <span
                key={folder.id}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${colorCfg.badgeBg} ${colorCfg.badgeText} border ${colorCfg.badgeBorder}`}
              >
                <Folder className="w-2.5 h-2.5" />
                <span className="truncate max-w-[100px]">{folder.name}</span>
              </span>
            );
          })}
        </div>

        {/* Right side: Date & Weak mark & Quick Quiz */}
        <div className="flex items-center space-x-1.5 shrink-0 ml-auto">
          {formattedDate && (
            <span className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
              <Calendar className="w-3 h-3 text-slate-300" />
              <span>{formattedDate}</span>
            </span>
          )}

          {onToggleWeak && (
            <button
              type="button"
              onClick={() => onToggleWeak(prob.id)}
              className={`p-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                prob.isWeak
                  ? 'bg-rose-50 text-rose-600 hover:bg-rose-100 ring-1 ring-rose-300'
                  : 'text-slate-500 hover:text-rose-500 hover:bg-slate-100'
              }`}
              title={prob.isWeak ? '苦手マーク解除' : '苦手マークをつける'} aria-label={prob.isWeak ? '苦手マーク解除' : '苦手マークをつける'}
            >
              <Flame className={`w-4 h-4 ${prob.isWeak ? 'fill-current text-rose-500' : ''}`} />
            </button>
          )}

          {onToggleFavorite && (
            <button
              type="button"
              onClick={() => onToggleFavorite(prob.id)}
              className={`min-w-[44px] min-h-[44px] p-2.5 rounded-xl border-2 text-xs font-bold transition-all active:scale-95 cursor-pointer touch-manipulation flex items-center justify-center select-none ${
                prob.isFavorite
                  ? 'bg-rose-50 border-rose-400 text-rose-600 ring-2 ring-rose-200/90 shadow-sm'
                  : 'bg-white hover:bg-rose-50/80 text-slate-500 hover:text-rose-500 border-slate-300 hover:border-rose-400 shadow-2xs'
              }`}
              title={prob.isFavorite ? 'お気に入り解除' : 'お気に入り（復習重点）に追加'}
              aria-label={prob.isFavorite ? 'お気に入り解除' : 'お気に入り登録'}
            >
              <Heart className={`w-6 h-6 transition-transform ${prob.isFavorite ? 'fill-rose-500 text-rose-500 scale-110' : 'stroke-[2]'}`} />
            </button>
          )}

          {onStartQuiz && (prob.analysisResult || prob.breakthroughPoint) && (
            <div className="pl-2 border-l border-slate-200/80 ml-1">
              <button
                type="button"
                onClick={() => onStartQuiz(prob)}
                className="px-2.5 py-1.5 bg-amber-100/90 hover:bg-amber-200 text-amber-900 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer border border-amber-300/70 shadow-2xs"
                title="この問題の10秒想起クイズを開始"
              >
                <Zap className="w-3.5 h-3.5 text-amber-600 fill-current" />
                <span className="hidden sm:inline">10秒クイズ</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Main Body */}
      <div className="p-4 sm:p-5 space-y-4 flex-1">
        {/* Memo Content or Inline Editor */}
        {isEditing ? (
          <div className="bg-amber-50/60 rounded-2xl p-4 border border-amber-300 space-y-3 animate-fadeIn">
            <div className="flex items-center justify-between text-xs font-black text-amber-900">
              <span className="flex items-center gap-1.5">
                <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                <span>気づきメモを編集</span>
              </span>
              <span className="text-[10px] text-amber-700/80 font-normal">
                Markdown / LaTeX数式（$...$）対応
              </span>
            </div>

            <textarea
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              rows={5}
              placeholder="この問題を解いて痛感したこと、計算ミスの防ぎ方、思いつくべきサインをメモ..."
              className="w-full p-3 bg-white border border-amber-200 rounded-xl text-xs sm:text-sm font-sans text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-amber-500/30 leading-relaxed resize-y"
            />

            {/* Save / Cancel buttons */}
            <div className="flex items-center justify-end space-x-2 pt-1 border-t border-amber-200/60">
              <button
                type="button"
                onClick={handleCancelEdit}
                disabled={isSaving}
                className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-amber-100/50 rounded-xl cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={isSaving}
                className="px-4 py-1.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {isSaving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                )}
                <span>保存する</span>
              </button>
            </div>
          </div>
        ) : (
          /* View Mode: FULL MEMO TEXT (NO TRUNCATION) */
          <div className="space-y-3">
            <div className="bg-amber-50/50 rounded-2xl p-4 sm:p-5 border border-amber-200/80 relative">
              {/* Note Icon watermark */}
              <div className="absolute right-3 top-3 opacity-10 pointer-events-none">
                <Lightbulb className="w-12 h-12 text-amber-600" />
              </div>

              {hasMemoText ? (
                <div className="prose prose-sm max-w-none text-slate-800 text-xs sm:text-sm leading-relaxed font-sans font-medium space-y-2">
                  <RenderMarkdown text={prob.insightMemo || ''} />
                </div>
              ) : (
                <p className="text-xs text-amber-700/70 italic">
                  （メモは未入力です。「メモを編集」からMarkdownや数式を入力できます）
                </p>
              )}
            </div>
          </div>
        )}

        {/* Problem Target Snippet Box */}
        <div className="bg-slate-50/90 rounded-2xl p-3 sm:p-3.5 border border-slate-200/90 flex flex-col gap-1.5 text-xs text-slate-600 font-sans">
          <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-500">
            <span className="flex items-center gap-1.5 text-slate-700 truncate">
              <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span className="truncate">対象問題: {prob.title || '無題の問題'}</span>
            </span>
            <button
              type="button"
              onClick={() => onOpenProblem(prob.id)}
              className="text-blue-600 hover:text-blue-800 font-extrabold flex items-center gap-0.5 shrink-0 ml-2 hover:underline cursor-pointer"
              title="本問の解説を開く"
            >
              <span>解説を見る</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="text-slate-600 text-[11px] leading-relaxed line-clamp-2 pl-5 border-l-2 border-slate-300">
            <CardMathSnippetPreview rawText={effectiveProblemText} />
          </div>
        </div>
      </div>

      {/* Card Footer (Actions) */}
      <div className="bg-slate-50/70 px-4 sm:px-5 py-2.5 border-t border-slate-100 flex items-center justify-between gap-2 mt-auto">
        <div className="flex items-center space-x-2">
          {saveSuccessNotice && (
            <span className="text-xs font-extrabold text-emerald-600 flex items-center gap-1 animate-fadeIn">
              <Check className="w-3.5 h-3.5" />
              <span>保存しました</span>
            </span>
          )}
        </div>

        <div className="flex items-center space-x-2 shrink-0">
          {/* Edit memo button */}
          {!isEditing && onUpdateMemo && (
            <button
              type="button"
              onClick={handleStartEdit}
              className="px-3 py-1.5 bg-white hover:bg-amber-50 text-amber-900 border border-amber-300 hover:border-amber-400 rounded-xl text-xs font-bold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5 text-amber-700" />
              <span>メモを編集</span>
            </button>
          )}

          {/* Open problem explanation button */}
          <button
            type="button"
            onClick={() => onOpenProblem(prob.id)}
            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
          >
            <span>本問の解説を開く</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}

export const InsightMemoCardItem = memo(InsightMemoCardItemInternal, areInsightMemoCardPropsEqual);
