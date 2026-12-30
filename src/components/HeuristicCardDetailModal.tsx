/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Edit3, 
  Check, 
  Eye, 
  Plus, 
  Trash2, 
  ExternalLink, 
  Link2, 
  Layers, 
  FolderInput,
  Tag,
  BookOpen,
  RotateCcw
} from 'lucide-react';
import { HeuristicRuleCard, CrossNoteTheme, CrossProblemNote, MathProblem } from '../types';
import { RenderMarkdown } from '../lib/math';
import { ProblemPickerModal } from './ProblemPickerModal';

interface HeuristicCardDetailModalProps {
  card: HeuristicRuleCard;
  currentNote: CrossProblemNote;
  allNotes: CrossProblemNote[];
  themes: CrossNoteTheme[];
  problems: MathProblem[];
  isOpen: boolean;
  onClose: () => void;
  onSaveCard: (updatedCard: HeuristicRuleCard, targetNoteId?: string) => void;
  /** 紐づいた問題を押したら「次にどうする？」窓を開く（v347〜） */
  onNextAction: (problemId: string) => void;
  onUndoCard?: (card: HeuristicRuleCard) => void;
  onOpenEdit?: (card: HeuristicRuleCard) => void;
}

export function HeuristicCardDetailModal({
  card,
  currentNote,
  allNotes,
  themes,
  problems,
  isOpen,
  onClose,
  onSaveCard,
  onNextAction,
  onUndoCard,
  onOpenEdit,
}: HeuristicCardDetailModalProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(card.title);
  const [content, setContent] = useState(card.content);
  const [themeId, setThemeId] = useState<string | null>(card.themeId || null);
  const [selectedNoteId, setSelectedNoteId] = useState<string>(card.noteId || currentNote.id);
  const [relatedProblemIds, setRelatedProblemIds] = useState<string[]>(card.relatedProblemIds || []);
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  // Synchronize state when card prop changes
  React.useEffect(() => {
    setTitle(card.title);
    setContent(card.content);
    setThemeId(card.themeId || null);
    setSelectedNoteId(card.noteId || currentNote.id);
    setRelatedProblemIds(card.relatedProblemIds || []);
    setIsEditing(false);
  }, [card, currentNote.id]);

  if (!isOpen) return null;

  const currentTheme = themes.find((t) => t.id === themeId);
  const linkedProblems = problems.filter((p) => relatedProblemIds.includes(p.id));

  const handleSave = () => {
    if (!title.trim()) {
      alert('タイトルを入力してください。');
      return;
    }

    const updated: HeuristicRuleCard = {
      ...card,
      noteId: selectedNoteId,
      themeId: selectedNoteId === currentNote.id ? themeId : null, // 別のノートに移動した場合は未分類にする
      title: title.trim(),
      content: content.trim(),
      relatedProblemIds,
      updatedAt: new Date().toISOString(),
    };

    onSaveCard(updated, selectedNoteId !== currentNote.id ? selectedNoteId : undefined);
    setIsEditing(false);
  };

  const handleAddProblem = (pId: string) => {
    if (!relatedProblemIds.includes(pId)) {
      setRelatedProblemIds((prev) => [...prev, pId]);
    }
  };

  const handleRemoveProblem = (pId: string) => {
    setRelatedProblemIds((prev) => prev.filter((id) => id !== pId));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-3xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-300 shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-bold text-slate-300">
                  {currentNote.title}
                </span>
                <span className="text-slate-500">/</span>
                <span className="text-[11px] font-bold text-indigo-300">
                  {currentTheme ? currentTheme.name : '未分類'}
                </span>
              </div>
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {title || '型メモカード'}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isEditing ? (
              <button
                type="button"
                onClick={() => {
                  if (onOpenEdit) {
                    onClose();
                    onOpenEdit(card);
                  } else {
                    setIsEditing(true);
                  }
                }}
                className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
                title="カードを編集"
                aria-label="カードを編集"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>編集</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSave}
                className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                title="保存"
                aria-label="編集内容を保存"
              >
                <Check className="w-3.5 h-3.5" />
                <span>カードを保存</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="閉じる"
              aria-label="モーダルを閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          
          {/* Metadata Controls (Themes, Notes) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs">
            {/* Theme Select */}
            <div className="space-y-1">
              <label className="text-[11px] font-extrabold text-slate-600 flex items-center gap-1">
                <Tag className="w-3 h-3 text-indigo-600" />
                <span>所属テーマ</span>
              </label>
              <select
                disabled={!isEditing}
                value={themeId || ''}
                onChange={(e) => setThemeId(e.target.value || null)}
                className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 disabled:bg-slate-100 disabled:text-slate-600"
              >
                <option value="">未分類</option>
                {themes.map((th) => (
                  <option key={th.id} value={th.id}>
                    {th.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Note Destination */}
            <div className="space-y-1">
              <label className="text-[11px] font-extrabold text-slate-600 flex items-center gap-1">
                <FolderInput className="w-3 h-3 text-blue-600" />
                <span>所属まとめノート</span>
              </label>
              <select
                disabled={!isEditing}
                value={selectedNoteId}
                onChange={(e) => setSelectedNoteId(e.target.value)}
                className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 disabled:bg-slate-100 disabled:text-slate-600"
              >
                {allNotes.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.title}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Title and Content Section */}
          {isEditing ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-700">カードタイトル</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full text-sm font-extrabold px-3 py-2 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900"
                  placeholder="型メモのタイトルを入力"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                  <span>本文（Markdown・LaTeX数式対応）</span>
                  <span className="text-[11px] text-slate-500">数式は $...$ または $$...$$</span>
                </div>
                <textarea
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  rows={8}
                  className="w-full text-xs font-mono px-3 py-2.5 rounded-xl border border-slate-300 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900 leading-relaxed"
                  placeholder="型メモの内容や思考手順を入力..."
                />
              </div>

              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-500">プレビュー:</span>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 text-xs text-slate-800 max-h-40 overflow-y-auto">
                  <RenderMarkdown text={content} />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900">
                {title}
              </h1>
              <div className="bg-white rounded-xl p-4 border border-slate-200 text-sm text-slate-800 leading-relaxed shadow-2xs overflow-x-auto custom-scrollbar">
                <RenderMarkdown text={content} />
              </div>
            </div>
          )}

          {/* Related Problems Section */}
          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-blue-600" />
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-800">
                  カードの関連問題 ({linkedProblems.length}件)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPickerOpen(true)}
                className="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold border border-blue-200 transition-all flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>問題を追加</span>
              </button>
            </div>

            {linkedProblems.length === 0 ? (
              <div className="bg-slate-50 rounded-xl p-6 text-center text-slate-500 text-xs">
                この型メモカードに紐づいている問題はありません。「問題を追加」から登録できます。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-2">
                {linkedProblems.map((prob) => (
                  <div
                    key={prob.id}
                    className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-blue-300 transition-all"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[10px] text-slate-500 font-bold mb-0.5">
                        {prob.university && <span>{prob.university}</span>}
                        {prob.field && <span>· {prob.field}</span>}
                      </div>
                      <div className="text-xs font-extrabold text-slate-900 truncate">
                        {prob.title}
                      </div>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {prob.problemText}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onNextAction(prob.id);
                          onClose();
                        }}
                        className="px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer active:scale-95 shadow-2xs"
                        title="この問題を次にどうするか決める"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>次にどうする</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveProblem(prob.id)}
                        className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        title="関連付けを解除" aria-label="関連付けを解除"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

        {/* Modal Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500">
              作成: {new Date(card.createdAt).toLocaleDateString()}
            </span>
            {!isEditing && onUndoCard && (card.sourceBulletHash || card.originalBulletRawText) && (
              <button
                type="button"
                onClick={async () => {
                  if (await confirmDialog({ message: `「${card.title}」のカード化を取り消し、まとめノート本文に復元しますか？\n（独立カードは削除され、元の箇条書きテキストが復元されます）`, confirmText: '復元する' })) {
                    onUndoCard(card);
                    onClose();
                  }
                }}
                className="text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 px-2 py-1 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                title="カードを削除し、元のまとめノート本文に箇条書きとして復元"
              >
                <RotateCcw className="w-3 h-3 text-indigo-600" />
                <span>カード化を取り消す</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg transition-all cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  className="px-4 py-1.5 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-all cursor-pointer"
                >
                  保存する
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-1.5 text-xs font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg shadow-2xs transition-all cursor-pointer"
              >
                閉じる
              </button>
            )}
          </div>
        </div>

      </div>

      {/* Problem Picker Modal */}
      {isPickerOpen && (
        <ProblemPickerModal
          isOpen={isPickerOpen}
          onClose={() => setIsPickerOpen(false)}
          problems={problems}
          tags={[]}
          activeNoteTitle={card.title || '型メモカード'}
          relatedProblemIds={relatedProblemIds}
          onToggleProblemLink={(id) => {
            if (relatedProblemIds.includes(id)) {
              handleRemoveProblem(id);
            } else {
              handleAddProblem(id);
            }
          }}
          onClearAllLinks={() => setRelatedProblemIds([])}
        />
      )}
    </div>
  );
}
