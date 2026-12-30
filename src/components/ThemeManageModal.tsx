/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { 
  X, 
  Tag, 
  Plus, 
  Edit3, 
  Trash2, 
  ChevronUp, 
  ChevronDown, 
  Check, 
  AlertTriangle,
  FolderInput
} from 'lucide-react';
import { CrossNoteTheme, HeuristicRuleCard } from '../types';

interface ThemeManageModalProps {
  themes: CrossNoteTheme[];
  cards: HeuristicRuleCard[];
  isOpen: boolean;
  onClose: () => void;
  onSaveThemes: (updatedThemes: CrossNoteTheme[], updatedCards: HeuristicRuleCard[]) => void;
}

export function ThemeManageModal({
  themes,
  cards,
  isOpen,
  onClose,
  onSaveThemes,
}: ThemeManageModalProps) {
  const [localThemes, setLocalThemes] = useState<CrossNoteTheme[]>(themes);
  const [localCards, setLocalCards] = useState<HeuristicRuleCard[]>(cards);
  const [newThemeName, setNewThemeName] = useState('');
  const [editingThemeId, setEditingThemeId] = useState<string | null>(null);
  const [editingThemeName, setEditingThemeName] = useState('');

  // テーマ削除確認用状態
  const [deletingTheme, setDeletingTheme] = useState<CrossNoteTheme | null>(null);
  const [deleteAction, setDeleteAction] = useState<'unclassify' | 'move'>('unclassify');
  const [targetMoveThemeId, setTargetMoveThemeId] = useState<string>('');

  React.useEffect(() => {
    setLocalThemes(themes);
    setLocalCards(cards);
    setNewThemeName('');
    setEditingThemeId(null);
    setDeletingTheme(null);
  }, [themes, cards]);

  if (!isOpen) return null;

  // テーマの追加
  const handleAddTheme = () => {
    if (!newThemeName.trim()) return;
    const now = new Date().toISOString();
    const newTheme: CrossNoteTheme = {
      id: `theme_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: newThemeName.trim(),
      order: localThemes.length,
      createdAt: now,
      updatedAt: now,
    };
    const updated = [...localThemes, newTheme];
    setLocalThemes(updated);
    setNewThemeName('');
  };

  // テーマ名の編集保存
  const handleSaveRename = (themeId: string) => {
    if (!editingThemeName.trim()) return;
    const updated = localThemes.map((t) => 
      t.id === themeId 
        ? { ...t, name: editingThemeName.trim(), updatedAt: new Date().toISOString() } 
        : t
    );
    setLocalThemes(updated);
    setEditingThemeId(null);
    setEditingThemeName('');
  };

  // テーマの並べ替え
  const handleMoveOrder = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= localThemes.length) return;

    const copy = [...localThemes];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);

    const reordered = copy.map((t, i) => ({ ...t, order: i }));
    setLocalThemes(reordered);
  };

  // テーマ削除の確定（カードは絶対に削除せず退避する）
  const handleConfirmDeleteTheme = () => {
    if (!deletingTheme) return;

    const themeIdToDelete = deletingTheme.id;
    // カードの所属を更新
    const updatedCards = localCards.map((c) => {
      if (c.themeId === themeIdToDelete) {
        return {
          ...c,
          themeId: deleteAction === 'move' && targetMoveThemeId ? targetMoveThemeId : null,
          updatedAt: new Date().toISOString(),
        };
      }
      return c;
    });

    const updatedThemes = localThemes.filter((t) => t.id !== themeIdToDelete);
    setLocalThemes(updatedThemes);
    setLocalCards(updatedCards);
    setDeletingTheme(null);
  };

  // 全体保存
  const handleSaveAll = () => {
    onSaveThemes(localThemes, localCards);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <Tag className="w-5 h-5 text-indigo-400" />
            <h2 className="text-sm sm:text-base font-extrabold">テーマの管理</h2>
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
          
          {/* 新規テーマ追加フォーム */}
          <div className="space-y-1.5">
            <label className="text-xs font-extrabold text-slate-700">新しいテーマを作成</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={newThemeName}
                onChange={(e) => setNewThemeName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddTheme();
                  }
                }}
                className="flex-1 text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
                placeholder="例: 共役複素数、軌跡・図形、方程式..."
              />
              <button
                type="button"
                onClick={handleAddTheme}
                disabled={!newThemeName.trim()}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>追加</span>
              </button>
            </div>
          </div>

          {/* テーマ一覧 */}
          <div className="space-y-2 pt-2">
            <div className="text-xs font-bold text-slate-500 flex items-center justify-between">
              <span>登録済みテーマ ({localThemes.length}件)</span>
              <span className="text-[11px] text-slate-500">上下矢印で並び替え</span>
            </div>

            {localThemes.length === 0 ? (
              <div className="bg-slate-50 rounded-xl p-8 text-center text-xs text-slate-500">
                テーマはまだ登録されていません。上の入力欄からテーマを作成してください。
              </div>
            ) : (
              <div className="space-y-2">
                {localThemes.map((theme, index) => {
                  const cardCount = localCards.filter((c) => c.themeId === theme.id).length;
                  const isEditing = editingThemeId === theme.id;

                  return (
                    <div
                      key={theme.id}
                      className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-between gap-3 shadow-2xs hover:border-slate-300 transition-all"
                    >
                      {isEditing ? (
                        <div className="flex-1 flex items-center gap-2">
                          <input
                            type="text"
                            value={editingThemeName}
                            onChange={(e) => setEditingThemeName(e.target.value)}
                            className="flex-1 text-xs font-bold px-2 py-1 border border-indigo-400 rounded-lg"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveRename(theme.id)}
                            className="p-1.5 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 text-xs"
                           aria-label="名前を保存">
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingThemeId(null)}
                            className="p-1.5 bg-slate-200 text-slate-600 rounded-lg text-xs"
                           aria-label="キャンセル">
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-extrabold text-slate-800 truncate">
                              {theme.name}
                            </span>
                            <span className="text-[10px] font-bold bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-100 shrink-0">
                              {cardCount}枚
                            </span>
                          </div>
                        </div>
                      )}

                      {!isEditing && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => handleMoveOrder(index, 'up')}
                            className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-30 rounded"
                            title="上へ" aria-label="上へ"
                          >
                            <ChevronUp className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={index === localThemes.length - 1}
                            onClick={() => handleMoveOrder(index, 'down')}
                            className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-30 rounded"
                            title="下へ" aria-label="下へ"
                          >
                            <ChevronDown className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingThemeId(theme.id);
                              setEditingThemeName(theme.name);
                            }}
                            className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg"
                            title="名前を変更" aria-label="名前を変更"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeletingTheme(theme);
                              setDeleteAction('unclassify');
                              const other = localThemes.find((t) => t.id !== theme.id);
                              setTargetMoveThemeId(other ? other.id : '');
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                            title="テーマを削除" aria-label="テーマを削除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* テーマ削除確認モーダル（オーバーレイ） */}
          {deletingTheme && (
            <div className="fixed inset-0 z-60 flex items-center justify-center p-3 bg-slate-900/50 backdrop-blur-2xs">
              <div className="bg-white rounded-2xl p-5 max-w-md w-full shadow-2xl border border-slate-200 space-y-4">
                <div className="flex items-center gap-2 text-rose-600 font-extrabold text-sm">
                  <AlertTriangle className="w-5 h-5 shrink-0" />
                  <span>テーマ「{deletingTheme.name}」の削除</span>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">
                  このテーマを削除しても、所属するカード（
                  <strong className="text-slate-900 font-extrabold">
                    {localCards.filter((c) => c.themeId === deletingTheme.id).length}枚
                  </strong>
                  ）は<strong>勝手に削除されません</strong>。カードの退避先を選択してください：
                </p>

                <div className="space-y-2 text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                    <input
                      type="radio"
                      name="delAction"
                      checked={deleteAction === 'unclassify'}
                      onChange={() => setDeleteAction('unclassify')}
                      className="w-3.5 h-3.5 text-indigo-600"
                    />
                    <span>カードを「未分類」に戻す（推奨）</span>
                  </label>

                  {localThemes.filter((t) => t.id !== deletingTheme.id).length > 0 && (
                    <div className="space-y-1.5 pl-5">
                      <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                        <input
                          type="radio"
                          name="delAction"
                          checked={deleteAction === 'move'}
                          onChange={() => setDeleteAction('move')}
                          className="w-3.5 h-3.5 text-indigo-600"
                        />
                        <span>別のテーマへ移動する</span>
                      </label>
                      {deleteAction === 'move' && (
                        <select
                          value={targetMoveThemeId}
                          onChange={(e) => setTargetMoveThemeId(e.target.value)}
                          className="w-full text-xs font-bold px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg"
                        >
                          {localThemes
                            .filter((t) => t.id !== deletingTheme.id)
                            .map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeletingTheme(null)}
                    className="px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-lg"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmDeleteTheme}
                    className="px-4 py-1.5 text-xs font-extrabold text-white bg-rose-600 hover:bg-rose-700 rounded-lg shadow-sm"
                  >
                    安全に削除実行
                  </button>
                </div>
              </div>
            </div>
          )}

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
            onClick={handleSaveAll}
            className="px-5 py-2 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-all flex items-center gap-1 cursor-pointer active:scale-95"
          >
            <Check className="w-4 h-4" />
            <span>テーマを保存</span>
          </button>
        </div>

      </div>
    </div>
  );
}
