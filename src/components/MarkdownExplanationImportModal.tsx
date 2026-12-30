/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  X, 
  FileText, 
  ClipboardPaste, 
  Eye, 
  Edit3, 
  Columns, 
  CheckCircle2, 
  AlertTriangle, 
  Sparkles, 
  RotateCcw,
  BookOpen,
  HelpCircle,
  Check,
  Info,
  Copy,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Plus,
  School,
  Tag,
  Folder,
  ArrowRight,
  Settings,
  Bot,
  Upload,
  Files,
  FolderArchive,
  Layers,
  AlertCircle,
  CheckCheck,
  Trash2,
  FileCode,
  CheckSquare,
  Square
} from 'lucide-react';
import JSZip from 'jszip';
import { MathProblem, ProblemFolder } from '../types';
import { RenderMarkdown } from '../lib/math';
import {
  extractEffectiveProblemText,
  extractEffectiveBreakthroughPoint,
  extractEffectiveStrategyAndBreakthrough,
  extractEffectiveMetaSolutionRule
} from '../lib/problemUtils';
import { 
  generateHokudaiMarkdownAiPrompt, 
  PromptInputType 
} from '../lib/externalAiPromptUtils';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import MultiSelectTagPicker from './MultiSelectTagPicker';
import MultiSelectFolderPicker from './MultiSelectFolderPicker';
import { ExplanationApiGeneratePanel } from './ExplanationApiGeneratePanel';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';
import { SourcePicker } from './SourcePicker';
import { getLastUsedImportFolderIds, saveLastUsedImportFolderIds } from '../lib/folderStorage';
import {
  BatchImportItem,
  cleanPastedMarkdown,
  isBatchItemEdited,
  normalizeProblemText,
  parseBatchMarkdownFile,
} from '../lib/batchMarkdownImport';

export { isBatchItemEdited, normalizeProblemText, parseBatchMarkdownFile };
export type { BatchImportItem };

export interface MarkdownExplanationImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  problem?: MathProblem | null;
  activeProblem?: MathProblem | null;
  problems?: MathProblem[];
  folders?: ProblemFolder[];
  tags?: string[];
  sources?: string[];
  initialMode?: 'update' | 'new' | 'batch';
  onOpenSourceManagement?: () => void;
  onOpenPromptEditor?: () => void;
  /** API生成した解説を取り込み箱へ積む（v295） */
  onAddExplanationInboxItem?: (item: MuseExplanationInboxItem) => void;
  onSaveExplanation: (problemId: string, updatedFields: Partial<MathProblem>) => Promise<boolean | void> | boolean | void;
  onCreateNewProblem?: (data: {
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderIds?: string[];
    analysisResult: string;
    breakthroughPoint?: string;
    strategyAndBreakthrough?: string;
    metaSolutionRule?: string;
  }) => Promise<MathProblem | void> | MathProblem | void;
  onBatchCreateNewProblems?: (items: Array<{
    title: string;
    university: string;
    field: string;
    problemText: string;
    folderIds?: string[];
    analysisResult: string;
    breakthroughPoint?: string;
    strategyAndBreakthrough?: string;
    metaSolutionRule?: string;
  }>) => Promise<{
    successCount: number;
    failedCount: number;
    errors?: Array<{ title: string; reason: string }>;
  }>;
  onBatchUpdateExistingProblems?: (items: Array<{
    problemId: string;
    title: string;
    analysisResult: string;
    breakthroughPoint?: string;
    strategyAndBreakthrough?: string;
    metaSolutionRule?: string;
  }>) => Promise<{
    successCount: number;
    failedCount: number;
    errors?: Array<{ title: string; reason: string }>;
  }>;
  onPushToCloud?: () => Promise<boolean>;
}

/**
 * Extracts metadata (title, university/source, tags/field, folder) from Markdown header or YAML frontmatter
 */
export function extractMetadataFromMarkdown(rawText: string): {
  title?: string;
  university?: string;
  tags?: string[];
  folderNames?: string[];
} {
  const result: {
    title?: string;
    university?: string;
    tags?: string[];
    folderNames?: string[];
  } = {};

  if (!rawText) return result;

  // 1. Check YAML frontmatter: ^---\s*\n([\s\S]*?)\n---
  const frontmatterMatch = rawText.match(/^---\s*\n([\s\S]*?)\n---/);
  if (frontmatterMatch) {
    const yaml = frontmatterMatch[1];
    const lines = yaml.split('\n');
    for (const line of lines) {
      const kvMatch = line.match(/^([a-zA-Z0-9_\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff]+)\s*[:：]\s*(.*)$/);
      if (kvMatch) {
        const key = kvMatch[1].trim().toLowerCase();
        const val = kvMatch[2].trim().replace(/^['"](.*)['"]$/, '$1');

        if (['title', 'タイトル', '題名', '問題名'].includes(key) && val) {
          result.title = val;
        } else if (['university', 'source', '出典', '大学名', '大学', '出題校', 'exam'].includes(key) && val) {
          result.university = val;
        } else if (['field', 'fields', 'tag', 'tags', '分野', '単元', 'カテゴリー'].includes(key) && val) {
          result.tags = parseProblemFields(val);
        } else if (['folder', 'folders', 'フォルダ'].includes(key) && val) {
          result.folderNames = val.split(/[,，、\r\n]+/).map((s) => s.trim()).filter(Boolean);
        }
      }
    }
  }

  // 2. Check inline markdown metadata headers if not found in frontmatter
  if (!result.title) {
    const titleMatch = rawText.match(/(?:^|\n)(?:【(?:タイトル|問題名)】|タイトル|Title)\s*[:：]\s*([^\n]+)/i);
    if (titleMatch && titleMatch[1]) {
      result.title = titleMatch[1].trim();
    }
  }

  if (!result.university) {
    const univMatch = rawText.match(/(?:^|\n)(?:【(?:出典|大学名|出題校)】|出典|大学名|出題校|University|Source)\s*[:：]\s*([^\n]+)/i);
    if (univMatch && univMatch[1]) {
      result.university = univMatch[1].trim();
    } else {
      // Look for patterns like "（2024年 北海道大学 理系）" or "【北海道大学 2024年 第3問】"
      const parenthesizedUniv = rawText.match(/[（(【]([0-9０-９]{4}年?\s*)?([^\n)）】]{2,20}(?:大学|大|高校|模試|共通テスト|センター試験)[^\n)）】]*)[)）】]/);
      if (parenthesizedUniv && parenthesizedUniv[2]) {
        result.university = (parenthesizedUniv[1] || '') + parenthesizedUniv[2].trim();
      }
    }
  }

  if (!result.tags || result.tags.length === 0) {
    const tagMatch = rawText.match(/(?:^|\n)(?:【(?:分野|単元|タグ|理科単元)】|分野|単元|タグ|Field|Tags|Category)\s*[:：]\s*([^\n]+)/i);
    if (tagMatch && tagMatch[1]) {
      result.tags = parseProblemFields(tagMatch[1]);
    }
  }

  if (!result.folderNames || result.folderNames.length === 0) {
    const folderMatch = rawText.match(/(?:^|\n)(?:【(?:フォルダ|保存先フォルダ)】|フォルダ|Folder)\s*[:：]\s*([^\n]+)/i);
    if (folderMatch && folderMatch[1]) {
      result.folderNames = folderMatch[1].split(/[,，、\r\n]+/).map((s) => s.trim()).filter(Boolean);
    }
  }

  return result;
}

/**
 * Checks for the presence of the standard 6 sections in the pasted Markdown
 */
function analyzeMarkdownSections(text: string) {
  const t = text || '';
  return {
    hasSection1: /(?:###|##|\*\*)\s*[^\n]*(?:1\.\s*|問題の再掲|問題文)/i.test(t),
    hasSection2: /(?:###|##|\*\*)\s*[^\n]*(?:2\.\s*|突破口|ここさえ|合否を分ける初手|本番戦略)/i.test(t),
    hasSection3: /(?:###|##|\*\*)\s*[^\n]*(?:3\.\s*|独り言|賢い人はどう考えるか|思考プロセス|徹底解説)/i.test(t),
    hasSection4: /(?:###|##|\*\*)\s*[^\n]*(?:4\.\s*|別解)/i.test(t),
    hasSection5: /(?:###|##|\*\*)\s*[^\n]*(?:5\.\s*|模範解答)/i.test(t),
    hasSection6: /(?:###|##|\*\*)\s*[^\n]*(?:6\.\s*|抽象化|メタ解法|一生モノの武器|大原則|鉄則|普遍的)/i.test(t),
  };
}

/**
 * Splits markdown text into natural chapters/sections (based on "### ")
 * or safe paragraph chunks if no headers are present.
 * Never cuts across math delimiters ($$...$$, \begin{...}...\end{...}).
 */
function splitMarkdownIntoProgressiveChunks(text: string): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  const chunks: string[] = [];
  let currentLines: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isHeader = line.trim().startsWith('### ');

    if (isHeader && currentLines.length > 0) {
      chunks.push(currentLines.join('\n'));
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }

  if (currentLines.length > 0) {
    chunks.push(currentLines.join('\n'));
  }

  // Fallback: If no "### " headings exist, but the text is long (> 50 lines),
  // split on empty lines between paragraphs avoiding splitting inside math/code blocks
  if (chunks.length <= 1 && lines.length > 50) {
    const paragraphChunks: string[] = [];
    let currentParagraphLines: string[] = [];
    let inMath = false;
    let inCode = false;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed.startsWith('```')) {
        inCode = !inCode;
      }
      if (trimmed.startsWith('$$') && !(trimmed.length >= 4 && trimmed.endsWith('$$'))) {
        inMath = !inMath;
      } else if (trimmed.startsWith('\\begin{')) {
        inMath = true;
      } else if (trimmed.includes('\\end{')) {
        inMath = false;
      }

      currentParagraphLines.push(line);

      if (!inMath && !inCode && trimmed === '' && currentParagraphLines.length >= 25) {
        paragraphChunks.push(currentParagraphLines.join('\n'));
        currentParagraphLines = [];
      }
    }

    if (currentParagraphLines.length > 0) {
      paragraphChunks.push(currentParagraphLines.join('\n'));
    }

    if (paragraphChunks.length > 1) {
      return paragraphChunks;
    }
  }

  return chunks.length > 0 ? chunks : [text];
}

/**
 * Progressive Markdown renderer that renders sections chunk-by-chunk across animation frames,
 * preventing long main-thread freeze while preserving 100% of KaTeX math accuracy and styling.
 */
const ProgressiveMarkdownPreview: React.FC<{
  text: string;
  isUpdating?: boolean;
}> = React.memo(({ text, isUpdating }) => {
  const chunks = useMemo(() => splitMarkdownIntoProgressiveChunks(text), [text]);
  const [visibleCount, setVisibleCount] = useState<number>(1);

  // Reset to first chunk whenever text changes
  useEffect(() => {
    setVisibleCount(1);
  }, [text]);

  // Incrementally render next chunks with a browser yield (setTimeout 16ms)
  useEffect(() => {
    if (visibleCount < chunks.length) {
      const timer = setTimeout(() => {
        setVisibleCount((prev) => Math.min(prev + 1, chunks.length));
      }, 16);
      return () => clearTimeout(timer);
    }
  }, [visibleCount, chunks.length]);

  const isRenderingProgressive = visibleCount < chunks.length;

  return (
    <div className={`space-y-2 transition-opacity duration-200 ${isUpdating ? 'opacity-60' : 'opacity-100'}`}>
      {chunks.slice(0, visibleCount).map((chunk, idx) => (
        <div key={idx} className="progressive-markdown-chunk">
          <RenderMarkdown text={chunk} />
        </div>
      ))}

      {isRenderingProgressive && (
        <div className="py-2.5 px-3 bg-blue-50/80 rounded-xl border border-blue-200/80 flex items-center justify-between text-xs text-blue-700 font-bold my-2 shadow-2xs">
          <div className="flex items-center gap-2">
            <div className="w-3.5 h-3.5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin shrink-0" />
            <span>数式を順次描画中 ({visibleCount} / {chunks.length} 章)...</span>
          </div>
          <span className="text-[11px] text-blue-600/70 font-mono">
            入力・保存はいつでも可能です
          </span>
        </div>
      )}
    </div>
  );
});

export const MarkdownExplanationImportModal: React.FC<MarkdownExplanationImportModalProps> = ({
  isOpen,
  onClose,
  problem,
  activeProblem,
  problems = [],
  folders = [],
  tags = [],
  sources = [],
  initialMode = 'update',
  onOpenSourceManagement,
  onOpenPromptEditor,
  onAddExplanationInboxItem,
  onSaveExplanation,
  onCreateNewProblem,
  onBatchCreateNewProblems,
  onBatchUpdateExistingProblems,
  onPushToCloud,
}) => {
  // Listen for custom prompt updates across components
  const [promptVersion, setPromptVersion] = useState(0);
  useEffect(() => {
    const handlePromptUpdated = () => setPromptVersion((v) => v + 1);
    window.addEventListener('science_ai_prompt_updated', handlePromptUpdated);
    return () => window.removeEventListener('science_ai_prompt_updated', handlePromptUpdated);
  }, []);

  // Determine effective active/target problem
  const effectiveActiveProblem = activeProblem || problem || null;

  // Mode: 'update' (既存問題への解説登録・更新), 'new' (Markdownからの新規問題登録), or 'batch' (AI一括取り込み)
  const [mode, setMode] = useState<'update' | 'new' | 'batch'>('update');

  // Selected target problem ID in update mode
  const [selectedProblemId, setSelectedProblemId] = useState<string>('');
  const [showProblemSelector, setShowProblemSelector] = useState(false);

  // Markdown Editor States
  const [markdownInput, setMarkdownInput] = useState('');
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('edit');
  const [previewText, setPreviewText] = useState('');
  const [isUpdatingPreview, setIsUpdatingPreview] = useState(false);
  const [showCurrentExplanation, setShowCurrentExplanation] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedSuccess, setCopiedSuccess] = useState(false);
  const [fileLoadedSuccess, setFileLoadedSuccess] = useState(false);
  const [fileLoadedMessage, setFileLoadedMessage] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Batch Import States
  const [batchItems, setBatchItems] = useState<BatchImportItem[]>([]);
  const [isReadingBatch, setIsReadingBatch] = useState(false);
  const [batchReadError, setBatchReadError] = useState<string | null>(null);
  const [batchFilter, setBatchFilter] = useState<'all' | 'valid' | 'text_duplicate' | 'warning' | 'invalid'>('all');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [isRegisteringBatch, setIsRegisteringBatch] = useState(false);
  const [batchRegisterProgress, setBatchRegisterProgress] = useState<{ current: number; total: number } | null>(null);
  const [batchRegisterResult, setBatchRegisterResult] = useState<{
    successCount: number;
    failedCount: number;
    titleDuplicateCount?: number;
    textDuplicateSkippedCount?: number;
    updatedCount?: number;
    updateFailedCount?: number;
    errors: Array<{ title: string; reason: string }>;
  } | null>(null);
  const [isPushingImport, setIsPushingImport] = useState(false);
  const [importPushed, setImportPushed] = useState(false);
  const batchFileInputRef = useRef<HTMLInputElement>(null);
  const batchZipInputRef = useRef<HTMLInputElement>(null);
  const [showFrontmatterGuide, setShowFrontmatterGuide] = useState(false);

  // Batch Pre-Registration Final Editing States
  const [selectedBatchItemIds, setSelectedBatchItemIds] = useState<Set<string>>(new Set());
  const [editingItemIds, setEditingItemIds] = useState<Set<string>>(new Set());
  const [customCreatedTags, setCustomCreatedTags] = useState<string[]>([]);
  const [itemNewTagInputs, setItemNewTagInputs] = useState<Record<string, string>>({});
  const [bulkSource, setBulkSource] = useState('');
  const [bulkFolderIds, setBulkFolderIds] = useState<string[]>([]);
  const [bulkTags, setBulkTags] = useState<string[]>([]);
  const [bulkNewTagInput, setBulkNewTagInput] = useState('');
  const [batchEditWarning, setBatchEditWarning] = useState<string | null>(null);

  // Available tags in modal: original tags + manually created tags in this session
  const allAvailableTags = useMemo(() => {
    return Array.from(new Set([...tags, ...customCreatedTags]));
  }, [tags, customCreatedTags]);

  // Auto-dismiss batch edit warning after 3.5 seconds
  useEffect(() => {
    if (batchEditWarning) {
      const timer = setTimeout(() => setBatchEditWarning(null), 3500);
      return () => clearTimeout(timer);
    }
  }, [batchEditWarning]);

  // Overwrite Confirmation Dialog State
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);

  // New Problem Form States (exact same format and multi-selection pickers as JSON import)
  const [newTitle, setNewTitle] = useState('');
  const [newUniversity, setNewUniversity] = useState('');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newFolderIds, setNewFolderIds] = useState<string[]>([]);
  const [newProblemText, setNewProblemText] = useState('');

  // Track if user explicitly edited each field to prevent auto-extractor clobbering user inputs
  const [userEditedTitle, setUserEditedTitle] = useState(false);
  const [userEditedUniversity, setUserEditedUniversity] = useState(false);
  const [userEditedTags, setUserEditedTags] = useState(false);
  const [userEditedFolders, setUserEditedFolders] = useState(false);
  const [userEditedProblemText, setUserEditedProblemText] = useState(false);

  // External AI prompt generator states
  const [showPromptSection, setShowPromptSection] = useState(false);
  const [promptInputType, setPromptInputType] = useState<PromptInputType>('text');
  const [promptCopied, setPromptCopied] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  // 開くたびにプロンプト作成の塊は畳んだ状態から始める（v295）
  useEffect(() => {
    if (isOpen) {
      setShowPromptSection(false);
      setShowPromptPreview(false);
    }
  }, [isOpen]);


  // Track the resolved target problem in update mode
  const targetProblem = useMemo(() => {
    if (selectedProblemId) {
      const found = problems.find((p) => p.id === selectedProblemId);
      if (found) return found;
    }
    return effectiveActiveProblem || problems[0] || null;
  }, [selectedProblemId, effectiveActiveProblem, problems]);

  // Initialize modal state on open
  useEffect(() => {
    if (isOpen) {
      const initialTarget = effectiveActiveProblem || problems[0] || null;
      if (initialTarget) {
        setSelectedProblemId(initialTarget.id);
      }

      // Determine initial mode
      if (initialMode === 'batch') {
        setMode('batch');
      } else if (initialMode === 'new' || !initialTarget) {
        setMode('new');
      } else {
        setMode('update');
      }

      setMarkdownInput('');
      setPreviewText('');
      setIsUpdatingPreview(false);
      setViewMode('edit');
      setSaveError(null);
      setShowCurrentExplanation(false);
      setShowOverwriteConfirm(false);
      setShowProblemSelector(false);
      setIsSaving(false);
      setPromptCopied(false);
      setFileLoadedSuccess(false);
      setFileLoadedMessage(null);
      setIsDraggingOver(false);

      // Reset batch state
      setBatchItems([]);
      setIsReadingBatch(false);
      setBatchReadError(null);
      setBatchFilter('all');
      setExpandedItemId(null);
      setIsRegisteringBatch(false);
      setBatchRegisterProgress(null);
      setBatchRegisterResult(null);
      setSelectedBatchItemIds(new Set());
      setEditingItemIds(new Set());
      setCustomCreatedTags([]);
      setItemNewTagInputs({});
      setBulkSource('');
      setBulkFolderIds([]);
      setBulkTags([]);
      setBulkNewTagInput('');
      setBatchEditWarning(null);

      // Reset user-edited flags
      setUserEditedTitle(false);
      setUserEditedUniversity(false);
      setUserEditedTags(false);
      setUserEditedFolders(false);
      setUserEditedProblemText(false);

      // Reset new problem form with blank values, but load the last used folder by default
      setNewTitle('');
      setNewUniversity('');
      setNewTags([]);
      const lastUsedFolders = getLastUsedImportFolderIds(folders);
      setNewFolderIds(lastUsedFolders);
      setNewProblemText('');
    }
  }, [isOpen, effectiveActiveProblem?.id, initialMode, folders]);

  const existingExplanation = targetProblem?.analysisResult?.trim() || '';
  const hasExistingExplanation = existingExplanation.length > 0;

  // Debounce preview rendering by 500ms so typing/pasting is instantaneous
  useEffect(() => {
    if (markdownInput === previewText) {
      setIsUpdatingPreview(false);
      return;
    }

    setIsUpdatingPreview(true);
    const timer = setTimeout(() => {
      setPreviewText(markdownInput);
      setIsUpdatingPreview(false);
    }, 500);

    return () => clearTimeout(timer);
  }, [markdownInput, previewText]);

  const cleanedText = useMemo(() => cleanPastedMarkdown(markdownInput), [markdownInput]);
  const cleanedPreviewText = useMemo(() => cleanPastedMarkdown(previewText), [previewText]);
  const sectionStats = useMemo(() => analyzeMarkdownSections(cleanedText), [cleanedText]);

  // Auto-extract problem statement from Section 1 (問題の再掲) whenever Markdown is pasted or updated,
  // as long as the user has not manually customized the problem statement textarea.
  useEffect(() => {
    if (cleanedText && !userEditedProblemText) {
      const extracted = extractEffectiveProblemText({ analysisResult: cleanedText });
      if (extracted && extracted.trim()) {
        setNewProblemText(extracted.trim());
      }
    }
  }, [cleanedText, userEditedProblemText]);

  // Detected metadata from markdown (available for optional manual one-click extraction)
  const detectedMetadata = useMemo(() => extractMetadataFromMarkdown(cleanedText), [cleanedText]);
  const hasDetectedMetadata = Boolean(
    detectedMetadata.title ||
    detectedMetadata.university ||
    (detectedMetadata.tags && detectedMetadata.tags.length > 0) ||
    (detectedMetadata.folderNames && detectedMetadata.folderNames.length > 0)
  );

  // User-invoked metadata application from Markdown
  const handleApplyDetectedMetadata = () => {
    if (detectedMetadata.title) {
      setNewTitle(detectedMetadata.title);
      setUserEditedTitle(true);
    }
    if (detectedMetadata.university) {
      setNewUniversity(detectedMetadata.university);
      setUserEditedUniversity(true);
    }
    if (detectedMetadata.tags && detectedMetadata.tags.length > 0) {
      setNewTags(detectedMetadata.tags);
      setUserEditedTags(true);
    }
    if (detectedMetadata.folderNames && detectedMetadata.folderNames.length > 0 && folders.length > 0) {
      const matched = folders
        .filter((f) => detectedMetadata.folderNames!.some((name) => f.name.toLowerCase().includes(name.toLowerCase())))
        .map((f) => f.id);
      if (matched.length > 0) {
        setNewFolderIds(matched);
        saveLastUsedImportFolderIds(matched);
        setUserEditedFolders(true);
      }
    }
  };

  // User-invoked problem statement extraction from Markdown
  const handleExtractProblemText = () => {
    if (cleanedText) {
      const extracted = extractEffectiveProblemText({ analysisResult: cleanedText });
      if (extracted && extracted.trim()) {
        setNewProblemText(extracted.trim());
        setUserEditedProblemText(false); // Reset manual override flag since user deliberately re-synced
      }
    }
  };

  // Prompt generation for current problem or draft
  const generatedPrompt = useMemo(() => {
    const effectiveText = mode === 'new'
      ? (newProblemText || '（ここに問題文が入ります）')
      : (targetProblem ? (extractEffectiveProblemText(targetProblem) || targetProblem.problemText || '') : '');
    const effectiveField = mode === 'new'
      ? (newTags.join(', ') || '化学')
      : (targetProblem?.field || '');
    const effectiveUniv = mode === 'new' ? newUniversity : (targetProblem?.university || '北海道大学 理科');

    return generateHokudaiMarkdownAiPrompt(
      effectiveText,
      effectiveField,
      promptInputType,
      effectiveUniv
    );
  }, [mode, newProblemText, newTags, newUniversity, targetProblem, promptInputType, promptVersion]);

  // Handle Copy Prompt to Clipboard
  const handleCopyPrompt = async () => {
    if (!generatedPrompt) return;
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2500);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = generatedPrompt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setPromptCopied(true);
      setTimeout(() => setPromptCopied(false), 2500);
    }
  };

  // Handle Copy and Open External AI tool
  const handleCopyAndOpenExternalAi = async (destinationUrl: string) => {
    await handleCopyPrompt();
    window.open(destinationUrl, '_blank', 'noopener,noreferrer');
  };

  // Handle Clipboard Paste
  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        const cleaned = cleanPastedMarkdown(text);
        setMarkdownInput(cleaned);
        setCopiedSuccess(true);
        setTimeout(() => setCopiedSuccess(false), 2000);

        if (!userEditedProblemText) {
          const extracted = extractEffectiveProblemText({ analysisResult: cleaned });
          if (extracted && extracted.trim()) {
            setNewProblemText(extracted.trim());
          }
        }
      }
    } catch {
      alert('クリップボードの読み取り権限がありません。テキストエリア内で Ctrl+V (Mac: ⌘+V) で貼り付けるか、「📄 Markdownファイルを選択」をご利用ください。');
    }
  };

  // =========================================================================
  // File Upload and Drag & Drop Handlers (.md / .markdown / .txt)
  // =========================================================================
  const processMarkdownFile = (file: File) => {
    if (!file) return;

    const fileName = file.name || '';
    const lowerName = fileName.toLowerCase();
    const isAllowedExt = lowerName.endsWith('.md') || lowerName.endsWith('.markdown') || lowerName.endsWith('.txt');
    const isAllowedType = file.type === 'text/markdown' || file.type === 'text/plain' || file.type === '';

    if (!isAllowedExt && !isAllowedType) {
      setSaveError(`対応外のファイル形式です（${fileName}）。.md / .markdown / .txt ファイルを選択してください。`);
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const content = e.target?.result;
        if (typeof content !== 'string') {
          setSaveError(`ファイル「${fileName}」の読み込みに失敗しました。`);
          return;
        }
        if (!content.trim()) {
          setSaveError(`ファイル「${fileName}」は空です（0文字）。内容のあるMarkdownファイルを選択してください。`);
          return;
        }

        const cleaned = cleanPastedMarkdown(content);
        // Replace existing content completely (do not append)
        setMarkdownInput(cleaned);
        setSaveError(null);
        setFileLoadedSuccess(true);
        setFileLoadedMessage(`「${fileName}」を読み込みました（${content.length.toLocaleString()}文字）`);
        setTimeout(() => {
          setFileLoadedSuccess(false);
          setFileLoadedMessage(null);
        }, 3500);

        // Auto-extract problem statement from Section 1 if user hasn't manually edited problem text
        if (!userEditedProblemText) {
          const extracted = extractEffectiveProblemText({ analysisResult: cleaned });
          if (extracted && extracted.trim()) {
            setNewProblemText(extracted.trim());
          }
        }
      } catch (err: any) {
        console.error('Error processing markdown file:', err);
        setSaveError(`ファイルの処理中にエラーが発生しました: ${err?.message || '不明なエラー'}`);
      }
    };

    reader.onerror = () => {
      setSaveError(`ファイル「${fileName}」の読み込み中にエラーが発生しました。`);
    };

    reader.readAsText(file, 'utf-8');
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      processMarkdownFile(files[0]);
    }
  };

  // =========================================================================
  // AI Batch Import Handlers (Multiple .md/.txt files and .zip files)
  // =========================================================================
  const processBatchRawFiles = async (filesList: Array<{ name: string; content: string }>) => {
    setIsReadingBatch(true);
    setBatchReadError(null);
    setBatchRegisterResult(null);

    try {
      const seenTitles = new Set<string>();
      const parsedItems: BatchImportItem[] = [];

      for (const file of filesList) {
        const item = parseBatchMarkdownFile(
          file.content,
          file.name,
          sources,
          folders,
          tags,
          seenTitles
        );
        parsedItems.push(item);
      }

      // Pre-index existing problems in the library by normalized problem text
      const libraryMap = new Map<string, string[]>(); // normalizedText -> problem titles
      const libraryIdMap = new Map<string, string>(); // normalizedText -> first matching problem id
      for (const p of problems) {
        const textsToIndex: string[] = [];
        if (p.problemText && p.problemText.trim()) {
          textsToIndex.push(p.problemText);
        }
        const extracted = extractEffectiveProblemText(p);
        if (extracted && extracted.trim() && !textsToIndex.includes(extracted)) {
          textsToIndex.push(extracted);
        }

        for (const t of textsToIndex) {
          const norm = normalizeProblemText(t);
          if (norm) {
            const list = libraryMap.get(norm) || [];
            if (!list.includes(p.title)) {
              list.push(p.title);
            }
            libraryMap.set(norm, list);
            if (!libraryIdMap.has(norm)) {
              libraryIdMap.set(norm, p.id);
            }
          }
        }
      }

      // Detect problem text duplicates across batch items:
      // (a) against library problems
      // (b) against prior items in this batch
      const batchTextMap = new Map<string, string>(); // normalizedText -> earlier item problemTitle
      const items: BatchImportItem[] = parsedItems.map((item) => {
        // Skip text duplicate detection if already excluded by title duplication or 0-char error
        if (item.isDuplicate || item.charCount === 0) {
          return item;
        }

        const norm = normalizeProblemText(item.problemText);
        if (!norm) {
          return item;
        }

        // Check (a): Existing library problems
        const libraryMatches = libraryMap.get(norm);
        if (libraryMatches && libraryMatches.length > 0) {
          const warnings = [...item.warnings];
          const matchLabel = libraryMatches.length === 1
            ? `「${libraryMatches[0]}」`
            : `「${libraryMatches[0]}」ほか${libraryMatches.length - 1}件`;
          warnings.push(`問題文重複候補（既存問題 ${matchLabel} と一致）`);

          return {
            ...item,
            warnings,
            isTextDuplicate: true,
            textDuplicateType: 'library' as const,
            textDuplicateMatches: libraryMatches,
            textDuplicateProblemId: libraryIdMap.get(norm),
            textDuplicateUserAction: 'skip' as const, // isolated by default
          };
        }

        // Check (b): Prior items in this batch
        const earlierBatchTitle = batchTextMap.get(norm);
        if (earlierBatchTitle) {
          const warnings = [...item.warnings];
          warnings.push(`問題文重複候補（同一バッチ内の「${earlierBatchTitle}」と一致）`);

          return {
            ...item,
            warnings,
            isTextDuplicate: true,
            textDuplicateType: 'batch' as const,
            textDuplicateMatches: [earlierBatchTitle],
            textDuplicateUserAction: 'skip' as const, // isolated by default
          };
        }

        // Record this item's text for subsequent batch items
        batchTextMap.set(norm, item.problemTitle);

        return item;
      });

      setBatchItems(items);
      if (items.length === 0) {
        setBatchReadError('取り込み対象のMarkdownファイルが見つかりませんでした。');
      }
    } catch (err: any) {
      console.error('Batch read error:', err);
      setBatchReadError(`ファイル読み込みエラー: ${err?.message || '不明なエラー'}`);
    } finally {
      setIsReadingBatch(false);
    }
  };

  const readSingleFileAsText = (file: File): Promise<{ name: string; content: string }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = typeof e.target?.result === 'string' ? e.target.result : '';
        resolve({ name: file.name, content: text });
      };
      reader.onerror = () => {
        reject(new Error(`「${file.name}」の読み込みに失敗しました`));
      };
      reader.readAsText(file, 'utf-8');
    });
  };

  const extractFilesFromZipBlob = async (zipBlob: Blob | File): Promise<Array<{ name: string; content: string }>> => {
    const zip = await JSZip.loadAsync(zipBlob);
    const results: Array<{ name: string; content: string }> = [];
    const paths = Object.keys(zip.files).sort();

    for (const path of paths) {
      const entry = zip.files[path];
      if (entry.dir) continue;
      // Skip macOS metadata and dotfiles
      if (path.startsWith('__MACOSX') || path.split('/').pop()?.startsWith('.')) continue;

      const lower = path.toLowerCase();
      if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) {
        const content = await entry.async('string');
        const baseName = path.split('/').pop() || path;
        results.push({ name: baseName, content });
      }
    }

    return results;
  };

  const handleBatchFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setIsReadingBatch(true);
    setBatchReadError(null);

    try {
      const filesArray = Array.from(fileList);
      const readResults: Array<{ name: string; content: string }> = [];

      for (const file of filesArray) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.zip')) {
          const zipResults = await extractFilesFromZipBlob(file);
          readResults.push(...zipResults);
        } else if (
          lower.endsWith('.md') ||
          lower.endsWith('.markdown') ||
          lower.endsWith('.txt') ||
          file.type === 'text/markdown' ||
          file.type === 'text/plain'
        ) {
          const res = await readSingleFileAsText(file);
          readResults.push(res);
        }
      }

      await processBatchRawFiles(readResults);
    } catch (err: any) {
      console.error('Failed reading batch files:', err);
      setBatchReadError(`ファイルの読み込み中にエラーが発生しました: ${err?.message || '不明なエラー'}`);
    } finally {
      setIsReadingBatch(false);
    }
  };

  const handleBatchZipChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setIsReadingBatch(true);
    setBatchReadError(null);

    try {
      const zipFile = fileList[0];
      const results = await extractFilesFromZipBlob(zipFile);
      if (results.length === 0) {
        setBatchReadError(`ZIP「${zipFile.name}」内に .md / .markdown / .txt ファイルが見つかりませんでした。`);
      } else {
        await processBatchRawFiles(results);
      }
    } catch (err: any) {
      console.error('Failed unzipping file:', err);
      setBatchReadError(`ZIPファイルの解凍・読み込みに失敗しました: ${err?.message || '不明なエラー'}`);
    } finally {
      setIsReadingBatch(false);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes('Files')) {
      setIsDraggingOver(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDraggingOver(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);

    const files = e.dataTransfer.files;
    if (!files || files.length === 0) return;

    if (mode === 'batch') {
      setIsReadingBatch(true);
      setBatchReadError(null);

      try {
        const filesArray = Array.from(files);
        const readResults: Array<{ name: string; content: string }> = [];

        for (const file of filesArray) {
          const lower = file.name.toLowerCase();
          if (lower.endsWith('.zip')) {
            const zipResults = await extractFilesFromZipBlob(file);
            readResults.push(...zipResults);
          } else if (
            lower.endsWith('.md') ||
            lower.endsWith('.markdown') ||
            lower.endsWith('.txt') ||
            file.type === 'text/markdown' ||
            file.type === 'text/plain'
          ) {
            const res = await readSingleFileAsText(file);
            readResults.push(res);
          }
        }

        if (readResults.length === 0) {
          setBatchReadError('ドロップされたファイルの中に .md / .markdown / .txt / .zip が見つかりませんでした。');
        } else {
          await processBatchRawFiles(readResults);
        }
      } catch (err: any) {
        console.error('Batch drop error:', err);
        setBatchReadError(`ファイルの読み込み中にエラーが発生しました: ${err?.message || '不明なエラー'}`);
      } finally {
        setIsReadingBatch(false);
      }
    } else {
      processMarkdownFile(files[0]);
    }
  };

  const handleSetItemCandidateAction = (itemId: string, action: 'import' | 'skip' | 'update') => {
    setBatchItems((prev) =>
      prev.map((item) =>
        item.id === itemId
          ? { ...item, textDuplicateUserAction: action }
          : item
      )
    );
  };

  const handleSetAllCandidatesAction = (action: 'import' | 'skip' | 'update') => {
    setBatchItems((prev) =>
      prev.map((item) => {
        if (!item.isTextDuplicate) return item;
        // 'update' only applies to items matched against an existing library problem
        if (action === 'update' && item.textDuplicateType !== 'library') return item;
        return { ...item, textDuplicateUserAction: action };
      })
    );
  };

  // Update a single batch item's editable fields
  const updateBatchItem = (itemId: string, updates: Partial<BatchImportItem>) => {
    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const updated = { ...item, ...updates };
        if (updates.folderIds) {
          const matchedFolder = folders.find((f) => updates.folderIds!.includes(f.id));
          updated.folderName = matchedFolder ? matchedFolder.name : '';
        }
        return updated;
      })
    );
  };

  // Reset an item to its initial parsed values
  const handleResetItem = (itemId: string) => {
    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        const initialFolder = folders.find((f) => (item.initialFolderIds || []).includes(f.id));
        return {
          ...item,
          problemTitle: item.initialProblemTitle ?? item.problemTitle,
          source: item.initialSource ?? '',
          folderIds: item.initialFolderIds ? [...item.initialFolderIds] : [],
          folderName: initialFolder ? initialFolder.name : (item.initialFolderName ?? ''),
          tags: item.initialTags ? [...item.initialTags] : [],
        };
      })
    );
  };

  // Toggle edit drawer for a specific item
  const toggleEditItem = (itemId: string) => {
    setEditingItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  // Toggle selection for bulk operations
  const handleToggleSelectItem = (itemId: string) => {
    setSelectedBatchItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  // Select all or deselect all items in filtered list
  const handleSelectAll = (filteredOnly: boolean = false) => {
    const targetItems = filteredOnly ? filteredBatchItems : batchItems;
    if (targetItems.length === 0) return;
    const allSelected = targetItems.every((item) => selectedBatchItemIds.has(item.id));
    if (allSelected) {
      setSelectedBatchItemIds(new Set());
    } else {
      setSelectedBatchItemIds(new Set(targetItems.map((item) => item.id)));
    }
  };

  // Create & assign a new tag for a single item
  const handleCreateNewTagForItem = (itemId: string) => {
    const rawTag = (itemNewTagInputs[itemId] || '').trim();
    if (!rawTag) return;

    if (!customCreatedTags.includes(rawTag) && !tags.includes(rawTag)) {
      setCustomCreatedTags((prev) => [...prev, rawTag]);
    }

    setBatchItems((prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        if (item.tags.includes(rawTag)) return item;
        if (item.tags.length >= 3) {
          setBatchEditWarning('分野タグは最大3件までです。');
          return item;
        }
        return {
          ...item,
          tags: [...item.tags, rawTag],
        };
      })
    );

    setItemNewTagInputs((prev) => ({ ...prev, [itemId]: '' }));
  };

  // Create & add tag to bulk tag selection
  const handleAddBulkNewTag = () => {
    const rawTag = bulkNewTagInput.trim();
    if (!rawTag) return;

    if (!customCreatedTags.includes(rawTag) && !tags.includes(rawTag)) {
      setCustomCreatedTags((prev) => [...prev, rawTag]);
    }

    if (!bulkTags.includes(rawTag)) {
      if (bulkTags.length >= 3) {
        setBatchEditWarning('分野タグは最大3件までです。');
        return;
      }
      setBulkTags([...bulkTags, rawTag]);
    }

    setBulkNewTagInput('');
  };

  // Bulk Apply: Source
  const handleApplyBulkSource = () => {
    if (selectedBatchItemIds.size === 0) return;
    setBatchItems((prev) =>
      prev.map((item) => {
        if (!selectedBatchItemIds.has(item.id)) return item;
        return {
          ...item,
          source: bulkSource,
        };
      })
    );
  };

  // Bulk Apply: Folder
  const handleApplyBulkFolder = () => {
    if (selectedBatchItemIds.size === 0) return;
    const matchedFolder = folders.find((f) => bulkFolderIds.includes(f.id));
    const folderName = matchedFolder ? matchedFolder.name : '';
    setBatchItems((prev) =>
      prev.map((item) => {
        if (!selectedBatchItemIds.has(item.id)) return item;
        return {
          ...item,
          folderIds: [...bulkFolderIds],
          folderName,
        };
      })
    );
  };

  // Bulk Apply: Tags
  const handleApplyBulkTags = () => {
    if (selectedBatchItemIds.size === 0) return;
    setBatchItems((prev) =>
      prev.map((item) => {
        if (!selectedBatchItemIds.has(item.id)) return item;
        return {
          ...item,
          tags: [...bulkTags.slice(0, 3)],
        };
      })
    );
  };

  // Bulk Reset: reset selected items to initial parsed values
  const handleResetSelectedItems = () => {
    if (selectedBatchItemIds.size === 0) return;
    setBatchItems((prev) =>
      prev.map((item) => {
        if (!selectedBatchItemIds.has(item.id)) return item;
        const initialFolder = folders.find((f) => (item.initialFolderIds || []).includes(f.id));
        return {
          ...item,
          problemTitle: item.initialProblemTitle ?? item.problemTitle,
          source: item.initialSource ?? '',
          folderIds: item.initialFolderIds ? [...item.initialFolderIds] : [],
          folderName: initialFolder ? initialFolder.name : (item.initialFolderName ?? ''),
          tags: item.initialTags ? [...item.initialTags] : [],
        };
      })
    );
  };

  const handleExecuteBatchRegister = async () => {
    // Only register:
    // 1. Valid non-duplicate items: item.isValid && !item.isTextDuplicate
    // 2. Valid duplicate candidate items explicitly set to 'import': item.isValid && item.isTextDuplicate && item.textDuplicateUserAction === 'import'
    const itemsToRegister = batchItems.filter((item) => {
      if (!item.isValid) return false;
      if (item.isTextDuplicate) {
        return item.textDuplicateUserAction === 'import';
      }
      return true;
    });
    // Duplicate candidates set to 'update': replace the explanation of the matched existing problem
    const itemsToUpdate = batchItems.filter(
      (item) =>
        item.isValid &&
        item.isTextDuplicate &&
        item.textDuplicateType === 'library' &&
        item.textDuplicateUserAction === 'update' &&
        !!item.textDuplicateProblemId
    );

    const titleDuplicateCount = batchItems.filter((item) => item.isDuplicate).length;
    const textDuplicateSkippedCount = batchItems.filter(
      (item) =>
        item.isValid &&
        item.isTextDuplicate &&
        (item.textDuplicateUserAction ?? 'skip') === 'skip'
    ).length;

    if (itemsToRegister.length === 0 && itemsToUpdate.length === 0) {
      setBatchRegisterResult({
        successCount: 0,
        failedCount: 0,
        titleDuplicateCount,
        textDuplicateSkippedCount,
        updatedCount: 0,
        updateFailedCount: 0,
        errors: [],
      });
      return;
    }

    setIsRegisteringBatch(true);
    setBatchRegisterProgress({ current: 0, total: itemsToRegister.length + itemsToUpdate.length });

    let createSuccess = 0;
    let createFailed = 0;
    let updatedCount = 0;
    let updateFailedCount = 0;
    const allErrors: Array<{ title: string; reason: string }> = [];

    try {
      if (itemsToRegister.length > 0) {
        const payload = itemsToRegister.map((item) => ({
          title: item.problemTitle,
          university: item.source,
          field: serializeProblemFields(item.tags.length > 0 ? item.tags : ['その他']),
          problemText: item.problemText,
          folderIds: item.folderIds,
          analysisResult: item.cleanedBody,
          breakthroughPoint: item.breakthroughPoint,
          strategyAndBreakthrough: item.strategyAndBreakthrough,
          metaSolutionRule: item.metaSolutionRule,
        }));

        if (onBatchCreateNewProblems) {
          const result = await onBatchCreateNewProblems(payload);
          setImportPushed(false);
          createSuccess = result.successCount;
          createFailed = result.failedCount;
          allErrors.push(...(result.errors || []));
        } else {
          for (let i = 0; i < payload.length; i++) {
            const item = payload[i];
            setBatchRegisterProgress({ current: i + 1, total: itemsToRegister.length + itemsToUpdate.length });
            try {
              if (onCreateNewProblem) {
                await onCreateNewProblem(item);
                createSuccess++;
              }
            } catch (err: any) {
              createFailed++;
              allErrors.push({ title: item.title, reason: err?.message || '登録失敗' });
            }
          }
        }
      }

      if (itemsToUpdate.length > 0) {
        if (onBatchUpdateExistingProblems) {
          const updatePayload = itemsToUpdate.map((item) => ({
            problemId: item.textDuplicateProblemId as string,
            title: item.problemTitle,
            analysisResult: item.cleanedBody,
            breakthroughPoint: item.breakthroughPoint,
            strategyAndBreakthrough: item.strategyAndBreakthrough,
            metaSolutionRule: item.metaSolutionRule,
          }));
          const ures = await onBatchUpdateExistingProblems(updatePayload);
          setImportPushed(false);
          updatedCount = ures.successCount;
          updateFailedCount = ures.failedCount;
          allErrors.push(...(ures.errors || []));
        } else {
          updateFailedCount = itemsToUpdate.length;
          for (const item of itemsToUpdate) {
            allErrors.push({ title: item.problemTitle, reason: '既存問題の更新受け口が設定されていません' });
          }
        }
      }

      setBatchRegisterResult({
        successCount: createSuccess,
        failedCount: createFailed,
        titleDuplicateCount,
        textDuplicateSkippedCount,
        updatedCount,
        updateFailedCount,
        errors: allErrors,
      });
    } catch (err: any) {
      console.error('Batch register error:', err);
      setBatchRegisterResult({
        successCount: createSuccess,
        failedCount: createFailed,
        titleDuplicateCount,
        textDuplicateSkippedCount,
        updatedCount,
        updateFailedCount,
        errors: [...allErrors, { title: '一括登録全体エラー', reason: err?.message || '不明なエラー' }],
      });
    } finally {
      setIsRegisteringBatch(false);
      setBatchRegisterProgress(null);
    }
  };

  // Load existing explanation into editor if user wants to inspect/modify
  const handleLoadExisting = () => {
    if (hasExistingExplanation) {
      setMarkdownInput(existingExplanation);
      setPreviewText(existingExplanation);
      setIsUpdatingPreview(false);
    }
  };

  // =========================================================================
  // Operation A: 既存問題への解説登録・更新
  // =========================================================================
  const executeUpdateExisting = async () => {
    if (!cleanedText) {
      setSaveError('Markdown解説本文を入力してください。');
      return;
    }
    if (!targetProblem) {
      setSaveError('更新対象の問題が見つかりません。');
      return;
    }

    try {
      setIsSaving(true);
      setSaveError(null);

      // Extract auxiliary structured points from new markdown if present
      const extractedStrategy = cleanedText ? extractEffectiveStrategyAndBreakthrough({ analysisResult: cleanedText }) : '';
      const extractedBreakthrough = cleanedText ? extractEffectiveBreakthroughPoint({ analysisResult: cleanedText }) : '';
      const extractedMetaRule = cleanedText ? extractEffectiveMetaSolutionRule({ analysisResult: cleanedText }) : '';

      // CRITICAL: Only update AI explanation fields. NEVER alter problemText, ID, university,
      // field, folders, chatHistory, masteryStatus, or memos!
      const updatedFields: Partial<MathProblem> = {
        analysisResult: cleanedText,
      };

      if (extractedStrategy && extractedStrategy.trim().length > 0) {
        updatedFields.strategyAndBreakthrough = extractedStrategy.trim();
      }
      if (extractedBreakthrough && extractedBreakthrough.trim().length > 0) {
        updatedFields.breakthroughPoint = extractedBreakthrough.trim();
      }
      if (extractedMetaRule && extractedMetaRule.trim().length > 0) {
        updatedFields.metaSolutionRule = extractedMetaRule.trim();
      }

      await onSaveExplanation(targetProblem.id, updatedFields);
      setIsSaving(false);
      setShowOverwriteConfirm(false);
      onClose();
    } catch (err: any) {
      console.error('Failed to update explanation:', err);
      setIsSaving(false);
      setShowOverwriteConfirm(false);
      setSaveError(err?.message || '解説の更新中にエラーが発生しました。既存データは保持されています。');
    }
  };

  const handleUpdateClick = () => {
    if (!cleanedText) {
      setSaveError('Markdown解説本文を入力してください。');
      return;
    }
    if (!targetProblem) {
      setSaveError('更新対象の問題が見つかりません。');
      return;
    }

    // If an existing explanation is present, require explicit confirmation
    if (hasExistingExplanation) {
      setShowOverwriteConfirm(true);
    } else {
      executeUpdateExisting();
    }
  };

  // =========================================================================
  // Operation B: Markdownからの新規問題登録 (Exact same format as JSON import)
  // =========================================================================
  const handleCreateNewProblemClick = async () => {
    // 問題が主役。解説がまだ無くても問題文だけで登録でき、解説は後から足せる。
    if (!newProblemText.trim()) {
      setSaveError('問題文を入力してください。直接入力するか、Markdownの第1章から抽出してください。解説は無くても登録できます。');
      return;
    }
    if (cleanedText && newProblemText.trim() === cleanedText.trim()) {
      setSaveError('問題文にMarkdown解説の全文が入力されています。問題文入力欄には問題文のみを指定してください。');
      return;
    }

    try {
      setIsSaving(true);
      setSaveError(null);

      const extractedStrategy = extractEffectiveStrategyAndBreakthrough({ analysisResult: cleanedText });
      const extractedBreakthrough = extractEffectiveBreakthroughPoint({ analysisResult: cleanedText });
      const extractedMetaRule = extractEffectiveMetaSolutionRule({ analysisResult: cleanedText });

      const autoTitle = newProblemText.trim().substring(0, 30).replace(/\n/g, ' ') +
        (newProblemText.trim().length > 30 ? '...' : '');

      // Serialized field matching JSON import exact format
      const serializedField = serializeProblemFields(newTags.length > 0 ? newTags : ['その他']);

      if (onCreateNewProblem) {
        saveLastUsedImportFolderIds(newFolderIds);
        await onCreateNewProblem({
          title: (newTitle && newTitle.trim()) || autoTitle,
          university: (newUniversity && newUniversity.trim()) || '出典未設定',
          field: serializedField,
          problemText: newProblemText.trim(),
          folderIds: newFolderIds,
          analysisResult: cleanedText || '',
          breakthroughPoint: extractedBreakthrough || undefined,
          strategyAndBreakthrough: extractedStrategy || undefined,
          metaSolutionRule: extractedMetaRule || undefined,
        });
      }

      setIsSaving(false);
      onClose();
    } catch (err: any) {
      console.error('Failed to create new problem from markdown:', err);
      setIsSaving(false);
      setSaveError(err?.message || '新規問題の登録中にエラーが発生しました。入力内容は保持されています。');
    }
  };

  // Batch counts
  const textDuplicateBatchCount = useMemo(
    () => batchItems.filter((i) => i.isValid && i.isTextDuplicate).length,
    [batchItems]
  );
  const toRegisterCount = useMemo(
    () =>
      batchItems.filter(
        (i) =>
          i.isValid &&
          (!i.isTextDuplicate ||
            i.textDuplicateUserAction === 'import' ||
            (i.textDuplicateUserAction === 'update' && i.textDuplicateType === 'library'))
      ).length,
    [batchItems]
  );
  const validBatchCount = toRegisterCount;
  const warningBatchCount = useMemo(
    () => batchItems.filter((i) => i.isValid && i.warnings.length > 0).length,
    [batchItems]
  );
  const invalidBatchCount = useMemo(
    () => batchItems.filter((i) => !i.isValid).length,
    [batchItems]
  );

  const filteredBatchItems = useMemo(() => {
    return batchItems.filter((item) => {
      if (batchFilter === 'valid') {
        return (
          item.isValid &&
          (!item.isTextDuplicate ||
            item.textDuplicateUserAction === 'import' ||
            (item.textDuplicateUserAction === 'update' && item.textDuplicateType === 'library'))
        );
      }
      if (batchFilter === 'text_duplicate') {
        return item.isValid && item.isTextDuplicate;
      }
      if (batchFilter === 'warning') {
        return item.isValid && item.warnings.length > 0;
      }
      if (batchFilter === 'invalid') {
        return !item.isValid;
      }
      return true;
    });
  }, [batchItems, batchFilter]);

  // AI Batch Import Workspace Renderer
  const renderBatchWorkspace = () => {
    return (
      <div 
        className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-100/70 min-h-0 font-sans space-y-4"
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        {/* Hidden File Inputs for Batch */}
        <input
          type="file"
          ref={batchFileInputRef}
          onChange={handleBatchFilesChange}
          onClick={(e) => {
            (e.target as HTMLInputElement).value = '';
          }}
          multiple
          accept=".md,.markdown,.txt,text/markdown,text/plain"
          className="hidden"
          id="batch-files-input"
          aria-label="複数Markdownファイルを選択"
        />
        <input
          type="file"
          ref={batchZipInputRef}
          onChange={handleBatchZipChange}
          onClick={(e) => {
            (e.target as HTMLInputElement).value = '';
          }}
          accept=".zip,application/zip,application/x-zip-compressed"
          className="hidden"
          id="batch-zip-input"
          aria-label="ZIPファイルを選択"
        />

        {/* 1. Results Banner after Registration */}
        {batchRegisterResult && (
          <div className="bg-white border-2 border-emerald-300 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 animate-fadeIn">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <CheckCheck className="w-5 h-5 stroke-[2.5]" />
                </div>
                <div>
                  <h4 className="text-base font-black text-slate-900">
                    一括登録が完了しました
                  </h4>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-bold mt-1">
                    <span>
                      登録完了：<strong className="text-emerald-700 text-sm font-black">{batchRegisterResult.successCount}件</strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      タイトル重複スキップ：<strong className="text-slate-700 font-extrabold">{batchRegisterResult.titleDuplicateCount ?? 0}件</strong>
                    </span>
                    <span className="text-slate-300">|</span>
                    <span>
                      問題文一致スキップ：<strong className="text-amber-800 font-extrabold">{batchRegisterResult.textDuplicateSkippedCount ?? 0}件</strong>
                    </span>
                    {(batchRegisterResult.updatedCount ?? 0) > 0 && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span>
                          既存の解説を更新：<strong className="text-blue-700 text-sm font-black">{batchRegisterResult.updatedCount}件</strong>
                        </span>
                      </>
                    )}
                    {(batchRegisterResult.updateFailedCount ?? 0) > 0 && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span className="text-rose-600">
                          更新失敗：<strong className="font-black text-rose-700">{batchRegisterResult.updateFailedCount}件</strong>
                        </span>
                      </>
                    )}
                    {batchRegisterResult.failedCount > 0 && (
                      <>
                        <span className="text-slate-300">|</span>
                        <span className="text-rose-600">
                          失敗：<strong className="font-black text-rose-700">{batchRegisterResult.failedCount}件</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBatchItems([]);
                    setBatchRegisterResult(null);
                    setSelectedBatchItemIds(new Set());
                    setEditingItemIds(new Set());
                    setCustomCreatedTags([]);
                    setItemNewTagInputs({});
                    setBulkSource('');
                    setBulkFolderIds([]);
                    setBulkTags([]);
                    setBulkNewTagInput('');
                    setBatchEditWarning(null);
                  }}
                  className="min-h-[44px] px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                >
                  別のファイルを取り込む
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-black bg-emerald-600 hover:bg-emerald-700 text-white shadow-2xs transition-colors cursor-pointer"
                >
                  問題一覧を確認する
                </button>
              </div>
            </div>

            {/* Cloud sync call-to-action: batch import intentionally skips auto-sync */}
            {onPushToCloud && batchRegisterResult.successCount > 0 && (
              <div className={`rounded-xl p-3 text-xs flex flex-wrap items-center gap-2 border ${importPushed ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
                {importPushed ? (
                  <span className="font-extrabold flex items-center gap-1.5">
                    <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    クラウドへ送信しました。他の端末でも使えます。
                  </span>
                ) : (
                  <>
                    <span className="font-extrabold flex items-center gap-1.5 flex-1 min-w-52">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      この取り込み分はまだクラウド未送信です（自動同期されません）
                    </span>
                    <button
                      type="button"
                      disabled={isPushingImport}
                      onClick={async () => {
                        setIsPushingImport(true);
                        try {
                          const ok = await onPushToCloud();
                          if (ok) setImportPushed(true);
                        } finally {
                          setIsPushingImport(false);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-black transition-colors cursor-pointer shrink-0"
                    >
                      {isPushingImport ? '送信中...' : '☁️ 今すぐクラウドへ送信'}
                    </button>
                  </>
                )}
              </div>
            )}

            {batchRegisterResult.errors && batchRegisterResult.errors.length > 0 && (
              <div className="bg-rose-50 border border-rose-200 rounded-xl p-3 text-xs text-rose-800 space-y-1">
                <div className="font-extrabold flex items-center gap-1.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>登録に失敗した項目（{batchRegisterResult.errors.length}件）:</span>
                </div>
                <ul className="list-disc list-inside space-y-0.5 text-[11px] pl-1">
                  {batchRegisterResult.errors.map((err, idx) => (
                    <li key={idx}>
                      <strong>{err.title}</strong>: {err.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* 2. Error Banner */}
        {batchReadError && (
          <div className="bg-rose-50 border border-rose-300 rounded-2xl p-4 text-xs text-rose-900 flex items-start justify-between gap-3 animate-fadeIn">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-extrabold">{batchReadError}</p>
                <p className="text-[11px] text-rose-700 mt-0.5">
                  ファイルが破損していないか、UTF-8テキストまたは有効なZIPファイルかご確認ください。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setBatchReadError(null)}
              className="px-2.5 py-1 bg-white hover:bg-rose-100 border border-rose-200 text-rose-800 rounded-lg text-xs font-bold transition-colors cursor-pointer shrink-0"
            >
              閉じる
            </button>
          </div>
        )}

        {/* 3. Drag & Drop Upload Zone */}
        {batchItems.length === 0 ? (
          <div className={`bg-white rounded-3xl border-2 border-dashed transition-all p-8 sm:p-12 text-center flex flex-col items-center justify-center space-y-5 shadow-2xs ${
            isDraggingOver ? 'border-indigo-500 bg-indigo-50/50 scale-[1.01]' : 'border-slate-300 hover:border-indigo-400 bg-white'
          }`}>
            <div className="w-16 h-16 rounded-2xl bg-indigo-500 text-white flex items-center justify-center shadow-md">
              <Files className="w-8 h-8" />
            </div>

            <div className="max-w-md space-y-1.5">
              <h3 className="text-base sm:text-lg font-black text-slate-900">
                AI生成Markdownの一括取り込み
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                複数ファイル（.md / .txt）やZIPファイル（.zip）をここにドラッグ＆ドロップするか、下のボタンから選択してください。
              </p>
            </div>

            {/* Upload Buttons */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                id="batch-files-select-btn"
                onClick={() => batchFileInputRef.current?.click()}
                disabled={isReadingBatch}
                className="min-h-[44px] px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-sm flex items-center gap-2 cursor-pointer transition-all active:scale-95"
              >
                <Files className="w-4 h-4" />
                <span>📁 複数Markdownファイルを選択</span>
              </button>
              <button
                type="button"
                id="batch-zip-select-btn"
                onClick={() => batchZipInputRef.current?.click()}
                disabled={isReadingBatch}
                className="min-h-[44px] px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs sm:text-sm font-extrabold shadow-sm flex items-center gap-2 cursor-pointer transition-all active:scale-95"
              >
                <FolderArchive className="w-4 h-4" />
                <span>📦 ZIPファイルを選択 (.zip)</span>
              </button>
            </div>

            {isReadingBatch && (
              <div className="flex items-center gap-2 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-4 py-2 rounded-xl animate-pulse">
                <div className="w-4 h-4 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
                <span>ファイルを読み込み・フロントマター解析中...</span>
              </div>
            )}

            {/* Frontmatter Guide Collapsible */}
            <div className="w-full max-w-xl text-left pt-4">
              <button
                type="button"
                onClick={() => setShowFrontmatterGuide(!showFrontmatterGuide)}
                className="min-h-[44px] w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 flex items-center justify-between transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 font-extrabold">
                  <Info className="w-4 h-4 text-blue-600" />
                  <span>各ファイルのフロントマター（---）仕様と書き方の例</span>
                </span>
                {showFrontmatterGuide ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
              </button>

              {showFrontmatterGuide && (
                <div className="mt-2 p-4 bg-slate-50 border border-slate-200/90 rounded-2xl text-xs text-slate-700 space-y-3 font-sans animate-fadeIn">
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    AIに解説Markdownを出力させる際、各ファイルの先頭に以下のメタ情報ブロック（フロントマター）を含めることで、問題名・出典・フォルダ・タグを1回の操作で自動認識できます。
                  </p>
                  <pre className="bg-white p-3 rounded-xl border border-slate-200 font-mono text-[11.5px] text-slate-800 leading-relaxed overflow-x-auto">
{`---
problem: 2024年 北海道大学 理系 第3問
source: 北海道大学
folder: 過去問演習
tags: 化学, 反応と計算
---

### 📚 1. 問題の再掲
...本文...`}
                  </pre>
                  <div className="text-[11px] text-slate-600 space-y-1 bg-white p-3 rounded-xl border border-slate-200/80">
                    <div className="font-bold text-slate-800">📋 取り込み時のルール（安全設計）:</div>
                    <div>・<strong>解説本文からの除去</strong>: 先頭のフロントマター（---）は解説本文から完全に除去され、アプリ画面に表示されません。</div>
                    <div>・<strong>問題名</strong>: 省略時またはフロントマターがない場合は、ファイル名（拡張子なし）が適用されます。</div>
                    <div>・<strong>出典</strong>: 登録済み出典と完全一致するもののみ適用（未一致時は空欄＋警告）。新規出典は自動作成されません。</div>
                    <div>・<strong>フォルダ</strong>: 登録済みフォルダ名と完全一致するもののみ適用（未一致時は空欄＋警告）。新規フォルダは自動作成されません。</div>
                    <div>・<strong>タグ</strong>: 登録済みタグと完全一致するもののみ適用（最大3個まで、登録外タグは自動除外＋警告）。</div>
                    <div>・<strong>フロントマターなし</strong>: ファイル名が問題名となり、出典・フォルダ・タグは空欄（警告あり）で登録可能です。</div>
                    <div>・<strong>重複除外</strong>: 同一問題名が複数存在する場合、2件目以降は自動で重複除外されます。</div>
                    <div>・<strong>文字数0</strong>: 0文字の空ファイルはエラーとなり登録対象から除外されます。</div>
                    <div>・<strong>Gist同期</strong>: 一括取り込み完了後は自動同期を行いません。内容を確認したら、完了バナーの「今すぐクラウドへ送信」ボタンで送信してください（未送信の間はヘッダーに「未同期あり」と表示されます）。</div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Header Summary & Filter Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                    <Files className="w-4 h-4 text-blue-600" />
                    <span>読み込み済みファイル確認一覧</span>
                    <span className="text-xs font-bold text-slate-500">
                      （全 {batchItems.length} 件）
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    内容を確認し、問題がなければ「すべて登録」ボタンを押して一括登録を実行してください。
                  </p>
                </div>

                {/* Top Action Buttons */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => batchFileInputRef.current?.click()}
                    disabled={isReadingBatch || isRegisteringBatch}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <Files className="w-3.5 h-3.5 text-blue-600" />
                    <span>追加ファイル</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => batchZipInputRef.current?.click()}
                    disabled={isReadingBatch || isRegisteringBatch}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-2xs"
                  >
                    <FolderArchive className="w-3.5 h-3.5 text-indigo-600" />
                    <span>追加ZIP</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBatchItems([]);
                      setBatchRegisterResult(null);
                      setBatchReadError(null);
                      setSelectedBatchItemIds(new Set());
                      setEditingItemIds(new Set());
                      setCustomCreatedTags([]);
                      setItemNewTagInputs({});
                      setBulkSource('');
                      setBulkFolderIds([]);
                      setBulkTags([]);
                      setBulkNewTagInput('');
                      setBatchEditWarning(null);
                    }}
                    disabled={isRegisteringBatch}
                    className="px-3 py-1.5 bg-slate-50 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>クリア</span>
                  </button>
                </div>
              </div>

              {/* Status Chips & Filter Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setBatchFilter('all')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer ${
                      batchFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-2xs font-extrabold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    すべて ({batchItems.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchFilter('valid')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      batchFilter === 'valid'
                        ? 'bg-emerald-600 text-white shadow-2xs font-extrabold'
                        : 'text-emerald-800 hover:bg-emerald-50'
                    }`}
                  >
                    <Check className="w-3 h-3" />
                    <span>登録可能 ({toRegisterCount})</span>
                  </button>
                  {textDuplicateBatchCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setBatchFilter('text_duplicate')}
                      className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                        batchFilter === 'text_duplicate'
                          ? 'bg-amber-600 text-white shadow-2xs font-extrabold'
                          : 'text-amber-900 hover:bg-amber-100/70 font-extrabold'
                      }`}
                    >
                      <AlertTriangle className="w-3 h-3 text-amber-500" />
                      <span>問題文重複候補 ({textDuplicateBatchCount})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setBatchFilter('warning')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      batchFilter === 'warning'
                        ? 'bg-amber-500 text-white shadow-2xs font-extrabold'
                        : 'text-amber-800 hover:bg-amber-50'
                    }`}
                  >
                    <AlertTriangle className="w-3 h-3" />
                    <span>警告あり ({warningBatchCount})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchFilter('invalid')}
                    className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      batchFilter === 'invalid'
                        ? 'bg-rose-600 text-white shadow-2xs font-extrabold'
                        : 'text-rose-800 hover:bg-rose-50'
                    }`}
                  >
                    <AlertCircle className="w-3 h-3" />
                    <span>除外・エラー ({invalidBatchCount})</span>
                  </button>
                </div>

                <div className="text-[11px] text-slate-500 font-bold">
                  登録対象: <strong className="text-emerald-700">{toRegisterCount}</strong> 件
                  {textDuplicateBatchCount > 0 && (
                    <span className="ml-2 text-amber-800">
                      （問題文重複候補: <strong className="font-extrabold">{textDuplicateBatchCount}</strong> 件）
                    </span>
                  )}
                  <span className="ml-1 text-slate-500">/ 全 {batchItems.length} 件</span>
                </div>
              </div>
            </div>

            {/* Duplicate Candidates Warning & Batch Action Banner */}
            {textDuplicateBatchCount > 0 && (
              <div className="bg-gradient-to-r from-amber-50 via-orange-50 to-amber-50 border-2 border-amber-300 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 animate-fadeIn">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
                      <AlertTriangle className="w-5 h-5 stroke-[2.5]" />
                    </div>
                    <div>
                      <h4 className="text-sm sm:text-base font-black text-amber-950 flex items-center gap-2">
                        <span>問題文一致の重複警告（{textDuplicateBatchCount} 件の重複候補）</span>
                      </h4>
                      <p className="text-xs text-amber-900 leading-relaxed mt-0.5">
                        本文（空白・改行・全角空白を除去）が既存問題または同一バッチ先行項目と完全一致しています。安全のため初期状態では<strong>「スキップ（登録除外）」</strong>に隔離されています。各カードまたは一括ボタンで、既存問題の<strong>「解説を更新」</strong>・新規として<strong>「取り込む」</strong>・<strong>「スキップ」</strong>を選んでください。
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                    <button
                      type="button"
                      onClick={() => handleSetAllCandidatesAction('import')}
                      className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-2xs transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>重複候補をすべて取り込む</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllCandidatesAction('skip')}
                      className="px-3.5 py-1.5 bg-white hover:bg-amber-100/70 border border-amber-300 text-amber-900 rounded-xl text-xs font-black shadow-2xs transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>すべてスキップ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllCandidatesAction('update')}
                      className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black shadow-2xs transition-all cursor-pointer active:scale-95 flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>重複候補をすべて既存更新</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Batch Edit Warning Toast Banner */}
            {batchEditWarning && (
              <div className="bg-amber-50 border border-amber-300 rounded-2xl p-3 sm:p-4 text-xs text-amber-900 font-bold flex items-center justify-between gap-3 animate-fadeIn shadow-2xs">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>{batchEditWarning}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBatchEditWarning(null)}
                  className="px-2.5 py-1 bg-white hover:bg-amber-100 text-amber-900 rounded-lg text-xs font-bold transition-colors cursor-pointer border border-amber-200"
                >
                  閉じる
                </button>
              </div>
            )}

            {/* Selection Toolbar & Bulk Apply Panel */}
            <div className="bg-white rounded-2xl border border-indigo-200/90 shadow-2xs overflow-hidden space-y-0">
              {/* Top Selection Status Bar */}
              <div className="p-3 sm:p-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 font-black text-slate-800 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filteredBatchItems.length > 0 && filteredBatchItems.every((item) => selectedBatchItemIds.has(item.id))}
                      onChange={() => handleSelectAll(true)}
                      className="w-4 h-4 rounded text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span>表示中の全 {filteredBatchItems.length} 件を選択</span>
                  </label>
                  <span className="text-slate-300">|</span>
                  <span className="font-extrabold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                    {selectedBatchItemIds.size} 件選択中（全 {batchItems.length} 件）
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {selectedBatchItemIds.size > 0 ? (
                    <>
                      <button
                        type="button"
                        onClick={handleResetSelectedItems}
                        className="px-2.5 py-1 font-bold text-slate-600 hover:text-rose-600 bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-xl transition-all cursor-pointer flex items-center gap-1 shadow-2xs text-xs"
                        title="選択した項目をすべてファイル読み込み直後の初期値に戻す"
                      >
                        <RotateCcw className="w-3 h-3 text-slate-500" />
                        <span>選択項目を初期値に戻す</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedBatchItemIds(new Set())}
                        className="px-2.5 py-1 font-bold text-slate-500 hover:text-slate-800 bg-white border border-slate-200 rounded-xl transition-all cursor-pointer text-xs"
                      >
                        選択解除
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSelectAll(false)}
                      className="text-xs text-indigo-600 hover:text-indigo-800 font-extrabold underline cursor-pointer"
                    >
                      すべての {batchItems.length} 件を選択
                    </button>
                  )}
                </div>
              </div>

              {/* Bulk Apply Drawer (prominently opened when items are selected) */}
              {selectedBatchItemIds.size > 0 ? (
                <div className="p-4 sm:p-5 bg-gradient-to-r from-blue-50/60 via-indigo-50/40 to-slate-50 space-y-4 animate-fadeIn">
                  <div className="flex items-center justify-between pb-2 border-b border-indigo-100">
                    <div>
                      <h4 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-blue-600" />
                        <span>選択した {selectedBatchItemIds.size} 件に一括適用</span>
                      </h4>
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        設定した「出典」「フォルダ」「タグ」を、各フィールドの「適用」ボタンで選択中の全項目へ一括反映します。
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Bulk Field 1: 出典 */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-3">
                      <div>
                        <label className="text-xs font-black text-slate-800 flex items-center gap-1.5 mb-1.5">
                          <School className="w-3.5 h-3.5 text-indigo-600" />
                          <span>一括出典・大学名</span>
                        </label>
                        <SourcePicker
                          id="batch-bulk-source-picker"
                          value={bulkSource}
                          onChange={(s) => setBulkSource(s)}
                          availableSources={sources}
                          problems={problems}
                          onOpenManagement={onOpenSourceManagement}
                          label=""
                          placeholder="例: 北海道大学 / 過去問演習"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyBulkSource}
                        disabled={!bulkSource}
                        className="w-full py-2 px-3 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs active:scale-98"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{selectedBatchItemIds.size} 件に出典を一括適用</span>
                      </button>
                    </div>

                    {/* Bulk Field 2: フォルダ */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-3">
                      <div>
                        <label className="text-xs font-black text-slate-800 flex items-center gap-1.5 mb-1.5">
                          <Folder className="w-3.5 h-3.5 text-blue-600" />
                          <span>一括保存先フォルダ</span>
                        </label>
                        <MultiSelectFolderPicker
                          selectedFolderIds={bulkFolderIds}
                          onChange={(ids) => setBulkFolderIds(ids)}
                          availableFolders={folders}
                          placeholder="一括設定するフォルダを選択"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyBulkFolder}
                        className="w-full py-2 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs active:scale-98"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{selectedBatchItemIds.size} 件にフォルダを一括適用</span>
                      </button>
                    </div>

                    {/* Bulk Field 3: タグ */}
                    <div className="bg-white p-3.5 rounded-xl border border-slate-200/90 shadow-2xs flex flex-col justify-between space-y-3">
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                            <Tag className="w-3.5 h-3.5 text-emerald-600" />
                            <span>一括分野タグ（最大3件）</span>
                          </label>
                          <span className="text-[10px] text-slate-500 font-bold">
                            {bulkTags.length}/3
                          </span>
                        </div>
                        <MultiSelectTagPicker
                          selectedTags={bulkTags}
                          onChange={(t) => setBulkTags(t.slice(0, 3))}
                          availableTags={allAvailableTags}
                        />
                        {/* New tag manual creation */}
                        <div className="flex items-center gap-1 pt-1">
                          <input
                            type="text"
                            value={bulkNewTagInput}
                            onChange={(e) => setBulkNewTagInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddBulkNewTag();
                              }
                            }}
                            placeholder="新しいタグを手入力作成"
                            className="flex-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500 font-sans"
                          />
                          <button
                            type="button"
                            onClick={handleAddBulkNewTag}
                            disabled={!bulkNewTagInput.trim()}
                            className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3 h-3" />
                            <span>追加</span>
                          </button>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleApplyBulkTags}
                        className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs active:scale-98"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{selectedBatchItemIds.size} 件にタグを一括適用</span>
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="px-4 py-2.5 bg-slate-50/70 text-xs text-slate-500 font-medium flex items-center justify-between">
                  <span>※ 各カード左端のチェックボックスをオンにすると、同じ出典・フォルダ・タグを一括適用できます。</span>
                </div>
              )}
            </div>

            {/* List of Batch Items */}
            <div className="space-y-2.5">
              {filteredBatchItems.length === 0 ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-xs font-bold">
                  該当するファイルはありません
                </div>
              ) : (
                filteredBatchItems.map((item, index) => {
                  const isExpanded = expandedItemId === item.id;
                  const isEditing = editingItemIds.has(item.id);
                  const isEdited = isBatchItemEdited(item);
                  const isSelected = selectedBatchItemIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      className={`bg-white rounded-2xl border transition-all overflow-hidden ${
                        !item.isValid
                          ? 'border-slate-300/80 bg-slate-50/50 opacity-80'
                          : item.isTextDuplicate
                          ? item.textDuplicateUserAction === 'import'
                            ? 'border-emerald-300 bg-emerald-50/15 shadow-2xs'
                            : 'border-amber-300 bg-amber-50/25 shadow-2xs'
                          : isSelected
                          ? 'border-blue-400 bg-blue-50/20 shadow-xs'
                          : item.warnings.length > 0
                          ? 'border-amber-200 hover:border-amber-300 shadow-2xs'
                          : 'border-slate-200 hover:border-blue-300 shadow-2xs'
                      }`}
                    >
                      {/* Item Main Row */}
                      <div className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {/* Item Selection Checkbox */}
                          <button
                            type="button"
                            onClick={() => handleToggleSelectItem(item.id)}
                            className="pt-0.5 shrink-0 text-slate-500 hover:text-blue-600 transition-colors cursor-pointer"
                            title={isSelected ? '選択を解除' : '一括適用の対象に選択'}
                            aria-label={`項目 ${index + 1} を選択`}
                          >
                            {isSelected ? (
                              <CheckSquare className="w-5 h-5 text-blue-600 fill-blue-50" />
                            ) : (
                              <Square className="w-5 h-5 text-slate-300 hover:text-slate-500" />
                            )}
                          </button>

                          {/* Status Icon */}
                          <div className="pt-0.5 shrink-0">
                            {item.error ? (
                              <div className="w-6 h-6 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                                <AlertCircle className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            ) : item.isDuplicate ? (
                              <div className="w-6 h-6 rounded-lg bg-slate-200 text-slate-600 flex items-center justify-center" title="重複除外">
                                <RotateCcw className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            ) : item.isTextDuplicate ? (
                              <div
                                className={`w-6 h-6 rounded-lg flex items-center justify-center ${
                                  item.textDuplicateUserAction === 'import'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                                title={`問題文重複候補（${item.textDuplicateUserAction === 'import' ? '取り込む' : 'スキップ'}）`}
                              >
                                <AlertTriangle className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            ) : item.warnings.length > 0 ? (
                              <div className="w-6 h-6 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center" title="警告あり（登録可能）">
                                <AlertTriangle className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center" title="正常（登録可能）">
                                <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                              </div>
                            )}
                          </div>

                          {/* File & Problem Info */}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[10px] font-mono text-slate-500">
                                #{index + 1}
                              </span>
                              <span className="text-xs font-mono text-slate-600 font-bold flex items-center gap-1 truncate max-w-xs" title={item.fileName}>
                                <FileText className="w-3 h-3 text-slate-500 shrink-0" />
                                <span>{item.fileName}</span>
                              </span>
                              {/* Character Count Badge */}
                              <span className={`text-[10.5px] font-mono font-black px-2 py-0.5 rounded-full ${
                                item.charCount === 0
                                  ? 'bg-rose-100 text-rose-800 border border-rose-200'
                                  : 'bg-blue-50 text-blue-700 border border-blue-200/80'
                              }`}>
                                {item.charCount.toLocaleString()} 文字
                              </span>

                              {/* Edited Badge */}
                              {isEdited && (
                                <span className="text-[10px] font-black bg-purple-100 text-purple-800 border border-purple-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                  <Edit3 className="w-2.5 h-2.5" />
                                  <span>編集済み</span>
                                </span>
                              )}

                              {/* Status Badge */}
                              {item.error ? (
                                <span className="text-[10px] font-extrabold bg-rose-100 text-rose-800 px-2 py-0.5 rounded-md">
                                  {item.error}
                                </span>
                              ) : item.isDuplicate ? (
                                <span className="text-[10px] font-extrabold bg-slate-200 text-slate-700 px-2 py-0.5 rounded-md">
                                  重複除外
                                </span>
                              ) : item.isTextDuplicate ? (
                                <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md flex items-center gap-1 ${
                                  item.textDuplicateUserAction === 'import'
                                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                    : 'bg-amber-100 text-amber-950 border border-amber-300'
                                }`}>
                                  <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                  <span>問題文重複: {item.textDuplicateUserAction === 'import' ? '取り込む' : 'スキップ（除外）'}</span>
                                </span>
                              ) : item.warnings.length > 0 ? (
                                <span className="text-[10px] font-extrabold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-md">
                                  登録可能（警告あり）
                                </span>
                              ) : (
                                <span className="text-[10px] font-extrabold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-md">
                                  登録可能
                                </span>
                              )}
                            </div>

                            {/* Problem Title */}
                            <h4 className="text-sm font-extrabold text-slate-900 truncate">
                              {item.problemTitle}
                            </h4>

                            {/* Classifications (Source, Folder, Tags) */}
                            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                              {/* Source */}
                              <span className="flex items-center gap-1">
                                <School className="w-3 h-3 text-slate-500 shrink-0" />
                                {item.source ? (
                                  <span className="bg-indigo-50 text-indigo-700 border border-indigo-200/70 font-bold px-1.5 py-0.2 rounded">
                                    {item.source}
                                  </span>
                                ) : item.originalSource ? (
                                  <span className="bg-amber-50 text-amber-800 border border-amber-200 font-bold px-1.5 py-0.2 rounded" title="既存の出典と一致しませんでした">
                                    出典未一致: {item.originalSource}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">出典未設定</span>
                                )}
                              </span>

                              {/* Folder */}
                              <span className="flex items-center gap-1">
                                <Folder className="w-3 h-3 text-slate-500 shrink-0" />
                                {item.folderName ? (
                                  <span className="bg-blue-50 text-blue-700 border border-blue-200/70 font-bold px-1.5 py-0.2 rounded">
                                    {item.folderName}
                                  </span>
                                ) : item.originalFolder ? (
                                  <span className="bg-amber-50 text-amber-800 border border-amber-200 font-bold px-1.5 py-0.2 rounded" title="既存のフォルダと一致しませんでした">
                                    フォルダ未一致: {item.originalFolder}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">フォルダ未設定</span>
                                )}
                              </span>

                              {/* Tags */}
                              <span className="flex items-center gap-1">
                                <Tag className="w-3 h-3 text-slate-500 shrink-0" />
                                {item.tags.length > 0 ? (
                                  item.tags.map((tg) => (
                                    <span key={tg} className="bg-emerald-50 text-emerald-800 border border-emerald-200/70 font-bold px-1.5 py-0.2 rounded">
                                      {tg}
                                    </span>
                                  ))
                                ) : (
                                  <span className="text-slate-500">タグ未設定</span>
                                )}
                              </span>
                            </div>

                            {/* Warnings detail list */}
                            {item.warnings.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                {item.warnings.map((w, wIdx) => (
                                  <span key={wIdx} className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded font-bold flex items-center gap-1">
                                    <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                                    <span>{w}</span>
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Problem Text Duplicate Callout & Actions */}
                            {item.isTextDuplicate && (
                              <div className="mt-2.5 p-3 bg-amber-50/90 border-2 border-amber-300/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                  <div className="min-w-0 text-xs text-amber-950">
                                    <div className="font-black text-amber-950 flex flex-wrap items-center gap-1">
                                      <span>【問題文一致 重複警告】</span>
                                      {item.textDuplicateType === 'library' ? (
                                        <span>
                                          既存問題 <strong className="font-black text-amber-900 underline decoration-amber-400">「{item.textDuplicateMatches?.[0]}」</strong>
                                          {(item.textDuplicateMatches?.length || 0) > 1 && (
                                            <span className="ml-1 text-amber-800 font-bold">
                                              （ほか {(item.textDuplicateMatches?.length || 0) - 1} 件）
                                            </span>
                                          )}
                                          と本文が完全一致
                                        </span>
                                      ) : (
                                        <span>
                                          同一バッチ内の先行項目 <strong className="font-black text-amber-900 underline decoration-amber-400">「{item.textDuplicateMatches?.[0]}」</strong> と本文が完全一致
                                        </span>
                                      )}
                                    </div>
                                    <p className="text-[11px] text-amber-800 leading-relaxed mt-0.5">
                                      空白・改行・全角空白を除去した問題文が完全に一致しています。初期状態では安全のため登録から除外（スキップ）されています。
                                    </p>
                                  </div>
                                </div>

                                {/* Per-item toggle buttons: [スキップ] / [取り込む] / [既存を更新]（更新は一番下・末尾） */}
                                <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-amber-300 shadow-2xs shrink-0 self-end sm:self-auto">
                                  <button
                                    type="button"
                                    onClick={() => handleSetItemCandidateAction(item.id, 'skip')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                      item.textDuplicateUserAction === 'skip'
                                        ? 'bg-amber-600 text-white font-black shadow-2xs'
                                        : 'text-amber-900 hover:bg-amber-100/70'
                                    }`}
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>スキップ</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSetItemCandidateAction(item.id, 'import')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                      item.textDuplicateUserAction === 'import'
                                        ? 'bg-emerald-600 text-white font-black shadow-2xs'
                                        : 'text-slate-600 hover:bg-emerald-50'
                                    }`}
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>取り込む</span>
                                  </button>
                                  {item.textDuplicateType === 'library' && (
                                    <button
                                      type="button"
                                      onClick={() => handleSetItemCandidateAction(item.id, 'update')}
                                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                                        item.textDuplicateUserAction === 'update'
                                          ? 'bg-blue-600 text-white font-black shadow-2xs'
                                          : 'text-blue-800 hover:bg-blue-50'
                                      }`}
                                    >
                                      <RefreshCw className="w-3 h-3" />
                                      <span>既存を更新</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Action Buttons: Reset, Edit, Expand/Preview */}
                        <div className="flex flex-wrap items-center gap-2 self-end sm:self-center shrink-0">
                          {isEdited && (
                            <button
                              type="button"
                              onClick={() => handleResetItem(item.id)}
                              className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                              title="初期解析値に戻す"
                            >
                              <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
                              <span>元に戻す</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => toggleEditItem(item.id)}
                            className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                              isEditing
                                ? 'bg-blue-600 border-blue-600 text-white font-black shadow-2xs'
                                : 'border-blue-200 bg-blue-50/70 hover:bg-blue-100/70 text-blue-700'
                            }`}
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{isEditing ? '編集を閉じる' : '編集'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedItemId(isExpanded ? null : item.id)}
                            className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <span>{isExpanded ? '閉じる' : '詳細・本文プレビュー'}</span>
                            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      {/* Inline Editing Drawer */}
                      {isEditing && (
                        <div className="border-t border-blue-200 bg-blue-50/25 p-4 space-y-3.5 animate-fadeIn">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-black text-blue-900 flex items-center gap-1.5">
                              <Edit3 className="w-3.5 h-3.5 text-blue-600" />
                              <span>登録前情報の編集（この問題のみ）</span>
                            </span>
                            {isEdited && (
                              <button
                                type="button"
                                onClick={() => handleResetItem(item.id)}
                                className="text-[11px] font-bold text-slate-500 hover:text-slate-800 flex items-center gap-1 underline cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>初期解析値に戻す</span>
                              </button>
                            )}
                          </div>

                          {/* 1. Title */}
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                                <FileText className="w-3.5 h-3.5 text-slate-500" />
                                <span>問題タイトル（任意）</span>
                              </label>
                              <span className="text-[10px] text-slate-500">
                                ※空欄の場合は問題文冒頭が自動表示されます
                              </span>
                            </div>
                            <input
                              type="text"
                              value={item.problemTitle}
                              onChange={(e) => updateBatchItem(item.id, { problemTitle: e.target.value })}
                              placeholder="タイトルを入力（空欄のままでも可）"
                              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium"
                            />
                          </div>

                          {/* 2. Source / University */}
                          <div>
                            <SourcePicker
                              id={`batch-source-edit-${item.id}`}
                              value={item.source}
                              onChange={(newSource) => updateBatchItem(item.id, { source: newSource })}
                              availableSources={sources}
                              problems={problems}
                              onOpenManagement={onOpenSourceManagement}
                              label="出典・大学名（ワンタップ選択可）"
                              placeholder="例: 東京大学 2024年 理系第1問 など"
                            />
                          </div>

                          {/* 3. Folder Assignment */}
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              <span className="flex items-center gap-1">
                                <Folder className="w-3.5 h-3.5 text-blue-600" />
                                <span>保存先フォルダ（複数選択可）</span>
                              </span>
                            </label>
                            {folders.length > 0 ? (
                              <MultiSelectFolderPicker
                                selectedFolderIds={item.folderIds}
                                onChange={(newFolderIds) => {
                                  const folderNames = newFolderIds
                                    .map((fid) => folders.find((f) => f.id === fid)?.name)
                                    .filter(Boolean);
                                  updateBatchItem(item.id, {
                                    folderIds: newFolderIds,
                                    folderName: folderNames.join(', ')
                                  });
                                }}
                                availableFolders={folders}
                                placeholder="保存先フォルダを選択（指定なしで未分類）"
                              />
                            ) : (
                              <p className="text-xs text-slate-500 italic bg-white p-2.5 rounded-xl border border-slate-200">
                                フォルダが未作成です（「未分類」として登録されます）
                              </p>
                            )}
                          </div>

                          {/* 4. Tags Assignment (Max 3) + Manual Tag Creation */}
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                                <Tag className="w-3.5 h-3.5 text-emerald-600" />
                                <span>タグ選択（最大3件・ワンタップ選択）</span>
                              </label>
                              <span className="text-[10px] text-slate-500 font-medium">
                                {item.tags.length}/3件 選択中
                              </span>
                            </div>
                            <MultiSelectTagPicker
                              selectedTags={item.tags}
                              onChange={(newTags) => {
                                if (newTags.length > 3) {
                                  setBatchEditWarning('タグは最大3件まで選択できます');
                                  updateBatchItem(item.id, { tags: newTags.slice(0, 3) });
                                } else {
                                  updateBatchItem(item.id, { tags: newTags });
                                }
                              }}
                              availableTags={allAvailableTags}
                            />

                            {/* Manual Tag Creation in Edit UI */}
                            <div className="mt-2.5 pt-2.5 border-t border-slate-200/80">
                              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                ＋ 新規タグを作成してこの問題に追加（手動作成のみ）
                              </label>
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={itemNewTagInputs[item.id] || ''}
                                  onChange={(e) =>
                                    setItemNewTagInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleCreateNewTagForItem(item.id);
                                    }
                                  }}
                                  placeholder="新規タグ名を入力..."
                                  className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleCreateNewTagForItem(item.id)}
                                  disabled={!itemNewTagInputs[item.id]?.trim()}
                                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-500 text-white text-xs font-bold transition-colors cursor-pointer disabled:cursor-not-allowed flex items-center gap-1 shrink-0"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>タグ作成</span>
                                </button>
                              </div>
                              <p className="text-[10px] text-slate-500 mt-1">
                                ※作成したタグはこのセッションのタグ一覧に追加され、他の問題や一括反映でも利用できます。
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Expandable Preview Section */}
                      {isExpanded && (
                        <div className="border-t border-slate-200 bg-slate-50/80 p-4 space-y-3 text-xs animate-fadeIn">
                          {/* Extracted Problem Statement */}
                          <div>
                            <div className="font-extrabold text-slate-700 mb-1 flex items-center gap-1">
                              <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                              <span>登録される問題文（第1章から抽出）:</span>
                            </div>
                            <div className="bg-white p-3 rounded-xl border border-slate-200 font-sans text-slate-800 whitespace-pre-wrap max-h-32 overflow-y-auto leading-relaxed">
                              {item.problemText || '（問題文なし）'}
                            </div>
                          </div>

                          {/* Cleaned Explanation Markdown Body */}
                          <div>
                            <div className="font-extrabold text-slate-700 mb-1 flex items-center justify-between">
                              <span className="flex items-center gap-1">
                                <FileCode className="w-3.5 h-3.5 text-indigo-600" />
                                <span>登録される解説本文（フロントマター除去済み）:</span>
                              </span>
                              <span className="text-[10px] font-mono text-slate-500">
                                {item.cleanedBody.length.toLocaleString()} 文字
                              </span>
                            </div>
                            <div className="bg-white p-3 rounded-xl border border-slate-200 font-mono text-[11px] text-slate-800 whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
                              {item.cleanedBody || '（解説本文なし）'}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  // Shared editor and preview grid renderer
  const renderEditorGrid = (isCard: boolean) => (
    <div className={`overflow-hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 bg-white min-h-0 ${
      isCard ? 'h-[280px] sm:h-[340px]' : 'flex-1'
    }`}>
      {/* Left Column: Markdown Input */}
      {(viewMode === 'split' || viewMode === 'edit') && (
        <div className={`flex flex-col h-full overflow-hidden ${viewMode === 'edit' ? 'col-span-full' : ''}`}>
          <div className="px-4 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 font-bold shrink-0">
            <span className="flex items-center gap-1.5">
              <Edit3 className="w-3.5 h-3.5 text-blue-600" />
              <span>Markdown解説本文の入力</span>
            </span>
            <span className="text-[11px] font-mono text-slate-500">
              {cleanedText.length.toLocaleString()} 文字
            </span>
          </div>
          <textarea
            value={markdownInput}
            onChange={(e) => {
              setMarkdownInput(e.target.value);
              setSaveError(null);
            }}
            placeholder={`AI（ChatGPT / Claude / Gemini / DeepSeekなど）が出力したMarkdown本文をそのまま貼り付けてください。
※ 「📄 Markdownファイルを選択」ボタンまたはドラッグ＆ドロップ（.md / .txt）での読み込みにも対応しています。

※ 出典・分野・タイトル・フォルダなどのメタ情報がヘッダーやフロントマター（---）に含まれている場合は自動解析されます。

例：
### 📚 1. 問題の再掲
物質Aと物質Bが完全に反応した...

### 💡 2. 【本番戦略と突破口：合否を分ける初手の一歩】
・「完全に反応した」から過不足と限界試薬を判定する...

### 🗣️ 3. 合格者の脳内実況
「さて、まず反応式の係数と物質量の対応を表に置こう...」

### 🔄 4. 【別解研究と1分検算ルーティン】
...

### 📝 5. 減点を許さない模範解答
...

### 💎 6. 【一生モノの武器にする「抽象化メタ解法ルール」】
・「完全に反応した」の条件があれば、迷わず過不足を判定せよ...`}
            className="flex-1 w-full p-4 font-mono text-xs sm:text-sm text-slate-800 focus:outline-hidden resize-none leading-relaxed overflow-y-auto"
            spellCheck={false}
          />
        </div>
      )}

      {/* Right Column: Live KaTeX & Markdown Preview */}
      {(viewMode === 'split' || viewMode === 'preview') && (
        <div className={`flex flex-col h-full overflow-hidden bg-slate-50/40 ${viewMode === 'preview' ? 'col-span-full' : ''}`}>
          <div className="px-4 py-1.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs text-slate-600 font-bold shrink-0">
            <span className="flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-blue-600" />
              <span>描画プレビュー（KaTeX数式対応）</span>
            </span>
            <div className="flex items-center gap-1.5">
              {isUpdatingPreview ? (
                <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200/80 font-bold px-2 py-0.5 rounded-full flex items-center gap-1 animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                  <span>プレビュー更新待ち...</span>
                </span>
              ) : (
                <span className="text-[11px] text-blue-700 bg-blue-100 font-bold px-1.5 py-0.2 rounded">
                  本番表示準拠
                </span>
              )}
            </div>
          </div>

          <div className="flex-1 p-4 sm:p-6 overflow-y-auto">
            {cleanedPreviewText ? (
              <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-2xs">
                <ProgressiveMarkdownPreview
                  text={cleanedPreviewText}
                  isUpdating={isUpdatingPreview}
                />
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center text-slate-500 mx-auto">
                  <FileText className="w-6 h-6 stroke-[1.5]" />
                </div>
                <div className="space-y-1">
                  <p className="text-xs sm:text-sm font-extrabold text-slate-600">
                    Markdown本文を入力すると、リアルタイムでプレビューが表示されます
                  </p>
                  <p className="text-[11px] text-slate-500 max-w-sm mx-auto">
                    KaTeX数式（$ ... $ や $$ ... $$）、見出し、強調、箇条書き、引用ブロックが実際の画面と同じスタイルで描画されます。
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowPromptSection(true)}
                    className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>AI用プロンプトを生成する</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                    title=".md / .markdown / .txt ファイルを選択して読み込み"
                  >
                    <Upload className="w-3.5 h-3.5 text-blue-600" />
                    <span>📄 Markdownファイルを選択</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>クリップボードから貼付</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  if (!isOpen) return null;

  return (
    <div 
      className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-fadeIn"
      role="dialog"
      aria-modal="true"
      aria-labelledby="markdown-import-title"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className={`bg-white rounded-2xl sm:rounded-3xl shadow-2xl border ${isDraggingOver ? 'border-blue-500 ring-4 ring-blue-400/40' : 'border-slate-200/90'} w-full max-w-5xl h-[95vh] max-h-[940px] flex flex-col overflow-hidden relative transition-all`}>
        {/* Drag & Drop Visual Overlay */}
        {isDraggingOver && (
          <div className="absolute inset-0 z-40 bg-blue-600/10 backdrop-blur-xs border-3 border-dashed border-blue-500 rounded-2xl sm:rounded-3xl flex flex-col items-center justify-center p-6 text-center animate-fadeIn pointer-events-none">
            <div className="w-16 h-16 rounded-2xl bg-white text-blue-600 flex items-center justify-center mb-3 shadow-lg border border-blue-200">
              <Upload className="w-8 h-8 text-blue-600 animate-bounce" />
            </div>
            <p className="text-base font-black text-slate-900">
              ここにMarkdownファイルをドロップ
            </p>
            <p className="text-xs text-blue-700 font-bold mt-1 bg-white/90 px-3 py-1 rounded-full shadow-2xs">
              .md / .markdown / .txt ファイルの内容を自動読み込み
            </p>
          </div>
        )}
        
        {/* Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 flex items-center justify-between bg-slate-50/90 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 id="markdown-import-title" className="text-sm sm:text-base font-extrabold text-slate-900 truncate flex items-center gap-2">
                <span>AI解説を取り込む（Markdown形式）</span>
                <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">
                  Markdown直貼り対応
                </span>
              </h3>
              <p className="text-[11px] text-slate-500 truncate font-sans">
                {mode === 'update' 
                  ? '既存の問題を選択してAI解説を上書き更新します' 
                  : 'タグ・フォルダ・出典を付けて新規問題を取り込みます'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-11 h-11 rounded-xl text-slate-500 hover:text-slate-700 hover:bg-slate-200/60 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            aria-label="閉じる"
          >
            <X className="w-4 h-4 stroke-[2.5]" />
          </button>
        </div>

        {/* API生成（主ボタン。対象問題がある場合のみ一番上に出す） */}
        {onAddExplanationInboxItem && targetProblem && (
          <div className="px-4 sm:px-6 py-3 border-b border-slate-200 bg-blue-50/50 shrink-0">
            <ExplanationApiGeneratePanel
              problem={targetProblem}
              inboxContext={{ problems, sources, folders, tags }}
              onAddExplanationInboxItem={onAddExplanationInboxItem}
            />
            <p className="mt-2 text-[11px] font-bold text-slate-500">
              手動で貼り付ける場合は下の登録先から進めてください。
            </p>
          </div>
        )}

        {/* Mode Switcher: Update Existing vs New Problem */}
        <div className="px-4 sm:px-6 py-2 bg-slate-100/90 border-b border-slate-200 shrink-0">
          <div className="bg-white p-1 rounded-xl flex flex-col gap-1 border border-slate-200/90 shadow-2xs">
            <button
              type="button"
              id="md-mode-new-btn"
              onClick={() => {
                setMode('new');
                setSaveError(null);
                setNewTitle('');
                setNewUniversity('');
                setNewTags([]);
                setNewFolderIds([]);
                setNewProblemText('');
              }}
              className={`min-h-[44px] w-full py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-start gap-2 cursor-pointer ${
                mode === 'new'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Plus className={`w-3.5 h-3.5 ${mode === 'new' ? 'text-blue-100' : 'text-slate-500'}`} />
              <span>新規問題として登録</span>
              <span className={`ml-auto text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                mode === 'new' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800'
              }`}>
                個別登録
              </span>
            </button>
            <button
              type="button"
              id="md-mode-batch-btn"
              onClick={() => {
                setMode('batch');
                setSaveError(null);
              }}
              className={`min-h-[44px] w-full py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-start gap-2 cursor-pointer ${
                mode === 'batch'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Files className={`w-3.5 h-3.5 ${mode === 'batch' ? 'text-blue-100' : 'text-slate-500'}`} />
              <span>AI一括取り込み</span>
              <span className={`ml-auto text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                mode === 'batch' ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-800'
              }`}>
                複数ファイル・ZIP
              </span>
            </button>
            <button
              type="button"
              id="md-mode-update-btn"
              onClick={() => {
                setMode('update');
                setSaveError(null);
              }}
              disabled={!targetProblem && problems.length === 0}
              className={`min-h-[44px] w-full py-2 px-3 rounded-lg text-xs font-black transition-all flex items-center justify-start gap-2 cursor-pointer ${
                mode === 'update'
                  ? 'bg-blue-600 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 disabled:opacity-40'
              }`}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${mode === 'update' ? 'text-blue-100' : 'text-slate-500'}`} />
              <span>この問題のAI解説を更新</span>
              <span className={`ml-auto text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                mode === 'update' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
              }`}>
                問題データ保持
              </span>
            </button>
          </div>
        </div>

        {/* Mode A: Target Problem Information & Selector Banner */}
        {mode === 'update' && targetProblem && (
          <div className="bg-indigo-50/60 border-b border-indigo-100 px-4 sm:px-6 py-2.5 shrink-0 text-xs font-sans">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-extrabold text-indigo-900 shrink-0 flex items-center gap-1">
                  <RefreshCw className="w-3.5 h-3.5 text-indigo-600" />
                  <span>更新対象:</span>
                </span>
                {targetProblem.university && (
                  <span className="text-blue-800 bg-blue-100/90 font-bold px-1.5 py-0.5 rounded text-[10.5px] shrink-0">
                    {targetProblem.university}
                  </span>
                )}
                <span className="font-bold text-slate-800 truncate">
                  {targetProblem.title || '（無題の問題）'}
                </span>
                <span className="text-[10px] font-mono bg-indigo-100 text-indigo-700 px-1 py-0.5 rounded shrink-0">
                  ID: {targetProblem.id}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {problems.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowProblemSelector(!showProblemSelector)}
                    className="text-[11px] text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 px-2.5 py-0.5 rounded-lg font-bold shadow-2xs hover:bg-indigo-50 transition-colors cursor-pointer flex items-center gap-1"
                  >
                    <span>対象を変更</span>
                    <ChevronDown className="w-3 h-3" />
                  </button>
                )}
                {hasExistingExplanation && (
                  <button
                    type="button"
                    onClick={() => setShowCurrentExplanation(!showCurrentExplanation)}
                    className="text-[11px] font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
                  >
                    {showCurrentExplanation ? '現在の解説を隠す' : '現在の解説を確認'}
                  </button>
                )}
                {hasExistingExplanation && !markdownInput && (
                  <button
                    type="button"
                    onClick={handleLoadExisting}
                    className="text-[10px] bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 px-2 py-0.5 rounded-lg font-bold shadow-2xs cursor-pointer"
                    title="現在の解説内容をテキストエリアに読み込んで編集"
                  >
                    現在の解説を読込
                  </button>
                )}
              </div>
            </div>

            {/* Target Problem Selection Dropdown */}
            {showProblemSelector && problems.length > 1 && (
              <div className="mt-2 p-2 bg-white rounded-xl border border-indigo-200 shadow-md max-h-40 overflow-y-auto space-y-1">
                <div className="text-[10.5px] font-bold text-slate-500 px-1 mb-1">
                  更新対象の問題を選択してください（全{problems.length}問）:
                </div>
                {problems.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setSelectedProblemId(p.id);
                      setShowProblemSelector(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      p.id === targetProblem.id
                        ? 'bg-indigo-100 text-indigo-900 font-bold'
                        : 'hover:bg-slate-100 text-slate-700'
                    }`}
                  >
                    <span className="truncate">
                      [{p.university || '出典未設定'}] {p.title || '（無題）'}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                      ID: {p.id}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Existing Explanation Overwrite Warning Banner in Update Mode */}
        {mode === 'update' && hasExistingExplanation && (
          <div className="bg-amber-50/90 border-b border-amber-200/80 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 shrink-0 text-xs text-amber-900 font-sans">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>上書き確認:</strong> この問題にはすでに解説（{existingExplanation.length.toLocaleString()}文字）が登録されています。保存時に確認ダイアログが表示されます。（問題文・大学名・タグ・フォルダ・学習履歴・対話ログ・メモは<strong>一切変更されず保持</strong>されます）
              </span>
            </div>
          </div>
        )}

        {/* View Current Explanation Accordion */}
        {mode === 'update' && showCurrentExplanation && hasExistingExplanation && (
          <div className="bg-slate-50 border-b border-slate-200 p-4 max-h-48 overflow-y-auto shrink-0 text-xs text-slate-700 font-sans">
            <div className="font-extrabold text-slate-800 mb-1 flex items-center justify-between">
              <span>📖 現在保存されている解説本文（参考）:</span>
              <button
                type="button"
                onClick={() => setShowCurrentExplanation(false)}
                className="text-slate-500 hover:text-slate-600 text-xs"
              >
                ✕ 閉じる
              </button>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs">
              <RenderMarkdown text={existingExplanation} />
            </div>
          </div>
        )}



        {/* Toolbar: View Switcher & Action Buttons */}
        <div className="px-4 sm:px-6 py-2 border-b border-slate-200/80 bg-white flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5">
            {/* View Mode Tabs */}
            <div className="inline-flex rounded-xl p-0.5 bg-slate-100 border border-slate-200/90 text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setPreviewText(markdownInput);
                  setIsUpdatingPreview(false);
                  setViewMode('split');
                }}
                className={`hidden md:flex items-center gap-1.5 px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'split'
                    ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Columns className="w-3.5 h-3.5" />
                <span>左右分割</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('edit')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'edit'
                    ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>入力 (Markdown)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewText(markdownInput);
                  setIsUpdatingPreview(false);
                  setViewMode('preview');
                }}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-lg transition-all cursor-pointer ${
                  viewMode === 'preview'
                    ? 'bg-white text-blue-700 shadow-2xs font-extrabold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>プレビュー</span>
              </button>
            </div>

            {/* Live Sections Detection Badges */}
            <div className="hidden lg:flex items-center gap-1 pl-2 text-[10px] font-bold">
              <span className="text-slate-500">構成検出:</span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection1 ? 'bg-blue-100 text-blue-800' : 'bg-slate-100 text-slate-500'}`}>
                1.問題
              </span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection2 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>
                2.読み始め
              </span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection3 ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-500'}`}>
                3.独り言
              </span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection4 ? 'bg-slate-200 text-slate-700' : 'bg-slate-100 text-slate-500'}`}>
                4.別解
              </span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection5 ? 'bg-slate-200 text-slate-700' : 'bg-slate-100 text-slate-500'}`}>
                5.模範
              </span>
              <span className={`px-1.5 py-0.5 rounded ${sectionStats.hasSection6 ? 'bg-purple-100 text-purple-800 font-extrabold' : 'bg-slate-100 text-slate-500'}`}>
                6.メタ解法
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {/* Prompt Generator Toggle Button */}
            <button
              type="button"
              onClick={() => setShowPromptSection(!showPromptSection)}
              className={`px-3 py-1 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                showPromptSection
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-700 shadow-2xs font-extrabold'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>AI用プロンプト作成</span>
              {showPromptSection ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>

            {/* Hidden File Input */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileInputChange}
              onClick={(e) => {
                (e.target as HTMLInputElement).value = '';
              }}
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              className="hidden"
              id="markdown-file-upload-input"
              aria-label="Markdownファイルを選択"
            />

            {/* Markdown File Select Button */}
            <button
              type="button"
              id="markdown-file-select-btn"
              onClick={() => fileInputRef.current?.click()}
              className="px-3 py-1 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
              title=".md / .markdown / .txt ファイルを選択して読み込み"
            >
              {fileLoadedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[2.5]" />
                  <span className="text-emerald-700 font-extrabold">{fileLoadedMessage || 'ファイル読込完了！'}</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5 text-blue-600" />
                  <span>📄 Markdownファイルを選択</span>
                </>
              )}
            </button>

            {/* Paste from Clipboard Button */}
            <button
              type="button"
              onClick={handlePasteFromClipboard}
              className="px-3 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs active:scale-95"
              title="クリップボードのMarkdownを貼り付け"
            >
              {copiedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[2.5]" />
                  <span className="text-emerald-700">貼り付け完了！</span>
                </>
              ) : (
                <>
                  <ClipboardPaste className="w-3.5 h-3.5 text-blue-600" />
                  <span>貼付</span>
                </>
              )}
            </button>

            {/* Clear Input Button */}
            {markdownInput && (
              <button
                type="button"
                onClick={() => {
                  setMarkdownInput('');
                  setPreviewText('');
                  setIsUpdatingPreview(false);
                }}
                className="px-2 py-1 text-slate-500 hover:text-rose-600 rounded-lg text-xs font-bold transition-colors cursor-pointer"
                title="入力をクリア"
              >
                クリア
              </button>
            )}
          </div>
        </div>

        {/* AI Prompt Generator Drawer */}
        {showPromptSection && (
          <div className="bg-gradient-to-r from-indigo-50 via-blue-50 to-slate-50 border-b border-indigo-200/80 p-3 sm:p-4 shrink-0 space-y-2.5 animate-fadeIn">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                </div>
                <div>
                  <h4 className="text-xs sm:text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <span>北海道大学 理科の箱 専属講師 プロンプト</span>
                    <span className="text-[10px] bg-indigo-100 text-indigo-800 font-bold px-1.5 py-0.2 rounded">
                      Markdown出力版
                    </span>
                  </h4>
                  <p className="text-[11px] text-slate-600 font-sans">
                    このプロンプトをAIに渡すと、アプリに最適化された6段階のMarkdown解説が出力されます。
                  </p>
                </div>
              </div>

              {/* Input Type Selector */}
              <div className="flex items-center gap-1 bg-white p-0.5 rounded-lg border border-indigo-200 shrink-0 text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setPromptInputType('text')}
                  className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                    promptInputType === 'text'
                      ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  テキスト入力用
                </button>
                <button
                  type="button"
                  onClick={() => setPromptInputType('image')}
                  className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                    promptInputType === 'image'
                      ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  画像添付用
                </button>
                <button
                  type="button"
                  onClick={() => setPromptInputType('pdf')}
                  className={`px-2 py-0.5 rounded transition-all cursor-pointer ${
                    promptInputType === 'pdf'
                      ? 'bg-indigo-600 text-white shadow-2xs font-extrabold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  PDF添付用
                </button>
              </div>
            </div>

            {/* Action Bar for Prompt */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold shadow-xs flex items-center gap-1.5 transition-all cursor-pointer active:scale-95 ${
                    promptCopied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-500/20'
                  }`}
                >
                  {promptCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                      <span>プロンプトをコピーしました！</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>プロンプトをコピー</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => setShowPromptPreview(!showPromptPreview)}
                  className="px-2.5 py-1.5 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {showPromptPreview ? 'プロンプト本文を隠す' : 'プロンプト本文を確認'}
                </button>

                {onOpenPromptEditor && (
                  <button
                    type="button"
                    onClick={onOpenPromptEditor}
                    className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                    title="AI解説プロンプトをWebアプリ上で編集・カスタマイズ"
                  >
                    <Settings className="w-3.5 h-3.5 text-indigo-600" />
                    <span>プロンプトを編集</span>
                  </button>
                )}
              </div>

              {/* Quick Jump Buttons to AI Services */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleCopyAndOpenExternalAi('https://aistudio.google.com/u/2/prompts/new_chat')}
                  className="px-2.5 py-1 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-bold shadow-2xs flex items-center gap-1 transition-all cursor-pointer"
                  title="プロンプトをコピーして Google AI Studio を開く"
                >
                  <ExternalLink className="w-3 h-3 text-indigo-600" />
                  <span>Google AI Studio</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyAndOpenExternalAi('https://chatgpt.com/')}
                  className="px-2.5 py-1 bg-white hover:bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold shadow-2xs flex items-center gap-1 transition-all cursor-pointer"
                  title="プロンプトをコピーして ChatGPT を開く"
                >
                  <ExternalLink className="w-3 h-3 text-emerald-600" />
                  <span>ChatGPT</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyAndOpenExternalAi('https://claude.ai/')}
                  className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold shadow-2xs flex items-center gap-1 transition-all cursor-pointer"
                  title="プロンプトをコピーして Claude を開く"
                >
                  <ExternalLink className="w-3 h-3 text-amber-600" />
                  <span>Claude</span>
                </button>
              </div>
            </div>

            {/* Prompt Preview Block */}
            {showPromptPreview && (
              <div className="bg-white p-3 rounded-xl border border-indigo-200/80 max-h-48 overflow-y-auto text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed">
                {generatedPrompt}
              </div>
            )}
          </div>
        )}

        {/* Main Content Area: Batch Mode vs New Mode vs Update Mode */}
        {mode === 'batch' ? (
          renderBatchWorkspace()
        ) : mode === 'new' ? (
          <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4 bg-slate-100/60 min-h-0 font-sans">
            {/* Step 1: Editor & Preview Card */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden flex flex-col shrink-0">
              {renderEditorGrid(true)}
            </div>

            {/* Step 2: 保存前の詳細設定（タグ・出典・フォルダ・タイトル） Card (Exact same as JSON import) */}
            <div className="bg-slate-50 border-2 border-blue-200/80 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
              {/* Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-xs shadow-xs shrink-0">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="text-xs sm:text-sm font-black text-slate-900">
                        保存前の詳細設定（タグ・出典・フォルダ・タイトル）
                      </h4>
                      <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full">
                        新規問題登録
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      解説がまだ無くても、問題文だけで登録できます（解説は後から足せます）。タグ・出典・フォルダ分け・タイトルは任意です。
                    </p>
                  </div>
                </div>

                {hasDetectedMetadata && (
                  <button
                    type="button"
                    onClick={handleApplyDetectedMetadata}
                    className="px-2.5 py-1 text-[11px] font-bold bg-white text-blue-700 border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors self-start sm:self-auto cursor-pointer shrink-0 flex items-center gap-1 shadow-2xs"
                    title="Markdownヘッダーから出典・タグを反映"
                  >
                    <Sparkles className="w-3 h-3 text-blue-600" />
                    <span>Markdownから情報を反映</span>
                  </button>
                )}
              </div>

              {/* Problem Configuration Form */}
              <div className="space-y-3.5 bg-white p-4 rounded-xl border border-slate-200/90 shadow-2xs">
                {/* 1. Tags Selection (Strictly from user's existing tags) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-blue-600" />
                      <span>分野タグ（既存のタグから選択・複数可）</span>
                    </label>
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                      ✓ 勝手に新しいタグは増えません
                    </span>
                  </div>

                  {/* Existing tags click chips */}
                  {tags.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {tags.map((tag) => {
                        const isSelected = newTags.includes(tag);
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => {
                              const updated = isSelected
                                ? newTags.filter((t) => t !== tag)
                                : newTags.length < 3
                                ? [...newTags, tag]
                                : newTags;
                              setNewTags(updated);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                              isSelected
                                ? 'bg-blue-600 text-white shadow-xs'
                                : 'bg-slate-100/90 text-slate-700 hover:bg-slate-200/80'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                            <span>{tag}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 italic mb-2">
                      ※タグがまだ登録されていません
                    </p>
                  )}

                  <MultiSelectTagPicker
                    selectedTags={newTags}
                    onChange={(updated) => setNewTags(updated)}
                    availableTags={tags}
                  />
                </div>

                {/* 2. Source / University (One-tap selection & management) */}
                <div>
                  <SourcePicker
                    id="markdown-import-univ-input"
                    value={newUniversity}
                    onChange={(newUniv) => setNewUniversity(newUniv)}
                    availableSources={sources}
                    problems={problems}
                    onOpenManagement={onOpenSourceManagement}
                    label="出典・大学名（ワンタップ選択可）"
                    placeholder="例: 東京大学 2024年 理系第1問 / 駿台全国模試 など"
                  />
                </div>

                {/* 3. Folder Assignment */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-blue-600" />
                      <span>保存先フォルダ（フォルダ分け・複数可）</span>
                    </label>
                    {newFolderIds.length > 0 && (
                      <span className="text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200/80 px-2 py-0.5 rounded font-bold">
                        ※前回と同じフォルダを自動選択中
                      </span>
                    )}
                  </div>
                  {folders.length > 0 ? (
                    <MultiSelectFolderPicker
                      selectedFolderIds={newFolderIds}
                      onChange={(ids) => {
                        setNewFolderIds(ids);
                        saveLastUsedImportFolderIds(ids);
                        setUserEditedFolders(true);
                      }}
                      availableFolders={folders}
                      placeholder="保存先フォルダを選択（指定なしで未分類）"
                    />
                  ) : (
                    <p className="text-xs text-slate-500 italic bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                      フォルダが未作成です（「未分類」として保存されます）
                    </p>
                  )}
                </div>

                {/* 4. Title (Blank by default per user request) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-500" />
                      <span>タイトル（任意・空白のままでOK）</span>
                    </label>
                    <span className="text-[10px] text-blue-700 bg-blue-50 px-2 py-0.5 rounded font-bold">
                      ※空白推奨
                    </span>
                  </div>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="空白のままでOK（問題一覧では問題文の冒頭が自動表示されます）"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-medium"
                  />
                  <p className="text-[10.5px] text-slate-500 mt-1">
                    ※タイトルを空欄にしておくと、問題一覧やカードには問題文の内容が自動的にきれいにプレビュー表示されます。
                  </p>
                </div>

                {/* 5. Problem Text Area */}
                <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between flex-wrap gap-1.5">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-blue-600" />
                        <span>問題文（必須・KaTeX数式対応）</span>
                      </label>
                      {newProblemText && !userEditedProblemText && (
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full flex items-center gap-1">
                          <Sparkles className="w-2.5 h-2.5 text-emerald-600" />
                          <span>第1章から自動抽出済み</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      {cleanedText && (
                        <button
                          type="button"
                          onClick={handleExtractProblemText}
                          className="text-[11px] text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 border border-blue-200 px-2.5 py-1 rounded-lg font-bold transition-all cursor-pointer flex items-center gap-1 shadow-2xs active:scale-95"
                          title="Markdownの第1章（問題の再掲）から問題文を再抽出"
                        >
                          <Sparkles className="w-3 h-3 text-blue-600" />
                          <span>第1章から再抽出</span>
                        </button>
                      )}
                      {newProblemText && (
                        <button
                          type="button"
                          onClick={() => {
                            setNewProblemText('');
                            setUserEditedProblemText(true);
                          }}
                          className="text-[10.5px] text-slate-500 hover:text-rose-600 font-bold px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                          title="問題文入力をクリア"
                        >
                          クリア
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    value={newProblemText}
                    onChange={(e) => {
                      setNewProblemText(e.target.value);
                      setUserEditedProblemText(true);
                    }}
                    rows={3}
                    placeholder="問題文を入力してください（Markdown貼り付け時に第1章から自動抽出されます）"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-sans leading-relaxed"
                  />
                  <div className="flex items-center justify-between text-[10.5px] text-slate-500">
                    <span>※$ ... $ や $$ ... $$ のKaTeX数式表記に対応しています</span>
                    <span>{newProblemText.length}文字</span>
                  </div>
                </div>
              </div>

              {/* Final Save Button in Card */}
              <button
                type="button"
                id="create-markdown-problem-card-btn"
                onClick={handleCreateNewProblemClick}
                disabled={!newProblemText.trim() || isSaving}
                className={`w-full py-3.5 px-4 rounded-xl font-extrabold text-xs sm:text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer ${
                  !newProblemText.trim() || isSaving
                    ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                    : 'bg-emerald-600 hover:bg-emerald-700 active:scale-98 text-white'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>新規問題として保存中...</span>
                  </>
                ) : (
                  <>
                    <span>この設定で新規問題として保存して開く 🚀</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              {/* Link to switch to update mode if target problem is available */}
              {targetProblem && (
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => setMode('update')}
                    className="text-xs text-slate-500 hover:text-indigo-600 underline font-medium cursor-pointer"
                  >
                    ※ 新規追加ではなく、既存の問題「{targetProblem.title || targetProblem.university || '選択中の問題'}」の解説を上書き更新したい場合はこちら
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : (
          renderEditorGrid(false)
        )}

        {/* Footer: Error Display & Action Buttons */}
        <div className="px-4 sm:px-6 py-3 border-t border-slate-200 bg-slate-50/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-600 font-sans">
            {saveError ? (
              <span className="text-rose-600 font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{saveError}</span>
              </span>
            ) : mode === 'batch' ? (
              <span className="text-slate-600 flex items-center gap-1.5 font-sans font-bold">
                <Info className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>
                  【AI一括取り込み】フロントマターから各メタ情報を自動解析し登録します。完了後のGist自動同期は行われません（完了バナーからその場で送信できます）。
                </span>
              </span>
            ) : mode === 'update' ? (
              <span className="text-slate-500 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span>
                  【既存問題の更新】解説フィールド（analysisResult等）のみを更新します。問題文・タグ・メモ・学習履歴は保護されます。
                </span>
              </span>
            ) : (
              <span className="text-slate-500 flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span>
                  【新規問題の登録】タグ・フォルダ・出典を付けて安全に追加保存されます。既存データは変更されません。
                </span>
              </span>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isRegisteringBatch}
              className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 border border-slate-300 transition-colors cursor-pointer"
            >
              キャンセル
            </button>

            {mode === 'batch' ? (
              <button
                type="button"
                id="execute-batch-register-footer-btn"
                onClick={handleExecuteBatchRegister}
                disabled={validBatchCount === 0 || isRegisteringBatch || isReadingBatch}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-extrabold text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer ${
                  validBatchCount === 0 || isRegisteringBatch || isReadingBatch
                    ? 'bg-slate-400 cursor-not-allowed opacity-60'
                    : 'bg-blue-600 hover:bg-blue-700 active:scale-95 shadow-blue-500/20'
                }`}
              >
                {isRegisteringBatch ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>登録中 ({batchRegisterProgress ? `${batchRegisterProgress.current}/${batchRegisterProgress.total}` : ''})...</span>
                  </>
                ) : (
                  <>
                    <CheckCheck className="w-4 h-4 text-white" />
                    <span>すべて登録（{validBatchCount}件）</span>
                  </>
                )}
              </button>
            ) : mode === 'update' ? (
              <button
                type="button"
                id="save-markdown-explanation-btn"
                onClick={handleUpdateClick}
                disabled={!cleanedText || isSaving}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-extrabold text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer ${
                  !cleanedText || isSaving
                    ? 'bg-slate-400 cursor-not-allowed opacity-60'
                    : 'bg-indigo-600 hover:bg-indigo-700 active:scale-95 shadow-indigo-500/20'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>更新中...</span>
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 text-indigo-200" />
                    <span>
                      {hasExistingExplanation ? 'この問題のAI解説を更新（上書き）' : 'この問題にAI解説を登録'}
                    </span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                id="create-markdown-problem-footer-btn"
                onClick={handleCreateNewProblemClick}
                disabled={!newProblemText.trim() || isSaving}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-xs font-extrabold text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer ${
                  !newProblemText.trim() || isSaving
                    ? 'bg-slate-400 cursor-not-allowed opacity-60'
                    : 'bg-emerald-600 hover:bg-emerald-700 active:scale-95 shadow-emerald-500/20'
                }`}
              >
                {isSaving ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    <span>新規登録中...</span>
                  </>
                ) : (
                  <>
                    <span>新規問題として保存する</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Overwrite Confirmation Dialog Modal (Overlay inside modal) */}
        {showOverwriteConfirm && targetProblem && (
          <div className="fixed inset-0 z-60 bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl border border-amber-300 max-w-md w-full p-6 space-y-4 animate-scaleIn">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-amber-600" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-base font-extrabold text-slate-900">
                    既存のAI解説を上書き更新しますか？
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 truncate">
                    対象問題: <strong className="text-slate-800">{targetProblem.title || '（無題）'}</strong>
                  </p>
                  <p className="text-[10.5px] font-mono text-slate-500">
                    ID: {targetProblem.id}
                  </p>
                </div>
              </div>

              <div className="bg-amber-50 rounded-xl p-3 border border-amber-200 text-xs text-amber-900 space-y-1.5">
                <p>
                  現在保存されている解説（<strong>{existingExplanation.length.toLocaleString()}文字</strong>）が、今回入力したMarkdown本文（<strong>{cleanedText.length.toLocaleString()}文字</strong>）で上書きされます。
                </p>
                <div className="text-[11px] text-amber-800 bg-white/60 p-2 rounded-lg border border-amber-200/60 space-y-0.5">
                  <div className="font-bold">🛡️ データ保護の確認:</div>
                  <div>・問題文、大学名、分野・タグは変更されません</div>
                  <div>・学習履歴、読み始めクイズ結果、対話ログ、ミス記録はすべて保持されます</div>
                  <div>・問題IDは変更されません</div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowOverwriteConfirm(false)}
                  disabled={isSaving}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-slate-300 transition-colors cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  id="confirm-overwrite-save-btn"
                  onClick={executeUpdateExisting}
                  disabled={isSaving}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-extrabold bg-amber-600 hover:bg-amber-700 text-white shadow-sm flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  {isSaving ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>上書き中...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>上書き更新を実行する</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
