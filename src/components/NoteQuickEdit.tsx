/**
 * ノート本文だけのその場クイック編集（v197〜）。
 * 経験則ノート・マイルールの読み画面で、重いフル編集画面へ飛ばずに
 * 本文（Markdown）だけを同じ場所で書き換えるための部品。
 * 保存は呼び出し側が onSaveNote で content + updatedAt だけを変える前提。
 * タイトル・タグ・分野・関連問題の編集は「詳しく編集」（フル編集画面）で行う。
 */
import React, { useState } from 'react';
import { createPortal } from 'react-dom';

export interface NoteQuickEditProps {
  initialContent: string;
  onSave: (content: string) => void;
  onCancel: () => void;
  onOpenFullEdit?: () => void;
  testIdPrefix: string;
  /**
   * 編集中の浮き「保存／やめる」を置く固定コンテナの className（v201〜）。
   * 呼び出し側の浮き「✎ 編集」ボタンと同じ右下スロットを指定する。
   * 未指定なら浮きボタンは出さない（本文下の保存行のみ）。
   */
  floatingActionsClassName?: string;
}

export default function NoteQuickEdit({
  initialContent,
  onSave,
  onCancel,
  onOpenFullEdit,
  testIdPrefix,
  floatingActionsClassName,
}: NoteQuickEditProps) {
  const [content, setContent] = useState(initialContent);
  return (
    <div data-testid={`${testIdPrefix}-quick-edit`} className="space-y-2.5">
      <textarea
        data-testid={`${testIdPrefix}-quick-edit-textarea`}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={14}
        className="w-full rounded-xl border border-indigo-300 bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-800 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-300"
        placeholder="本文（Markdown）"
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid={`${testIdPrefix}-quick-edit-save`}
          onClick={() => onSave(content)}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-2xs transition-all active:scale-95 cursor-pointer"
        >
          保存
        </button>
        <button
          type="button"
          data-testid={`${testIdPrefix}-quick-edit-cancel`}
          onClick={onCancel}
          className="px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-600 text-xs font-extrabold hover:bg-slate-50 cursor-pointer"
        >
          やめる
        </button>
        {onOpenFullEdit && (
          <button
            type="button"
            data-testid={`${testIdPrefix}-quick-edit-full`}
            onClick={onOpenFullEdit}
            className="px-4 py-2 rounded-lg bg-white border border-indigo-200 text-indigo-700 text-xs font-extrabold hover:bg-indigo-50 cursor-pointer ml-auto"
          >
            詳しく編集
          </button>
        )}
      </div>
      <p className="text-[11px] text-slate-500">
        ここで変えられるのは本文だけです。タイトル・タグ・分野・関連問題は「詳しく編集」から変えられます。
      </p>

      {/* 浮き「保存／やめる」（v201〜。浮き「✎ 編集」があった右下スロットに、
          編集中だけ編集ボタンの代わりに出す。動作は上の保存／やめるボタンと
          完全に同じ。長いページでも保存行を探さずに済む）
          v202: document.body へポータルする。fixed の基準が祖先要素の
          transform / filter 等に左右されず、常にビューポート右下に固定される
          ことを構造で保証するため（実機で左端に出た問題への対策） */}
      {floatingActionsClassName && createPortal(
        <div className={floatingActionsClassName}>
          <button
            type="button"
            data-testid={`${testIdPrefix}-quick-edit-save-floating`}
            onClick={() => onSave(content)}
            className="h-11 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-lg flex items-center transition-all active:scale-95 cursor-pointer"
          >
            保存
          </button>
          <button
            type="button"
            data-testid={`${testIdPrefix}-quick-edit-cancel-floating`}
            onClick={onCancel}
            className="h-11 px-4 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-extrabold shadow-lg flex items-center transition-all active:scale-95 cursor-pointer"
          >
            やめる
          </button>
        </div>,
        document.body
      )}
    </div>
  );
}
