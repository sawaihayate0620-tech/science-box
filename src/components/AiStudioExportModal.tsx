/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo, useEffect } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  X,
  Sparkles,
  Copy,
  Check,
  Download,
  FileText,
  Layers,
  Code2,
  Terminal,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Archive,
  Info,
  CheckCircle2,
  AlertTriangle,
  BookOpen,
  CheckSquare,
  Square,
  Search,
  Target,
  Compass,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  RotateCcw,
  Edit3,
  Save,
  AlertCircle,
  FileCode,
  Bot,
  Upload,
} from 'lucide-react';
import { MathProblem, ProblemFolder } from '../types';
import {
  FilterExportInfo,
  generateDigestProblemsMarkdown,
  downloadDigestProblemsMarkdown,
  downloadDigestProblemsTxt,
  chunkProblems,
  exportChunkedProblemsZip,
  generateProblemsJsonl,
  downloadProblemsJsonl,
  generateProblemsJsonArray,
  downloadProblemsJson,
  downloadProblemsJsonlAsTxt,
  AI_TASK_CONFIGS,
  AiTaskType,
  BreakthroughAnalysisMode,
  BreakthroughClassificationAxis,
  BREAKTHROUGH_AXIS_SHORT_LABELS,
  BREAKTHROUGH_AXIS_LABELS,
  DEFAULT_BREAKTHROUGH_PROMPT_ID,
  BreakthroughCustomPrompt,
  StoredBreakthroughPromptData,
  getStoredBreakthroughPromptData,
  saveStoredBreakthroughPromptData,
  getActiveBreakthroughPrompt,
  setActiveBreakthroughPromptId,
  createBreakthroughPrompt,
  duplicateBreakthroughPrompt,
  updateBreakthroughPrompt,
  deleteBreakthroughPrompt,
  resetBreakthroughPromptToDefault,
  BREAKTHROUGH_PROMPT_UPDATED_EVENT,
  generateAiImprovementRequestText,
  AiStudioPromptPackageOptions,
  generateAiStudioPromptPackage,
  generateFilteredProblemsMarkdown,
  downloadFilteredProblemsMarkdown,
  triggerFileDownload,
  generateProblemSourceOnlyText,
  generateProblemSourceOnlyJson,
  generateProblemSourceOnlyMarkdown,
  downloadProblemSourceOnlyTxt,
  downloadProblemSourceOnlyJson,
  downloadProblemSourceOnlyMd,
} from '../lib/geminiExportUtils';
import { setPendingSopReturn } from '../lib/sopReturn';
import { BreakthroughPromptManagerModal } from './BreakthroughPromptManagerModal';

export interface AiStudioExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  problems: MathProblem[];
  folders: ProblemFolder[];
  filterInfo?: FilterExportInfo;
}

type TabMode = 'digest' | 'problem_source' | 'chunk' | 'jsonl' | 'task_prompt' | 'classic';

export const AiStudioExportModal: React.FC<AiStudioExportModalProps> = ({
  isOpen,
  onClose,
  problems,
  folders,
  filterInfo = { type: 'all' },
}) => {
  const [activeTab, setActiveTab] = useState<TabMode>('task_prompt');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [chunkSize, setChunkSize] = useState<number>(25);
  const [selectedTask, setSelectedTask] = useState<AiTaskType>('breakthrough_summary');
  const [customPrompt, setCustomPrompt] = useState<string>('');
  const [promptFormat, setPromptFormat] = useState<'digest' | 'jsonl'>('jsonl');
  const [showPreview, setShowPreview] = useState<boolean>(false);
  const [copyToast, setCopyToast] = useState<string | null>(null);

  // Breakthrough summary specific options
  const [breakthroughMode, setBreakthroughMode] = useState<BreakthroughAnalysisMode>('theme');
  const [breakthroughAxes, setBreakthroughAxes] = useState<BreakthroughClassificationAxis[]>([
    'technique',
    'thought_process',
  ]);
  const [breakthroughKeyword, setBreakthroughKeyword] = useState<string>(
    filterInfo?.type === 'search' ? (filterInfo?.name || '') : ''
  );
  const [showTaskPromptPreview, setShowTaskPromptPreview] = useState<boolean>(false);

  // Keep keyword in sync when modal opens or filterInfo changes
  useEffect(() => {
    if (isOpen) {
      if (filterInfo?.name && (filterInfo?.type === 'search' || filterInfo?.type === 'tag' || filterInfo?.type === 'folder')) {
        setBreakthroughKeyword(filterInfo.name);
      }
    }
  }, [isOpen, filterInfo]);

  const handleToggleBreakthroughAxis = (axis: BreakthroughClassificationAxis) => {
    setBreakthroughAxes((prev) => {
      if (prev.includes(axis)) {
        if (prev.length === 1) return prev; // keep at least one
        return prev.filter((a) => a !== axis);
      }
      return [...prev, axis];
    });
  };

  // Breakthrough custom prompts management
  const [breakthroughPromptData, setBreakthroughPromptData] = useState<StoredBreakthroughPromptData>(() =>
    getStoredBreakthroughPromptData()
  );
  const [selectedBreakthroughPromptId, setSelectedBreakthroughPromptId] = useState<string>(
    () => breakthroughPromptData.activePromptId
  );
  const [isPromptEditorOpen, setIsPromptEditorOpen] = useState<boolean>(false);
  const [isBreakthroughManagerOpen, setIsBreakthroughManagerOpen] = useState<boolean>(false);
  const [draftPromptName, setDraftPromptName] = useState<string>('');
  const [draftPromptContent, setDraftPromptContent] = useState<string>('');
  const [promptEditorToast, setPromptEditorToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Synchronize on modal open
  useEffect(() => {
    if (isOpen) {
      const fresh = getStoredBreakthroughPromptData();
      setBreakthroughPromptData(fresh);
      setSelectedBreakthroughPromptId(fresh.activePromptId);
      const active = fresh.prompts.find((p) => p.id === fresh.activePromptId) || fresh.prompts[0];
      if (active) {
        setDraftPromptName(active.name);
        setDraftPromptContent(active.content);
      }
    }
  }, [isOpen]);

  useEffect(() => {
    const handlePromptsUpdated = () => {
      const fresh = getStoredBreakthroughPromptData();
      setBreakthroughPromptData(fresh);
    };
    window.addEventListener(BREAKTHROUGH_PROMPT_UPDATED_EVENT, handlePromptsUpdated);
    return () => window.removeEventListener(BREAKTHROUGH_PROMPT_UPDATED_EVENT, handlePromptsUpdated);
  }, []);

  const currentBreakthroughPrompt = useMemo(() => {
    return (
      breakthroughPromptData.prompts.find((p) => p.id === selectedBreakthroughPromptId) ||
      breakthroughPromptData.prompts[0]
    );
  }, [breakthroughPromptData, selectedBreakthroughPromptId]);

  // Keep draft in sync when selecting different prompt
  useEffect(() => {
    if (currentBreakthroughPrompt) {
      setDraftPromptName(currentBreakthroughPrompt.name);
      setDraftPromptContent(currentBreakthroughPrompt.content);
    }
  }, [currentBreakthroughPrompt?.id]);

  const isPromptDirty = useMemo(() => {
    if (!currentBreakthroughPrompt) return false;
    return (
      draftPromptName !== currentBreakthroughPrompt.name ||
      draftPromptContent !== currentBreakthroughPrompt.content
    );
  }, [currentBreakthroughPrompt, draftPromptName, draftPromptContent]);

  const handleSelectPrompt = async (id: string) => {
    if (isPromptDirty) {
      if (!await confirmDialog({ message: 'プロンプトに未保存の変更があります。変更を破棄して切り替えますか？', confirmText: '破棄する', danger: true })) {
        return;
      }
    }
    const target = breakthroughPromptData.prompts.find((p) => p.id === id);
    if (target) {
      setSelectedBreakthroughPromptId(id);
      setActiveBreakthroughPromptId(id);
      setDraftPromptName(target.name);
      setDraftPromptContent(target.content);
      setPromptEditorToast(null);
    }
  };

  const handleCreateNewPrompt = async () => {
    if (isPromptDirty) {
      if (!await confirmDialog('未保存の変更があります。保存せずに新規作成に進みますか？')) {
        return;
      }
    }
    const created = createBreakthroughPrompt('カスタム分析プロンプト');
    const fresh = getStoredBreakthroughPromptData();
    setBreakthroughPromptData(fresh);
    setSelectedBreakthroughPromptId(created.id);
    setDraftPromptName(created.name);
    setDraftPromptContent(created.content);
    setIsPromptEditorOpen(true);
    setPromptEditorToast({ type: 'success', message: '新しいプロンプトを作成しました。編集して保存してください。' });
    setTimeout(() => setPromptEditorToast(null), 3000);
  };

  const handleDuplicatePrompt = async () => {
    if (isPromptDirty) {
      if (!await confirmDialog('未保存の変更があります。保存済みの内容で複製しますか？')) {
        return;
      }
    }
    const copy = duplicateBreakthroughPrompt(selectedBreakthroughPromptId);
    const fresh = getStoredBreakthroughPromptData();
    setBreakthroughPromptData(fresh);
    setSelectedBreakthroughPromptId(copy.id);
    setDraftPromptName(copy.name);
    setDraftPromptContent(copy.content);
    setIsPromptEditorOpen(true);
    setPromptEditorToast({ type: 'success', message: `「${copy.name}」として複製しました。` });
    setTimeout(() => setPromptEditorToast(null), 3000);
  };

  const handleSavePrompt = () => {
    if (!draftPromptName.trim()) {
      alert('プロンプト名を入力してください。');
      return;
    }
    try {
      updateBreakthroughPrompt(selectedBreakthroughPromptId, {
        name: draftPromptName.trim(),
        content: draftPromptContent,
      });
      const fresh = getStoredBreakthroughPromptData();
      setBreakthroughPromptData(fresh);
      setPromptEditorToast({ type: 'success', message: 'プロンプトを保存しました！' });
      setTimeout(() => setPromptEditorToast(null), 3000);
    } catch (err: any) {
      setPromptEditorToast({ type: 'error', message: `保存に失敗しました: ${err?.message || err}` });
    }
  };

  const handleRevertPromptChanges = () => {
    if (currentBreakthroughPrompt) {
      setDraftPromptName(currentBreakthroughPrompt.name);
      setDraftPromptContent(currentBreakthroughPrompt.content);
      setPromptEditorToast({ type: 'success', message: '未保存の変更を取り消しました。' });
      setTimeout(() => setPromptEditorToast(null), 2500);
    }
  };

  const handleDeletePrompt = async () => {
    if (currentBreakthroughPrompt.isDefault || currentBreakthroughPrompt.id === DEFAULT_BREAKTHROUGH_PROMPT_ID) {
      alert('標準プロンプトは削除できません。');
      return;
    }
    if (!await confirmDialog({ message: `プロンプト「${currentBreakthroughPrompt.name}」を削除してもよろしいですか？\nこの操作は取り消せません。`, confirmText: '削除する', danger: true })) {
      return;
    }
    try {
      deleteBreakthroughPrompt(selectedBreakthroughPromptId);
      const fresh = getStoredBreakthroughPromptData();
      setBreakthroughPromptData(fresh);
      setSelectedBreakthroughPromptId(fresh.activePromptId);
      setIsPromptEditorOpen(false);
      setPromptEditorToast({ type: 'success', message: 'プロンプトを削除しました。' });
      setTimeout(() => setPromptEditorToast(null), 3000);
    } catch (err: any) {
      alert(`削除に失敗しました: ${err?.message || err}`);
    }
  };

  const handleRestoreDefaultPrompt = async () => {
    if (!await confirmDialog('標準プロンプトを初期デフォルト設定に戻しますか？\n（編集した内容はリセットされます）')) {
      return;
    }
    const restored = resetBreakthroughPromptToDefault();
    const fresh = getStoredBreakthroughPromptData();
    setBreakthroughPromptData(fresh);
    setDraftPromptName(restored.name);
    setDraftPromptContent(restored.content);
    setPromptEditorToast({ type: 'success', message: '標準プロンプトを初期状態に復元しました。' });
    setTimeout(() => setPromptEditorToast(null), 3000);
  };

  // Trigger copy with feedback
  const handleCopyText = async (text: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setCopyToast(`${label} をクリップボードにコピーしました！`);
      setTimeout(() => setCopiedKey(null), 2500);
      setTimeout(() => setCopyToast(null), 3000);
    } catch {
      // Fallback
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedKey(key);
      setCopyToast(`${label} をクリップボードにコピーしました！`);
      setTimeout(() => setCopiedKey(null), 2500);
      setTimeout(() => setCopyToast(null), 3000);
    }
  };

  const handleCopyAiImprovementRequest = () => {
    const text = generateAiImprovementRequestText({
      prompt: currentBreakthroughPrompt,
      mode: breakthroughMode,
      axes: breakthroughAxes,
      keyword: breakthroughKeyword,
    });
    handleCopyText(text, 'ai_improvement_request', 'AI改善依頼文（ChatGPT・Muse用）');
  };

  const handleCopyBreakthroughPrompt = () => {
    handleCopyText(currentBreakthroughPrompt.content, 'breakthrough_prompt_copy', 'プロンプト本文');
  };

  // Compute token statistics
  const stats = useMemo(() => {
    const count = problems.length;
    // Estimate chars: full markdown avg ~ 2500 chars/problem; digest avg ~ 350 chars/problem; jsonl ~ 280 chars/problem
    const estimatedFullChars = count * 2600;
    const estimatedDigestChars = count * 380;
    const estimatedJsonlChars = count * 290;
    const estimatedFullTokens = Math.round(estimatedFullChars / 1.8);
    const estimatedDigestTokens = Math.round(estimatedDigestChars / 1.8);
    const reductionPercent = count > 0 ? Math.round((1 - estimatedDigestChars / estimatedFullChars) * 100) : 0;

    return {
      count,
      estimatedFullChars,
      estimatedDigestChars,
      estimatedJsonlChars,
      estimatedFullTokens,
      estimatedDigestTokens,
      reductionPercent,
    };
  }, [problems]);

  // Chunks calculation
  const chunks = useMemo(() => {
    return chunkProblems(problems, chunkSize);
  }, [problems, chunkSize]);

  // Problem Source Only Selection State
  const [sourceOnlySelectedIds, setSourceOnlySelectedIds] = useState<Set<string>>(() => new Set(problems.map((p) => p.id)));
  const [sourceOnlySearchTerm, setSourceOnlySearchTerm] = useState<string>('');
  const [sourceOnlyFormat, setSourceOnlyFormat] = useState<'text' | 'json' | 'md'>('text');
  const [isProblemPickerExpanded, setIsProblemPickerExpanded] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setSourceOnlySelectedIds(new Set(problems.map((p) => p.id)));
    }
  }, [isOpen, problems]);

  const selectedSourceOnlyProblems = useMemo(() => {
    return problems.filter((p) => sourceOnlySelectedIds.has(p.id));
  }, [problems, sourceOnlySelectedIds]);

  const pickerFilteredProblems = useMemo(() => {
    if (!sourceOnlySearchTerm.trim()) return problems;
    const term = sourceOnlySearchTerm.toLowerCase().trim();
    return problems.filter((p) => {
      const uni = (p.university || '').toLowerCase();
      const title = (p.title || '').toLowerCase();
      const text = (p.problemText || '').toLowerCase();
      return uni.includes(term) || title.includes(term) || text.includes(term);
    });
  }, [problems, sourceOnlySearchTerm]);

  const handleToggleSelectProblem = (id: string) => {
    setSourceOnlySelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleSelectAllSourceOnly = () => {
    setSourceOnlySelectedIds(new Set(problems.map((p) => p.id)));
  };

  const handleDeselectAllSourceOnly = () => {
    setSourceOnlySelectedIds(new Set());
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div
        className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between border-b border-indigo-900/50 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-cyan-500 rounded-xl shadow-inner">
              <Sparkles className="w-5 h-5 text-white animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-extrabold tracking-tight">Google AI Studio 連携・スマート出力</h2>
                <span className="px-2 py-0.5 text-[10px] font-extrabold bg-cyan-400/20 text-cyan-300 border border-cyan-400/30 rounded-full">
                  {stats.count}問 対象
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                AIが100問以上でも軽快に読み取れる最適化フォーマット（軽量ダイジェスト・JSONL・分割・プロンプト一体型）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            aria-label="閉じる"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stats banner */}
        <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-slate-600 font-bold">
              出力対象: <strong className="text-slate-900">{filterInfo.name || '全問統合'}</strong> ({stats.count}問)
            </span>
            <span className="hidden sm:inline-block text-slate-300">|</span>
            <span className="text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md font-bold text-[11px] flex items-center gap-1">
              ⚡ トークン削減率: <strong>約 {stats.reductionPercent}% 削減</strong>
            </span>
          </div>
          <a
            href="https://aistudio.google.com"
            target="_blank"
            rel="noreferrer"
            className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 flex items-center gap-1 underline underline-offset-2"
          >
            Google AI Studio を開く
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>

        {/* Toast alert when copied */}
        {copyToast && (
          <div className="bg-emerald-600 text-white text-xs font-bold px-4 py-2 flex items-center justify-center gap-2 animate-in slide-in-from-top duration-200">
            <CheckCircle2 className="w-4 h-4 text-emerald-200" />
            <span>{copyToast}</span>
          </div>
        )}

        {/* Tab navigation */}
        <div className="flex border-b border-slate-200 bg-slate-100/70 p-1.5 gap-1 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('digest')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'digest'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>案1: 軽量ダイジェスト</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-amber-100 text-amber-800 rounded-full font-bold">
              最軽量
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('problem_source')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'problem_source'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-600" />
            <span>問題文・出典まとめ</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-blue-100 text-blue-800 rounded-full font-bold">
              TXT/JSON/MD
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('chunk')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'chunk'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-cyan-600" />
            <span>案2: チャンク分割</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-cyan-100 text-cyan-800 rounded-full font-bold">
              Part分割
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('jsonl')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'jsonl'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Code2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>案3: JSON形式 (.json / .txt)</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-emerald-100 text-emerald-800 rounded-full font-bold">
              添付対応
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('task_prompt')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ${
              activeTab === 'task_prompt'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
            }`}
          >
            <Terminal className="w-3.5 h-3.5 text-purple-600" />
            <span>案4: プロンプト一体型</span>
            <span className="text-[10px] px-1.5 py-0.2 bg-purple-100 text-purple-800 rounded-full font-bold">
              ワンクリック
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('classic')}
            className={`px-3 py-2 text-xs font-extrabold rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer ml-auto ${
              activeTab === 'classic'
                ? 'bg-white text-slate-800 shadow-xs border border-slate-200'
                : 'text-slate-500 hover:text-slate-800 hover:bg-white/50'
            }`}
          >
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            <span>従来の通常Markdown</span>
          </button>
        </div>

        {/* Body content based on active tab */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB 1: 案1 軽量ダイジェスト */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'digest' && (
            <div className="space-y-4">
              <div className="p-4 bg-amber-50/60 border border-amber-200/80 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-amber-100 text-amber-700 rounded-lg shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-amber-950">
                      AI思考エッセンス・超軽量ダイジェスト（Markdown）
                    </h3>
                    <p className="text-xs text-amber-900/80 leading-relaxed">
                      長文の計算過程や詳細解説、チャット履歴を削ぎ落とし、AIが分析するために不可欠な
                      <strong>「問題文」「思考の突破口（初手）」「分野・大学・弱点マーク」</strong>
                      だけに凝縮。100問でも数万文字（約{stats.estimatedDigestTokens.toLocaleString()}トークン）でAI Studioに一瞬で読み込めます！
                    </p>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const text = generateDigestProblemsMarkdown(problems, folders, filterInfo);
                    handleCopyText(text, 'digest_copy', '軽量ダイジェスト');
                  }}
                  className="py-3 px-3 bg-amber-700 hover:bg-amber-700 text-white rounded-xl font-extrabold text-xs shadow-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                >
                  {copiedKey === 'digest_copy' ? (
                    <>
                      <Check className="w-4 h-4 text-white" />
                      <span>コピー完了！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>📋 クリップボードにコピー</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => downloadDigestProblemsTxt(problems, folders, filterInfo)}
                  className="py-3 px-3 bg-emerald-50 hover:bg-emerald-100/80 text-emerald-900 border border-emerald-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  title="Google AI Studioの添付ファイルに100%対応した.txt形式"
                >
                  <Download className="w-4 h-4 text-emerald-600" />
                  <span>.txt 保存 (AI Studio添付用)</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadDigestProblemsMarkdown(problems, folders, filterInfo)}
                  className="py-3 px-3 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                >
                  <Download className="w-4 h-4 text-amber-600" />
                  <span>.md 保存 (Markdown)</span>
                </button>
              </div>

              {/* Preview Toggle */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPreview(!showPreview)}
                  className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <span>👀 出力プレビュー（抜粋）</span>
                  {showPreview ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {showPreview && (
                  <div className="p-4 bg-slate-950 text-slate-200 font-mono text-xs overflow-x-auto max-h-60 leading-relaxed">
                    <pre>
                      {generateDigestProblemsMarkdown(problems.slice(0, 3), folders, filterInfo)}
                      {problems.length > 3 ? '\n\n...（他 ' + (problems.length - 3) + ' 問続く）' : ''}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB: 問題文・出典まとめ (テキスト / JSON / Markdown) */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'problem_source' && (
            <div className="space-y-4">
              <div className="p-4 bg-blue-50/70 border border-blue-200/90 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-blue-100 text-blue-700 rounded-lg shrink-0">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-blue-950 flex items-center gap-1.5 flex-wrap">
                      <span>問題文と出典（大学名）のみをまとめて出力</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-blue-200 text-blue-900 rounded-full">
                        テキスト / JSON / Markdown 対応
                      </span>
                    </h3>
                    <p className="text-xs text-blue-900/80 leading-relaxed">
                      詳細解説や途中計算、思考プロセスをすべて除外し、純粋な<strong>【問題文】と【出典（大学・模試名）】だけ</strong>を抽出して出力します。
                      自作の演習プリント作成、他AIへの出題テスト用プロンプト、外部ツールへのデータ移送に最適です。
                    </p>
                  </div>
                </div>
              </div>

              {/* Problem Selection Section */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-800">
                      出力対象の問題を選択:
                    </span>
                    <span className="text-xs font-mono font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-md">
                      {selectedSourceOnlyProblems.length} / {problems.length} 問 選択中
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllSourceOnly}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="全問を選択"
                    >
                      <CheckSquare className="w-3.5 h-3.5 text-blue-600" />
                      <span>全選択</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleDeselectAllSourceOnly}
                      className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors"
                      title="全選択を解除"
                    >
                      <Square className="w-3.5 h-3.5 text-slate-500" />
                      <span>全解除</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsProblemPickerExpanded(!isProblemPickerExpanded)}
                      className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors ml-1"
                    >
                      <span>{isProblemPickerExpanded ? 'リストを閉じる' : 'リストから選ぶ'}</span>
                      {isProblemPickerExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>

                {/* Collapsible Problem Checklist */}
                {isProblemPickerExpanded && (
                  <div className="space-y-2 pt-1 border-t border-slate-200 animate-in fade-in duration-150">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                      <input
                        type="text"
                        value={sourceOnlySearchTerm}
                        onChange={(e) => setSourceOnlySearchTerm(e.target.value)}
                        placeholder="大学名や問題タイトルで検索絞り込み..."
                        className="w-full pl-8 pr-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-400"
                      />
                    </div>

                    <div className="max-h-48 overflow-y-auto space-y-1 p-1 bg-white border border-slate-200 rounded-lg divide-y divide-slate-100">
                      {pickerFilteredProblems.map((p, idx) => {
                        const isChecked = sourceOnlySelectedIds.has(p.id);
                        const univ = p.university || '出典未登録';
                        const title = p.title || (p.problemText ? p.problemText.slice(0, 30) : `問題 #${idx + 1}`);

                        return (
                          <label
                            key={p.id}
                            className={`flex items-center gap-2.5 p-2 rounded-md hover:bg-blue-50/60 transition-colors cursor-pointer text-xs ${
                              isChecked ? 'bg-blue-50/30 font-medium' : 'text-slate-500'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleSelectProblem(p.id)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                            />
                            <span className="font-mono text-slate-500 font-bold shrink-0 text-[11px]">
                              #{idx + 1}
                            </span>
                            <span className="font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded text-[11px] shrink-0">
                              {univ}
                            </span>
                            <span className="truncate text-slate-700">
                              {title}
                            </span>
                          </label>
                        );
                      })}
                      {pickerFilteredProblems.length === 0 && (
                        <div className="p-4 text-center text-xs text-slate-500">
                          該当する問題が見つかりませんでした
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Format selection segment */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-xl border border-slate-200">
                <span className="text-xs font-extrabold text-slate-700">
                  出力フォーマット形式を選択:
                </span>
                <div className="inline-flex rounded-lg p-1 bg-slate-200/80 gap-1 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setSourceOnlyFormat('text')}
                    className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                      sourceOnlyFormat === 'text'
                        ? 'bg-white text-blue-900 shadow-xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    📄 テキスト (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceOnlyFormat('json')}
                    className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                      sourceOnlyFormat === 'json'
                        ? 'bg-white text-emerald-900 shadow-xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    💻 JSON (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSourceOnlyFormat('md')}
                    className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                      sourceOnlyFormat === 'md'
                        ? 'bg-white text-purple-900 shadow-xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    📝 Markdown (.md)
                  </button>
                </div>
              </div>

              {/* Action buttons (Copy + Direct Download for txt, json, md) */}
              <div className="space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  {/* Primary copy button */}
                  <button
                    type="button"
                    disabled={selectedSourceOnlyProblems.length === 0}
                    onClick={() => {
                      if (selectedSourceOnlyProblems.length === 0) return;
                      let text = '';
                      let label = '';
                      if (sourceOnlyFormat === 'text') {
                        text = generateProblemSourceOnlyText(selectedSourceOnlyProblems);
                        label = '問題文・出典テキスト';
                      } else if (sourceOnlyFormat === 'json') {
                        text = generateProblemSourceOnlyJson(selectedSourceOnlyProblems);
                        label = '問題文・出典JSON';
                      } else {
                        text = generateProblemSourceOnlyMarkdown(selectedSourceOnlyProblems, filterInfo);
                        label = '問題文・出典Markdown';
                      }
                      handleCopyText(text, 'problem_source_copy', label);
                    }}
                    className="py-3 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl font-extrabold text-xs shadow-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  >
                    {copiedKey === 'problem_source_copy' ? (
                      <>
                        <Check className="w-4 h-4 text-white" />
                        <span>コピー完了！</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        <span>📋 {sourceOnlyFormat.toUpperCase()} をコピー</span>
                      </>
                    )}
                  </button>

                  {/* Text download */}
                  <button
                    type="button"
                    disabled={selectedSourceOnlyProblems.length === 0}
                    onClick={() => downloadProblemSourceOnlyTxt(selectedSourceOnlyProblems, filterInfo)}
                    className="py-3 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                    title="問題文と出典をプレーンテキスト (.txt) でダウンロード"
                  >
                    <Download className="w-4 h-4 text-blue-600" />
                    <span>.txt 保存 (テキスト)</span>
                  </button>

                  {/* JSON download */}
                  <button
                    type="button"
                    disabled={selectedSourceOnlyProblems.length === 0}
                    onClick={() => downloadProblemSourceOnlyJson(selectedSourceOnlyProblems, filterInfo)}
                    className="py-3 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                    title="問題文と出典をJSONファイル (.json) でダウンロード"
                  >
                    <Download className="w-4 h-4 text-emerald-600" />
                    <span>.json 保存 (JSON)</span>
                  </button>

                  {/* Markdown download */}
                  <button
                    type="button"
                    disabled={selectedSourceOnlyProblems.length === 0}
                    onClick={() => downloadProblemSourceOnlyMd(selectedSourceOnlyProblems, filterInfo)}
                    className="py-3 px-3 bg-white hover:bg-slate-50 disabled:opacity-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                    title="問題文と出典をMarkdown (.md) でダウンロード"
                  >
                    <Download className="w-4 h-4 text-purple-600" />
                    <span>.md 保存 (Markdown)</span>
                  </button>
                </div>

                {selectedSourceOnlyProblems.length === 0 && (
                  <p className="text-xs text-rose-600 font-bold text-center">
                    ⚠️ 出力対象の問題が選択されていません。「全選択」またはチェックボックスで問題を選択してください。
                  </p>
                )}
              </div>

              {/* Output Preview */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2 bg-slate-100 text-[11px] font-bold text-slate-700 flex justify-between items-center">
                  <span>
                    出力プレビュー（{sourceOnlyFormat.toUpperCase()}形式・選択中 {selectedSourceOnlyProblems.length}問）
                  </span>
                  <span className="text-[10px] text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                    問題文＋出典のみ
                  </span>
                </div>
                <div className="p-4 bg-slate-950 text-slate-200 font-mono text-xs overflow-x-auto max-h-60 leading-relaxed whitespace-pre-wrap">
                  {selectedSourceOnlyProblems.length > 0 ? (
                    sourceOnlyFormat === 'text'
                      ? generateProblemSourceOnlyText(selectedSourceOnlyProblems)
                      : sourceOnlyFormat === 'json'
                      ? generateProblemSourceOnlyJson(selectedSourceOnlyProblems)
                      : generateProblemSourceOnlyMarkdown(selectedSourceOnlyProblems, filterInfo)
                  ) : (
                    <span className="text-slate-500 italic">（問題が選択されていません）</span>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB 2: 案2 チャンク分割 */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'chunk' && (
            <div className="space-y-4">
              <div className="p-4 bg-cyan-50/60 border border-cyan-200/80 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-cyan-100 text-cyan-700 rounded-lg shrink-0">
                    <Layers className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-cyan-950">
                      自動チャンク分割（Part 1 / Part 2 ... 分割出力）
                    </h3>
                    <p className="text-xs text-cyan-900/80 leading-relaxed">
                      100問を一気に送るとAIの注意力（コンテキスト）が分散しやすくなります。
                      <strong>20〜30問ずつに小分け</strong>
                      して送ることで、1問ごとの精密な指導・分析を確実に引き出せます。
                    </p>
                  </div>
                </div>
              </div>

              {/* Chunk size selector */}
              <div className="flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div className="text-xs font-bold text-slate-700">
                  1Partあたりの問題数:
                  <span className="ml-2 font-extrabold text-indigo-700">{chunkSize} 問</span>
                  <span className="text-slate-500 font-normal ml-1">（全 {chunks.length} パートに分割）</span>
                </div>
                <div className="flex items-center gap-1.5">
                  {[20, 25, 30, 50].map((size) => (
                    <button
                      key={size}
                      type="button"
                      onClick={() => setChunkSize(size)}
                      className={`px-2.5 py-1 text-xs font-extrabold rounded-lg transition-all cursor-pointer ${
                        chunkSize === size
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {size}問
                    </button>
                  ))}
                </div>
              </div>

              {/* Bulk ZIP download */}
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => exportChunkedProblemsZip(problems, folders, filterInfo, chunkSize, 'digest')}
                  className="w-full py-2.5 px-4 bg-cyan-600 hover:bg-cyan-700 text-white rounded-xl font-extrabold text-xs shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                >
                  <Archive className="w-4 h-4 text-cyan-200" />
                  <span>全 {chunks.length} パートをまとめて小分けZIPダウンロード (.zip)</span>
                </button>
                <p className="text-[10.5px] text-slate-500 text-center font-sans">
                  ※ .zip はAI Studioに直接添付できません。PCで解凍して各ファイルをご使用いただくか、下の各Partごとの「コピー」または「.txt」をご利用ください。
                </p>
              </div>

              {/* Chunks List */}
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-slate-700">各パートごとのワンクリックコピー＆個別保存:</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                  {chunks.map((chunk, idx) => {
                    const startNo = idx * chunkSize + 1;
                    const endNo = startNo + chunk.length - 1;
                    const copyKey = `chunk_${idx}`;

                    return (
                      <div
                        key={idx}
                        className="p-3 bg-white border border-slate-200 rounded-xl flex items-center justify-between gap-2 shadow-2xs hover:border-indigo-300 transition-colors"
                      >
                        <div>
                          <div className="text-xs font-extrabold text-slate-900">
                            Part {idx + 1}
                            <span className="text-[11px] font-normal text-slate-500 ml-1.5">
                              (No.{startNo}〜{endNo}・{chunk.length}問)
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            約 {Math.round((chunk.length * 380) / 1.8).toLocaleString()} トークン（快適サイズ）
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              const text = generateDigestProblemsMarkdown(chunk, folders, {
                                ...filterInfo,
                                name: `Part ${idx + 1} (No.${startNo}-${endNo})`,
                              });
                              handleCopyText(text, copyKey, `Part ${idx + 1}`);
                            }}
                            className={`p-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-all cursor-pointer ${
                              copiedKey === copyKey
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                            title={`Part ${idx + 1} をコピー（Ctrl+V貼り付け）`}
                          >
                            {copiedKey === copyKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                            <span className="text-[11px]">{copiedKey === copyKey ? '済' : 'コピー'}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const text = generateDigestProblemsMarkdown(chunk, folders, {
                                ...filterInfo,
                                name: `Part ${idx + 1}`,
                              });
                              triggerFileDownload(text, `問題_Part${idx + 1}_No${startNo}-${endNo}.txt`, 'text/plain;charset=utf-8;');
                            }}
                            className="p-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 rounded-lg text-xs font-bold cursor-pointer border border-emerald-200"
                            title={`Part ${idx + 1} をAI Studio添付対応 .txt で保存`}
                          >
                            <span className="text-[10px] font-extrabold">.txt</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              const text = generateDigestProblemsMarkdown(chunk, folders, {
                                ...filterInfo,
                                name: `Part ${idx + 1}`,
                              });
                              triggerFileDownload(text, `問題_Part${idx + 1}_No${startNo}-${endNo}.md`);
                            }}
                            className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold cursor-pointer"
                            title={`Part ${idx + 1} を .md で保存`} aria-label={`Part ${idx + 1} を .md で保存`}
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB 3: 案3 JSON形式 (.json / .txt / .jsonl) */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'jsonl' && (
            <div className="space-y-4">
              <div className="p-4 bg-emerald-50/60 border border-emerald-200/80 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-emerald-100 text-emerald-700 rounded-lg shrink-0">
                    <Code2 className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-emerald-950 flex items-center gap-1.5 flex-wrap">
                      <span>JSON 構造化データ（AI Studio完全対応）</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-200 text-emerald-900 rounded-full">
                        💡本番戦略・💎抽象化メタ解法ルール収録済
                      </span>
                    </h3>
                    <p className="text-xs text-emerald-900/80 leading-relaxed">
                      AI（Gemini）にとって最もパースしやすく誤認が起きない構造化フォーマットです。
                      各問題に<strong>「本番戦略と突破口：合否を分ける初手の一歩」</strong>(<code>strategyAndBreakthrough</code>) および <strong>「💎 6. 一生モノの武器にする抽象化メタ解法ルール」</strong>(<code>metaSolutionRule</code>) を独立キーとして完全収録しています。
                      <strong>「.json」または「.txt」</strong>でダウンロードすれば、Google AI Studioのファイル添付欄にそのまま100%ドラッグ＆ドロップできます。
                    </p>
                  </div>
                </div>
              </div>

              {/* Action buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => downloadProblemsJson(problems, folders, filterInfo)}
                  className="py-3 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-extrabold text-xs shadow-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  title="Google AI StudioのWeb添付に100%対応した標準JSONファイル"
                >
                  <Download className="w-4 h-4 text-emerald-200" />
                  <span>.json 保存 (AI Studio完全対応)</span>
                </button>

                <button
                  type="button"
                  onClick={() => downloadProblemsJsonlAsTxt(problems, folders, filterInfo)}
                  className="py-3 px-3 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  title="Google AI Studioが受け付けるプレーンテキスト形式（中身は1行1問JSON）"
                >
                  <Download className="w-4 h-4 text-teal-600" />
                  <span>.txt 保存 (テキスト添付用)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = generateProblemsJsonArray(problems, folders, { pretty: true });
                    handleCopyText(text, 'json_copy', 'JSONデータ');
                  }}
                  className="py-3 px-3 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  title="クリップボードにコピーしてAI Studioの入力欄にそのままCtrl+Vで貼り付け"
                >
                  {copiedKey === 'json_copy' ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>コピー完了！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-indigo-600" />
                      <span>📋 JSONをコピー (Ctrl+V用)</span>
                    </>
                  )}
                </button>
              </div>

              {/* Developer option: raw .jsonl */}
              <div className="flex items-center justify-between px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                <span className="text-slate-600 font-sans text-[11px]">
                  ⚙️ 開発・スクリプト連携用（※AI StudioのWeb画面では弾かれます）:
                </span>
                <button
                  type="button"
                  onClick={() => downloadProblemsJsonl(problems, folders, filterInfo)}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                  title=".jsonl形式でダウンロード"
                >
                  <Download className="w-3 h-3 text-slate-500" />
                  <span>.jsonl ファイル保存</span>
                </button>
              </div>

              {/* How to use with Google AI Studio */}
              <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs">
                <span className="font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-indigo-600" />
                  Google AI Studio での最も快適な使い方:
                </span>
                <div className="space-y-2 text-slate-600 leading-relaxed text-[11.5px]">
                  <div className="p-2 bg-emerald-50/70 border border-emerald-200 rounded-lg">
                    <span className="font-extrabold text-emerald-900 block">✨ おすすめ方法 1: ファイル添付する場合</span>
                    <p className="mt-0.5">
                      上の<strong>「.json 保存」</strong>または<strong>「.txt 保存」</strong>をクリックして保存し、
                      <a
                        href="https://aistudio.google.com"
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 font-bold underline inline-flex items-center gap-0.5 mx-1"
                      >
                        Google AI Studio <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                      のチャット欄にドラッグ＆ドロップしてください（※ <code>.jsonl</code> はAI Studioの画面が未対応のため「サポートされていないファイル」となります）。
                    </p>
                  </div>
                  <div className="p-2 bg-indigo-50/70 border border-indigo-200 rounded-lg">
                    <span className="font-extrabold text-indigo-900 block">⚡ おすすめ方法 2: コピー＆ペースト（ファイル不要・最速）</span>
                    <p className="mt-0.5">
                      上の<strong>「📋 JSONをコピー」</strong>を押して、AI Studioの入力欄で <code>Ctrl+V</code>（Macは <code>Cmd+V</code>）を押して送信するだけ！
                    </p>
                  </div>
                </div>
              </div>

              {/* JSON sample preview */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2 bg-slate-100 text-[11px] font-bold text-slate-700 flex justify-between items-center">
                  <span>構造化プレビュー（最初の2問）</span>
                  <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    ✓ detailedAnalysis・strategy・metaSolutionRule 完備
                  </span>
                </div>
                <div className="p-3 bg-slate-950 text-emerald-400 font-mono text-[11px] overflow-x-auto max-h-40 leading-relaxed whitespace-pre">
                  {generateProblemsJsonArray(problems.slice(0, 2), folders, { pretty: true })}
                </div>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB 4: 案4 プロンプト一体型 */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'task_prompt' && (
            <div className="space-y-4">
              <div className="p-4 bg-purple-50/60 border border-purple-200/80 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-purple-100 text-purple-700 rounded-lg shrink-0">
                    <Terminal className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-purple-950">
                      AI分析タスク別・システムプロンプト一体型ワンクリック出力
                    </h3>
                    <p className="text-xs text-purple-900/80 leading-relaxed">
                      AI Studioに送って「何を分析させたいか」を選択するだけ。
                      <strong>最高精度の指示文＋最適化された問題データ</strong>
                      が1つに合体し、1クリックでコピーできます。貼り付けたら即座に極上の回答が得られます！
                    </p>
                  </div>
                </div>
              </div>

              {/* Task presets selector */}
              <div className="space-y-2">
                <label className="text-xs font-extrabold text-slate-700">AIに依頼するタスクを選択:</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(Object.keys(AI_TASK_CONFIGS) as AiTaskType[]).map((tKey) => {
                    const cfg = AI_TASK_CONFIGS[tKey];
                    const isSelected = selectedTask === tKey;

                    return (
                      <div
                        key={tKey}
                        onClick={() => setSelectedTask(tKey)}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          isSelected
                            ? 'bg-purple-50/80 border-purple-400 shadow-2xs ring-1 ring-purple-400'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-slate-900 flex items-center justify-between">
                          <span>{cfg.title}</span>
                          {isSelected && <Check className="w-4 h-4 text-purple-600 shrink-0" />}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-relaxed">
                          {cfg.description}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Dedicated settings UI for 'breakthrough_summary' */}
              {selectedTask === 'breakthrough_summary' && (
                <div className="space-y-4 p-4 bg-gradient-to-br from-amber-50/80 via-orange-50/40 to-amber-50/80 border border-amber-200/90 rounded-2xl shadow-xs animate-in fade-in duration-200">
                  {/* Header */}
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 bg-amber-500 text-white rounded-lg shadow-xs">
                        <Sparkles className="w-4 h-4" />
                      </div>
                      <div>
                        <h4 className="text-xs font-black text-amber-950">
                          体系化チートシート プロンプト管理＆実戦設定
                        </h4>
                        <p className="text-[10.5px] text-amber-800">
                          プロンプトを自由に編集・保存・切り替え。模範解答全計算を省略した軽量5大思考コアと最新設定を自動合成します。
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300">
                      独立プロンプト管理対応
                    </span>
                  </div>

                  {/* Toast notification for prompt operations */}
                  {promptEditorToast && (
                    <div
                      className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2 animate-in slide-in-from-top duration-150 ${
                        promptEditorToast.type === 'success'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border border-rose-200'
                      }`}
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>{promptEditorToast.message}</span>
                    </div>
                  )}

                  {/* ───────────────────────────────────────────────────────────── */}
                  {/* 1. Prompt Selection & Management Bar */}
                  {/* ───────────────────────────────────────────────────────────── */}
                  <div className="p-3.5 bg-white rounded-xl border border-amber-200 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <FileCode className="w-4 h-4 text-amber-600" />
                        <span className="text-xs font-black text-slate-900">使用する分析プロンプト:</span>
                      </div>

                      {/* Prominent Manager & Quick AI Actions */}
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {/* Open Dedicated Manager Modal */}
                        <button
                          type="button"
                          onClick={() => setIsBreakthroughManagerOpen(true)}
                          className="px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white text-xs font-black rounded-lg shadow-xs flex items-center gap-1.5 cursor-pointer transition-all active:scale-98"
                          title="プロンプト管理・AI連携モーダルを開く"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
                          <span>⚙️ プロンプト管理・AI連携</span>
                        </button>

                        {/* Direct 1-Click Copy AI Request (iPad Super Convenient) */}
                        <button
                          type="button"
                          onClick={handleCopyAiImprovementRequest}
                          className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 text-xs font-extrabold rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                          title="ChatGPTやMuseに投げる改善依頼文を一発コピー"
                        >
                          <Bot className="w-3.5 h-3.5 text-purple-600" />
                          <span>🤖 AI改善依頼文をコピー</span>
                        </button>

                        {/* Direct 1-Click Copy Prompt Content */}
                        <button
                          type="button"
                          onClick={handleCopyBreakthroughPrompt}
                          className="px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-800 border border-slate-200 text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer transition-colors shadow-2xs"
                          title="選択中のプロンプト本文をコピー"
                        >
                          <Copy className="w-3.5 h-3.5 text-slate-600" />
                          <span>プロンプトをコピー</span>
                        </button>

                        {/* Quick Inline Editor Toggle */}
                        <button
                          type="button"
                          onClick={() => setIsPromptEditorOpen((prev) => !prev)}
                          className={`px-2.5 py-1.5 text-xs font-bold rounded-lg flex items-center gap-1 cursor-pointer transition-all ${
                            isPromptEditorOpen
                              ? 'bg-amber-600 text-white shadow-xs'
                              : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200'
                          }`}
                          title="簡易インラインエディタを展開"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>{isPromptEditorOpen ? '簡易エディタを閉じる' : '簡易編集'}</span>
                        </button>
                      </div>
                    </div>

                    {/* Prompt Select Dropdown & Info */}
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <select
                          value={selectedBreakthroughPromptId}
                          onChange={(e) => handleSelectPrompt(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-300 rounded-lg text-xs font-extrabold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-amber-400 focus:bg-white cursor-pointer"
                        >
                          {breakthroughPromptData.prompts.map((p) => {
                            const isAi = p.origin?.includes('ChatGPT') || p.origin?.includes('Muse') || p.origin?.includes('AI');
                            const prefix = p.isDefault ? '【標準】' : isAi ? '【AI改善版】' : '【カスタム】';
                            return (
                              <option key={p.id} value={p.id}>
                                {prefix} {p.name}
                              </option>
                            );
                          })}
                        </select>
                        {currentBreakthroughPrompt?.isDefault ? (
                          <span className="shrink-0 text-[10px] font-bold px-2 py-1 bg-amber-100 text-amber-900 border border-amber-300 rounded-md">
                            標準
                          </span>
                        ) : currentBreakthroughPrompt?.origin?.includes('ChatGPT') || currentBreakthroughPrompt?.origin?.includes('Muse') || currentBreakthroughPrompt?.origin?.includes('AI') ? (
                          <span className="shrink-0 text-[10px] font-bold px-2 py-1 bg-purple-100 text-purple-900 border border-purple-200 rounded-md flex items-center gap-1">
                            <Bot className="w-3 h-3 text-purple-600" />
                            <span>AI改善版</span>
                          </span>
                        ) : (
                          <span className="shrink-0 text-[10px] font-bold px-2 py-1 bg-emerald-100 text-emerald-900 border border-emerald-200 rounded-md">
                            カスタム
                          </span>
                        )}
                      </div>

                      {/* Origin & Memo subtitle */}
                      {(currentBreakthroughPrompt?.origin || currentBreakthroughPrompt?.memo) && (
                        <div className="flex items-center gap-2 text-[11px] text-slate-500 pl-1 flex-wrap">
                          {currentBreakthroughPrompt.origin && (
                            <span className="font-semibold text-slate-700">
                              由来: {currentBreakthroughPrompt.origin}
                            </span>
                          )}
                          {currentBreakthroughPrompt.memo && (
                            <span>
                              | メモ: <span className="text-slate-800">{currentBreakthroughPrompt.memo}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* ───────────────────────────────────────────────────────────── */}
                  {/* 2. Full-featured Text Editor (when open) */}
                  {/* ───────────────────────────────────────────────────────────── */}
                  {isPromptEditorOpen && (
                    <div className="p-3.5 bg-white rounded-xl border-2 border-amber-400/80 shadow-md space-y-3 animate-in fade-in slide-in-from-top-2 duration-150">
                      {/* Name & dirty status */}
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex-1 min-w-[200px]">
                          <label className="text-[11px] font-extrabold text-slate-700 block mb-1">
                            プロンプト名:
                          </label>
                          <input
                            type="text"
                            value={draftPromptName}
                            onChange={(e) => setDraftPromptName(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs font-bold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-amber-400 focus:bg-white"
                            placeholder="プロンプト名を入力"
                          />
                        </div>
                        <div className="flex items-center gap-2 pt-4 sm:pt-0">
                          {isPromptDirty ? (
                            <span className="text-[11px] font-extrabold text-amber-700 bg-amber-50 border border-amber-300 px-2.5 py-1 rounded-md flex items-center gap-1 animate-pulse">
                              <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                              <span>未保存の変更あり</span>
                            </span>
                          ) : (
                            <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md flex items-center gap-1">
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                              <span>保存済み</span>
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Helper notice */}
                      <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-[11px] text-slate-600 leading-relaxed space-y-1">
                        <div className="font-extrabold text-slate-800 flex items-center gap-1">
                          <Info className="w-3.5 h-3.5 text-amber-600" />
                          <span>動的プレースホルダー（生成時に最新の設定が自動挿入されます）:</span>
                        </div>
                        <p className="text-[10.5px]">
                          • <code>&#123;&#123;ANALYSIS_CONFIG&#125;&#125;</code>: 検索テーマ・分析モード・分類軸の指定ブロック（※省略された場合も自動挿入されます）<br />
                          • <code>&#123;&#123;COUNT&#125;&#125;</code>: 対象問題数（全{problems.length}問） | <code>&#123;&#123;AXES_SHORT&#125;&#125;</code>: 選択中の分類軸名
                        </p>
                      </div>

                      {/* Content textarea */}
                      <div className="space-y-1">
                        <div className="flex justify-between items-center text-[10.5px] text-slate-500 font-bold px-1">
                          <span>プロンプト本文（Markdown・指示文エディタ）:</span>
                          <span>文字数: {draftPromptContent.length.toLocaleString()} 字</span>
                        </div>
                        <textarea
                          value={draftPromptContent}
                          onChange={(e) => setDraftPromptContent(e.target.value)}
                          rows={14}
                          className="w-full p-3 font-mono text-xs text-slate-800 bg-slate-950 text-slate-100 rounded-xl border border-slate-800 focus:outline-hidden focus:ring-2 focus:ring-amber-400 leading-relaxed resize-y selection:bg-amber-500 selection:text-white"
                          placeholder="プロンプト本文を入力してください..."
                        />
                      </div>

                      {/* Editor Action Buttons */}
                      <div className="flex items-center justify-between flex-wrap gap-2 pt-1 border-t border-slate-100">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleSavePrompt}
                            disabled={!isPromptDirty}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-lg text-xs font-black shadow-xs flex items-center gap-1.5 cursor-pointer transition-all active:scale-98"
                          >
                            <Save className="w-4 h-4 text-emerald-200" />
                            <span>変更を保存する</span>
                          </button>

                          {isPromptDirty && (
                            <button
                              type="button"
                              onClick={handleRevertPromptChanges}
                              className="px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-extrabold cursor-pointer transition-colors"
                            >
                              変更を取り消す
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={async () => {
                            if (isPromptDirty && !await confirmDialog('未保存の変更があります。保存せずにエディタを閉じますか？')) {
                              return;
                            }
                            setIsPromptEditorOpen(false);
                          }}
                          className="px-3 py-1.5 text-xs font-extrabold text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          ✕ エディタを閉じる
                        </button>
                      </div>
                    </div>
                  )}

                  {/* ───────────────────────────────────────────────────────────── */}
                  {/* 3. Dynamic Analysis Settings (Mode A/B, Keywords, Axes) */}
                  {/* ───────────────────────────────────────────────────────────── */}
                  {/* Mode Selector */}
                  <div className="space-y-1.5 pt-0.5">
                    <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-amber-600" />
                      <span>分析モードの選択:</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {/* Mode A */}
                      <div
                        onClick={() => setBreakthroughMode('theme')}
                        className={`p-3 rounded-xl border transition-all cursor-pointer ${
                          breakthroughMode === 'theme'
                            ? 'bg-white border-amber-500 ring-2 ring-amber-400 shadow-xs'
                            : 'bg-white/80 border-amber-200 hover:bg-white hover:border-amber-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                            🎯 モードA: 検索テーマ攻略型
                          </span>
                          <span className="text-[10px] font-extrabold px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded border border-amber-200">
                            推奨・デフォルト
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          検索キーワードを中心に据え、周辺技法・前処理・別解シフト・判断基準を入試本番で使える形に体系化。
                        </p>
                      </div>

                      {/* Mode B */}
                      <div
                        onClick={() => setBreakthroughMode('discovery')}
                        className={`p-3 rounded-xl border transition-all cursor-pointer ${
                          breakthroughMode === 'discovery'
                            ? 'bg-white border-amber-500 ring-2 ring-amber-400 shadow-xs'
                            : 'bg-white/80 border-amber-200 hover:bg-white hover:border-amber-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                            🌐 モードB: 技法体系発掘型
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                          キーワードに縛られず、抽出された問題群全体から背後に潜む技法体系・横断共通項・反復構造を発掘。
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Search Keyword Input (Shown for Mode A) */}
                  {breakthroughMode === 'theme' && (
                    <div className="p-3 bg-white rounded-xl border border-amber-200 space-y-1.5 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between flex-wrap gap-1">
                        <label className="text-[11.5px] font-extrabold text-slate-800 flex items-center gap-1">
                          <Search className="w-3.5 h-3.5 text-amber-600" />
                          <span>中心となる検索テーマ・キーワード:</span>
                        </label>
                        {filterInfo?.type === 'search' && filterInfo.name && (
                          <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            検索ワード「{filterInfo.name}」を自動反映中
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <input
                          type="text"
                          value={breakthroughKeyword}
                          onChange={(e) => setBreakthroughKeyword(e.target.value)}
                          placeholder="例: はさみうち、存在条件、対称性、区分求積法、整数論 など"
                          className="w-full px-3 py-2 text-xs font-bold text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-amber-400 focus:bg-white transition-all pr-12"
                        />
                        {breakthroughKeyword && (
                          <button
                            type="button"
                            onClick={() => setBreakthroughKeyword('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 text-slate-500 hover:text-slate-600 text-[10px] font-bold bg-slate-200/60 rounded"
                          >
                            クリア
                          </button>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-500">
                        {breakthroughKeyword.trim()
                          ? `「${breakthroughKeyword.trim()}」を中心軸として、周辺技法や発動条件・前処理を網羅的に分析します。`
                          : '※キーワードが空欄の場合は、問題群から最頻出テーマをAIが自律特定して分析します。'}
                      </p>
                    </div>
                  )}

                  {/* Classification Axes Selector */}
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1">
                        <Compass className="w-3.5 h-3.5 text-amber-600" />
                        <span>重視する分類軸（複数選択可）:</span>
                      </label>
                      <span className="text-[10px] text-slate-500 font-bold">
                        デフォルト: 技法別＋思考過程別
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          'technique',
                          'thought_process',
                          'solution',
                          'field',
                          'university',
                        ] as BreakthroughClassificationAxis[]
                      ).map((axis) => {
                        const isSelected = breakthroughAxes.includes(axis);
                        return (
                          <button
                            key={axis}
                            type="button"
                            onClick={() => handleToggleBreakthroughAxis(axis)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1.5 transition-all cursor-pointer ${
                              isSelected
                                ? 'bg-amber-600 text-white shadow-xs'
                                : 'bg-white text-slate-700 border border-amber-200 hover:bg-amber-100/50'
                            }`}
                            title={BREAKTHROUGH_AXIS_LABELS[axis]}
                          >
                            {isSelected ? (
                              <Check className="w-3.5 h-3.5 text-white" />
                            ) : (
                              <span className="w-3.5 h-3.5 rounded-xs border border-slate-300 inline-block" />
                            )}
                            <span>{BREAKTHROUGH_AXIS_SHORT_LABELS[axis]}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Four Criteria and Origin Distinction Banner */}
                  <div className="p-2.5 bg-white/95 border border-amber-200/90 rounded-xl space-y-1 text-[11px] text-slate-700 leading-relaxed">
                    <div className="flex items-center gap-1.5 font-extrabold text-amber-950">
                      <Info className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      <span>技法の重要度判定ルール（4大基準）＆ 情報の峻別:</span>
                    </div>
                    <div className="text-[10.5px] text-slate-600 pl-5 space-y-0.5">
                      <p>
                        • <strong>4大重要度基準</strong>: 出現頻度ではなく【突破力】【汎用性】【判断価値】【接続性】で重み付け
                      </p>
                      <p>
                        • <strong>情報の峻別</strong>: 登録問題に基づく内容は【登録問題由来】、AIが補完した内容は【AI補足】と明記
                      </p>
                      <p>
                        • <strong>5大セクション出力</strong>: ①技法の体系図 ②実戦攻略 ③実戦例 ④本番判断フロー ⑤直前チェックリスト
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Custom prompt textarea if 'custom' is selected */}
              {selectedTask === 'custom' && (
                <div className="space-y-1.5 animate-in fade-in duration-150">
                  <label className="text-xs font-bold text-slate-700">AIへの自由な指示文を入力:</label>
                  <textarea
                    value={customPrompt}
                    onChange={(e) => setCustomPrompt(e.target.value)}
                    placeholder="例: この問題リストから、解法に背理法や対偶を用いる問題をピックアップし、その理由を解説してください。"
                    className="w-full h-24 p-3 bg-white border border-slate-300 rounded-xl text-xs font-sans text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-purple-400 leading-relaxed"
                  />
                </div>
              )}

              {/* Data format choice */}
              <div className="flex items-center justify-between bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
                <span className="font-bold text-slate-700">データ埋め込み形式:</span>
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-700">
                    <input
                      type="radio"
                      name="promptFormat"
                      checked={promptFormat === 'jsonl'}
                      onChange={() => setPromptFormat('jsonl')}
                      className="text-purple-600"
                    />
                    <span>JSONL形式（AI解釈精度 最大）</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-700 ml-2">
                    <input
                      type="radio"
                      name="promptFormat"
                      checked={promptFormat === 'digest'}
                      onChange={() => setPromptFormat('digest')}
                      className="text-purple-600"
                    />
                    <span>軽量Markdown形式</span>
                  </label>
                </div>
              </div>

              {/* Toggle Prompt Preview Button */}
              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={() => setShowTaskPromptPreview((prev) => !prev)}
                  className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer transition-colors"
                >
                  {showTaskPromptPreview ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5 text-indigo-600" />}
                  <span>{showTaskPromptPreview ? '指示プロンプトのプレビューを閉じる' : '生成される指示プロンプトのプレビューを確認'}</span>
                </button>
                <span className="text-[10px] text-slate-500">
                  {selectedTask === 'breakthrough_summary'
                    ? `適用中: ${currentBreakthroughPrompt?.name || '標準プロンプト'}`
                    : 'プリセットプロンプト'}
                </span>
              </div>

              {/* Expandable Prompt Preview */}
              {showTaskPromptPreview && (
                <div className="border border-slate-200 rounded-xl overflow-hidden animate-in fade-in duration-150">
                  <div className="px-3 py-1.5 bg-slate-100 text-[10.5px] font-extrabold text-slate-700 flex justify-between items-center">
                    <span>AI Studio宛 指示プロンプト（System Promptプレビュー）</span>
                    <span className="text-[10px] text-indigo-700 font-bold bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                      {selectedTask === 'breakthrough_summary'
                        ? `プロンプト: ${currentBreakthroughPrompt?.name} | モード: ${breakthroughMode === 'theme' ? '検索テーマ攻略' : '技法発掘'}`
                        : AI_TASK_CONFIGS[selectedTask]?.shortLabel}
                    </span>
                  </div>
                  <div className="p-3 bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-52 leading-relaxed whitespace-pre-wrap">
                    {generateAiStudioPromptPackage(
                      selectedTask,
                      problems,
                      folders,
                      promptFormat,
                      {
                        customPrompt,
                        breakthroughMode,
                        classificationAxes: breakthroughAxes,
                        searchKeyword: breakthroughKeyword,
                        breakthroughPromptId: selectedBreakthroughPromptId,
                        breakthroughPromptContent: isPromptEditorOpen ? draftPromptContent : currentBreakthroughPrompt?.content,
                      }
                    ).split('================================================================================\n📚')[0]}
                  </div>
                </div>
              )}

              {/* Copy prompt package & download buttons */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const text = generateAiStudioPromptPackage(
                      selectedTask,
                      problems,
                      folders,
                      promptFormat,
                      {
                        customPrompt,
                        breakthroughMode,
                        classificationAxes: breakthroughAxes,
                        searchKeyword: breakthroughKeyword,
                        breakthroughPromptId: selectedBreakthroughPromptId,
                        breakthroughPromptContent: isPromptEditorOpen ? draftPromptContent : currentBreakthroughPrompt?.content,
                      }
                    );
                    if (selectedTask === 'sop_note') setPendingSopReturn(breakthroughKeyword || filterInfo?.name || '');
                    handleCopyText(text, 'task_copy', 'プロンプト＋データセット');
                  }}
                  className="sm:col-span-2 py-3 px-4 bg-purple-600 hover:bg-purple-700 text-white rounded-xl font-extrabold text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                >
                  {copiedKey === 'task_copy' ? (
                    <>
                      <Check className="w-4 h-4 text-purple-200" />
                      <span>コピー完了！ AI StudioにそのままCtrl+Vで貼り付けてください</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-amber-300" />
                      <span>【指示文＋全{stats.count}問】を1クリックでコピー (Ctrl+V用)</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = generateAiStudioPromptPackage(
                      selectedTask,
                      problems,
                      folders,
                      promptFormat,
                      {
                        customPrompt,
                        breakthroughMode,
                        classificationAxes: breakthroughAxes,
                        searchKeyword: breakthroughKeyword,
                        breakthroughPromptId: selectedBreakthroughPromptId,
                        breakthroughPromptContent: isPromptEditorOpen ? draftPromptContent : currentBreakthroughPrompt?.content,
                      }
                    );
                    if (selectedTask === 'sop_note') setPendingSopReturn(breakthroughKeyword || filterInfo?.name || '');
                    const cfg = AI_TASK_CONFIGS[selectedTask] || AI_TASK_CONFIGS.weakness_analysis;
                    triggerFileDownload(text, `AI分析_${cfg.shortLabel}_全${problems.length}問.txt`, 'text/plain;charset=utf-8;');
                  }}
                  className="py-3 px-3 bg-purple-50 hover:bg-purple-100 text-purple-900 border border-purple-200 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-1.5 cursor-pointer transition-all active:scale-98"
                  title="Google AI Studioのファイル添付に100%対応した.txt形式で保存"
                >
                  <Download className="w-4 h-4 text-purple-600" />
                  <span>.txt 保存 (AI Studio添付用)</span>
                </button>
              </div>
            </div>
          )}

          {/* ───────────────────────────────────────────────────────────── */}
          {/* TAB 5: 従来の通常Markdown（完全アーカイブ） */}
          {/* ───────────────────────────────────────────────────────────── */}
          {activeTab === 'classic' && (
            <div className="space-y-4">
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="flex items-start gap-3">
                  <div className="p-2 bg-slate-200 text-slate-700 rounded-lg shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-slate-900">従来の通常Markdown（完全詳細版）</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      問題文・思考の突破口だけでなく、詳細な途中計算やAI対話履歴も含めた完全なMarkdownです。
                      問題数が数問〜十数問程度の場合や、完全バックアップを保管したい場合に適しています。
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => downloadFilteredProblemsMarkdown(problems, folders, filterInfo)}
                  className="py-3 px-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-extrabold text-xs shadow-xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                >
                  <Download className="w-4 h-4 text-slate-300" />
                  <span>通常Markdown (.md) をダウンロード</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const text = generateFilteredProblemsMarkdown(problems, folders, filterInfo);
                    handleCopyText(text, 'classic_copy', '通常Markdown');
                  }}
                  className="py-3 px-4 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 rounded-xl font-extrabold text-xs shadow-2xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-98"
                >
                  {copiedKey === 'classic_copy' ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600" />
                      <span>コピー完了！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>通常Markdownをクリップボードにコピー</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs shrink-0">
          <span className="text-slate-500 font-sans">
            💡 Google AI Studio / Gemini 1.5 Pro / Flash での読み込みに最適化されています
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-lg cursor-pointer transition-colors"
          >
            閉じる
          </button>
        </div>
      </div>

      {/* Breakthrough Dedicated Prompt Manager & AI Collaboration Modal */}
      <BreakthroughPromptManagerModal
        isOpen={isBreakthroughManagerOpen}
        onClose={() => setIsBreakthroughManagerOpen(false)}
        initialPromptId={selectedBreakthroughPromptId}
        analysisMode={breakthroughMode}
        classificationAxes={breakthroughAxes}
        searchKeyword={breakthroughKeyword}
        problemCount={problems.length}
        onSelectPrompt={(id) => {
          setSelectedBreakthroughPromptId(id);
          const fresh = getStoredBreakthroughPromptData();
          setBreakthroughPromptData(fresh);
        }}
        onNotify={(msg) => {
          setCopyToast(msg);
          setTimeout(() => setCopyToast(null), 3000);
        }}
      />
    </div>
  );
};

