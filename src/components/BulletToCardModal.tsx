/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { 
  X, 
  Sparkles, 
  Check, 
  AlertCircle, 
  ShieldCheck, 
  CheckCircle2, 
  RotateCcw, 
  FileText, 
  Eye, 
  Edit3,
  Layers,
  ArrowRight,
  ArrowLeft,
  Tag,
  Plus,
  AlertTriangle,
  Combine,
  Trash2
} from 'lucide-react';
import { CrossProblemNote, HeuristicRuleCard, CrossNoteTheme } from '../types';
import { 
  parseMarkdownBullets, 
  ParsedBulletItem, 
  verifyConversionIntegrity, 
  CollationReport,
  computeBulletHash,
  extractRuleBasedTitle
} from '../lib/markdownBulletParser';
import { RenderMarkdown } from '../lib/math';

interface BulletToCardModalProps {
  note: CrossProblemNote;
  isOpen: boolean;
  onClose: () => void;
  onConfirmCards: (
    newCards: HeuristicRuleCard[], 
    updatedNote: CrossProblemNote,
    newThemes?: CrossNoteTheme[]
  ) => void;
}

export function BulletToCardModal({
  note,
  isOpen,
  onClose,
  onConfirmCards,
}: BulletToCardModalProps) {
  // 元ノートのディープクローン（事前バックアップ）
  const originalBackupNote = useMemo<CrossProblemNote>(() => {
    return JSON.parse(JSON.stringify(note));
  }, [note]);

  // すでにカード化済みのハッシュリスト（現在実在するカードのみを対象とし、削除されたカードは即座に未作成に戻す）
  const convertedHashes = useMemo<string[]>(() => {
    const existingCards = note.cards || [];
    return Array.from(
      new Set(
        existingCards
          .map((c) => c.sourceBulletHash)
          .filter((h): h is string => Boolean(h))
      )
    );
  }, [note.cards]);

  // ステップ管理: 1=整理モード(箇条書き選択), 2=分類先指定&プレビュー, 3=安全照合&確定
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);

  // 整理モードの箇条書きリスト（統合・編集・削除により更新可能）
  const [itemsList, setItemsList] = useState<ParsedBulletItem[]>([]);

  // 選択・編集状態
  const [selectedIds, setSelectedIds] = useState<Record<string, boolean>>({});
  const [itemTitles, setItemTitles] = useState<Record<string, string>>({});
  const [itemContents, setItemContents] = useState<Record<string, string>>({});
  const [itemThemeIds, setItemThemeIds] = useState<Record<string, string | null>>({});

  // 統合・変更の履歴スタック（「統合を元に戻す」Undo用）
  const [history, setHistory] = useState<Array<{
    itemsList: ParsedBulletItem[];
    selectedIds: Record<string, boolean>;
    itemTitles: Record<string, string>;
    itemContents: Record<string, string>;
    itemThemeIds: Record<string, string | null>;
  }>>([]);

  // 統合確認モーダル表示フラグ
  const [isMergeModalOpen, setIsMergeModalOpen] = useState(false);

  // Step 1でのインライン編集管理
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [inlineEditTitle, setInlineEditTitle] = useState('');
  const [inlineEditContent, setInlineEditContent] = useState('');

  // 一括分類先設定
  const [batchThemeChoice, setBatchThemeChoice] = useState<string>('unclassified'); // 'unclassified' | themeId | 'new_theme'
  const [newThemeNameInput, setNewThemeNameInput] = useState('');
  const [customThemesCreated, setCustomThemesCreated] = useState<CrossNoteTheme[]>([]);

  // 照合・ステージング結果
  const [collationReport, setCollationReport] = useState<CollationReport | null>(null);
  const [stagedCards, setStagedCards] = useState<HeuristicRuleCard[]>([]);
  const [stagedNote, setStagedNote] = useState<CrossProblemNote | null>(null);

  // 利用可能なテーマ一覧（既存 + 今回新規作成分）
  const allAvailableThemes = useMemo<CrossNoteTheme[]>(() => {
    const existing = note.themes || [];
    return [...existing, ...customThemesCreated];
  }, [note.themes, customThemesCreated]);

  // モーダル開閉時の初期化
  useEffect(() => {
    if (!isOpen) return;

    const initialParsed = note.content ? parseMarkdownBullets(note.content, convertedHashes) : [];
    setItemsList(initialParsed);
    setHistory([]);
    setIsMergeModalOpen(false);
    setEditingItemId(null);

    const initialSelected: Record<string, boolean> = {};
    const initialTitles: Record<string, string> = {};
    const initialContents: Record<string, string> = {};
    const initialThemeIds: Record<string, string | null> = {};

    initialParsed.forEach((item) => {
      initialSelected[item.id] = false;
      initialTitles[item.id] = item.suggestedTitle;
      initialContents[item.id] = item.suggestedContent;
      initialThemeIds[item.id] = null;
    });

    setSelectedIds(initialSelected);
    setItemTitles(initialTitles);
    setItemContents(initialContents);
    setItemThemeIds(initialThemeIds);
    setCurrentStep(1);
    setCollationReport(null);
    setStagedCards([]);
    setStagedNote(null);
    setBatchThemeChoice('unclassified');
    setNewThemeNameInput('');
    setCustomThemesCreated([]);
  }, [isOpen, note.id, note.content, convertedHashes]);

  if (!isOpen) return null;

  const totalItemsCount = itemsList.length;
  const unconvertedItemsCount = itemsList.filter((i) => !i.isAlreadyConverted).length;
  const alreadyConvertedCount = itemsList.filter((i) => i.isAlreadyConverted).length;

  // 選択されたアイテム（元の一覧での並び順を保証・作成済み箇条書きの再作成も許可）
  const selectedItems = itemsList.filter((item) => selectedIds[item.id]);
  const selectedCount = selectedItems.length;

  // すべて選択 / すべて解除
  const handleSelectAll = (select: boolean) => {
    const updated: Record<string, boolean> = {};
    if (!select) {
      itemsList.forEach((i) => {
        updated[i.id] = false;
      });
    } else {
      // 未作成の項目がある場合は未作成項目を優先選択、すべて未作成が選択済なら全選択
      const hasUnselectedUnconverted = itemsList.some((i) => !i.isAlreadyConverted && !selectedIds[i.id]);
      itemsList.forEach((i) => {
        if (hasUnselectedUnconverted) {
          updated[i.id] = !i.isAlreadyConverted;
        } else {
          updated[i.id] = true;
        }
      });
    }
    setSelectedIds((prev) => ({ ...prev, ...updated }));
  };

  // 統合プレビュー用の連結文章
  const mergedPreviewContent = selectedItems
    .map((item) => (itemContents[item.id] ?? item.suggestedContent).trim())
    .join('\n\n');

  // 複数箇条書きの統合実行
  const handleExecuteMerge = () => {
    if (selectedItems.length < 2) return;

    // 現在の状態を履歴に保存（元に戻す用）
    setHistory((prev) => [
      ...prev,
      {
        itemsList: [...itemsList],
        selectedIds: { ...selectedIds },
        itemTitles: { ...itemTitles },
        itemContents: { ...itemContents },
        itemThemeIds: { ...itemThemeIds },
      },
    ]);

    const firstSelected = selectedItems[0];
    const mergedContent = selectedItems
      .map((item) => (itemContents[item.id] ?? item.suggestedContent).trim())
      .join('\n\n');

    const mergedRawText = selectedItems.map((item) => item.rawText.trim()).join('\n\n');
    const firstTitle = itemTitles[firstSelected.id] || firstSelected.suggestedTitle;
    const mergedTitle = firstTitle || extractRuleBasedTitle(mergedContent) || '統合された経験則';
    const mergedHash = computeBulletHash(mergedRawText);
    const mergedId = `bullet_merged_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const marker = firstSelected.bulletMarker || '・';

    const mergedItem: ParsedBulletItem = {
      id: mergedId,
      bulletIndex: firstSelected.bulletIndex,
      bulletMarker: marker,
      rawText: mergedRawText,
      suggestedTitle: mergedTitle,
      suggestedContent: mergedContent,
      hash: mergedHash,
      isAlreadyConverted: false,
      isAmbiguous: selectedItems.some((i) => i.isAmbiguous),
      lineStart: firstSelected.lineStart,
      lineEnd: selectedItems[selectedItems.length - 1].lineEnd,
    };

    const selectedIdSet = new Set(selectedItems.map((i) => i.id));
    const nextItemsList: ParsedBulletItem[] = [];
    let inserted = false;

    // 元の一覧の並び順で、最初の選択箇所の位置に統合後の1つの箇条書きを配置し、統合された他の項目は取り除く
    for (const item of itemsList) {
      if (selectedIdSet.has(item.id)) {
        if (!inserted) {
          nextItemsList.push(mergedItem);
          inserted = true;
        }
      } else {
        nextItemsList.push(item);
      }
    }

    setItemsList(nextItemsList);

    // 選択状態の更新：統合された各項目をクリアし、新統合項目を選択
    setSelectedIds((prev) => {
      const next = { ...prev };
      selectedItems.forEach((i) => {
        delete next[i.id];
      });
      next[mergedId] = true;
      return next;
    });

    // タイトル・本文・テーマ設定の継承
    setItemTitles((prev) => ({
      ...prev,
      [mergedId]: mergedTitle,
    }));
    setItemContents((prev) => ({
      ...prev,
      [mergedId]: mergedContent,
    }));
    setItemThemeIds((prev) => ({
      ...prev,
      [mergedId]: itemThemeIds[firstSelected.id] ?? null,
    }));

    setIsMergeModalOpen(false);
  };

  // 統合を元に戻す（Undo）
  const handleUndoMerge = () => {
    if (history.length === 0) return;
    const lastState = history[history.length - 1];
    setHistory((prev) => prev.slice(0, prev.length - 1));
    setItemsList(lastState.itemsList);
    setSelectedIds(lastState.selectedIds);
    setItemTitles(lastState.itemTitles);
    setItemContents(lastState.itemContents);
    setItemThemeIds(lastState.itemThemeIds);
    setEditingItemId(null);
  };

  // Step 1での単一箇条書きの削除（一覧から取り除く・元に戻す可能）
  const handleRemoveItem = (itemId: string) => {
    setHistory((prev) => [
      ...prev,
      {
        itemsList: [...itemsList],
        selectedIds: { ...selectedIds },
        itemTitles: { ...itemTitles },
        itemContents: { ...itemContents },
        itemThemeIds: { ...itemThemeIds },
      },
    ]);
    setItemsList((prev) => prev.filter((i) => i.id !== itemId));
    setSelectedIds((prev) => {
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  };

  // Step 1でのインライン編集開始
  const handleStartInlineEdit = (item: ParsedBulletItem) => {
    setEditingItemId(item.id);
    setInlineEditTitle(itemTitles[item.id] ?? item.suggestedTitle);
    setInlineEditContent(itemContents[item.id] ?? item.suggestedContent);
  };

  // Step 1でのインライン編集保存
  const handleSaveInlineEdit = (itemId: string) => {
    setItemTitles((prev) => ({ ...prev, [itemId]: inlineEditTitle.trim() }));
    setItemContents((prev) => ({ ...prev, [itemId]: inlineEditContent.trim() }));
    setEditingItemId(null);
  };

  // Step 1でのインライン編集キャンセル
  const handleCancelInlineEdit = () => {
    setEditingItemId(null);
  };

  // 新規テーマの登録
  const handleCreateCustomTheme = () => {
    const name = newThemeNameInput.trim();
    if (!name) return;
    const existingThemes = allAvailableThemes;
    if (existingThemes.some((t) => t.name === name)) {
      alert('同名のテーマが既に存在します。');
      return;
    }
    const newTheme: CrossNoteTheme = {
      id: `theme_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      order: existingThemes.length,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setCustomThemesCreated((prev) => [...prev, newTheme]);
    setBatchThemeChoice(newTheme.id);
    setNewThemeNameInput('');
  };

  // 一括テーマ適用
  const handleApplyBatchTheme = () => {
    const targetThemeId = batchThemeChoice === 'unclassified' ? null : batchThemeChoice;
    const updated: Record<string, string | null> = { ...itemThemeIds };
    selectedItems.forEach((item) => {
      updated[item.id] = targetThemeId;
    });
    setItemThemeIds(updated);
  };

  // ステップ1からステップ2へ
  const handleProceedToStep2 = () => {
    if (selectedCount === 0) return;
    setCurrentStep(2);
  };

  // ステップ2から照合実行してステップ3へ
  const handleExecuteCollation = () => {
    if (selectedCount === 0) return;

    const now = new Date().toISOString();
    const existingCards = note.cards || [];
    let startOrder = existingCards.length;

    // 新規独立カードの生成
    const newCards: HeuristicRuleCard[] = selectedItems.map((item, idx) => {
      const cardTitle = (itemTitles[item.id] || item.suggestedTitle || '経験則').trim();
      const cardContent = (itemContents[item.id] || item.suggestedContent || '').trim();
      const assignedThemeId = itemThemeIds[item.id] ?? null;

      return {
        id: `hcard_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        noteId: note.id,
        themeId: assignedThemeId,
        title: cardTitle,
        content: cardContent,
        relatedProblemIds: [], // 既存関連問題は自動分配せず完全独立管理
        sourceBulletHash: item.hash,
        originalBulletRawText: item.rawText, // 取り消し・復元用の元テキスト
        originalBulletIndex: item.bulletIndex,
        order: startOrder + idx,
        createdAt: now,
        updatedAt: now,
      };
    });

    // ユーザー仕様: カード化後も元のまとめノート本文を100%完全な状態で残す（削除・上書き・分割しない）
    // 元ノートと分割後のカードは独立したデータとして保持する
    const preservedContent = note.content;

    // ハッシュの更新（現在実在するカードのハッシュ + 今回新規作成するカードのハッシュ）
    // 過去に削除されたカードの残骸ハッシュをここで自動浄化
    const existingHashes = existingCards
      .map((c) => c.sourceBulletHash)
      .filter((h): h is string => Boolean(h));
    const newlyConvertedHashes = selectedItems.map((i) => i.hash);
    const updatedHashes = Array.from(new Set([...existingHashes, ...newlyConvertedHashes]));

    // 新規テーマも含めてノートを更新
    const updatedThemes = [...(note.themes || []), ...customThemesCreated];

    const candidateNote: CrossProblemNote = {
      ...note,
      content: preservedContent,
      themes: updatedThemes,
      cards: [...existingCards, ...newCards],
      convertedBulletHashes: updatedHashes,
      updatedAt: now,
    };

    // 整合性照合の実行
    const report = verifyConversionIntegrity(originalBackupNote, candidateNote, newCards, selectedItems);
    setCollationReport(report);
    setStagedCards(newCards);
    setStagedNote(candidateNote);
    setCurrentStep(3);
  };

  // 確定保存
  const handleFinalConfirm = () => {
    if (!collationReport || !collationReport.isValid || !stagedNote) return;
    onConfirmCards(stagedCards, stagedNote, customThemesCreated);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white w-full max-w-4xl max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 bg-blue-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-300">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold">
                  整理モード：箇条書きの選択とカード化
                </h2>
                <span className="text-[11px] font-bold bg-blue-500/30 px-2 py-0.5 rounded-full text-blue-200 border border-blue-400/30">
                  Step {currentStep}/3
                </span>
              </div>
              <p className="text-xs text-blue-200/80 truncate max-w-md">
                対象: {note.title}（複数統合・安全照合・元ノート100%保持）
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

        {/* Step Indicator Bar */}
        <div className="px-4 sm:px-6 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs font-bold text-slate-600 shrink-0">
          <div className="flex items-center gap-4 sm:gap-6">
            <div className={`flex items-center gap-1.5 ${currentStep === 1 ? 'text-blue-600 font-extrabold' : currentStep > 1 ? 'text-emerald-600' : 'text-slate-500'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white ${currentStep === 1 ? 'bg-blue-600' : currentStep > 1 ? 'bg-emerald-600' : 'bg-slate-300'}`}>
                1
              </span>
              <span>箇条書きの選択 (整理モード)</span>
            </div>
            <span className="text-slate-300">→</span>
            <div className={`flex items-center gap-1.5 ${currentStep === 2 ? 'text-blue-600 font-extrabold' : currentStep > 2 ? 'text-emerald-600' : 'text-slate-500'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white ${currentStep === 2 ? 'bg-blue-600' : currentStep > 2 ? 'bg-emerald-600' : 'bg-slate-300'}`}>
                2
              </span>
              <span>分類先テーマとプレビュー</span>
            </div>
            <span className="text-slate-300">→</span>
            <div className={`flex items-center gap-1.5 ${currentStep === 3 ? 'text-blue-600 font-extrabold' : 'text-slate-500'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] text-white ${currentStep === 3 ? 'bg-blue-600' : 'bg-slate-300'}`}>
                3
              </span>
              <span>安全照合・確定</span>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          
          {/* STEP 1: 箇条書き選択（整理モード） */}
          {currentStep === 1 && (
            <div className="space-y-4 animate-in fade-in">
              {/* ポリシー説明 */}
              <div className="bg-blue-50/80 border border-blue-200/80 rounded-xl p-3 text-xs text-blue-900 flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-extrabold">整理モード（少しずつカード化・複数統合対応）</div>
                  <p className="text-blue-800/90 leading-relaxed text-[11px]">
                    ・全角中黒「・」や「- 」で書かれた箇条書きを1つずつカード化候補として表示しています。<br />
                    ・2つ以上の箇条書きを選択して「統合」ボタンを押すと、並び順を保ったまま1つの箇条書きにまとめることができます。<br />
                    ・一度カード化した箇条書きや削除した箇条書きもいつでも再選択して再作成できます。元のまとめノート本文は100%完全保持されます。
                  </p>
                </div>
              </div>

              {/* 選択状況 & 統合アクションバー */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-2">
                  <span>検出: <strong className="text-blue-600 font-black">{totalItemsCount}件</strong></span>
                  <span className="text-slate-300">|</span>
                  <span>未作成: <strong className="text-emerald-600 font-black">{unconvertedItemsCount}件</strong></span>
                  {alreadyConvertedCount > 0 && (
                    <>
                      <span className="text-slate-300">|</span>
                      <span>作成済: <strong className="text-slate-500 font-black">{alreadyConvertedCount}件</strong></span>
                    </>
                  )}
                  <span className="text-slate-300">|</span>
                  <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded-full border border-indigo-200">
                    選択中: <strong className="font-black">{selectedCount}件</strong>
                  </span>
                </div>

                <div className="flex items-center gap-1.5 text-xs flex-wrap">
                  {/* 統合を元に戻すボタン */}
                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={handleUndoMerge}
                      className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs"
                      title="直前の箇条書き統合や削除を取り消して元に戻す"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-amber-600" />
                      <span>統合を元に戻す</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => handleSelectAll(true)}
                    className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-all cursor-pointer"
                  >
                    すべて選択
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectAll(false)}
                    className="px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold transition-all cursor-pointer"
                  >
                    すべて解除
                  </button>

                  {/* 統合ボタン: 1つ選択なら無効、2つ以上選択なら有効化 */}
                  <button
                    type="button"
                    disabled={selectedCount < 2}
                    onClick={() => setIsMergeModalOpen(true)}
                    className={`px-3 py-1 rounded-lg font-extrabold transition-all flex items-center gap-1.5 shadow-2xs ${
                      selectedCount >= 2
                        ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer active:scale-95 ring-2 ring-indigo-300/50'
                        : selectedCount === 1
                        ? 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
                        : 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
                    }`}
                    title={
                      selectedCount >= 2
                        ? `選択した${selectedCount}件の箇条書きを1つに統合`
                        : selectedCount === 1
                        ? '2つ以上の箇条書きを選択すると統合できます（現在1件選択中）'
                        : '箇条書きを2つ以上選択してください'
                    }
                  >
                    <Combine className="w-3.5 h-3.5" />
                    <span>
                      {selectedCount >= 2 
                        ? `選択した${selectedCount}件を統合` 
                        : selectedCount === 1 
                        ? '統合（2件以上必要）' 
                        : '統合'}
                    </span>
                  </button>
                </div>
              </div>

              {itemsList.length === 0 ? (
                <div className="text-center py-12 text-slate-500 space-y-2">
                  <FileText className="w-8 h-8 mx-auto text-slate-500 stroke-[1.5]" />
                  <p className="font-bold text-sm">箇条書きが検出されませんでした</p>
                  <p className="text-xs text-slate-500">
                    「・」「- 」「* 」「1. 」などで始まる箇条書きがまとめノート本文に含まれているか確認してください。
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {itemsList.map((item, idx) => {
                    const isSelected = !!selectedIds[item.id];
                    const isConverted = item.isAlreadyConverted;
                    const isMerged = item.id.startsWith('bullet_merged_');
                    const isEditing = editingItemId === item.id;
                    const currentContent = itemContents[item.id] ?? item.suggestedContent;
                    const currentTitle = itemTitles[item.id] ?? item.suggestedTitle;

                    return (
                      <div
                        key={item.id}
                        className={`rounded-xl border transition-all p-3 space-y-2.5 ${
                          isSelected 
                            ? 'bg-blue-50/70 border-blue-400 shadow-2xs' 
                            : isConverted 
                            ? 'bg-emerald-50/20 hover:bg-emerald-50/35 border-emerald-200/90' 
                            : 'bg-white hover:bg-slate-50/80 border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          {/* Checkbox (Square □ style) */}
                          <div className="pt-0.5 shrink-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={(e) => {
                                e.stopPropagation();
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [item.id]: e.target.checked,
                                }));
                              }}
                              className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                            />
                          </div>

                          {/* Content text */}
                          <div 
                            className="min-w-0 flex-1 space-y-1 cursor-pointer"
                            onClick={() => {
                              if (!isEditing) {
                                setSelectedIds((prev) => ({
                                  ...prev,
                                  [item.id]: !isSelected,
                                }));
                              }
                            }}
                          >
                            <div className="flex items-center justify-between gap-2 flex-wrap text-[11px]">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-500">
                                  #{idx + 1} 記号: <code className="bg-slate-100 px-1 py-0.5 rounded font-mono">{item.bulletMarker}</code>
                                </span>
                                {isConverted && (
                                  <span className="bg-emerald-100/80 text-emerald-800 border border-emerald-300/80 px-1.5 py-0.5 rounded font-bold text-[10px] flex items-center gap-1">
                                    <Check className="w-3 h-3 text-emerald-600 stroke-[2.5]" />
                                    <span>作成済み（再カード化可能）</span>
                                  </span>
                                )}
                                {isMerged && (
                                  <span className="bg-indigo-100 text-indigo-800 border border-indigo-200 px-1.5 py-0.5 rounded font-bold text-[10px] flex items-center gap-1">
                                    <Combine className="w-3 h-3 text-indigo-600" />
                                    <span>✨ 統合された箇条書き</span>
                                  </span>
                                )}
                                {item.isAmbiguous && (
                                  <span className="bg-amber-100 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded font-bold text-[10px] flex items-center gap-1">
                                    <AlertTriangle className="w-3 h-3 text-amber-600" />
                                    <span>複数行・要確認</span>
                                  </span>
                                )}
                              </div>

                              {/* 操作ボタン群: 編集・削除（元に戻す可能） */}
                              <div 
                                className="flex items-center gap-1 text-[11px]" 
                                onClick={(e) => e.stopPropagation()}
                              >
                                {!isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => handleStartInlineEdit(item)}
                                    className="p-1 text-slate-500 hover:text-blue-600 hover:bg-slate-100 rounded transition-colors"
                                    title="箇条書きを編集" aria-label="箇条書きを編集"
                                  >
                                    <Edit3 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.id)}
                                  className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors"
                                  title="一覧から取り除く（元に戻せます）" aria-label="一覧から取り除く（元に戻せます）"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {!isEditing ? (
                              <div className="text-xs text-slate-800 font-medium leading-relaxed pt-0.5">
                                <RenderMarkdown text={currentContent} />
                              </div>
                            ) : (
                              <div className="space-y-2 pt-1" onClick={(e) => e.stopPropagation()}>
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500">見出し・タイトル:</label>
                                  <input
                                    type="text"
                                    value={inlineEditTitle}
                                    onChange={(e) => setInlineEditTitle(e.target.value)}
                                    className="w-full text-xs font-bold text-slate-900 px-2 py-1 rounded border border-slate-300 focus:border-blue-500"
                                  />
                                </div>
                                <div>
                                  <label className="text-[10px] font-bold text-slate-500">本文 (Markdown / LaTeX):</label>
                                  <textarea
                                    rows={3}
                                    value={inlineEditContent}
                                    onChange={(e) => setInlineEditContent(e.target.value)}
                                    className="w-full text-xs font-mono text-slate-800 px-2 py-1 rounded border border-slate-300 focus:border-blue-500"
                                  />
                                </div>
                                <div className="flex items-center gap-2 justify-end">
                                  <button
                                    type="button"
                                    onClick={handleCancelInlineEdit}
                                    className="px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100 rounded"
                                  >
                                    キャンセル
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveInlineEdit(item.id)}
                                    className="px-3 py-1 text-[11px] font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded shadow-xs"
                                  >
                                    保存
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* 選択中のフローティングバー（長文スクロール時もアクセス可能） */}
              {selectedCount > 0 && (
                <div className="sticky bottom-0 z-10 bg-white/95 backdrop-blur-xs border border-indigo-200 rounded-xl p-2.5 shadow-lg flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-pulse"></span>
                    <span>選択中: <strong className="text-indigo-600 font-black">{selectedCount}件</strong></span>
                    {selectedCount < 2 && (
                      <span className="text-[11px] text-slate-500 font-normal hidden sm:inline">
                        （2件以上選択すると「統合」が有効になります）
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={selectedCount < 2}
                      onClick={() => setIsMergeModalOpen(true)}
                      className={`px-3 py-1.5 text-xs font-extrabold rounded-lg transition-all flex items-center gap-1.5 ${
                        selectedCount >= 2
                          ? 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-sm active:scale-95'
                          : 'bg-slate-100 text-slate-500 border border-slate-200 cursor-not-allowed'
                      }`}
                      title={selectedCount >= 2 ? `選択した${selectedCount}件を統合` : '2つ以上選択してください'}
                    >
                      <Combine className="w-3.5 h-3.5" />
                      <span>{selectedCount >= 2 ? `${selectedCount}件を1つに統合` : '統合（2件以上選択）'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleProceedToStep2}
                      className="px-3.5 py-1.5 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                    >
                      <span>次へ（{selectedCount}件）</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: 分類先テーマの指定 & タイトル・本文プレビュー */}
          {currentStep === 2 && (
            <div className="space-y-4 animate-in fade-in">
              {/* 一括テーマ設定カード */}
              <div className="bg-indigo-50/60 border border-indigo-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 font-extrabold text-xs text-indigo-950">
                  <Tag className="w-4 h-4 text-indigo-600" />
                  <span>選択した{selectedCount}件をまとめて同じテーマに分類</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={batchThemeChoice}
                    onChange={(e) => setBatchThemeChoice(e.target.value)}
                    className="bg-white border border-slate-300 text-slate-800 font-bold px-2.5 py-1.5 rounded-lg text-xs"
                  >
                    <option value="unclassified">未分類</option>
                    {allAvailableThemes.map((th) => (
                      <option key={th.id} value={th.id}>
                        {th.name}
                      </option>
                    ))}
                    <option value="new_theme">＋ 新規テーマを作成...</option>
                  </select>

                  {batchThemeChoice === 'new_theme' && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={newThemeNameInput}
                        onChange={(e) => setNewThemeNameInput(e.target.value)}
                        placeholder="テーマ名（例: 共役複素数）"
                        className="bg-white border border-slate-300 text-slate-900 px-2 py-1.5 rounded-lg text-xs font-bold"
                      />
                      <button
                        type="button"
                        onClick={handleCreateCustomTheme}
                        className="px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold text-xs cursor-pointer"
                      >
                        追加
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleApplyBatchTheme}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold rounded-lg shadow-2xs transition-all cursor-pointer"
                  >
                    選択した項目に一括適用
                  </button>
                </div>
                <p className="text-[11px] text-indigo-800/80">
                  ※ 下の一覧から、項目ごとに個別のテーマを割り当てることも可能です。
                </p>
              </div>

              {/* 選択項目ごとのプレビュー＆編集 */}
              <div className="space-y-3">
                <div className="text-xs font-bold text-slate-700">
                  カード化される項目プレビュー ({selectedCount}件) — タイトルや本文は手動で調整できます
                </div>

                {selectedItems.map((item, idx) => {
                  const currentTitle = itemTitles[item.id] ?? item.suggestedTitle;
                  const currentContent = itemContents[item.id] ?? item.suggestedContent;
                  const currentThemeId = itemThemeIds[item.id] ?? null;
                  const isMerged = item.id.startsWith('bullet_merged_');

                  return (
                    <div
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-3 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-800">
                            カード #{idx + 1}
                          </span>
                          {isMerged && (
                            <span className="bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-200 text-[10px] font-bold flex items-center gap-1">
                              <Combine className="w-3 h-3 text-indigo-600" />
                              <span>統合カード</span>
                            </span>
                          )}
                        </div>

                        {/* 個別テーマ選択 & 除外ボタン */}
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            <label className="text-[11px] font-bold text-slate-500">分類先:</label>
                            <select
                              value={currentThemeId || ''}
                              onChange={(e) => {
                                const val = e.target.value || null;
                                setItemThemeIds((prev) => ({ ...prev, [item.id]: val }));
                              }}
                              className="bg-white border border-slate-300 text-slate-800 font-bold px-2 py-1 rounded-lg text-xs"
                            >
                              <option value="">未分類</option>
                              {allAvailableThemes.map((th) => (
                                <option key={th.id} value={th.id}>
                                  {th.name}
                                </option>
                              ))}
                            </select>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedIds((prev) => ({ ...prev, [item.id]: false }));
                            }}
                            className="p-1 text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors text-[11px] flex items-center gap-1"
                            title="このカードの登録を除外"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>除外</span>
                          </button>
                        </div>
                      </div>

                      {/* タイトル入力 */}
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">
                          カードタイトル（文頭から自動抽出・編集可能）:
                        </label>
                        <input
                          type="text"
                          value={currentTitle}
                          onChange={(e) => {
                            const val = e.target.value;
                            setItemTitles((prev) => ({ ...prev, [item.id]: val }));
                          }}
                          className="w-full text-xs font-bold text-slate-900 px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-500"
                          placeholder="カードタイトル"
                        />
                      </div>

                      {/* 本文プレビュー & 編集 */}
                      <div className="space-y-1">
                        <label className="text-[11px] font-bold text-slate-600">
                          本文（全角「・」は除去済・LaTeX数式完全保持）:
                        </label>
                        <textarea
                          rows={3}
                          value={currentContent}
                          onChange={(e) => {
                            const val = e.target.value;
                            setItemContents((prev) => ({ ...prev, [item.id]: val }));
                          }}
                          className="w-full text-xs font-mono text-slate-800 px-2.5 py-1.5 rounded-lg border border-slate-300 focus:border-blue-500"
                        />
                        <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200 text-xs text-slate-700">
                          <RenderMarkdown text={currentContent} />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* STEP 3: 安全照合結果 & 確定 */}
          {currentStep === 3 && (
            <div className="space-y-4 animate-in fade-in">
              {collationReport && collationReport.isValid ? (
                <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 text-emerald-900 space-y-3">
                  <div className="flex items-center gap-2 font-extrabold text-sm sm:text-base text-emerald-800">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <span>事前照合チェック完了: 整合性が安全に確認されました</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div className="bg-white/80 p-2.5 rounded-lg border border-emerald-200/80">
                      <span className="text-slate-500 font-medium">新規生成カード:</span>{' '}
                      <strong className="text-indigo-700 font-black">{collationReport.summary.createdCardsCount}枚</strong>
                    </div>
                    <div className="bg-white/80 p-2.5 rounded-lg border border-emerald-200/80">
                      <span className="text-slate-500 font-medium">元のまとめノート本文:</span>{' '}
                      <strong className="text-emerald-700 font-black">100%完全保持（削除・変更なし）</strong>
                    </div>
                    <div className="bg-white/80 p-2.5 rounded-lg border border-emerald-200/80">
                      <span className="text-slate-500 font-medium">カード化対象の項目:</span>{' '}
                      <strong className="text-indigo-700 font-black">{collationReport.summary.convertedBulletsCount}件（独立カード化）</strong>
                    </div>
                    <div className="bg-white/80 p-2.5 rounded-lg border border-emerald-200/80">
                      <span className="text-slate-500 font-medium">まとめノート全体の関連問題:</span>{' '}
                      <strong className="text-emerald-700 font-black">完全保持（{collationReport.summary.originalRelatedProblemsCount}件そのまま）</strong>
                    </div>
                  </div>
                  <p className="text-xs text-emerald-800 leading-relaxed font-medium">
                    ※ 「変更を確定してカードを登録」を押すと、独立した経験則カードが生成されます。元のまとめノート本文・全体メモは完全な状態で残され、カード化後もそのまま閲覧・利用できます。元ノートと分割カードは独立したデータとして保持されます。
                  </p>
                </div>
              ) : (
                <div className="bg-rose-50 border border-rose-300 rounded-xl p-4 text-rose-900 space-y-2">
                  <div className="flex items-center gap-2 font-extrabold text-sm text-rose-800">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
                    <span>照合エラーが検出されたため、登録を安全に中断しました</span>
                  </div>
                  <ul className="text-xs list-disc list-inside space-y-1 text-rose-800">
                    {collationReport?.errors.map((err, i) => (
                      <li key={i}>{err}</li>
                    ))}
                  </ul>
                  <p className="text-xs text-rose-700 pt-1">
                    元のデータは一切変更されていません。「戻る」を押して設定を修正してください。
                  </p>
                </div>
              )}

              {/* 生成されるカード一覧プレビュー */}
              {stagedCards.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold text-slate-700 flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-blue-600" />
                    <span>登録されるカード一覧 ({stagedCards.length}枚)</span>
                  </h4>
                  <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
                    {stagedCards.map((card, i) => {
                      const theme = allAvailableThemes.find((t) => t.id === card.themeId);
                      return (
                        <div key={card.id} className="bg-white border border-slate-200 rounded-lg p-3 text-xs space-y-1 shadow-2xs">
                          <div className="font-extrabold text-slate-900 flex items-center justify-between">
                            <span>{i + 1}. {card.title}</span>
                            <span className="text-[10px] bg-indigo-50 text-indigo-700 px-2 py-0.5 rounded border border-indigo-200 font-bold">
                              {theme ? theme.name : '未分類'}
                            </span>
                          </div>
                          <div className="text-slate-600 text-[11px] line-clamp-2">
                            {card.content}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          {currentStep === 1 ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-all cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={handleProceedToStep2}
                className="px-5 py-2 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <span>次へ：分類先とプレビュー ({selectedCount}件)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : currentStep === 2 ? (
            <>
              <button
                type="button"
                onClick={() => setCurrentStep(1)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-all flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>選択に戻る</span>
              </button>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={handleExecuteCollation}
                className="px-5 py-2 text-xs font-extrabold text-white bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <span>照合チェックへ ({selectedCount}件)</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setCurrentStep(2)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>戻って修正</span>
              </button>
              <button
                type="button"
                disabled={!collationReport?.isValid}
                onClick={handleFinalConfirm}
                className="px-5 py-2 text-xs font-extrabold text-white bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:cursor-not-allowed rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Check className="w-4 h-4" />
                <span>変更を確定してカード化</span>
              </button>
            </>
          )}
        </div>

      </div>

      {/* 統合確認ダイアログ */}
      {isMergeModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[88vh]">
            
            {/* Dialog Header */}
            <div className="px-5 py-3.5 bg-indigo-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                  <Combine className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold">箇条書きの統合確認</h3>
                  <p className="text-[11px] text-indigo-200">
                    選択された {selectedCount} 件の箇条書きを 1 つに連結してまとめます
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMergeModalOpen(false)}
                className="p-1.5 rounded-lg text-indigo-200 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
               aria-label="閉じる">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Dialog Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* 安全説明バナー */}
              <div className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 text-xs text-indigo-950 space-y-1.5">
                <div className="flex items-center gap-1.5 font-extrabold text-indigo-900">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  <span>統合処理の安全仕様</span>
                </div>
                <ul className="text-[11px] text-indigo-800 space-y-0.5 list-disc list-inside leading-relaxed">
                  <li>選択した箇条書きの本文を、元の一覧の並び順のまま改行で連結します。</li>
                  <li>LaTeX数式（$...$, $$...$$）やMarkdown表記は一切破壊せずそのまま保持されます。</li>
                  <li>統合後は元の箇条書きが一覧から取り除かれ、統合後の1つの箇条書きとして配置されます。</li>
                  <li>元のまとめノート本文には一切変更を加えません。統合後は「統合を元に戻す」でいつでも復元できます。</li>
                </ul>
              </div>

              {/* 統合対象の箇条書きリスト */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
                  <span>統合対象の箇条書き ({selectedCount}件) — 元の並び順</span>
                </div>
                <div className="max-h-44 overflow-y-auto space-y-1.5 p-2 bg-slate-50 rounded-xl border border-slate-200 text-xs">
                  {selectedItems.map((item, idx) => (
                    <div key={item.id} className="bg-white p-2.5 rounded-lg border border-slate-200 space-y-1">
                      <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
                        <span className="bg-indigo-100 text-indigo-800 px-1.5 py-0.5 rounded">
                          #{idx + 1}
                        </span>
                        <span className="text-slate-700 font-extrabold truncate">
                          {itemTitles[item.id] || item.suggestedTitle}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 line-clamp-2 pl-1 font-mono">
                        {(itemContents[item.id] ?? item.suggestedContent).slice(0, 120)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 統合後のプレビュー */}
              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-blue-600" />
                  <span>統合後の文章プレビュー（数式・書式確認）</span>
                </div>
                <div className="p-3.5 bg-slate-50/80 rounded-xl border border-slate-200 max-h-52 overflow-y-auto text-xs leading-relaxed">
                  <RenderMarkdown text={mergedPreviewContent} />
                </div>
              </div>
            </div>

            {/* Dialog Footer */}
            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
              <button
                type="button"
                onClick={() => setIsMergeModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-all cursor-pointer"
              >
                キャンセル
              </button>
              <button
                type="button"
                onClick={handleExecuteMerge}
                className="px-5 py-2 text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-sm transition-all flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Combine className="w-4 h-4" />
                <span>{selectedCount}件を1つに統合する</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
