/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { Check, ChevronDown, ChevronRight, FileText, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import type { CrossProblemNote, LinkedCheatSheet } from '../types';
import { RenderMarkdown } from '../lib/math';
import { recordLocalDeletedLinkedSheetId } from '../lib/deletedIds';

interface LinkedCheatSheetsSectionProps {
  note: CrossProblemNote;
  onSaveNote: (note: CrossProblemNote) => void;
}

/** 貼り付けたMarkdownの最初の見出し行からタイトルを自動で拾う */
function deriveSheetTitle(content: string): string {
  const lines = content
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  for (const line of lines) {
    const cleaned = line
      .replace(/^#+\s*/, '')
      .replace(/\*/g, '')
      .replace(/^[\s\-|>]+/, '')
      .trim();
    if (cleaned) return cleaned.slice(0, 60);
  }
  return '';
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
}

/**
 * 経験則ノート詳細の下に、チートシートを紐づけて保存・表示するセクション。
 * シートはノートの linkedSheets に保持され、Gist同期にもそのまま乗る。
 */
export const LinkedCheatSheetsSection = memo(function LinkedCheatSheetsSection({
  note,
  onSaveNote,
}: LinkedCheatSheetsSectionProps) {
  const sheets = useMemo(() => note.linkedSheets || [], [note.linkedSheets]);
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);

  // Markdownファイル（.md / .txt）を読み込んで下書き欄に流し込む。タイトル未入力なら見出しから補う
  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = (await file.text()).replace(/^\uFEFF/, '');
      if (!text.trim()) {
        window.alert('ファイルの中身が空でした：' + file.name);
        return;
      }
      setDraftContent(text);
      if (!draftTitle.trim()) {
        setDraftTitle(deriveSheetTitle(text));
      }
    } catch {
      window.alert('ファイルを読み込めませんでした：' + file.name);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // ノートが切り替わったらフォームを閉じ、最新のシートだけを開く
  useEffect(() => {
    setIsAdding(false);
    setEditingId(null);
    setDraftTitle('');
    setDraftContent('');
    const latest = (note.linkedSheets || []).slice(-1)[0];
    setOpenIds(latest ? new Set([latest.id]) : new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  const persist = (next: LinkedCheatSheet[]) => {
    onSaveNote({ ...note, linkedSheets: next, updatedAt: new Date().toISOString() });
  };

  const toggleOpen = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const startAdd = () => {
    setIsAdding(true);
    setEditingId(null);
    setDraftTitle('');
    setDraftContent('');
  };

  const startEdit = (sheet: LinkedCheatSheet) => {
    setEditingId(sheet.id);
    setIsAdding(false);
    setDraftTitle(sheet.title);
    setDraftContent(sheet.content);
  };

  const cancelForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setDraftTitle('');
    setDraftContent('');
  };

  const saveForm = () => {
    const content = draftContent.trim();
    if (!content) return;
    const title = draftTitle.trim() || deriveSheetTitle(content) || 'チートシート';
    const now = new Date().toISOString();
    if (editingId) {
      persist(sheets.map((s) => (s.id === editingId ? { ...s, title, content, updatedAt: now } : s)));
      setOpenIds((prev) => new Set(prev).add(editingId));
    } else {
      const sheet: LinkedCheatSheet = {
        id: 'sheet_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        title,
        content,
        createdAt: now,
        updatedAt: now,
      };
      persist([...sheets, sheet]);
      setOpenIds(new Set([sheet.id]));
    }
    cancelForm();
  };

  const deleteSheet = async (sheet: LinkedCheatSheet) => {
    if (!await confirmDialog({ message: '「' + sheet.title + '」を削除してもよろしいですか？', confirmText: '削除する', danger: true })) return;
    // 墓標を記録して、古い状態の他端末から復活しないようにする（v227）
    recordLocalDeletedLinkedSheetId(sheet.id);
    persist(sheets.filter((s) => s.id !== sheet.id));
  };

  const formOpen = isAdding || editingId !== null;

  return (
    <div ref={sectionRef} className="bg-white border border-teal-200 rounded-xl shadow-2xs overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-teal-50/70 border-b border-teal-100">
        <div className="flex items-center gap-2 min-w-0">
          <FileText className="w-4 h-4 text-teal-700 shrink-0" />
          <span className="text-sm font-black text-teal-950">紐づけチートシート</span>
          {sheets.length > 0 && (
            <span className="text-[11px] font-black bg-teal-600 text-white px-1.5 py-0.5 rounded-md">
              {sheets.length}件
            </span>
          )}
        </div>
        {!formOpen && (
          <button
            type="button"
            onClick={startAdd}
            className="flex items-center gap-1 text-xs font-black bg-teal-600 hover:bg-teal-700 text-white px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>シートを紐づける</span>
          </button>
        )}
      </div>

      {/* Add / Edit form */}
      {formOpen && (
        <div className="p-4 space-y-2.5 bg-teal-50/40 border-b border-teal-100">
          <input
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="シートのタイトル（空欄なら本文の見出しから自動で付けます）"
            className="w-full text-sm font-bold text-slate-900 bg-white border border-slate-200 rounded-lg px-3 py-2 focus:border-teal-600 focus:outline-none placeholder:text-slate-300"
          />
          <textarea
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            rows={10}
            placeholder="生成したチートシートのMarkdownをそのまま貼り付けてください（数式 $...$ 対応）"
            className="w-full p-3 bg-white border border-slate-200 rounded-lg text-xs sm:text-sm font-mono text-slate-800 focus:border-teal-600 focus:outline-none leading-relaxed resize-y"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1 text-xs font-bold text-teal-800 bg-white border border-teal-300 px-3 py-1.5 rounded-lg hover:bg-teal-50 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Markdownファイルから読み込む</span>
            </button>
            <span className="text-[11px] text-slate-500">.md / .txt ファイルを選ぶと上の欄に読み込まれます</span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              className="hidden"
              onChange={(e) => void handleFileSelected(e.target.files?.[0])}
            />
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={cancelForm}
              className="flex items-center gap-1 text-xs font-bold text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>キャンセル</span>
            </button>
            <button
              type="button"
              onClick={saveForm}
              disabled={!draftContent.trim()}
              className="flex items-center gap-1 text-xs font-black bg-teal-600 hover:bg-teal-700 disabled:opacity-40 text-white px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{editingId ? '上書き保存' : 'このノートに紐づけて保存'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Sheet list */}
      {sheets.length === 0 && !formOpen && (
        <p className="px-4 py-3.5 text-xs text-slate-500">
          まだシートが紐づいていません。「シートを紐づける」から、生成したチートシートを貼り付け、またはMarkdownファイルから読み込んで保存できます。
        </p>
      )}
      <div className="divide-y divide-slate-100">
        {sheets.map((sheet) => {
          const isOpen = openIds.has(sheet.id);
          return (
            <div key={sheet.id}>
              <div className="flex items-center gap-1.5 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => toggleOpen(sheet.id)}
                  className="flex items-center gap-1.5 flex-1 min-w-0 text-left cursor-pointer"
                >
                  {isOpen ? (
                    <ChevronDown className="w-4 h-4 text-teal-700 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span className="text-sm font-bold text-slate-800 truncate">{sheet.title}</span>
                  <span className="text-[11px] font-bold text-slate-500 shrink-0">
                    {formatDate(sheet.updatedAt)}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(sheet)}
                  title="編集" aria-label="編集"
                  className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md cursor-pointer shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteSheet(sheet)}
                  title="削除" aria-label="削除"
                  className="p-1.5 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {isOpen && editingId !== sheet.id && (
                <div className="note-reading-body px-5 py-4 sm:px-6 bg-slate-50/50 border-t border-slate-100 text-slate-800 font-sans">
                  <RenderMarkdown
                    text={sheet.content}
                    className="space-y-3 font-sans leading-[2.0] text-[15px] md:text-[17px] text-slate-800 w-full"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
});
