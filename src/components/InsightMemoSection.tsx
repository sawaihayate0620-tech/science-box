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

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Notebook,
  CheckCircle2,
  PenTool,
  Edit3,
  Eye,
  ChevronRight,
  ChevronUp
} from 'lucide-react';
import { FilePayload } from '../types';
import { RenderMarkdown } from '../lib/math';
import { ProblemDisplayInfo } from './HandwrittenCanvasModal';

interface InsightMemoSectionProps {
  memoText: string;
  memoFile?: FilePayload | null;
  onChangeText: (text: string, problemId?: string) => void;
  onChangeFile?: (file: FilePayload | null) => void;
  onOpenLightbox?: (data: string, title: string) => void;
  isSaved?: boolean;
  theme?: 'amber' | 'emerald';
  title?: string;
  placeholder?: string;
  compact?: boolean;
  /** 空の時は1行に畳む（v363、問題画面用） */
  foldWhenEmpty?: boolean;
  problemInfo?: ProblemDisplayInfo | null;
  onOpenScratchpad?: () => void;
  problemId?: string;
}

export default function InsightMemoSection({
  memoText,
  onChangeText,
  isSaved = false,
  theme = 'amber',
  title = '僕の「思考インストール」気づきメモ',
  placeholder = '【例】滴定では反応式の係数比と物質量の対応を表に置いてから計算する...',
  compact = false,
  foldWhenEmpty = false,
  onOpenScratchpad,
  problemId,
}: InsightMemoSectionProps) {
  const [localText, setLocalText] = useState(memoText);
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(() => !!memoText.trim());
  const userFoldedRef = useRef(false);
  // メモが後から読み込まれたら開く（自分で畳んだ時は開き直さない）
  useEffect(() => {
    if (foldWhenEmpty && memoText.trim() && !userFoldedRef.current) {
      setIsEditorOpen(true);
    }
  }, [foldWhenEmpty, memoText]);

  const localTextRef = useRef(localText);
  localTextRef.current = localText;
  const memoTextRef = useRef(memoText);
  memoTextRef.current = memoText;
  const onChangeTextRef = useRef(onChangeText);
  onChangeTextRef.current = onChangeText;
  const problemIdRef = useRef(problemId);
  problemIdRef.current = problemId;

  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Sync external text update
  useEffect(() => {
    setLocalText(memoText);
    localTextRef.current = memoText;
  }, [memoText]);

  // Flush pending changes immediately
  const commitNow = useCallback(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    if (localTextRef.current !== memoTextRef.current) {
      memoTextRef.current = localTextRef.current;
      onChangeTextRef.current(localTextRef.current, problemIdRef.current);
    }
  }, []);

  // Flush on unmount and visibilitychange / beforeunload
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        commitNow();
      }
    };
    window.addEventListener('beforeunload', commitNow);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      commitNow();
      window.removeEventListener('beforeunload', commitNow);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [commitNow]);

  const handleTextChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    setLocalText(val);
    localTextRef.current = val;

    // Debounced auto-save while typing (700ms)
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      debounceTimerRef.current = null;
      if (localTextRef.current !== memoTextRef.current) {
        memoTextRef.current = localTextRef.current;
        onChangeTextRef.current(localTextRef.current, problemIdRef.current);
      }
    }, 700);
  };

  const handleBlur = () => {
    commitNow();
  };

  const isAmber = theme === 'amber';
  const bgBox = isAmber ? 'bg-[#fffbeb] border-amber-200' : 'bg-emerald-50/60 border-emerald-200';
  const headerIconBg = isAmber ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700';
  const textareaBorder = isAmber 
    ? 'border-amber-200 focus:ring-amber-500 bg-white/90' 
    : 'border-emerald-300 focus:ring-emerald-500 bg-white';

  if (foldWhenEmpty && !isEditorOpen) {
    return (
      <button
        type="button"
        data-testid="insight-memo-open"
        aria-expanded={false}
        onClick={() => { userFoldedRef.current = false; setIsEditorOpen(true); }}
        className={`w-full flex items-center gap-2 px-4 py-3 rounded-2xl border shadow-2xs text-left cursor-pointer ${bgBox}`}
        title="気づきメモを書く"
      >
        <ChevronRight className="w-4 h-4 text-amber-600 shrink-0" />
        <span className="flex-1 min-w-0 text-sm font-black text-slate-900">{localText.trim() ? '気づきメモ' : '気づきメモを書く'}</span>
      </button>
    );
  }

  return (
    <div className={`rounded-2xl border p-4 sm:p-5 shadow-2xs space-y-3 transition-colors ${bgBox}`}>
      {/* Header */}
      <div className="flex items-center justify-between pb-2 border-b border-black/5">
        <div className="flex items-center space-x-2">
          <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${headerIconBg}`}>
            <Notebook className="w-4 h-4" />
          </div>
          <div>
            <h4 className="font-extrabold text-slate-900 text-xs sm:text-sm">{title}</h4>
          </div>
        </div>

        <div className="flex items-center space-x-1.5">
          {foldWhenEmpty && (
            <button
              type="button"
              data-testid="insight-memo-close"
              aria-expanded={true}
              onClick={() => { userFoldedRef.current = true; setIsEditorOpen(false); }}
              className="px-2.5 py-1 min-h-[44px] rounded-full text-[11px] font-black bg-white text-slate-600 border border-slate-300 flex items-center gap-0.5 cursor-pointer"
              title="気づきメモを畳む（書いた内容は消えません）"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>畳む</span>
            </button>
          )}
          {isSaved && (
            <span className="text-[9px] bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 py-0.5 rounded-full font-bold flex items-center gap-0.5">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
              <span>保存済み</span>
            </span>
          )}
        </div>
      </div>

      {/* Memo Input & Markdown Preview Container */}
      <div className="relative">
        {isPreviewMode ? (
          <div 
            onClick={() => setIsPreviewMode(false)}
            className={`w-full min-h-[84px] p-3 rounded-xl border leading-relaxed text-slate-800 font-sans shadow-2xs overflow-x-auto cursor-pointer transition-colors ${
              isAmber 
                ? 'border-amber-200/90 bg-white/95 hover:border-amber-300' 
                : 'border-emerald-200/90 bg-white/95 hover:border-emerald-300'
            }`}
            title="タップで編集モードに戻る"
          >
            {localText.trim() ? (
              <div className="text-xs sm:text-[13px] leading-relaxed">
                <RenderMarkdown text={localText} />
              </div>
            ) : (
              <div className="text-xs text-slate-500 italic py-2">
                （メモが未入力です。「📝 編集」を押してマークダウンや数式を入力・ペーストしてください）
              </div>
            )}
          </div>
        ) : (
          <textarea
            rows={compact ? 2 : 3}
            value={localText}
            onChange={handleTextChange}
            onBlur={handleBlur}
            placeholder={placeholder}
            className={`w-full text-xs p-3 rounded-xl border focus:outline-none focus:ring-2 resize-y leading-relaxed text-slate-800 font-sans ${textareaBorder}`}
          />
        )}
      </div>

      {/* Mode Switcher Bar (Right below the input area) */}
      <div className="flex items-center justify-between text-xs pt-0.5">
        <div className={`flex items-center gap-1 p-0.5 rounded-lg border shadow-2xs ${
          isAmber ? 'bg-amber-50/80 border-amber-200/70' : 'bg-emerald-50/80 border-emerald-200/70'
        }`}>
          <button
            type="button"
            id="memo-edit-mode-btn"
            onClick={() => setIsPreviewMode(false)}
            className={`px-2.5 py-1 min-h-[44px] rounded-md text-[11px] font-extrabold flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
              !isPreviewMode
                ? isAmber 
                  ? 'bg-amber-600 text-white shadow-2xs' 
                  : 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
            title="マークダウンテキストを入力・編集"
          >
            <Edit3 className="w-3 h-3" />
            <span>📝 編集</span>
          </button>
          <button
            type="button"
            id="memo-preview-mode-btn"
            onClick={() => {
              onChangeText(localText);
              setIsPreviewMode(true);
            }}
            className={`px-2.5 py-1 min-h-[44px] rounded-md text-[11px] font-extrabold flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
              isPreviewMode
                ? isAmber 
                  ? 'bg-amber-600 text-white shadow-2xs' 
                  : 'bg-emerald-600 text-white shadow-2xs'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
            }`}
            title="マークダウンとLaTeX数式を整形レンダリング"
          >
            <Eye className="w-3 h-3" />
            <span>👁️ マークダウンプレビュー</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[10.5px]">
          {isPreviewMode ? (
            <span className={`font-bold px-2 py-0.5 rounded-full border ${
              isAmber 
                ? 'text-amber-800 bg-amber-100/70 border-amber-200' 
                : 'text-emerald-800 bg-emerald-100/70 border-emerald-200'
            }`}>
              ✓ 数式・マークダウン整形表示中
            </span>
          ) : (
            <span className="text-slate-500 font-sans hidden sm:inline">
              ※ $数式$ や # 見出し、箇条書きに対応
            </span>
          )}
        </div>
      </div>

      {/* Footer controls: Scratchpad button if provided */}
      {onOpenScratchpad && (
        <div className="flex items-center justify-between pt-1 border-t border-black/5">
          <button
            type="button"
            id="insight-memo-open-scratchpad-btn"
            onClick={onOpenScratchpad}
            className="px-3 py-1.5 min-h-[44px] rounded-xl text-xs font-black bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
            title="Apple Pencil・スタイラスペンで全画面の手書き計算用紙（下書き）を開く"
          >
            <PenTool className="w-3.5 h-3.5 text-blue-600" />
            <span>📐 手書き計算用紙（下書き）</span>
          </button>
          <span className="text-[10px] text-slate-500 font-sans">
            ※計算用紙は一時的な下書き専用です
          </span>
        </div>
      )}
    </div>
  );
}
