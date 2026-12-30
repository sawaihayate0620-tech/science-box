/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Folder, 
  Plus, 
  Edit3, 
  Trash2, 
  ChevronUp, 
  ChevronDown, 
  Check, 
  RotateCcw,
  AlertTriangle,
  Layers
} from 'lucide-react';
import { CrossProblemNote } from '../types';
import { DEFAULT_CROSSNOTE_FIELDS } from '../lib/crossNoteStorage';

interface FieldManageModalProps {
  fields: string[];
  notes: CrossProblemNote[];
  isOpen: boolean;
  onClose: () => void;
  onSaveFields: (updatedFields: string[], renames?: Record<string, string>, deletedFieldReassignments?: Record<string, string>) => void;
}

export function FieldManageModal({
  fields,
  notes,
  isOpen,
  onClose,
  onSaveFields,
}: FieldManageModalProps) {
  const [localFields, setLocalFields] = useState<string[]>(fields);
  const [newFieldName, setNewFieldName] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingValue, setEditingValue] = useState('');
  const [fieldRenames, setFieldRenames] = useState<Record<string, string>>({});
  const [deletingField, setDeletingField] = useState<string | null>(null);
  const [reassignTarget, setReassignTarget] = useState<string>('その他');

  React.useEffect(() => {
    setLocalFields(fields);
    setNewFieldName('');
    setEditingIndex(null);
    setFieldRenames({});
    setDeletingField(null);
  }, [fields, isOpen]);

  if (!isOpen) return null;

  // 各分野に所属するまとめノート件数の集計
  const getNoteCountForField = (fieldName: string) => {
    return notes.filter((n) => (n.field || 'その他') === fieldName).length;
  };

  // 分野追加
  const handleAddField = () => {
    const trimmed = newFieldName.trim();
    if (!trimmed) return;
    if (localFields.includes(trimmed)) {
      alert('同名の分野が既に存在します。');
      return;
    }
    setLocalFields((prev) => [...prev, trimmed]);
    setNewFieldName('');
  };

  // 分野名リネーム確定
  const handleConfirmRename = (index: number) => {
    const trimmed = editingValue.trim();
    if (!trimmed) return;
    const oldName = localFields[index];
    if (oldName === trimmed) {
      setEditingIndex(null);
      return;
    }
    if (localFields.includes(trimmed) && localFields.indexOf(trimmed) !== index) {
      alert('同名の分野が既に存在します。');
      return;
    }

    const updated = [...localFields];
    updated[index] = trimmed;
    setLocalFields(updated);
    setFieldRenames((prev) => ({
      ...prev,
      [oldName]: trimmed,
    }));
    setEditingIndex(null);
    setEditingValue('');
  };

  // 並べ替え
  const handleMoveOrder = (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= localFields.length) return;
    const copy = [...localFields];
    const [moved] = copy.splice(index, 1);
    copy.splice(targetIndex, 0, moved);
    setLocalFields(copy);
  };

  // 削除の事前確認または削除実行
  const handleDeleteRequest = (fieldName: string) => {
    const noteCount = getNoteCountForField(fieldName);
    if (noteCount > 0) {
      setDeletingField(fieldName);
      // 移動先デフォルト候補（削除対象以外）
      const fallback = localFields.find((f) => f !== fieldName) || 'その他';
      setReassignTarget(fallback);
    } else {
      setLocalFields((prev) => prev.filter((f) => f !== fieldName));
    }
  };

  // 所属ノートの退避先を指定して削除確定
  const handleConfirmDeleteWithReassign = () => {
    if (!deletingField) return;
    const fieldToDelete = deletingField;
    const target = reassignTarget;

    setLocalFields((prev) => prev.filter((f) => f !== fieldToDelete));
    onSaveFields(
      localFields.filter((f) => f !== fieldToDelete),
      fieldRenames,
      { [fieldToDelete]: target }
    );
    setDeletingField(null);
    onClose();
  };

  // デフォルトに戻す
  const handleResetToDefaults = async () => {
    if (await confirmDialog('分野一覧をデフォルト設定（数学ⅠA, 数学ⅡBC, 数学Ⅲ, 全般, その他）にリセットしますか？')) {
      setLocalFields([...DEFAULT_CROSSNOTE_FIELDS]);
      setFieldRenames({});
    }
  };

  // 保存して閉じる
  const handleSaveAndClose = () => {
    onSaveFields(localFields, fieldRenames);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden max-h-[90vh]">
        
        {/* Header */}
        <div className="px-5 py-4 bg-blue-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-300">
              <Folder className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold flex items-center gap-2">
                <span>分野（大分類）の管理</span>
              </h2>
              <p className="text-xs text-blue-200/80">
                まとめノートを整理する大きな分類（数学ⅠA、数学ⅡBC、数学Ⅲなど）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
           aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
          
          {/* 新規分野追加フォーム */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newFieldName}
              onChange={(e) => setNewFieldName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddField();
                }
              }}
              placeholder="新しい分野名（例: 数学C、大学教養、総合演習）"
              className="flex-1 text-xs px-3 py-2 border border-slate-300 rounded-xl focus:border-blue-500 focus:ring-1 focus:ring-blue-500 text-slate-900"
            />
            <button
              type="button"
              disabled={!newFieldName.trim()}
              onClick={handleAddField}
              className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 text-white disabled:text-slate-500 text-xs font-bold rounded-xl transition-all flex items-center gap-1 cursor-pointer shrink-0 shadow-2xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>追加</span>
            </button>
          </div>

          {/* 分野一覧リスト */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600 px-1">
              <span>登録済みの分野 ({localFields.length}件)</span>
              <button
                type="button"
                onClick={handleResetToDefaults}
                className="text-[11px] text-slate-500 hover:text-slate-600 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>初期設定</span>
              </button>
            </div>

            <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
              {localFields.map((field, idx) => {
                const noteCount = getNoteCountForField(field);
                const isEditing = editingIndex === idx;

                return (
                  <div
                    key={`${field}_${idx}`}
                    className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 hover:bg-slate-100/70 border border-slate-200 rounded-xl transition-all text-xs"
                  >
                    {isEditing ? (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="text"
                          value={editingValue}
                          onChange={(e) => setEditingValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleConfirmRename(idx);
                            if (e.key === 'Escape') setEditingIndex(null);
                          }}
                          autoFocus
                          className="flex-1 text-xs px-2 py-1 bg-white border border-blue-400 rounded-lg text-slate-900"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirmRename(idx)}
                          className="p-1 bg-emerald-600 text-white rounded hover:bg-emerald-700 cursor-pointer"
                         aria-label="名前を保存">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingIndex(null)}
                          className="p-1 text-slate-500 hover:text-slate-700 cursor-pointer"
                         aria-label="キャンセル">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <Folder className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                          <span className="font-extrabold text-slate-800 truncate">{field}</span>
                          <span className="text-[10px] font-bold bg-white text-slate-500 border border-slate-200 px-1.5 py-0.5 rounded-full shrink-0">
                            {noteCount}冊
                          </span>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveOrder(idx, 'up')}
                            className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                            title="上へ" aria-label="上へ"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === localFields.length - 1}
                            onClick={() => handleMoveOrder(idx, 'down')}
                            className="p-1 text-slate-500 hover:text-slate-700 disabled:opacity-20 cursor-pointer"
                            title="下へ" aria-label="下へ"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingIndex(idx);
                              setEditingValue(field);
                            }}
                            className="p-1 text-slate-500 hover:text-blue-600 cursor-pointer ml-1"
                            title="名前変更" aria-label="名前変更"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRequest(field)}
                            className="p-1 text-slate-500 hover:text-rose-600 cursor-pointer"
                            title="削除" aria-label="削除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 削除確認モーダル（ノートが存在する場合） */}
          {deletingField && (
            <div className="bg-rose-50 border border-rose-300 rounded-xl p-3.5 text-xs text-rose-900 space-y-2 animate-in fade-in">
              <div className="flex items-center gap-1.5 font-extrabold text-rose-800">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                <span>「{deletingField}」には {getNoteCountForField(deletingField)}冊 のまとめノートがあります</span>
              </div>
              <p className="text-slate-600 leading-relaxed">
                ノートが消去されることはありません。削除後、これらのノートの移動先分野を選択してください。
              </p>
              <div className="flex items-center gap-2 pt-1">
                <label className="font-bold text-slate-700 shrink-0">移動先:</label>
                <select
                  value={reassignTarget}
                  onChange={(e) => setReassignTarget(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-800 rounded-lg px-2 py-1 text-xs flex-1 font-bold"
                >
                  {localFields
                    .filter((f) => f !== deletingField)
                    .map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingField(null)}
                  className="px-3 py-1 bg-white border border-slate-300 text-slate-700 font-bold rounded-lg cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={handleConfirmDeleteWithReassign}
                  className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white font-extrabold rounded-lg cursor-pointer"
                >
                  移動して分野を削除
                </button>
              </div>
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <span className="text-[11px] text-slate-500">
            変更内容はすぐに反映されます
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleSaveAndClose}
              className="px-4 py-1.5 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm cursor-pointer"
            >
              保存して閉じる
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
