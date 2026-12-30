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

import React, { memo, useState, useRef, useEffect, useMemo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { countRender, countMemoCheck, countMemoMismatch } from '../lib/diagnostics';
import { 
  Star, 
  Trash2, 
  Zap,
  Folder,
  CheckSquare,
  Square,
  Copy,
  Check,
  MoreVertical,
  XCircle,
  CircleDashed,
  Heart,
  AlertTriangle,
  ListPlus,
  RefreshCcw,
} from 'lucide-react';
import { MathProblem, MasteryStatus } from '../types';
import { parseProblemFields } from '../lib/tagUtils';
import { extractEffectiveProblemText, cleanSnippetText } from '../lib/problemUtils';
import { getSafeMathSnippet } from '../lib/cardSnippet';

export { getSafeMathSnippet };
import { renderBoldAndMathInline } from '../lib/math';
import { copyToClipboard } from '../lib/selectionQuoteUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from '../lib/masteryUtils';
import { NextActionLabel } from './NextActionLabel';

export interface FolderBadgeInfo {
  id: string;
  name: string;
  color?: string;
}

export interface ProblemCardItemProps {
  prob: MathProblem;
  isSelected?: boolean;
  textPreview?: string;
  searchTokens?: string[];
  matchBadges?: { label: string; icon: React.ReactNode; color: string }[];
  /** 内部AI「ミスりそう」判定のバッジ用ラベル（一番当たったパターンの状況）。無い問題では undefined */
  riskBadgeLabel?: string;
  matchSnippet?: { source: string; text: string; icon: React.ReactNode } | null;
  folderName?: string;
  folderNames?: string[];
  folderItems?: FolderBadgeInfo[];
  showUncategorizedBadge?: boolean;
  onFolderClick?: (probId: string) => void;
  onFilterByUniversity?: (univ: string) => void;
  onSelect: (id: string) => void;
  onToggleWeak: (id: string) => void;
  onToggleFavorite?: (id: string) => void;
  onAddToReview?: (id: string) => void;
  /** 「次にどうする？」窓を開く（v140） */
  onNextAction?: (id: string) => void;
  /** この問題で単問演習を始める */
  onStartSingleExercise?: (id: string) => void;
  /** 予約ボックス・復習ボックスのどれかに登録済みか（ボタンの印用） */
  nextActionRegistered?: boolean;
  onDelete: (id: string) => void;
  onStartQuiz: (prob: MathProblem) => void;
  onSetMasteryStatus?: (id: string, status: MasteryStatus) => void;
  onCycleMasteryStatus?: (id: string) => void;
  selectable?: boolean;
  isChecked?: boolean;
  onToggleCheck?: (id: string) => void;
  /** 一覧の列数に合わせたカードの文字の大きさ（v239）。3列=compact / 2列=medium / 1列=large */
  cardSize?: 'compact' | 'medium' | 'large';
  /** グリッドの行の高さ（横で一番高いカード）に合わせて伸ばし、フッターを下端に寄せる（v248）。
      一覧の複数列グリッドでのみ true。1列・リスト・他画面では従来通り自然な高さ。 */
  fillHeight?: boolean;
}

const CARD_SIZE_STYLES = {
  compact: { preview: 'text-[13px] line-clamp-2', previewExpanded: 'text-[13px] line-clamp-4', snippet: 'text-[11px] line-clamp-2 leading-relaxed', snippetLabel: 'text-[9px]' },
  medium: { preview: 'text-[14px] line-clamp-3', previewExpanded: 'text-[14px] line-clamp-6', snippet: 'text-[12.5px] line-clamp-3 leading-relaxed', snippetLabel: 'text-[10px]' },
  large: { preview: 'text-[15px] line-clamp-3', previewExpanded: 'text-[15px] line-clamp-6', snippet: 'text-[13.5px] line-clamp-4 leading-relaxed', snippetLabel: 'text-[10.5px]' },
} as const;

// Highlight tokens without heavy re-parsing
const HighlightTokens = memo(function HighlightTokens({ 
  text, 
  tokens 
}: { 
  text: string; 
  tokens?: string[] 
}) {
  if (!tokens || !tokens.length || !text) return <span>{text}</span>;
  const validTokens = tokens.filter(t => t.trim().length > 0);
  if (!validTokens.length) return <span>{text}</span>;

  const escaped = validTokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const pattern = new RegExp(`(${escaped})`, 'gi');
  const parts = text.split(pattern);

  return (
    <span>
      {parts.map((part, idx) => {
        const isMatch = validTokens.some(t => t.toLowerCase() === part.normalize('NFKC').toLowerCase());
        return isMatch ? (
          <mark key={idx} className="bg-amber-200 text-amber-950 font-bold px-0.5 rounded">
            {part}
          </mark>
        ) : (
          <span key={idx}>{part}</span>
        );
      })}
    </span>
  );
});

const mathSnippetRenderCache = new Map<string, React.ReactNode[]>();
const MATH_RENDER_CACHE_MAX = 500;

interface CardMathSnippetPreviewProps {
  rawText?: string | null;
  searchTokens?: string[];
  placeholder?: React.ReactNode;
  sizeClass?: string;
  /** プレビューの見た目の文字数予算（v249: メモ・抜粋が無いカードでは広げる） */
  maxLen?: number;
}

/**
 * High-performance lazy math snippet preview component.
 * - If text has NO formulas, renders purely text tokens without invoking KaTeX or IntersectionObserver.
 * - If text HAS formulas, uses IntersectionObserver (with 250px margin) to delay heavy KaTeX DOM creation until near viewport.
 * - Caches rendered KaTeX outputs in memory to keep scrolling and tab switching completely fluid.
 */
export const CardMathSnippetPreview = memo(function CardMathSnippetPreview({
  rawText,
  searchTokens = [],
  placeholder,
  sizeClass = CARD_SIZE_STYLES.medium.preview,
  maxLen = 140,
}: CardMathSnippetPreviewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isIntersected, setIsIntersected] = useState(false);

  if (!rawText) {
    return (
      <div className={`problem-card-preview ${sizeClass} text-slate-600 leading-relaxed mb-2 font-sans overflow-hidden break-words`}>
        {placeholder || <span className="text-slate-500 italic">問題内容なし</span>}
      </div>
    );
  }

  // Fast delimiter check: if no LaTeX math, skip KaTeX completely!
  const hasMath = rawText.includes('$') || rawText.includes('\\(') || rawText.includes('\\[');

  const snippet = useMemo(() => {
    return getSafeMathSnippet(rawText, maxLen);
  }, [rawText, maxLen]);

  // Pure text fast path
  if (!hasMath) {
    return (
      <div className={`problem-card-preview ${sizeClass} text-slate-600 leading-relaxed mb-2 font-sans overflow-hidden break-words`}>
        <HighlightTokens text={snippet} tokens={searchTokens} />
      </div>
    );
  }

  // Bi-directional observer: Mount KaTeX DOM near viewport, unmount when far away to avoid DOM accumulation
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setIsIntersected(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          const isNear = entry.isIntersecting || entry.intersectionRatio > 0;
          setIsIntersected(isNear);
        }
      },
      { rootMargin: '300px 0px' }
    );

    observer.observe(el);

    return () => {
      observer.disconnect();
    };
  }, []);

  const content = useMemo(() => {
    if (!isIntersected) {
      // Lightweight fallback before entering viewport margin:
      // Format $math$ formula markers cleanly in italic without KaTeX DOM expansion
      const inlineMathRegex = /(\$[^$\n]+\$)/g;
      const parts = snippet.split(inlineMathRegex);
      return (
        <span>
          {parts.map((p, idx) => {
            if (p.startsWith('$') && p.endsWith('$') && p.length >= 2) {
              return (
                <span key={idx} className="font-serif italic text-blue-900 bg-blue-50/60 px-0.5 rounded text-[11px]">
                  {p}
                </span>
              );
            }
            return <HighlightTokens key={idx} text={p} tokens={searchTokens} />;
          })}
        </span>
      );
    }

    const cacheKey = `${(searchTokens || []).join(',')}:${snippet}`;
    const cached = mathSnippetRenderCache.get(cacheKey);
    if (cached) return cached;

    const rendered = renderBoldAndMathInline(snippet, searchTokens);
    if (mathSnippetRenderCache.size >= MATH_RENDER_CACHE_MAX) {
      const firstKey = mathSnippetRenderCache.keys().next().value;
      if (firstKey) mathSnippetRenderCache.delete(firstKey);
    }
    mathSnippetRenderCache.set(cacheKey, rendered);
    return rendered;
  }, [snippet, searchTokens, isIntersected]);

  return (
    <div
      ref={containerRef}
      className={`problem-card-preview ${sizeClass} text-slate-600 leading-relaxed mb-2 font-sans overflow-hidden break-words`}
    >
      {content}
    </div>
  );
});

function areProblemCardPropsEqual(prev: ProblemCardItemProps, next: ProblemCardItemProps): boolean {
  countMemoCheck();

  // 1. Problem object identity or content changes
  if (prev.prob !== next.prob) {
    if (prev.prob.id !== next.prob.id) {
      countMemoMismatch('prob.id');
      return false;
    }
    if (prev.prob.title !== next.prob.title) {
      countMemoMismatch('prob.title');
      return false;
    }
    if (prev.prob.problemText !== next.prob.problemText) {
      countMemoMismatch('prob.problemText');
      return false;
    }
    if (prev.prob.isWeak !== next.prob.isWeak) {
      countMemoMismatch('prob.isWeak');
      return false;
    }
    if (prev.prob.isFavorite !== next.prob.isFavorite) {
      countMemoMismatch('prob.isFavorite');
      return false;
    }
    if (prev.prob.masteryStatus !== next.prob.masteryStatus) {
      countMemoMismatch('prob.masteryStatus');
      return false;
    }
    if (
      (!prev.prob.reviewState) !== (!next.prob.reviewState) ||
      prev.prob.reviewState?.dueAt !== next.prob.reviewState?.dueAt
    ) {
      countMemoMismatch('prob.reviewState');
      return false;
    }
    if (prev.prob.folderId !== next.prob.folderId) {
      countMemoMismatch('prob.folderId');
      return false;
    }
    if ((prev.prob.folderIds || []).join(',') !== (next.prob.folderIds || []).join(',')) {
      countMemoMismatch('prob.folderIds');
      return false;
    }
    if (prev.prob.field !== next.prob.field) {
      countMemoMismatch('prob.field');
      return false;
    }
    if (prev.prob.university !== next.prob.university) {
      countMemoMismatch('prob.university');
      return false;
    }
    if (prev.prob.insightMemo !== next.prob.insightMemo) {
      countMemoMismatch('prob.insightMemo');
      return false;
    }
  }

  // 2. Selection and checkbox states
  if (prev.isSelected !== next.isSelected) {
    countMemoMismatch('isSelected');
    return false;
  }
  if (prev.isChecked !== next.isChecked) {
    countMemoMismatch('isChecked');
    return false;
  }
  if (prev.selectable !== next.selectable) {
    countMemoMismatch('selectable');
    return false;
  }
  if (prev.showUncategorizedBadge !== next.showUncategorizedBadge) {
    countMemoMismatch('showUncategorizedBadge');
    return false;
  }

  // 3. Folder info
  if (prev.folderName !== next.folderName) {
    countMemoMismatch('folderName');
    return false;
  }
  if ((prev.folderNames || []).join(',') !== (next.folderNames || []).join(',')) {
    countMemoMismatch('folderNames');
    return false;
  }
  const prevFoldersKey = (prev.folderItems || []).map(f => `${f.id}:${f.name}:${f.color}`).join(';');
  const nextFoldersKey = (next.folderItems || []).map(f => `${f.id}:${f.name}:${f.color}`).join(';');
  if (prevFoldersKey !== nextFoldersKey) {
    countMemoMismatch('folderItems');
    return false;
  }

  // 4. Search and match snippets
  if ((prev.searchTokens || []).join('|') !== (next.searchTokens || []).join('|')) {
    countMemoMismatch('searchTokens');
    return false;
  }
  if (prev.matchSnippet?.source !== next.matchSnippet?.source) {
    countMemoMismatch('matchSnippet.source');
    return false;
  }
  if (prev.matchSnippet?.text !== next.matchSnippet?.text) {
    countMemoMismatch('matchSnippet.text');
    return false;
  }
  const prevBadgesKey = (prev.matchBadges || []).map(b => b.label).join(',');
  const nextBadgesKey = (next.matchBadges || []).map(b => b.label).join(',');
  if (prev.riskBadgeLabel !== next.riskBadgeLabel) {
    countMemoMismatch('riskBadgeLabel');
    return false;
  }
  // 5. Callbacks
  if (prev.onToggleFavorite !== next.onToggleFavorite) {
    countMemoMismatch('cb.onToggleFavorite');
    return false;
  }
  if (prev.onAddToReview !== next.onAddToReview) {
    countMemoMismatch('cb.onAddToReview');
    return false;
  }
  if (prev.onNextAction !== next.onNextAction) {
    countMemoMismatch('cb.onNextAction');
    return false;
  }
  if (prev.onStartSingleExercise !== next.onStartSingleExercise) {
    countMemoMismatch('cb.onStartSingleExercise');
    return false;
  }
  if (prev.nextActionRegistered !== next.nextActionRegistered) {
    countMemoMismatch('nextActionRegistered');
    return false;
  }
  if (prev.onToggleWeak !== next.onToggleWeak) {
    countMemoMismatch('cb.onToggleWeak');
    return false;
  }
  if (prev.onSetMasteryStatus !== next.onSetMasteryStatus) {
    countMemoMismatch('cb.onSetMasteryStatus');
    return false;
  }
  if (prev.onCycleMasteryStatus !== next.onCycleMasteryStatus) {
    countMemoMismatch('cb.onCycleMasteryStatus');
    return false;
  }
  if (prev.onSelect !== next.onSelect) {
    countMemoMismatch('cb.onSelect');
    return false;
  }
  if (prev.onDelete !== next.onDelete) {
    countMemoMismatch('cb.onDelete');
    return false;
  }
  if (prev.onStartQuiz !== next.onStartQuiz) {
    countMemoMismatch('cb.onStartQuiz');
    return false;
  }
  if ((prev.cardSize || 'medium') !== (next.cardSize || 'medium')) {
    countMemoMismatch('cardSize');
    return false;
  }
  if (!!prev.fillHeight !== !!next.fillHeight) {
    countMemoMismatch('fillHeight');
    return false;
  }

  return true;
}

function ProblemCardItemInternal({
  prob,
  isSelected = false,
  textPreview,
  searchTokens = [],
  matchBadges = [],
  riskBadgeLabel,
  matchSnippet = null,
  folderName,
  folderNames,
  folderItems,
  showUncategorizedBadge = false,
  onFolderClick,
  onFilterByUniversity,
  onSelect,
  onToggleWeak,
  onToggleFavorite,
  onAddToReview,
  onNextAction,
  onStartSingleExercise,
  nextActionRegistered = false,
  onDelete,
  onStartQuiz,
  onSetMasteryStatus,
  onCycleMasteryStatus,
  selectable = false,
  isChecked = false,
  onToggleCheck,
  cardSize = 'medium',
  fillHeight = false,
}: ProblemCardItemProps) {
  const sizeStyles = CARD_SIZE_STYLES[cardSize];
  countRender('ProblemCardItem');

  const [isCopied, setIsCopied] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const copyTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const status = getMasteryStatus(prob);
  const statusCfg = MASTERY_CONFIGS[status];

  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  const handleCopyProblem = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = (extractEffectiveProblemText(prob) || prob.problemText || prob.title || '').trim();
    if (!text) return;
    const ok = await copyToClipboard(text);
    if (ok) {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
      setIsCopied(true);
      copyTimeoutRef.current = setTimeout(() => setIsCopied(false), 2000);
    }
  };

  const resolvedFolders: FolderBadgeInfo[] = folderItems && folderItems.length > 0
    ? folderItems
    : folderNames && folderNames.length > 0
      ? folderNames.map((name, idx) => ({ id: `fn_${idx}`, name }))
      : folderName
        ? [{ id: 'fn_0', name: folderName }]
        : [];

  // v249: 複数列グリッド（fillHeight）でメモも検索抜粋も無いカードは、
  // プレビューを行数・文字数とも約2倍にして中身の量を揃える。
  // v248 で高さだけ揃えたため、短いカードでは空白がカードの中に
  // 引っ越していた（本人の指摘「サイズしか揃ってない」）。
  // メモ・抜粋があるカードは従来通り（プレビュー＋メモ／抜粋）。
  // 判定材料（fillHeight・cardSize・prob.insightMemo・matchSnippet）は
  // すべて areProblemCardPropsEqual で比較済み。
  const hasExtraContent = !!matchSnippet || !!prob.insightMemo;
  const expandedPreview = fillHeight && !hasExtraContent;

  // v282（UI整理 段階3）: 色ピルは習得状況（と警告のミスりそう）だけ。
  // フォルダ・出典（大学）・分野は灰色の1行にまとめる。押せるものは押せるまま。
  const metaFields = parseProblemFields(prob.field).slice(0, 2);
  const hasMetaLine =
    resolvedFolders.length > 0 || showUncategorizedBadge || !!prob.university || metaFields.length > 0;

  return (
    <div
      id={`problem-card-${prob.id}`}
      className={`@container p-3.5 rounded-xl border transition-all cursor-pointer text-left flex flex-col relative ${fillHeight ? 'h-full ' : ''}${
        isSelected || isChecked
          ? 'border-blue-500 bg-blue-50/40 shadow-xs ring-2 ring-blue-400/50'
          : 'border-slate-150 hover:bg-slate-50/70 bg-white'
      }`}
      onClick={() => onSelect(prob.id)}
    >
      {/* Header Row: Checkbox, University, Folder & Tags & Star
          カード自身の幅で切り替える（コンテナクエリ）。幅560px未満のカードでは2段
          （1段目=チェック+操作ボタン、2段目=バッジ類を横幅いっぱいに）、以上では従来の1段。
          画面幅ではなくカード幅で見るのは、グリッド表示では画面が広くてもカードが狭く、
          操作ボタンに押し込まれてバッジが細い柱に縦積みになるため（v139はスマホ幅のみ対応だった）。 */}
      <div className="flex flex-wrap items-start gap-1 mb-1 @[560px]:flex-nowrap">
          {selectable && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCheck?.(prob.id);
              }}
              className={`min-w-[40px] min-h-[40px] p-2 -ml-1.5 -my-1 rounded-xl flex items-center justify-center cursor-pointer transition-colors shrink-0 active:scale-95 ${
                isChecked
                  ? 'text-blue-600 hover:bg-blue-100/50'
                  : 'text-slate-500 hover:text-blue-600 hover:bg-slate-100/80'
              }`}
              title={isChecked ? "選択解除" : "選択"}
              aria-label={isChecked ? "選択解除" : "選択"}
            >
              {isChecked ? (
                <div className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <Check className="w-3.5 h-3.5 stroke-[3]" />
                </div>
              ) : (
                <div className="w-5 h-5 rounded-md border-2 border-slate-300 bg-white hover:border-blue-500 transition-colors" />
              )}
            </button>
          )}
        <div className="flex flex-wrap gap-1 items-center min-w-0 order-3 w-full @[560px]:order-none @[560px]:w-auto">
          {/* Mastery Status Badge Tag (〇 できた / ✕ 要復習 / − 未挑戦)
              表示専用。切り替えは「その他」メニューから（v161で集約）。
              v282: カードで色が付くピルはこれ（と警告）だけ。 */}
          <span
            id={`mastery-badge-${prob.id}`}
            data-testid="problem-card-mastery-pill"
            className={`text-[10px] font-extrabold px-1.5 py-0.2 rounded border flex items-center gap-0.5 shadow-2xs ${statusCfg.badgeClass}`}
            title={`習得状況: ${statusCfg.label}`}
          >
            <span className="font-mono font-black">{statusCfg.symbol}</span>
            <span>{statusCfg.shortLabel}</span>
          </span>

          {/* Mistake Risk Badge (内部AI「ミスりそう」判定)。警告なので色は残す */}
          {riskBadgeLabel && (
            <span
              data-mistake-risk-badge=""
              className="text-[10px] font-extrabold px-1.5 py-0.2 rounded bg-rose-600 text-white flex items-center gap-0.5"
              title={`ミスりそう（当たったパターン: ${riskBadgeLabel}）`}
            >
              <AlertTriangle className="w-2.5 h-2.5" />
              <span>ミスりそう</span>
            </span>
          )}
        </div>
        
        {/* Actions: 「単問演習」と「次にどうする」を表に出し、お気に入り・習得状況の切り替え・
            コピー・削除は「その他」メニューに集約（v161）。ミス記録を書くは
            「次にどうする」窓の中へ移した。お気に入り登録済みの印だけ表示専用で残す */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0 order-2 @[560px]:order-none ml-auto" onClick={(e) => e.stopPropagation()}>
          {prob.isFavorite && (
            <span
              className="flex items-center justify-center p-1"
              title="お気に入り（復習重点）に登録済み"
              aria-label="お気に入り登録済み"
            >
              <Heart className="w-4 h-4 fill-rose-500 text-rose-500" />
            </span>
          )}
          {onStartSingleExercise && (
            <button
              type="button"
              id={`single-exercise-btn-${prob.id}`}
              data-testid={`single-exercise-btn-${prob.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onStartSingleExercise(prob.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="px-2 py-1.5 rounded-lg border text-[10px] font-extrabold flex items-center gap-1 transition-all active:scale-95 cursor-pointer touch-manipulation shadow-2xs bg-violet-600 hover:bg-violet-700 border-violet-600 text-white"
              title="この問題で単問演習を始める（答案まで・20分、タイマーは自動では始まりません）"
            >
              単問演習
            </button>
          )}
          {onNextAction && (
            <button
              type="button"
              id={`next-action-btn-${prob.id}`}
              data-testid={`next-action-btn-${prob.id}`}
              onClick={(e) => {
                e.stopPropagation();
                onNextAction(prob.id);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className={`px-2 py-1.5 rounded-lg border text-[10px] font-extrabold flex items-center gap-1 transition-all active:scale-95 cursor-pointer touch-manipulation shadow-2xs ${
                nextActionRegistered
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 hover:bg-indigo-100'
                  : 'bg-white hover:bg-indigo-50 border-slate-200 hover:border-indigo-300 text-slate-500 hover:text-indigo-700'
              }`}
              title="この問題を次にどうするか決める（今すぐ単問演習／メモ・本番・単問の予約ボックス／復習ボックス／そのまま）"
            >
              <ListPlus className="w-3.5 h-3.5" />
              <NextActionLabel problemId={prob.id} />
              {nextActionRegistered && <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />}
            </button>
          )}

          {/* その他メニュー（お気に入り／習得状況／コピー／削除） */}
          <div className="relative">
            <button
              type="button"
              id={`card-menu-btn-${prob.id}`}
              onClick={(e) => {
                e.stopPropagation();
                setIsMenuOpen(!isMenuOpen);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              className="min-w-[36px] min-h-[36px] p-2 rounded-xl border border-slate-200/90 bg-white text-slate-500 hover:text-slate-700 hover:bg-slate-50 transition-all active:scale-95 cursor-pointer touch-manipulation flex items-center justify-center shadow-2xs"
              title="その他の操作"
              aria-label="その他の操作メニューを開く"
            >
              <MoreVertical className="w-4 h-4" />
            </button>
            {isMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMenuOpen(false);
                  }}
                />
                <div
                  className="absolute right-0 top-10 z-30 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-1 text-xs text-slate-700 animate-in fade-in zoom-in-95"
                  onClick={(e) => e.stopPropagation()}
                >
                  {onToggleFavorite && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        onToggleFavorite(prob.id);
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 flex items-center gap-2 cursor-pointer font-bold"
                    >
                      <Heart className={`w-3.5 h-3.5 ${prob.isFavorite ? 'fill-rose-500 text-rose-500' : 'text-rose-500'}`} />
                      <span>{prob.isFavorite ? 'お気に入りから外す' : 'お気に入りに登録する'}</span>
                    </button>
                  )}
                  {(onCycleMasteryStatus || onToggleWeak) && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMenuOpen(false);
                        if (onCycleMasteryStatus) {
                          onCycleMasteryStatus(prob.id);
                        } else {
                          onToggleWeak(prob.id);
                        }
                      }}
                      className="w-full text-left px-3 py-2 hover:bg-slate-100 flex items-center gap-2 cursor-pointer font-bold"
                    >
                      <RefreshCcw className="w-3.5 h-3.5 text-slate-500" />
                      <span>習得状況を切り替える（今は「{statusCfg.shortLabel}」）</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      setIsMenuOpen(false);
                      handleCopyProblem(e);
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-slate-100 flex items-center gap-2 cursor-pointer font-bold"
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
                    <span>{isCopied ? 'コピーしました！' : '問題文をコピー'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      setIsMenuOpen(false);
                      if (await confirmDialog({ message: 'この問題をリストから削除しますか？', confirmText: '削除する', danger: true })) {
                        onDelete(prob.id);
                      }
                    }}
                    className="w-full text-left px-3 py-2 hover:bg-rose-50 flex items-center gap-2 cursor-pointer font-bold text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>削除</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* v282: フォルダ・出典・分野は灰色の1行（色ピルにしない） */}
      {hasMetaLine && (
        <div
          data-testid="problem-card-meta"
          className="flex items-center gap-1 text-[11px] leading-snug text-slate-500 overflow-hidden whitespace-nowrap mb-1"
        >
          {resolvedFolders.length > 0 ? (
            resolvedFolders.map((f, fIdx) => (
              <span key={f.id || fIdx} className="flex items-center gap-1 min-w-0">
                {fIdx > 0 && <span className="text-slate-300 shrink-0">・</span>}
                <button
                  type="button"
                  onClick={(e) => {
                    if (onFolderClick) {
                      e.stopPropagation();
                      onFolderClick(prob.id);
                    }
                  }}
                  className={`flex items-center gap-0.5 truncate max-w-[110px] ${onFolderClick ? 'hover:text-slate-800 cursor-pointer' : 'cursor-default'}`}
                  title={onFolderClick ? "タップしてフォルダを変更" : f.name}
                >
                  <Folder className="w-3 h-3 shrink-0 text-slate-500" />
                  <span className="truncate">{f.name}</span>
                </button>
              </span>
            ))
          ) : showUncategorizedBadge ? (
            <button
              type="button"
              onClick={(e) => {
                if (onFolderClick) {
                  e.stopPropagation();
                  onFolderClick(prob.id);
                }
              }}
              className={`flex items-center gap-0.5 shrink-0 ${onFolderClick ? 'hover:text-slate-800 cursor-pointer' : 'cursor-default'}`}
              title={onFolderClick ? "タップしてフォルダを設定" : undefined}
            >
              <Folder className="w-3 h-3 text-slate-500 shrink-0" />
              <span>未分類</span>
            </button>
          ) : null}
          {prob.university && (
            <span className="flex items-center gap-1 min-w-0">
              {(resolvedFolders.length > 0 || showUncategorizedBadge) && (
                <span className="text-slate-300 shrink-0">・</span>
              )}
              <button
                type="button"
                onClick={(e) => {
                  if (onFilterByUniversity) {
                    e.stopPropagation();
                    onFilterByUniversity(prob.university);
                  }
                }}
                className={`truncate max-w-[140px] ${onFilterByUniversity ? 'hover:text-slate-800 cursor-pointer' : 'cursor-default'}`}
                title={onFilterByUniversity ? `「${prob.university}」で絞り込み` : prob.university}
              >
                <HighlightTokens text={prob.university} tokens={searchTokens} />
              </button>
            </span>
          )}
          {metaFields.map((tag, idx) => (
            <span key={idx} className="flex items-center gap-1 shrink-0">
              {(resolvedFolders.length > 0 || showUncategorizedBadge || prob.university || idx > 0) && (
                <span className="text-slate-300">・</span>
              )}
              <span>
                <HighlightTokens text={tag} tokens={searchTokens} />
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Match Location Badges */}
      {matchBadges.length > 0 && (
        <div className="flex flex-wrap gap-0.8 items-center mb-1">
          {matchBadges.map((badge, bIdx) => (
            <span
              key={bIdx}
              className="text-[10px] font-bold px-1 py-0.2 rounded border flex items-center gap-0.5 bg-slate-100 text-slate-600 border-slate-200"
            >
              {badge.label}
            </span>
          ))}
        </div>
      )}

      {/* Problem snippet with lazy KaTeX math rendering and line-clamp-2 */}
      <CardMathSnippetPreview
        rawText={prob.problemText || extractEffectiveProblemText(prob)}
        searchTokens={searchTokens}
        sizeClass={expandedPreview ? sizeStyles.previewExpanded : sizeStyles.preview}
        maxLen={expandedPreview ? 280 : 140}
        placeholder={
          <span className="text-slate-500 italic">
            問題内容なし
          </span>
        }
      />

      {/* Search Match Context Snippet Callout */}
      {matchSnippet && (
        <div className="mb-1 bg-slate-50 border border-slate-200 p-2 rounded-lg text-slate-800" data-testid="card-match-snippet">
          <div className={`flex items-center gap-1 ${sizeStyles.snippetLabel} font-bold text-slate-500 mb-0.5`}>
            {matchSnippet.icon}
            <span>{matchSnippet.source}で一致</span>
          </div>
          <p className={`${sizeStyles.snippet} text-slate-700 font-sans`}>
            {renderBoldAndMathInline(matchSnippet.text, searchTokens)}
          </p>
        </div>
      )}

      {/* Insight Memo Preview */}
      {prob.insightMemo && (!matchSnippet || matchSnippet.source !== 'メモ') && (
        <div className={`mb-1 ${sizeStyles.snippet} bg-amber-50/80 text-amber-950 border border-amber-100 p-1.5 rounded-md flex items-start gap-1`}>
          <span className={`text-amber-700 font-bold flex-shrink-0 ${sizeStyles.snippetLabel}`}>💬 メモ:</span>
          <span className="line-clamp-2 font-sans">
            <HighlightTokens text={cleanSnippetText(prob.insightMemo)} tokens={searchTokens} />
          </span>
        </div>
      )}

      {/* Card Footer: Date, Mastery Status Badge & Instant Quiz */}
      <div className={`flex items-center justify-between pt-1 border-t border-slate-100 text-[9px] text-slate-500${fillHeight ? ' mt-auto' : ''}`}>
        <div className="flex items-center gap-1.5 min-w-0" onClick={(e) => e.stopPropagation()}>
          <span>{new Date(prob.createdAt).toLocaleDateString()}</span>
          {/* 習得状況バッジは上のバッジ列に一本化したため、ここには置かない（v161） */}
        </div>
        
        {prob.analysisResult || prob.breakthroughPoint ? (
          <button
            type="button"
            id={`quiz-launch-btn-${prob.id}`}
            onClick={(e) => {
              e.stopPropagation();
              onStartQuiz(prob);
            }}
            className="flex items-center space-x-1 text-[9.5px] bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.8 rounded-lg font-extrabold transition-all shadow-2xs hover:shadow-xs active:scale-95 cursor-pointer"
            title="10秒初手アプローチクイズを開始"
          >
            <Zap className="w-2.5 h-2.5 text-amber-600 fill-current" />
            <span>⚡ 初手クイズ</span>
          </button>
        ) : (
          <span className="italic">解説作成中</span>
        )}
      </div>
    </div>
  );
}

export const ProblemCardItem = memo(ProblemCardItemInternal, areProblemCardPropsEqual);
