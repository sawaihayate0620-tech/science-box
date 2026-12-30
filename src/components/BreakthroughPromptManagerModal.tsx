/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  X,
  Sparkles,
  Save,
  RotateCcw,
  Eye,
  Edit3,
  Check,
  AlertTriangle,
  Copy,
  Plus,
  Trash2,
  ExternalLink,
  Upload,
  Clock,
  ShieldCheck,
  Bot,
  CheckCircle2,
  FileCode,
  Info,
} from 'lucide-react';
import {
  BreakthroughCustomPrompt,
  BreakthroughPromptHistoryItem,
  StoredBreakthroughPromptData,
  DEFAULT_BREAKTHROUGH_PROMPT_ID,
  DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
  getStoredBreakthroughPromptData,
  setActiveBreakthroughPromptId,
  createBreakthroughPrompt,
  duplicateBreakthroughPrompt,
  updateBreakthroughPrompt,
  deleteBreakthroughPrompt,
  resetBreakthroughPromptToDefault,
  importImprovedBreakthroughPrompt,
  restorePromptFromHistory,
  generateAiImprovementRequestText,
  assembleBreakthroughSystemPrompt,
  BreakthroughAnalysisMode,
  BreakthroughClassificationAxis,
} from '../lib/breakthroughPromptStorage';

interface BreakthroughPromptManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPromptId?: string;
  analysisMode?: BreakthroughAnalysisMode;
  classificationAxes?: BreakthroughClassificationAxis[];
  searchKeyword?: string;
  problemCount?: number;
  onSelectPrompt?: (promptId: string) => void;
  onNotify?: (message: string) => void;
}

type TabType = 'edit' | 'ai_request' | 'import' | 'history' | 'preview';

export const BreakthroughPromptManagerModal: React.FC<BreakthroughPromptManagerModalProps> = ({
  isOpen,
  onClose,
  initialPromptId,
  analysisMode = 'theme',
  classificationAxes = ['technique', 'thought_process'],
  searchKeyword = '',
  problemCount = 10,
  onSelectPrompt,
  onNotify,
}) => {
  // Store state
  const [promptData, setPromptData] = useState<StoredBreakthroughPromptData>(() =>
    getStoredBreakthroughPromptData()
  );
  const [selectedPromptId, setSelectedPromptId] = useState<string>(
    initialPromptId || promptData.activePromptId || DEFAULT_BREAKTHROUGH_PROMPT_ID
  );

  // Active tab
  const [activeTab, setActiveTab] = useState<TabType>('edit');

  // Local draft editing state
  const [draftName, setDraftName] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [draftMemo, setDraftMemo] = useState<string>('');
  const [draftOrigin, setDraftOrigin] = useState<string>('');

  // Initial snapshot for dirty checking
  const [initialSnapshot, setInitialSnapshot] = useState<{
    name: string;
    content: string;
    memo: string;
    origin: string;
  }>({
    name: '',
    content: '',
    memo: '',
    origin: '',
  });

  // Import Tab State
  const [importText, setImportText] = useState<string>('');
  const [importName, setImportName] = useState<string>('');
  const [importOrigin, setImportOrigin] = useState<string>('ChatGPTによる改善');
  const [importMemo, setImportMemo] = useState<string>('');
  const [importSaveAsNew, setImportSaveAsNew] = useState<boolean>(true);

  // UI feedback toast
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'info' | 'error'; text: string } | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToastMessage({ type, text });
    onNotify?.(text);
    setTimeout(() => {
      setToastMessage((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, [onNotify]);

  // Current selected prompt object
  const currentPrompt = useMemo(() => {
    return (
      promptData.prompts.find((p) => p.id === selectedPromptId) ||
      promptData.prompts[0] ||
      getStoredBreakthroughPromptData().prompts[0]
    );
  }, [promptData, selectedPromptId]);

  // Sync draft whenever selected prompt changes or modal opens
  const syncDraftWithPrompt = useCallback((prompt: BreakthroughCustomPrompt) => {
    setDraftName(prompt.name || '');
    setDraftContent(prompt.content || '');
    setDraftMemo(prompt.memo || '');
    setDraftOrigin(prompt.origin || (prompt.isDefault ? 'システム標準' : '手動編集'));

    setInitialSnapshot({
      name: prompt.name || '',
      content: prompt.content || '',
      memo: prompt.memo || '',
      origin: prompt.origin || (prompt.isDefault ? 'システム標準' : '手動編集'),
    });

    // Default import name suggestion
    setImportName(`[AI改善版] ${prompt.name}`);
  }, []);

  // Initialize on modal open or initialPromptId change
  useEffect(() => {
    if (!isOpen) return;
    const fresh = getStoredBreakthroughPromptData();
    setPromptData(fresh);
    const targetId = initialPromptId && fresh.prompts.some((p) => p.id === initialPromptId)
      ? initialPromptId
      : fresh.activePromptId || fresh.prompts[0].id;

    setSelectedPromptId(targetId);
    const targetPrompt = fresh.prompts.find((p) => p.id === targetId) || fresh.prompts[0];
    if (targetPrompt) {
      syncDraftWithPrompt(targetPrompt);
    }
  }, [isOpen, initialPromptId, syncDraftWithPrompt]);

  // Dirty check
  const isDirty = useMemo(() => {
    return (
      draftName !== initialSnapshot.name ||
      draftContent !== initialSnapshot.content ||
      draftMemo !== initialSnapshot.memo
    );
  }, [draftName, draftContent, draftMemo, initialSnapshot]);

  // Switch prompt
  const handleSelectPrompt = async (id: string) => {
    if (isDirty) {
      if (!await confirmDialog({ message: '未保存の編集内容があります。破棄して別のプロンプトに切り替えますか？', confirmText: '破棄する', danger: true })) {
        return;
      }
    }
    const fresh = setActiveBreakthroughPromptId(id);
    setPromptData(fresh);
    setSelectedPromptId(id);
    const targetPrompt = fresh.prompts.find((p) => p.id === id);
    if (targetPrompt) {
      syncDraftWithPrompt(targetPrompt);
    }
    onSelectPrompt?.(id);
    showToast(`「${targetPrompt?.name}」に切り替えました`, 'info');
  };

  // Safe Close Handler
  const handleSafeClose = async () => {
    if (isDirty) {
      if (!await confirmDialog({ message: '未保存の変更があります。変更を破棄して画面を閉じますか？', confirmText: '破棄する', danger: true })) {
        return;
      }
    }
    onClose();
  };

  // Save current prompt
  const handleSave = () => {
    try {
      const updated = updateBreakthroughPrompt(selectedPromptId, {
        name: draftName.trim() || currentPrompt.name,
        content: draftContent,
        memo: draftMemo,
      });

      const fresh = getStoredBreakthroughPromptData();
      setPromptData(fresh);
      syncDraftWithPrompt(updated);
      showToast('プロンプトの変更を保存しました（旧バージョンは履歴に退避されました）', 'success');
    } catch (err: any) {
      showToast(`保存に失敗しました: ${err?.message || '不明なエラー'}`, 'error');
    }
  };

  // Revert changes
  const handleRevert = async () => {
    if (await confirmDialog({ message: '編集前の状態に戻しますか？未保存の変更内容はすべて破棄されます。', confirmText: '戻す' })) {
      setDraftName(initialSnapshot.name);
      setDraftContent(initialSnapshot.content);
      setDraftMemo(initialSnapshot.memo);
      setDraftOrigin(initialSnapshot.origin);
      showToast('変更を取り消しました', 'info');
    }
  };

  // Create new prompt
  const handleCreateNew = async () => {
    if (isDirty && !await confirmDialog({ message: '未保存の変更があります。破棄して新規作成しますか？', confirmText: '破棄する', danger: true })) {
      return;
    }
    const name = window.prompt('新規プロンプトの名前を入力してください:', 'カスタム体系化プロンプト');
    if (!name || !name.trim()) return;

    const newPrompt = createBreakthroughPrompt(name.trim(), DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE, '', '手動作成');
    const fresh = getStoredBreakthroughPromptData();
    setPromptData(fresh);
    setSelectedPromptId(newPrompt.id);
    syncDraftWithPrompt(newPrompt);
    onSelectPrompt?.(newPrompt.id);
    showToast(`新規プロンプト「${newPrompt.name}」を作成しました`, 'success');
  };

  // Duplicate prompt
  const handleDuplicate = async () => {
    if (isDirty && !await confirmDialog('未保存の変更があります。保存せずに現在のプロンプトを複製しますか？')) {
      return;
    }
    const duplicated = duplicateBreakthroughPrompt(selectedPromptId);
    const fresh = getStoredBreakthroughPromptData();
    setPromptData(fresh);
    setSelectedPromptId(duplicated.id);
    syncDraftWithPrompt(duplicated);
    onSelectPrompt?.(duplicated.id);
    showToast(`プロンプト「${duplicated.name}」として複製しました`, 'success');
  };

  // Delete prompt
  const handleDelete = async () => {
    if (currentPrompt.isDefault) {
      alert('標準プロンプトは削除できません');
      return;
    }
    if (!await confirmDialog({ message: `プロンプト「${currentPrompt.name}」を完全に削除しますか？\nこの操作は取り消せません。`, confirmText: '削除する', danger: true })) {
      return;
    }
    deleteBreakthroughPrompt(selectedPromptId);
    const fresh = getStoredBreakthroughPromptData();
    setPromptData(fresh);
    setSelectedPromptId(fresh.activePromptId);
    const nextPrompt = fresh.prompts.find((p) => p.id === fresh.activePromptId) || fresh.prompts[0];
    if (nextPrompt) {
      syncDraftWithPrompt(nextPrompt);
    }
    onSelectPrompt?.(fresh.activePromptId);
    showToast('プロンプトを削除しました', 'info');
  };

  // Reset standard prompt to default
  const handleResetToDefault = async () => {
    if (
      await confirmDialog(
        '標準プロンプトを初期デフォルト設定に戻しますか？\n（思考コア5項目と4大基準を含む最新の標準構成に復帰します）'
      )
    ) {
      const restored = resetBreakthroughPromptToDefault();
      const fresh = getStoredBreakthroughPromptData();
      setPromptData(fresh);
      syncDraftWithPrompt(restored);
      showToast('標準プロンプトを初期状態に復元しました', 'success');
    }
  };

  // Copy helper
  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`📋 ${label}をクリップボードにコピーしました！`, 'success');
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast(`📋 ${label}をコピーしました！`, 'success');
    }
  };

  // Generate AI Improvement Request Text
  const aiImprovementRequestText = useMemo(() => {
    return generateAiImprovementRequestText({
      prompt: currentPrompt,
      mode: analysisMode,
      axes: classificationAxes,
      keyword: searchKeyword,
    });
  }, [currentPrompt, analysisMode, classificationAxes, searchKeyword]);

  // Live preview with current parameters
  const previewAssembledPrompt = useMemo(() => {
    return assembleBreakthroughSystemPrompt(draftContent || currentPrompt.content, {
      count: problemCount,
      mode: analysisMode,
      axes: classificationAxes,
      keyword: searchKeyword,
    });
  }, [draftContent, currentPrompt, problemCount, analysisMode, classificationAxes, searchKeyword]);

  // Execute Import
  const handleExecuteImport = () => {
    const trimmed = importText.trim();
    if (!trimmed) {
      alert('AIから返答された改善プロンプト本文を貼り付けてください。');
      return;
    }

    try {
      const imported = importImprovedBreakthroughPrompt({
        originalPromptId: currentPrompt.id,
        name: importName.trim() || `[AI改善版] ${currentPrompt.name}`,
        content: trimmed,
        origin: importOrigin.trim() || '外部AIによる改善',
        memo: importMemo.trim(),
        asNewPrompt: importSaveAsNew,
      });

      const fresh = getStoredBreakthroughPromptData();
      setPromptData(fresh);
      setSelectedPromptId(imported.id);
      syncDraftWithPrompt(imported);
      onSelectPrompt?.(imported.id);

      // Reset import inputs
      setImportText('');
      setImportMemo('');

      showToast(
        importSaveAsNew
          ? `「${imported.name}」を新規プロンプトとして安全に保存しました！`
          : `「${imported.name}」を上書き保存しました（旧版は履歴にバックアップ済み）`,
        'success'
      );

      // Switch to edit tab to inspect
      setActiveTab('edit');
    } catch (err: any) {
      alert(`インポートに失敗しました: ${err?.message || '不明なエラー'}`);
    }
  };

  // Restore from history
  const handleRestoreHistory = async (histItem: BreakthroughPromptHistoryItem) => {
    if (
      await confirmDialog(
        `このプロンプトを「${new Date(histItem.timestamp).toLocaleString('ja-JP')}」時点のバージョンに復元しますか？\n（現在の状態は新しい履歴として保存されます）`
      )
    ) {
      try {
        const restored = restorePromptFromHistory(currentPrompt.id, histItem.id);
        const fresh = getStoredBreakthroughPromptData();
        setPromptData(fresh);
        syncDraftWithPrompt(restored);
        showToast('履歴バージョンから復元しました', 'success');
        setActiveTab('edit');
      } catch (err: any) {
        alert(`復元エラー: ${err?.message || '不明なエラー'}`);
      }
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-70 flex items-center justify-center p-2 sm:p-4 bg-slate-900/75 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white w-full max-w-5xl h-[92vh] max-h-[92vh] rounded-2xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        
        {/* ───────────────────────────────────────────────────────────── */}
        {/* Header (Mirrors AiPromptEditorModal gradient header) */}
        {/* ───────────────────────────────────────────────────────────── */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center text-cyan-300 shadow-xs">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-1.5">
                  <span>本番戦略＆抽象化メタ解法 プロンプト管理・AI連携</span>
                  <span className="text-[10px] bg-blue-500/30 text-cyan-200 border border-cyan-400/30 px-2 py-0.5 rounded-full font-mono font-bold">
                    breakthrough_summary専用
                  </span>
                </h3>
              </div>
              <p className="text-[11px] text-blue-200/80 hidden sm:block">
                プロンプトの編集・複数保存・ChatGPT/Museへの改善依頼文生成・改善版ワンタップ取り込み
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isDirty && (
              <span className="text-[10px] bg-amber-400/20 text-amber-200 border border-amber-400/40 px-2.5 py-0.5 rounded-md font-bold flex items-center gap-1 animate-pulse">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
                <span>未保存の変更あり</span>
              </span>
            )}
            <button
              type="button"
              onClick={handleSafeClose}
              className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              title="閉じる" aria-label="閉じる"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* Prompt Selector Bar */}
        {/* ───────────────────────────────────────────────────────────── */}
        <div className="px-4 sm:px-6 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-[260px]">
            <label className="text-xs font-black text-slate-800 flex items-center gap-1 shrink-0">
              <FileCode className="w-4 h-4 text-blue-700" />
              <span>対象プロンプト:</span>
            </label>
            <div className="relative flex-1 max-w-md">
              <select
                value={selectedPromptId}
                onChange={(e) => handleSelectPrompt(e.target.value)}
                className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-extrabold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-blue-500 cursor-pointer shadow-2xs"
              >
                {promptData.prompts.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.isDefault ? `【標準】${p.name}` : p.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Badges */}
            <div className="flex items-center gap-1 shrink-0">
              {currentPrompt.isDefault ? (
                <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-100 text-blue-900 border border-blue-200 rounded-md">
                  システム標準
                </span>
              ) : currentPrompt.origin?.includes('ChatGPT') || currentPrompt.origin?.includes('Muse') || currentPrompt.origin?.includes('AI') ? (
                <span className="text-[10px] font-bold px-2 py-0.5 bg-purple-100 text-purple-900 border border-purple-200 rounded-md flex items-center gap-0.5">
                  <Bot className="w-3 h-3 text-purple-600" />
                  <span>AI改善版</span>
                </span>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-md">
                  カスタム
                </span>
              )}
            </div>
          </div>

          {/* Action buttons on current prompt */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={handleCreateNew}
              className="px-2.5 py-1 text-xs font-extrabold bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
              title="新しいカスタムプロンプトを作成"
            >
              <Plus className="w-3.5 h-3.5 text-blue-600" />
              <span>新規作成</span>
            </button>

            <button
              type="button"
              onClick={handleDuplicate}
              className="px-2.5 py-1 text-xs font-extrabold bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
              title="選択中のプロンプトを複製"
            >
              <Copy className="w-3.5 h-3.5 text-slate-600" />
              <span>複製</span>
            </button>

            {currentPrompt.isDefault ? (
              <button
                type="button"
                onClick={handleResetToDefault}
                className="px-2 py-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200/80 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                title="初期デフォルト構成に復元"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                <span>初期値に復元</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleDelete}
                className="px-2 py-1 text-[11px] font-bold text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                title="このプロンプトを削除"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>
            )}
          </div>
        </div>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* Navigation Tabs Bar */}
        {/* ───────────────────────────────────────────────────────────── */}
        <div className="px-4 sm:px-6 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 text-xs font-bold shadow-2xs">
            <button
              type="button"
              onClick={() => setActiveTab('edit')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'edit'
                  ? 'bg-blue-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>① プロンプト編集</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('ai_request')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'ai_request'
                  ? 'bg-purple-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
              <span>② AIに改善を依頼 (ChatGPT・Muse)</span>
              <span className="text-[10px] bg-purple-100 text-purple-900 px-1.5 py-0.2 rounded-full font-bold">
                一括コピー
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('import')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'import'
                  ? 'bg-emerald-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>③ 改善版の取り込み</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'bg-indigo-600 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>④ 履歴・旧版 ({currentPrompt.history?.length || 0})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('preview')}
              className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'preview'
                  ? 'bg-slate-800 text-white font-extrabold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>⑤ 合成プレビュー</span>
            </button>
          </div>

          {/* Quick copy prompt button */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => copyToClipboard(draftContent, 'プロンプト本文')}
              className="px-2.5 py-1 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-300 rounded-lg flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Copy className="w-3.5 h-3.5 text-blue-600" />
              <span>プロンプトをコピー</span>
            </button>
          </div>
        </div>

        {/* Global Toast Alert */}
        {toastMessage && (
          <div
            className={`mx-4 sm:mx-6 mt-2.5 px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top-1 duration-150 ${
              toastMessage.type === 'success'
                ? 'bg-emerald-50 text-emerald-900 border border-emerald-300'
                : toastMessage.type === 'error'
                ? 'bg-rose-50 text-rose-900 border border-rose-300'
                : 'bg-blue-50 text-blue-900 border border-blue-300'
            }`}
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{toastMessage.text}</span>
          </div>
        )}

        {/* ───────────────────────────────────────────────────────────── */}
        {/* Main Tab Content */}
        {/* ───────────────────────────────────────────────────────────── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          
          {/* ───────────────────────────────────────────────────────── */}
          {/* TAB 1: プロンプト編集 */}
          {/* ───────────────────────────────────────────────────────── */}
          {activeTab === 'edit' && (
            <div className="space-y-4">
              {/* Metadata Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    プロンプト名:
                  </label>
                  <input
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-extrabold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                    placeholder="プロンプト名を入力"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    由来・作成元:
                  </label>
                  <input
                    type="text"
                    value={draftOrigin}
                    readOnly
                    className="w-full px-3 py-1.5 text-xs font-bold text-slate-600 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed"
                  />
                </div>

                <div className="sm:col-span-3">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    狙い・ターゲット・メモ（任意）:
                  </label>
                  <input
                    type="text"
                    value={draftMemo}
                    onChange={(e) => setDraftMemo(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-bold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                    placeholder="例: 微積分・はさみうちの発動トリガーと言語化を強化、東大・京大型の初見難問対応"
                  />
                </div>
              </div>

              {/* Dynamic Placeholders Guide */}
              <div className="p-3 bg-blue-50/80 border border-blue-200/90 rounded-xl text-xs text-blue-950 space-y-1">
                <div className="font-extrabold text-blue-900 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-blue-600 shrink-0" />
                  <span>動的プレースホルダー（AI Studioエクスポート実行時に最新設定が自動注入されます）:</span>
                </div>
                <div className="text-[11px] text-blue-900/90 grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-5">
                  <div>• <code>&#123;&#123;ANALYSIS_CONFIG&#125;&#125;</code>: 検索テーマ・分析モード・分類軸の指定ブロック</div>
                  <div>• <code>&#123;&#123;COUNT&#125;&#125;</code>: 対象問題数（全{problemCount}問）</div>
                  <div>• <code>&#123;&#123;HEADER_LINE&#125;&#125;</code>: チートシートのヘッダーメタ情報</div>
                  <div>• <code>&#123;&#123;AXES_SHORT&#125;&#125;</code>: 選択中の分類軸名（技法別・思考過程別など）</div>
                </div>
              </div>

              {/* Editor Textarea */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-xs font-bold text-slate-600 px-1">
                  <span>プロンプト本文（Markdownテンプレート）:</span>
                  <span>文字数: {draftContent.length.toLocaleString()} 文字</span>
                </div>
                <textarea
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  rows={16}
                  className="w-full p-3 font-mono text-xs text-slate-100 bg-slate-950 rounded-xl border border-slate-800 focus:outline-hidden focus:ring-2 focus:ring-blue-400 leading-relaxed resize-y selection:bg-blue-600 selection:text-white"
                  placeholder="プロンプト本文を入力してください..."
                />
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-between flex-wrap gap-2 pt-2 border-t border-slate-200">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={!isDirty}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-extrabold shadow-xs flex items-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  >
                    <Save className="w-4 h-4 text-emerald-200" />
                    <span>変更を保存する</span>
                  </button>

                  {isDirty && (
                    <button
                      type="button"
                      onClick={handleRevert}
                      className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-extrabold cursor-pointer transition-colors"
                    >
                      変更を取り消す
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('ai_request')}
                    className="px-3.5 py-2 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Bot className="w-4 h-4 text-purple-600" />
                    <span>このプロンプトをAIに改善してもらう →</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────── */}
          {/* TAB 2: AIに改善を依頼 (ChatGPT・Muse) */}
          {/* ───────────────────────────────────────────────────────── */}
          {activeTab === 'ai_request' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              {/* Guidance Box */}
              <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-blue-50 border border-purple-200 rounded-2xl shadow-2xs space-y-2.5">
                <div className="flex items-start gap-3">
                  <div className="p-2.5 bg-purple-600 text-white rounded-xl shadow-xs shrink-0">
                    <Bot className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-purple-950 flex items-center gap-2">
                      <span>ChatGPT・Muse 外部AI連携 ワークフロー</span>
                      <span className="text-[10px] bg-purple-200 text-purple-900 px-2 py-0.5 rounded-full font-bold">
                        iPad最適化
                      </span>
                    </h4>
                    <p className="text-xs text-purple-900/90 leading-relaxed">
                      この機能は、現在のプロンプト本文・タスク目的・制約事項（全計算を入れない、プレースホルダー維持など）・改善してほしい観点（初手トリガー、If-Thenルール、泥沼化回避フロー）をまとめた<strong>「プロンプト改善依頼文」</strong>を自動生成します。
                    </p>
                  </div>
                </div>

                {/* Step Flow Banner */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-1 text-xs">
                  <div className="p-2.5 bg-white/90 rounded-xl border border-purple-200/80 space-y-1">
                    <div className="font-extrabold text-purple-900 flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-bold">1</span>
                      <span>依頼文をコピー</span>
                    </div>
                    <p className="text-[10.5px] text-slate-600">下のボタンでAI改善依頼文を一発コピー</p>
                  </div>

                  <div className="p-2.5 bg-white/90 rounded-xl border border-purple-200/80 space-y-1">
                    <div className="font-extrabold text-purple-900 flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-bold">2</span>
                      <span>外部AIに送信</span>
                    </div>
                    <p className="text-[10.5px] text-slate-600">ChatGPTやMuseの入力欄に貼り付けて送信</p>
                  </div>

                  <div className="p-2.5 bg-white/90 rounded-xl border border-purple-200/80 space-y-1">
                    <div className="font-extrabold text-purple-900 flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-bold">3</span>
                      <span>改善案をコピー</span>
                    </div>
                    <p className="text-[10.5px] text-slate-600">AIが出力した改善後のプロンプト本文をコピー</p>
                  </div>

                  <div className="p-2.5 bg-white/90 rounded-xl border border-purple-200/80 space-y-1">
                    <div className="font-extrabold text-purple-900 flex items-center gap-1">
                      <span className="w-4 h-4 rounded-full bg-purple-600 text-white text-[10px] flex items-center justify-center font-bold">4</span>
                      <span>ワンタップ取込</span>
                    </div>
                    <p className="text-[10.5px] text-slate-600">「③ 改善版の取り込み」に貼り付けて即保存</p>
                  </div>
                </div>
              </div>

              {/* Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyToClipboard(aiImprovementRequestText, 'AI改善依頼文')}
                    className="px-5 py-2.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-black rounded-xl shadow-md flex items-center gap-2 cursor-pointer transition-all active:scale-98"
                  >
                    <Bot className="w-4 h-4 text-purple-200" />
                    <span>🚀 AI改善依頼文を一括コピー（ChatGPT・Muse用）</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => copyToClipboard(draftContent, 'プロンプト本文のみ')}
                    className="px-3.5 py-2.5 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 rounded-xl text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-600" />
                    <span>プロンプト本文のみコピー</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <a
                    href="https://chatgpt.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <span>ChatGPTを開く</span>
                    <ExternalLink className="w-3 h-3 text-emerald-700" />
                  </a>
                </div>
              </div>

              {/* Protection Notice */}
              <div className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-xs text-emerald-950">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  <strong>データ保護の安全設計</strong>: この依頼文には問題データベースの実データは一切含まれていません。プロンプト自体の改善のみに集中させます。
                </span>
              </div>

              {/* Preview of AI Improvement Request Text */}
              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs font-bold text-slate-700 px-1">
                  <span>生成された依頼文のプレビュー:</span>
                  <span>文字数: {aiImprovementRequestText.length.toLocaleString()} 文字</span>
                </div>
                <textarea
                  value={aiImprovementRequestText}
                  readOnly
                  rows={14}
                  className="w-full p-3 font-mono text-xs text-slate-800 bg-slate-50 rounded-xl border border-slate-300 leading-relaxed cursor-text selection:bg-purple-200"
                />
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────── */}
          {/* TAB 3: 改善版の取り込み */}
          {/* ───────────────────────────────────────────────────────── */}
          {activeTab === 'import' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl space-y-1">
                <h4 className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                  <Upload className="w-4 h-4 text-emerald-600" />
                  <span>外部AIから出力された改善プロンプト本文の貼り付け・取り込み</span>
                </h4>
                <p className="text-[11.5px] text-emerald-900/90 leading-relaxed">
                  ChatGPTやMuseから返答された改善プロンプト本文をここに貼り付けてください。安全のため、デフォルトでは元のプロンプトを変更せず<strong>「新規プロンプト」</strong>として安全に保存されます。
                </p>
              </div>

              {/* Import Metadata Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    取り込み後のプロンプト名:
                  </label>
                  <input
                    type="text"
                    value={importName}
                    onChange={(e) => setImportName(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-extrabold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    placeholder="例: [AI改善版] はさみうち・発動トリガー強化版"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    改善元AI・ツール:
                  </label>
                  <select
                    value={importOrigin}
                    onChange={(e) => setImportOrigin(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-bold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    <option value="ChatGPTによる改善">ChatGPT (GPT-4o等)</option>
                    <option value="Museによる改善">Muse (Anthropic Claude等)</option>
                    <option value="Geminiによる改善">Gemini (Google AI Studio)</option>
                    <option value="外部AI・手動ハイブリッド改善">外部AI・手動ハイブリッド</option>
                  </select>
                </div>

                <div className="sm:col-span-3">
                  <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                    改善メモ・変更内容の記録（任意）:
                  </label>
                  <input
                    type="text"
                    value={importMemo}
                    onChange={(e) => setImportMemo(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs font-bold text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                    placeholder="例: ChatGPT-4oでIf-Thenの具体化と手詰まり時の別解シフト条件を強化"
                  />
                </div>
              </div>

              {/* Paste Textarea */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center text-xs font-bold text-slate-700 px-1">
                  <span>貼り付けエリア（AIが出力したプロンプト本文）:</span>
                  <span>文字数: {importText.trim().length.toLocaleString()} 文字</span>
                </div>
                <textarea
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  rows={13}
                  className="w-full p-3 font-mono text-xs text-slate-900 bg-white rounded-xl border-2 border-emerald-400 focus:outline-hidden focus:ring-2 focus:ring-emerald-500 leading-relaxed resize-y"
                  placeholder="ここにChatGPTやMuseからコピーした改善プロンプトを貼り付けてください (Ctrl+V / タップしてペースト)..."
                />
              </div>

              {/* Save Mode Selection & Safety Options */}
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                <div className="text-xs font-extrabold text-slate-800">保存方式の選択:</div>
                <div className="space-y-1.5 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-950">
                    <input
                      type="radio"
                      name="importMode"
                      checked={importSaveAsNew}
                      onChange={() => setImportSaveAsNew(true)}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>新しいプロンプトとして安全に保存（推奨：元のプロンプト「{currentPrompt.name}」はそのまま保持されます）</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                    <input
                      type="radio"
                      name="importMode"
                      checked={!importSaveAsNew}
                      onChange={() => setImportSaveAsNew(false)}
                      className="text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>現在のプロンプト「{currentPrompt.name}」を上書き更新（旧バージョンは履歴に自動バックアップされます）</span>
                  </label>
                </div>
              </div>

              {/* Execute Import Button */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleExecuteImport}
                  disabled={!importText.trim()}
                  className="w-full py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-black text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                >
                  <Upload className="w-4 h-4 text-emerald-200" />
                  <span>📥 改善版プロンプトを取り込んで保存する</span>
                </button>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────── */}
          {/* TAB 4: 履歴・旧バージョン復元 */}
          {/* ───────────────────────────────────────────────────────── */}
          {activeTab === 'history' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-xl space-y-1">
                <h4 className="text-xs font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-indigo-600" />
                  <span>「{currentPrompt.name}」の変更履歴・自動バックアップ</span>
                </h4>
                <p className="text-[11.5px] text-indigo-900/90 leading-relaxed">
                  プロンプトを保存・編集・インポートするたびに、直前のバージョンが自動的にバックアップされます。いつでもワンタップで過去の状態に復元できます。
                </p>
              </div>

              {(!currentPrompt.history || currentPrompt.history.length === 0) ? (
                <div className="p-8 text-center bg-slate-50 border border-dashed border-slate-300 rounded-xl space-y-2">
                  <Clock className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-xs font-bold text-slate-600">まだバックアップ履歴がありません</p>
                  <p className="text-[11px] text-slate-500">
                    プロンプトを編集して保存するか、AI改善版を取り込むと自動的に履歴が蓄積されます。
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {currentPrompt.history.map((hist, idx) => (
                    <div
                      key={hist.id || idx}
                      className="p-3.5 bg-white border border-slate-200 rounded-xl shadow-2xs space-y-2 hover:border-indigo-300 transition-colors"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="w-5 h-5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-black flex items-center justify-center">
                            {idx + 1}
                          </span>
                          <span className="text-xs font-black text-slate-900">{hist.name}</span>
                          {hist.origin && (
                            <span className="text-[10px] font-bold px-2 py-0.2 bg-slate-100 text-slate-700 rounded-md">
                              {hist.origin}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="text-[10.5px] text-slate-500 font-mono">
                            {new Date(hist.timestamp).toLocaleString('ja-JP')}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRestoreHistory(hist)}
                            className="px-2.5 py-1 text-xs font-extrabold bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 rounded-lg flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5 text-indigo-600" />
                            <span>このバージョンに戻す</span>
                          </button>
                        </div>
                      </div>

                      {hist.memo && (
                        <p className="text-[11px] text-slate-600 bg-slate-50 p-2 rounded-md">
                          メモ: {hist.memo}
                        </p>
                      )}

                      <div className="text-[11px] text-slate-500 flex justify-between items-center font-mono">
                        <span>文字数: {hist.content.length.toLocaleString()} 字</span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(hist.content, `履歴 #${idx + 1}`)}
                          className="text-[11px] text-indigo-600 hover:text-indigo-800 cursor-pointer font-sans font-bold"
                        >
                          この本文をコピー
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ───────────────────────────────────────────────────────── */}
          {/* TAB 5: 合成プレビュー */}
          {/* ───────────────────────────────────────────────────────── */}
          {activeTab === 'preview' && (
            <div className="space-y-4 animate-in fade-in duration-150">
              <div className="p-3.5 bg-slate-100 border border-slate-200 rounded-xl space-y-1">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                    <Eye className="w-4 h-4 text-slate-700" />
                    <span>AI Studioエクスポート時の完全合成プレビュー</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(previewAssembledPrompt, '合成済み完全システムプロンプト')}
                    className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>合成プロンプト全文をコピー</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  保存中のプロンプトテンプレートに、現在の検索設定（モード: {analysisMode === 'theme' ? '検索テーマ攻略型' : '技法体系発掘型'}、テーマ: {searchKeyword || '（全体）'}、分類軸: {classificationAxes.join('・')}、問題数: {problemCount}問）が動的に挿入された最終プロンプトです。
                </p>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center text-xs font-bold text-slate-600 px-1">
                  <span>合成結果プレビュー:</span>
                  <span>文字数: {previewAssembledPrompt.length.toLocaleString()} 文字</span>
                </div>
                <textarea
                  value={previewAssembledPrompt}
                  readOnly
                  rows={16}
                  className="w-full p-3 font-mono text-xs text-slate-800 bg-slate-50 rounded-xl border border-slate-300 leading-relaxed cursor-text selection:bg-slate-200"
                />
              </div>
            </div>
          )}

        </div>

        {/* ───────────────────────────────────────────────────────────── */}
        {/* Footer */}
        {/* ───────────────────────────────────────────────────────────── */}
        <div className="px-4 sm:px-6 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between shrink-0">
          <div className="text-xs text-slate-500 font-bold flex items-center gap-2">
            <span>選択中: <strong>{currentPrompt.name}</strong></span>
            {currentPrompt.updatedAt && (
              <span className="text-[11px] text-slate-500">
                (最終更新: {new Date(currentPrompt.updatedAt).toLocaleDateString('ja-JP')})
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSafeClose}
              className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-extrabold rounded-xl cursor-pointer transition-colors"
            >
              閉じる
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
