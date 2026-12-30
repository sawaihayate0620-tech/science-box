/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Check, 
  Eye, 
  Edit3, 
  Plus, 
  Link2, 
  Lightbulb, 
  Tag, 
  BookOpen, 
  AlertCircle,
  HelpCircle
} from 'lucide-react';
import { HeuristicRuleCard, CrossProblemNote, MathProblem, CreateHeuristicCardInput, UpdateHeuristicRuleCardInput } from '../types';
import { RenderMarkdown } from '../lib/math';
import { ProblemPickerModal } from './ProblemPickerModal';

interface HeuristicCardFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingCard: HeuristicRuleCard | null; // nullなら新規作成、存在すれば編集
  currentNote: CrossProblemNote;
  problems: MathProblem[];
  onSaveNewCard: (cardInput: CreateHeuristicCardInput) => Promise<void>;
  onUpdateCard: (cardId: string, updates: UpdateHeuristicRuleCardInput) => Promise<void>;
}

export function HeuristicCardFormModal({
  isOpen,
  onClose,
  editingCard,
  currentNote,
  problems,
  onSaveNewCard,
  onUpdateCard,
}: HeuristicCardFormModalProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [themeId, setThemeId] = useState<string | null>(null);
  const [relatedProblemIds, setRelatedProblemIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'edit' | 'preview'>('edit');
  const [isProblemPickerOpen, setIsProblemPickerOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // 初期値の同期
  useEffect(() => {
    if (isOpen) {
      if (editingCard) {
        setTitle(editingCard.title || '');
        setContent(editingCard.content || '');
        setThemeId(editingCard.themeId || null);
        setRelatedProblemIds(Array.isArray(editingCard.relatedProblemIds) ? [...editingCard.relatedProblemIds] : []);
      } else {
        setTitle('');
        setContent('');
        setThemeId(null);
        setRelatedProblemIds([]);
      }
      setActiveTab('edit');
      setErrorMessage(null);
    }
  }, [isOpen, editingCard]);

  // 問題IDから問題オブジェクトを高速引き
  const problemsMap = useMemo(() => {
    return new Map(problems.map((p) => [p.id, p]));
  }, [problems]);

  // このカードに紐付けられている問題一覧
  const linkedProblems = useMemo(() => {
    return relatedProblemIds
      .map((id) => problemsMap.get(id))
      .filter((p): p is MathProblem => Boolean(p));
  }, [relatedProblemIds, problemsMap]);

  // 親ノートの関連問題の中で、まだカードに紐付いていない候補
  const parentNoteCandidateProblems = useMemo(() => {
    const parentIds = currentNote.relatedProblemIds || [];
    return parentIds
      .filter((id) => !relatedProblemIds.includes(id))
      .map((id) => problemsMap.get(id))
      .filter((p): p is MathProblem => Boolean(p));
  }, [currentNote.relatedProblemIds, relatedProblemIds, problemsMap]);

  // 未保存の変更があるかどうか
  const hasUnsavedChanges = useMemo(() => {
    if (!editingCard) {
      return title.trim().length > 0 || content.trim().length > 0 || relatedProblemIds.length > 0;
    }
    return (
      title !== (editingCard.title || '') ||
      content !== (editingCard.content || '') ||
      (themeId || null) !== (editingCard.themeId || null) ||
      JSON.stringify(relatedProblemIds) !== JSON.stringify(editingCard.relatedProblemIds || [])
    );
  }, [editingCard, title, content, themeId, relatedProblemIds]);

  // 閉じる操作（未保存確認付き）
  const handleAttemptClose = async () => {
    if (hasUnsavedChanges) {
      const ok = await confirmDialog({ message: '編集中の内容が保存されていません。破棄して閉じますか？', confirmText: '破棄する', danger: true });
      if (!ok) return;
    }
    onClose();
  };

  // カーソル位置へのテキスト挿入（カーソル位置を保持）
  const handleInsertSnippet = (snippet: string) => {
    const textarea = textareaRef.current;
    if (!textarea) {
      setContent((prev) => prev + snippet);
      return;
    }
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const original = content;
    const nextValue = original.substring(0, start) + snippet + original.substring(end);
    setContent(nextValue);

    requestAnimationFrame(() => {
      textarea.focus();
      const newPos = start + snippet.length;
      textarea.setSelectionRange(newPos, newPos);
    });
  };

  // 思考補助テンプレートの挿入
  const handleInsertThinkingTemplate = () => {
    const template = `【どんな場面で使うか（サイン）】\n・\n\n【何を判断・操作するか（初手）】\n・\n\n【落とし穴・注意点】\n・\n`;
    if (!content.trim()) {
      setContent(template);
    } else {
      handleInsertSnippet(`\n\n${template}`);
    }
  };

  // 保存処理
  const handleSave = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMessage('タイトルを入力してください');
      return;
    }
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setErrorMessage('経験則本文を入力してください');
      return;
    }

    setIsSaving(true);
    setErrorMessage(null);

    try {
      if (editingCard) {
        await onUpdateCard(editingCard.id, {
          title: trimmedTitle,
          content: trimmedContent,
          themeId: themeId || null,
          relatedProblemIds,
        });
      } else {
        await onSaveNewCard({
          title: trimmedTitle,
          content: trimmedContent,
          themeId: themeId || null,
          relatedProblemIds,
        });
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to save heuristic card:', err);
      setErrorMessage(err?.message || 'カードの保存に失敗しました');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  const isFormValid = title.trim().length > 0 && content.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div 
        className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl border border-slate-200/90 flex flex-col max-h-[92vh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ヘッダー */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="p-1.5 rounded-lg bg-blue-500/20 text-cyan-400">
              <Lightbulb className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold truncate">
                {editingCard ? '経験則カードの編集' : '新しい経験則カードの作成'}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                まとめノート「{currentNote.title}」内に独立保存されます
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleAttemptClose}
            className="p-1.5 text-slate-500 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
            title="閉じる" aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* フォーム本体 */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 sm:p-6 space-y-5">
          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. タイトル入力 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1">
                <span>カードタイトル</span>
                <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] text-slate-500 font-mono">
                {title.length}文字
              </span>
            </div>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例: 動くものが2つある時の1文字固定法（予選決勝法）"
              className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all placeholder:text-slate-500"
              autoFocus
            />
          </div>

          {/* 2. テーマ選択（既存テーマのみ） */}
          <div className="space-y-1.5">
            <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 text-indigo-500" />
              <span>所属テーマ</span>
              <span className="text-slate-500 text-[10px] font-normal">（任意）</span>
            </label>
            <select
              value={themeId || ''}
              onChange={(e) => setThemeId(e.target.value ? e.target.value : null)}
              className="w-full sm:w-auto min-w-[200px] px-3 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 cursor-pointer"
            >
              <option value="">未分類（テーマなし）</option>
              {(currentNote.themes || []).map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>

          {/* 3. 経験則本文（Markdown / LaTeX） */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-blue-500" />
                <span>経験則本文</span>
                <span className="text-rose-500">*</span>
                <span className="text-slate-500 text-[10px] font-normal">（Markdown & LaTeX数式対応）</span>
              </label>

              {/* 編集 / プレビュー切り替えタブ */}
              <div className="flex items-center bg-slate-100 p-0.5 rounded-lg text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab('edit')}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                    activeTab === 'edit'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Edit3 className="w-3 h-3" />
                  <span>編集</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('preview')}
                  className={`px-2.5 py-1 rounded-md transition-all flex items-center gap-1 cursor-pointer ${
                    activeTab === 'preview'
                      ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>プレビュー</span>
                </button>
              </div>
            </div>

            {/* 思考補助 & 数式クイックバー */}
            {activeTab === 'edit' && (
              <div className="flex flex-wrap items-center gap-1.5 p-1.5 bg-slate-100/80 rounded-xl text-xs">
                {/* 思考回路テンプレート挿入 */}
                <button
                  type="button"
                  onClick={handleInsertThinkingTemplate}
                  className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-[11px] shadow-2xs transition-all flex items-center gap-1 cursor-pointer"
                  title="思考回路の言語化テンプレートを挿入"
                >
                  <Lightbulb className="w-3 h-3 text-cyan-200" />
                  <span>思考回路テンプレート</span>
                </button>

                <div className="h-4 w-[1px] bg-slate-300 mx-1 hidden sm:block" />

                {/* 数式クイック記号ボタン */}
                <span className="text-[10px] font-bold text-slate-500 hidden sm:inline">数式:</span>
                <button
                  type="button"
                  onClick={() => handleInsertSnippet('$x$')}
                  className="px-2 py-1 bg-white hover:bg-slate-200 text-slate-700 font-mono rounded border border-slate-200 text-[11px] cursor-pointer"
                  title="インライン数式"
                >
                  $x$
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertSnippet('\\frac{A}{B}')}
                  className="px-2 py-1 bg-white hover:bg-slate-200 text-slate-700 font-mono rounded border border-slate-200 text-[11px] cursor-pointer"
                  title="分数"
                >
                  \frac&#123;A&#125;&#123;B&#125;
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertSnippet('\\le ')}
                  className="px-2 py-1 bg-white hover:bg-slate-200 text-slate-700 font-mono rounded border border-slate-200 text-[11px] cursor-pointer"
                  title="小なりイコール"
                >
                  \le
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertSnippet('\\ge ')}
                  className="px-2 py-1 bg-white hover:bg-slate-200 text-slate-700 font-mono rounded border border-slate-200 text-[11px] cursor-pointer"
                  title="大なりイコール"
                >
                  \ge
                </button>
                <button
                  type="button"
                  onClick={() => handleInsertSnippet('\\int_{0}^{1} f(x) dx')}
                  className="px-2 py-1 bg-white hover:bg-slate-200 text-slate-700 font-mono rounded border border-slate-200 text-[11px] cursor-pointer"
                  title="定積分"
                >
                  \int
                </button>
              </div>
            )}

            {/* 本文エディタ or プレビュー */}
            {activeTab === 'edit' ? (
              <textarea
                ref={textareaRef}
                value={content}
                onChange={(e) => setContent(e.target.value)}
                placeholder="経験則の内容、解法アプローチ、判断基準、注意点を記述してください。LaTeX数式は $...$ または $$...$$ で記述できます。"
                rows={10}
                className="w-full p-3.5 text-xs sm:text-sm font-mono bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all placeholder:text-slate-500 custom-scrollbar resize-y leading-relaxed"
              />
            ) : (
              <div className="w-full min-h-[220px] max-h-[400px] overflow-y-auto p-4 bg-slate-50 border border-slate-200 rounded-xl text-slate-800 text-xs sm:text-sm leading-relaxed custom-scrollbar">
                {content.trim() ? (
                  <RenderMarkdown text={content} />
                ) : (
                  <span className="text-slate-500 italic">本文が未入力です。「編集」タブで入力してください。</span>
                )}
              </div>
            )}
          </div>

          {/* 4. カード固有の関連問題（親ノートとは独立） */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-indigo-500" />
                <span>このカード固有の関連問題</span>
                <span className="text-slate-500 text-[10px] font-normal">（親ノートとは独立）</span>
              </label>

              <button
                type="button"
                onClick={() => setIsProblemPickerOpen(true)}
                className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200/80 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>問題ピッカーから選ぶ</span>
              </button>
            </div>

            {/* 選択済み問題のチップ一覧 */}
            {linkedProblems.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50 border border-slate-200/80 rounded-xl">
                {linkedProblems.map((prob) => (
                  <span
                    key={prob.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-slate-200 rounded-lg text-xs font-bold text-slate-700 shadow-2xs"
                  >
                    <span className="text-[10px] text-blue-600 font-mono">[{prob.university || prob.field}]</span>
                    <span className="truncate max-w-[200px]">{prob.title}</span>
                    <button
                      type="button"
                      onClick={() => setRelatedProblemIds((prev) => prev.filter((id) => id !== prob.id))}
                      className="text-slate-500 hover:text-rose-600 rounded cursor-pointer p-0.5"
                      title="このカードから関連付けを解除" aria-label="このカードから関連付けを解除"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 italic px-1">
                関連付けられた問題はありません（任意で設定できます）。
              </p>
            )}

            {/* 親ノートの関連問題からのクイック追加候補 */}
            {parentNoteCandidateProblems.length > 0 && (
              <div className="space-y-1 pt-1">
                <span className="text-[11px] font-bold text-slate-500">
                  親ノートの登録問題からクイック追加:
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {parentNoteCandidateProblems.map((prob) => (
                    <button
                      key={prob.id}
                      type="button"
                      onClick={() => setRelatedProblemIds((prev) => [...prev, prob.id])}
                      className="inline-flex items-center gap-1 px-2 py-0.5 bg-slate-100 hover:bg-blue-50 text-slate-600 hover:text-blue-700 border border-dashed border-slate-300 hover:border-blue-300 rounded-md text-[11px] font-bold transition-all cursor-pointer"
                      title="このカードにも紐付ける"
                    >
                      <Plus className="w-3 h-3 text-blue-500" />
                      <span className="truncate max-w-[180px]">{prob.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* フッター操作バー */}
        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={handleAttemptClose}
            className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition-all cursor-pointer"
          >
            キャンセル
          </button>

          <button
            type="button"
            disabled={!isFormValid || isSaving}
            onClick={() => handleSave()}
            className={`px-5 py-2 text-xs font-extrabold rounded-xl shadow-sm transition-all flex items-center gap-1.5 cursor-pointer ${
              isFormValid && !isSaving
                ? 'bg-blue-600 hover:bg-blue-700 text-white active:scale-95'
                : 'bg-slate-200 text-slate-500 cursor-not-allowed'
            }`}
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>{isSaving ? '保存中...' : editingCard ? 'カードを更新' : 'カードを作成'}</span>
          </button>
        </div>
      </div>

      {/* 既存の問題ピッカーモーダル */}
      {isProblemPickerOpen && (
        <ProblemPickerModal
          isOpen={isProblemPickerOpen}
          onClose={() => setIsProblemPickerOpen(false)}
          problems={problems}
          tags={currentNote.categories || []}
          activeNoteTitle={title || 'カード関連問題'}
          relatedProblemIds={relatedProblemIds}
          onToggleProblemLink={(probId) => {
            setRelatedProblemIds((prev) =>
              prev.includes(probId) ? prev.filter((id) => id !== probId) : [...prev, probId]
            );
          }}
          onClearAllLinks={() => setRelatedProblemIds([])}
        />
      )}
    </div>
  );
}
