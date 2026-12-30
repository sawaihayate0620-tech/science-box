/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * CrossNoteEditor
 *
 * 経験則ノート（CrossProblemNote）の編集UIを、経験則ノートタブと
 * マイルールタブで共有するためのコンポーネント。
 * 元は CrossNoteTab 内にあった編集モード（3マス穴埋め If-Then /
 * 自由記述 Markdown の切替、分野管理、関連問題の紐付け）を
 * そのまま切り出したもの。保存は書き込み即反映（write-through）で、
 * 変更のたびに onSaveNote が呼ばれる。isPinned など編集対象外の
 * フィールドは、現在の note を spread することでそのまま保持される。
 */

import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  Check,
  CheckCircle2,
  Columns,
  Edit3,
  Eye,
  FileText,
  Folder,
  Layers,
  Link2,
  Target,
  X,
} from 'lucide-react';
import {
  CrossProblemNote,
  MathProblem,
  ProblemFolder,
} from '../types';
import { RenderMarkdown } from '../lib/math';
import { extractIfThenFromText, composeIfThenMarkdown } from '../lib/principleExtractor';
import { NOTE_FIELD_GROUPS, resolveNoteFieldGroup } from '../lib/noteFieldGroups';
import { ProblemPickerModal } from './ProblemPickerModal';
import { FieldManageModal } from './FieldManageModal';

interface CrossNoteEditorProps {
  note: CrossProblemNote;
  notes: CrossProblemNote[];
  problems: MathProblem[];
  folders?: ProblemFolder[];
  /** 問題ピッカーへ渡す問題側のタグ一覧（ノートの分類タグではない） */
  tags?: string[];
  customFields: string[];
  onSaveFields: (updatedFields: string[], renames?: Record<string, string>, deletedReassignments?: Record<string, string>) => void;
  onSaveNote: (note: CrossProblemNote) => void;
  onComplete: () => void;
  /**
   * 浮き「編集を完了」ピルの位置クラス（v201〜。右下に置く）。
   * 呼び出し側の右側の浮きボタン列と重なる場合は、その列の空きスロットに
   * 合わせたクラスを渡す。未指定なら標準の右下アンカー。
   */
  floatingCompleteClassName?: string;
}

export function CrossNoteEditor({
  note,
  notes,
  problems,
  folders = [],
  tags = [],
  customFields,
  onSaveFields,
  onSaveNote,
  onComplete,
  floatingCompleteClassName = 'fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40',
}: CrossNoteEditorProps) {
  // Editor sub-mode ('edit' | 'split' | 'preview')
  const [editorViewMode, setEditorViewMode] = useState<'edit' | 'split' | 'preview'>('split');
  // Editor input type: 'structured' (3-Slot If-Then form) vs 'free' (Markdown textarea)
  const [editorInputType, setEditorInputType] = useState<'structured' | 'free'>('free');
  const [saveToast, setSaveToast] = useState(false);

  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Problem Picker / Field Manager modal state (this editor renders its own instances)
  const [isProblemPickerOpen, setIsProblemPickerOpen] = useState(false);
  const [isFieldModalOpen, setIsFieldModalOpen] = useState(false);

  // The note's parsed 3-slot representation (Trigger, Action, Pitfall)
  const slots = useMemo(() => {
    return extractIfThenFromText(note?.content || '');
  }, [note?.content]);

  // O(1) Problems lookup map for 1300+ problems
  const problemsMap = useMemo(() => {
    return new Map(problems.map((p) => [p.id, p]));
  }, [problems]);

  // The note's linked problems
  const linkedProblems = useMemo(() => {
    if (!note || !note.relatedProblemIds || note.relatedProblemIds.length === 0) return [];
    return note.relatedProblemIds
      .map((id) => problemsMap.get(id))
      .filter((p): p is MathProblem => Boolean(p));
  }, [note, problemsMap]);

  // Write-through update of the note (same semantics as CrossNoteTab's
  // handleUpdateActiveNote). All other fields of the note - including
  // isPinned and linkedSheets - are preserved via the spread.
  const updateNote = useCallback(
    (updates: Partial<CrossProblemNote>) => {
      const updated: CrossProblemNote = {
        ...note,
        ...updates,
        updatedAt: new Date().toISOString(),
      };
      onSaveNote(updated);
    },
    [note, onSaveNote]
  );

  const handleManualSave = () => {
    updateNote({});
    setSaveToast(true);
    setTimeout(() => {
      setSaveToast(false);
      onComplete(); // Return to reader view on save
    }, 800);
  };

  // Problem link handlers
  const handleToggleProblemLink = useCallback(
    (problemId: string) => {
      const current = new Set(note.relatedProblemIds || []);
      if (current.has(problemId)) {
        current.delete(problemId);
      } else {
        current.add(problemId);
      }
      updateNote({ relatedProblemIds: Array.from(current) });
    },
    [note, updateNote]
  );

  const handleBatchAddLinks = useCallback(
    (problemIds: string[]) => {
      if (problemIds.length === 0) return;
      const current = new Set(note.relatedProblemIds || []);
      problemIds.forEach((id) => current.add(id));
      updateNote({ relatedProblemIds: Array.from(current) });
    },
    [note, updateNote]
  );

  const handleBatchRemoveLinks = useCallback(
    (problemIds: string[]) => {
      if (problemIds.length === 0) return;
      const removeSet = new Set(problemIds);
      const updated = (note.relatedProblemIds || []).filter((id) => !removeSet.has(id));
      updateNote({ relatedProblemIds: updated });
    },
    [note, updateNote]
  );

  const handleClearAllLinks = useCallback(() => {
    updateNote({ relatedProblemIds: [] });
  }, [note, updateNote]);

  return (
    <>
      {/* Editor toolbar (sub-view mode + save; formerly in the CrossNoteTab detail header) */}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold mr-1">
          <button
            type="button"
            onClick={() => setEditorViewMode('edit')}
            className={`min-h-[44px] px-2 py-0.5 rounded-md transition-all flex items-center gap-1 ${
              editorViewMode === 'edit' ? 'bg-white text-blue-700 shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span className="hidden sm:inline">入力</span>
          </button>
          <button
            type="button"
            onClick={() => setEditorViewMode('split')}
            className={`min-h-[44px] px-2 py-0.5 rounded-md transition-all hidden lg:flex items-center gap-1 ${
              editorViewMode === 'split' ? 'bg-white text-blue-700 shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            <Columns className="w-3 h-3" />
            <span>分割</span>
          </button>
          <button
            type="button"
            onClick={() => setEditorViewMode('preview')}
            className={`min-h-[44px] px-2 py-0.5 rounded-md transition-all flex items-center gap-1 ${
              editorViewMode === 'preview' ? 'bg-white text-blue-700 shadow-2xs font-extrabold' : 'text-slate-600'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span className="hidden sm:inline">プレビュー</span>
          </button>
        </div>

        <button
          type="button"
          onClick={handleManualSave}
          className="min-h-[44px] px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-extrabold shadow-2xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
        >
          {saveToast ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[3]" />
              <span>保存完了</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>保存して完了</span>
            </>
          )}
        </button>
      </div>

      {/* Title & field selectors */}
      <div className="space-y-3 bg-slate-50/70 p-3 sm:p-4 rounded-xl border border-slate-200 shadow-2xs">
        <input
          type="text"
          value={note.title}
          onChange={(e) => updateNote({ title: e.target.value })}
          placeholder="経験則のタイトル（例: 「動くものが2つ以上ある時の絶対ルール」）"
          className="w-full text-base sm:text-lg font-black text-slate-900 bg-white border border-slate-200 rounded-lg px-3 py-1.5 focus:border-blue-600 focus:outline-none transition-colors placeholder:text-slate-300 shadow-2xs"
        />

        {/* 所属分野（大分類）セレクタ */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 text-xs">
          <div className="flex items-center gap-2">
            <Folder className="w-3.5 h-3.5 text-blue-600" />
            <span className="font-extrabold text-slate-700">所属分野（大分類）:</span>
            <select
              value={note.field || 'その他'}
              onChange={(e) => updateNote({ field: e.target.value })}
              className="bg-white border border-slate-300 text-slate-800 text-xs font-bold rounded-lg px-2.5 py-1"
            >
              {customFields.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setIsFieldModalOpen(true)}
            className="text-[11px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1 cursor-pointer"
          >
            <span>⚙️ 分野の追加・編集</span>
          </button>
        </div>

        {/* 一覧の所属グループ（分野別階層表示用・v205〜） */}
        <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-slate-200/60 text-xs">
          <Layers className="w-3.5 h-3.5 text-blue-600" />
          <span className="font-extrabold text-slate-700">一覧の所属グループ:</span>
          <select
            data-testid="crossnote-field-group-select"
            value={resolveNoteFieldGroup(note)}
            onChange={(e) => updateNote({ fieldGroup: e.target.value })}
            className="bg-white border border-slate-300 text-slate-800 text-xs font-bold rounded-lg px-2.5 py-1"
          >
            {NOTE_FIELD_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <span className="text-[11px] font-bold text-slate-500">経験則ノート一覧で、このグループの見出しの下に並びます</span>
        </div>

      </div>

      {/* Text Editor Area with 3-Slot Form vs Free Markdown Toggle */}
      <div className="space-y-2 flex-1 flex flex-col">
        {/* Header bar with Mode Switcher & Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Form Type Switch: 3-Slot vs Free Markdown */}
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setEditorInputType('structured')}
              className={`min-h-[44px] px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                editorInputType === 'structured'
                  ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Target className="w-3.5 h-3.5" />
              <span>🎯 3マス穴埋め (If-Then)</span>
            </button>
            <button
              type="button"
              onClick={() => setEditorInputType('free')}
              className={`min-h-[44px] px-2.5 py-1 rounded-md transition-all flex items-center gap-1.5 cursor-pointer text-xs ${
                editorInputType === 'free'
                  ? 'bg-blue-600 text-white shadow-2xs font-extrabold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>📝 自由記述 (Markdown)</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="hidden sm:inline">
              {editorInputType === 'structured'
                ? '※ Markdown記号不要・自動整形されます'
                : '※ $x^2+y^2=1$ で数式プレビュー'}
            </span>
          </div>
        </div>

        {/* Editor Body */}
        {editorInputType === 'structured' ? (
          /* 3-Slot If-Then Form */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-[300px]">
            {/* Left Column: 3 Input Slots */}
            <div
              className={`${
                editorViewMode === 'preview'
                  ? 'hidden'
                  : editorViewMode === 'split'
                  ? 'lg:col-span-6'
                  : 'lg:col-span-12'
              } space-y-3 flex flex-col`}
            >
              {/* Slot 1: Trigger (If...) */}
              <div className="bg-amber-50/40 border border-amber-200/80 rounded-xl p-3 space-y-2 shadow-2xs">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-amber-500 text-white flex items-center justify-center text-[10px] font-mono font-black">
                      1
                    </span>
                    <span>🎯 トリガー（もし〜なら）</span>
                  </label>
                  <span className="text-[10px] text-amber-800 font-bold bg-amber-100/60 px-1.5 py-0.2 rounded">
                    問題文の見た目・条件
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={slots.trigger}
                  onChange={(e) => {
                    const next = composeIfThenMarkdown({ ...slots, trigger: e.target.value });
                    updateNote({ content: next });
                  }}
                  placeholder="【例】試薬の量が互いに効くとき / 「完全に反応した」を見たら"
                  className="w-full p-2.5 bg-white border border-amber-200/90 rounded-lg text-xs font-sans text-slate-850 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all leading-relaxed resize-y"
                />
                {/* Quick Chips for Trigger */}
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] font-extrabold text-amber-900/80">定型句:</span>
                  {[
                    '「完全に反応した」を見たら',
                    '「過不足」で迷ったら',
                    '「対照実験」で詰まったら',
                    '「保存量」が使えるか迷ったら',
                    '「図表の軸」が複雑なとき',
                    '「単位・有効数字」の指定を見たら',
                    '「図の部位」を問われたら',
                    '「物質量の表」を作るとき',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const current = slots.trigger.trim();
                        const nextTrigger = current ? `${current}\n・${chip}` : chip;
                        updateNote({
                          content: composeIfThenMarkdown({ ...slots, trigger: nextTrigger }),
                        });
                      }}
                      className="text-[10px] font-bold bg-white hover:bg-amber-100 text-amber-900 border border-amber-300/80 px-2 py-0.5 rounded-md transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                    >
                      ＋ {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Slot 2: Action / First Move (Then...) */}
              <div className="bg-blue-50/40 border border-blue-200/80 rounded-xl p-3 space-y-2 shadow-2xs flex-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-blue-950 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-blue-600 text-white flex items-center justify-center text-[10px] font-mono font-black">
                      2
                    </span>
                    <span>💎 読み始め・手順（まず〜せよ）</span>
                  </label>
                  <span className="text-[10px] text-blue-800 font-bold bg-blue-100/60 px-1.5 py-0.2 rounded">
                    真っ先に取るべき最善アクション
                  </span>
                </div>
                <textarea
                  rows={3}
                  value={slots.action}
                  onChange={(e) => {
                    const next = composeIfThenMarkdown({ ...slots, action: e.target.value });
                    updateNote({ content: next });
                  }}
                  placeholder="【例】物質量の表で限界試薬を確定させる / 図の部位と用語を対応させる"
                  className="w-full p-2.5 bg-white border border-blue-200/90 rounded-lg text-xs font-sans text-slate-850 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all leading-relaxed resize-y min-h-[75px]"
                />
                {/* Quick Chips for Action */}
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] font-extrabold text-blue-900/80">手順の定型句:</span>
                  {[
                    '反応式の係数と物質量の表を先に置け',
                    '過不足を判定して限界試薬から追え',
                    '図の部位と用語を1対1で対応させよ',
                    '対照との差から言える範囲を切り分けよ',
                    '条件を図に書き、法則が使える条件を先に確かめろ',
                    '題・軸・凡例・単位を読んでから図表に入れ',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const current = slots.action.trim();
                        const nextAction = current ? `${current}\n・${chip}` : chip;
                        updateNote({
                          content: composeIfThenMarkdown({ ...slots, action: nextAction }),
                        });
                      }}
                      className="text-[10px] font-bold bg-white hover:bg-blue-100 text-blue-900 border border-blue-300/80 px-2 py-0.5 rounded-md transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                    >
                      ＋ {chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Slot 3: Pitfall / Bad Move (Optional) */}
              <div className="bg-rose-50/40 border border-rose-200/80 rounded-xl p-3 space-y-2 shadow-2xs">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-black text-rose-950 flex items-center gap-1.5">
                    <span className="w-5 h-5 rounded-md bg-rose-500 text-white flex items-center justify-center text-[10px] font-mono font-black">
                      3
                    </span>
                    <span>⚠️ 悪手・落とし穴（任意）</span>
                  </label>
                  <span className="text-[10px] text-rose-800 font-bold bg-rose-100/60 px-1.5 py-0.2 rounded">
                    やってはいけないミス・減点トラップ
                  </span>
                </div>
                <textarea
                  rows={2}
                  value={slots.pitfall}
                  onChange={(e) => {
                    const next = composeIfThenMarkdown({ ...slots, pitfall: e.target.value });
                    updateNote({ content: next });
                  }}
                  placeholder="【例】対照との差を見ずに結論を言う / 単位と有効数字を落とす"
                  className="w-full p-2.5 bg-white border border-rose-200/90 rounded-lg text-xs font-sans text-slate-850 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500 transition-all leading-relaxed resize-y"
                />
                {/* Quick Chips for Pitfall */}
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] font-extrabold text-rose-900/80">注意点:</span>
                  {[
                    '反応条件と生成物を落とすな',
                    '対照との差を見ずに結論を言うな',
                    '図を描かずに力と向きを決めるな',
                    '軸・単位・凡例を読まずに図表へ入るな',
                    '単位と有効数字の検算を落とすな',
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const current = slots.pitfall.trim();
                        const nextPitfall = current ? `${current}\n・${chip}` : chip;
                        updateNote({
                          content: composeIfThenMarkdown({ ...slots, pitfall: nextPitfall }),
                        });
                      }}
                      className="text-[10px] font-bold bg-white hover:bg-rose-100 text-rose-900 border border-rose-300/80 px-2 py-0.5 rounded-md transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95"
                    >
                      ＋ {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right Column: Live KaTeX Preview */}
            {(editorViewMode === 'preview' || editorViewMode === 'split') && (
              <div
                className={`${
                  editorViewMode === 'split' ? 'lg:col-span-6' : 'lg:col-span-12'
                } flex flex-col`}
              >
                <div className="w-full h-full min-h-[300px] p-4 bg-slate-50/70 border border-slate-200 rounded-xl overflow-y-auto custom-scrollbar flex flex-col gap-2">
                  <div className="text-[10px] font-extrabold text-blue-700 uppercase tracking-wider flex items-center gap-1 pb-1 border-b border-slate-200">
                    <Eye className="w-3 h-3" />
                    <span>リアルタイム格言プレビュー（KaTeX数式対応）</span>
                  </div>
                  {note.content ? (
                    <div className="prose prose-slate max-w-none text-slate-800 text-xs sm:text-sm font-sans leading-relaxed">
                      <RenderMarkdown text={note.content} />
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic">
                      3マスに入力すると自動で綺麗な格言カードとしてレンダリングされます
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Free Markdown Editor */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-[260px]">
            {(editorViewMode === 'edit' || editorViewMode === 'split') && (
              <div
                className={`${
                  editorViewMode === 'split' ? 'lg:col-span-6' : 'lg:col-span-12'
                } flex flex-col`}
              >
                <textarea
                  ref={contentTextareaRef}
                  value={note.content}
                  onChange={(e) => updateNote({ content: e.target.value })}
                  placeholder={`【この問題で痛感したこと】\n・量が変わる時は物質量の表に置き、限界試薬から追う\n・対照実験との差を先に見てから、変えた条件の効果を言う`}
                  className="w-full h-full min-h-[260px] p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-mono text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all leading-relaxed custom-scrollbar resize-y"
                />
              </div>
            )}

            {(editorViewMode === 'preview' || editorViewMode === 'split') && (
              <div
                className={`${
                  editorViewMode === 'split' ? 'lg:col-span-6' : 'lg:col-span-12'
                } flex flex-col`}
              >
                <div className="w-full h-full min-h-[260px] p-3 bg-blue-50/30 border border-blue-100 rounded-xl overflow-y-auto custom-scrollbar">
                  <div className="text-[10px] font-extrabold text-blue-700 uppercase tracking-wider mb-2 flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    <span>リアルタイム数式プレビュー</span>
                  </div>
                  {note.content ? (
                    <RenderMarkdown text={note.content} />
                  ) : (
                    <p className="text-xs text-slate-500 italic">本文を入力すると数式がプレビューされます</p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Problem Linking in Editor */}
      <div className="pt-1">
        <div className="p-2.5 bg-indigo-50/50 border border-indigo-100 rounded-lg flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Link2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
            <span className="text-xs font-bold text-indigo-950 truncate">
              関連問題: {linkedProblems.length}問
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsProblemPickerOpen(true)}
            className="min-h-[44px] text-[11px] bg-indigo-600 text-white px-2 py-1 rounded font-bold hover:bg-indigo-700"
          >
            紐付け設定
          </button>
        </div>
      </div>

      {/* Save and Complete Button */}
      <div className="pt-2 flex justify-end">
        <button
          type="button"
          onClick={handleManualSave}
          className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-md flex items-center gap-2 active:scale-95 transition-all cursor-pointer"
        >
          <CheckCircle2 className="w-4 h-4" />
          <span>編集を完了して閲覧モードに戻る</span>
        </button>
      </div>

      {/* 浮き「編集を完了」ピル（v198〜左下、v201〜右下へ移動。長いフォームでも
          末尾までスクロールせず完了できるよう常時表示。動作は handleManualSave
          そのもの。このエディタは書き込み即反映でキャンセルは無いため、
          戻るピルは兼用） */}
      <button
        type="button"
        data-testid="crossnote-editor-floating-complete"
        onClick={handleManualSave}
        className={`${floatingCompleteClassName} flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-indigo-600 text-white text-xs font-black shadow-lg shadow-indigo-600/25 hover:bg-indigo-700 active:scale-95 transition-all cursor-pointer no-print`}
      >
        {saveToast ? (
          <>
            <Check className="w-4 h-4 stroke-[3]" />
            <span>保存完了</span>
          </>
        ) : (
          <>
            <CheckCircle2 className="w-4 h-4" />
            <span>編集を完了</span>
          </>
        )}
      </button>

      {/* Problem Link Picker Modal */}
      {isProblemPickerOpen && (
        <ProblemPickerModal
          isOpen={isProblemPickerOpen}
          onClose={() => setIsProblemPickerOpen(false)}
          problems={problems}
          folders={folders}
          tags={tags}
          activeNoteTitle={note.title}
          relatedProblemIds={note.relatedProblemIds || []}
          onToggleProblemLink={handleToggleProblemLink}
          onClearAllLinks={handleClearAllLinks}
          onBatchAddLinks={handleBatchAddLinks}
          onBatchRemoveLinks={handleBatchRemoveLinks}
        />
      )}

      {/* Field Manager Modal */}
      {isFieldModalOpen && (
        <FieldManageModal
          fields={customFields}
          notes={notes}
          isOpen={isFieldModalOpen}
          onClose={() => setIsFieldModalOpen(false)}
          onSaveFields={onSaveFields}
        />
      )}
    </>
  );
}
