/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  MoreVertical, 
  Edit3, 
  Copy, 
  Trash2, 
  FolderInput, 
  Scissors, 
  ExternalLink, 
  Bookmark, 
  ChevronDown, 
  ChevronUp, 
  FileText,
  Link2,
  Tag,
  RotateCcw
} from 'lucide-react';
import { HeuristicRuleCard, CrossNoteTheme, MathProblem } from '../types';
import { RenderMarkdown } from '../lib/math';

interface HeuristicCardItemProps {
  card: HeuristicRuleCard;
  themes: CrossNoteTheme[];
  problems?: MathProblem[];
  problemsMap?: Map<string, MathProblem>;
  onOpenDetail: (card: HeuristicRuleCard) => void;
  onEditCard: (card: HeuristicRuleCard) => void;
  onDeleteCard: (cardId: string) => void;
  onDuplicateCard: (card: HeuristicRuleCard) => void;
  onMoveTheme: (cardId: string, newThemeId: string | null) => void;
  onOpenSplitModal: (card: HeuristicRuleCard) => void;
  /** 紐づいた問題を押したら「次にどうする？」窓を開く（v347〜） */
  onNextAction: (problemId: string) => void;
  onUndoCard?: (card: HeuristicRuleCard) => void;
  onMoveOrder?: (cardId: string, direction: 'up' | 'down') => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}

export const HeuristicCardItem = React.memo(function HeuristicCardItem({
  card,
  themes,
  problems = [],
  problemsMap,
  onOpenDetail,
  onEditCard,
  onDeleteCard,
  onDuplicateCard,
  onMoveTheme,
  onOpenSplitModal,
  onNextAction,
  onUndoCard,
  onMoveOrder,
  canMoveUp,
  canMoveDown,
}: HeuristicCardItemProps) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [isThemeSelectOpen, setIsThemeSelectOpen] = useState(false);

  // 紐づく関連問題 (O(1) Map高速ルックアップ)
  const relatedProblems = React.useMemo(() => {
    if (!card.relatedProblemIds || card.relatedProblemIds.length === 0) return [];
    if (problemsMap) {
      return card.relatedProblemIds
        .map((id) => problemsMap.get(id))
        .filter((p): p is MathProblem => Boolean(p));
    }
    const idSet = new Set(card.relatedProblemIds);
    return problems.filter((p) => idSet.has(p.id));
  }, [card.relatedProblemIds, problemsMap, problems]);

  return (
    <div 
      role="button"
      tabIndex={0}
      aria-label={`型メモカード: ${card.title} の詳細を表示`}
      onClick={() => onOpenDetail(card)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          const targetTag = (e.target as HTMLElement).tagName;
          if (targetTag !== 'BUTTON' && targetTag !== 'INPUT' && targetTag !== 'A') {
            e.preventDefault();
            onOpenDetail(card);
          }
        }
      }}
      className="bg-white rounded-xl border border-slate-200/90 shadow-2xs hover:shadow-xs hover:border-slate-300 transition-all overflow-hidden flex flex-col group relative cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500/50 w-full"
    >
      
      {/* Action Controls: floating top-right (no empty header row or blank space) */}
      <div 
        className="absolute top-2.5 right-2.5 z-10 flex items-center gap-0.5 bg-white/95 backdrop-blur-xs rounded-lg p-0.5 border border-slate-200/70 shadow-2xs opacity-80 group-hover:opacity-100 transition-opacity" 
        onClick={(e) => e.stopPropagation()}
      >
        {/* Action Controls */}
        <div className="flex items-center gap-0.5 shrink-0 relative">
          {onMoveOrder && (
            <div className="flex flex-col items-center gap-0.5">
              <button
                type="button"
                disabled={!canMoveUp}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveOrder(card.id, 'up');
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                title="上へ移動"
                aria-label="カードを上へ移動"
              >
                <ChevronUp className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!canMoveDown}
                onClick={(e) => {
                  e.stopPropagation();
                  onMoveOrder(card.id, 'down');
                }}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed rounded-lg cursor-pointer"
                title="下へ移動"
                aria-label="カードを下へ移動"
              >
                <ChevronDown className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Direct Edit Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onEditCard(card);
            }}
            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
            title="カードを編集"
            aria-label={`型メモ「${card.title}」を編集`}
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>

          {/* Direct Delete Button */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDeleteCard(card.id);
            }}
            className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
            title="カードを削除"
            aria-label={`型メモ「${card.title}」を削除`}
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsMenuOpen(!isMenuOpen);
            }}
            className="p-1.5 text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            title="その他メニュー"
            aria-label="その他メニューを開く"
          >
            <MoreVertical className="w-3.5 h-3.5" />
          </button>

          {/* Dropdown Menu */}
          {isMenuOpen && (
            <>
              <div 
                className="fixed inset-0 z-20" 
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMenuOpen(false);
                  setIsThemeSelectOpen(false);
                }} 
              />
              <div 
                className={`absolute right-0 ${onMoveOrder ? 'top-[86px]' : 'top-8'} z-30 w-48 bg-white rounded-xl shadow-xl border border-slate-200 py-1 text-xs text-slate-700 animate-in fade-in zoom-in-95`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenDetail(card);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 flex items-center gap-2 cursor-pointer font-bold"
                >
                  <FileText className="w-3.5 h-3.5 text-slate-500" />
                  <span>詳細・関連問題</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onEditCard(card);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                  <span>カードを編集</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsThemeSelectOpen(!isThemeSelectOpen);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-indigo-600" />
                    <span>テーマを変更</span>
                  </span>
                  <span className="text-[10px] text-slate-500">▶</span>
                </button>

                {/* Submenu for themes */}
                {isThemeSelectOpen && (
                  <div className="bg-slate-50 border-t border-b border-slate-200 py-1 px-1 space-y-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onMoveTheme(card.id, null);
                        setIsMenuOpen(false);
                        setIsThemeSelectOpen(false);
                      }}
                      className={`w-full text-left px-2 py-1 rounded text-[11px] truncate cursor-pointer ${
                        !card.themeId ? 'bg-blue-100 text-blue-800 font-bold' : 'hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      未分類
                    </button>
                    {themes.map((th) => (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => {
                          onMoveTheme(card.id, th.id);
                          setIsMenuOpen(false);
                          setIsThemeSelectOpen(false);
                        }}
                        className={`w-full text-left px-2 py-1 rounded text-[11px] truncate cursor-pointer ${
                          card.themeId === th.id ? 'bg-blue-100 text-blue-800 font-bold' : 'hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {th.name}
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onOpenSplitModal(card);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
                >
                  <Scissors className="w-3.5 h-3.5 text-amber-600" />
                  <span>カードを分割</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsMenuOpen(false);
                    onDuplicateCard(card);
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-slate-100 flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-emerald-600" />
                  <span>カードを複製</span>
                </button>

                {/* カード化の取り消し・元ノート復元ボタン */}
                {onUndoCard && (card.sourceBulletHash || card.originalBulletRawText) && (
                  <button
                    type="button"
                    onClick={async () => {
                      setIsMenuOpen(false);
                      if (await confirmDialog({ message: `「${card.title}」のカード化を取り消し、まとめノート本文に復元しますか？\n（独立カードは削除され、元の箇条書きテキストが復元されます）`, confirmText: '復元する' })) {
                        onUndoCard(card);
                      }
                    }}
                    className="w-full text-left px-3 py-1.5 hover:bg-indigo-50 text-indigo-700 flex items-center gap-2 cursor-pointer font-bold"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-indigo-600" />
                    <span>カード化を取り消す</span>
                  </button>
                )}

                <div className="border-t border-slate-100 my-1" />
                <button
                  type="button"
                  onClick={async () => {
                    setIsMenuOpen(false);
                    if (await confirmDialog({ message: `型メモカード「${card.title}」を削除しますか？`, confirmText: '削除する', danger: true })) {
                      onDeleteCard(card.id);
                    }
                  }}
                  className="w-full text-left px-3 py-1.5 hover:bg-rose-50 text-rose-600 flex items-center gap-2 cursor-pointer font-bold"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>カードを削除</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Content: starts naturally from top with uniform padding (no dead space) */}
      <div className="p-4 sm:p-5 pr-28 sm:pr-32 w-full">
        <div className="overflow-x-auto custom-scrollbar break-words whitespace-normal heuristic-card-content">
          <RenderMarkdown 
            text={card.content} 
            className="heuristic-card-content w-full"
          />
        </div>
      </div>

      {/* Bottom bar with related problems preview */}
      {relatedProblems.length > 0 && (
        <div 
          className="bg-slate-50/80 px-3.5 py-2 border-t border-slate-100 flex items-center justify-between text-xs mt-auto"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-1.5 text-slate-600 overflow-x-auto scrollbar-none py-0.5">
            <span className="text-[10px] font-bold text-slate-500 shrink-0">関連:</span>
            {relatedProblems.slice(0, 2).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNextAction(p.id);
                }}
                className="text-[10px] font-medium bg-white hover:bg-blue-50 text-slate-700 hover:text-blue-700 px-2 py-0.5 rounded border border-slate-200 transition-all flex items-center gap-1 shrink-0 cursor-pointer shadow-2xs"
                title={`${p.university || ''} ${p.title} を次にどうするか決める`}
                aria-label={`関連問題: ${p.title} を次にどうするか決める`}
              >
                <span className="truncate max-w-[120px]">{p.title}</span>
                <ExternalLink className="w-2.5 h-2.5 text-slate-500" />
              </button>
            ))}
            {relatedProblems.length > 2 && (
              <span className="text-[10px] text-slate-500 shrink-0">
                +{relatedProblems.length - 2}件
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(card);
            }}
            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 shrink-0 ml-2 cursor-pointer"
            aria-label={`「${card.title}」の詳細を開く`}
          >
            詳細
          </button>
        </div>
      )}

    </div>
  );
});
