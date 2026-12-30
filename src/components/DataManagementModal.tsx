/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { ApiKeySettings } from './ApiKeySettings';
import { 
  Download, 
  Upload, 
  RotateCcw, 
  X, 
  CheckCircle2, 
  AlertTriangle, 
  FileJson, 
  Database, 
  Sparkles,
  Info,
  Layers,
  MessageSquare,
  ClipboardPaste,
  FileCode,
  Check,
  Trash2,
  HelpCircle,
  FileText,
  FolderArchive,
  Folder,
  Tag,
  Bot,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Zap,
  ShieldCheck,
  FileArchive,
  Sliders,
  Undo2,
  RefreshCw,
  Eye,
  EyeOff
} from 'lucide-react';
import { MathProblem, ChatMessage, CrossProblemNote, ProblemFolder, TriggerCard, SolutionTheme, CorrectionRecord } from '../types';
import { normalizeProblemFolderIds } from '../lib/folderUtils';
import { sanitizeSmallUnits } from '../lib/smallUnits';
import { sanitizeGuidanceChain } from '../lib/guidanceChain';
import { sanitizeDiscourseSubmissions } from '../lib/discourseShelf';
import { readStorageEstimate, type StorageEstimateInfo } from '../lib/storageEstimate';
import { sanitizeSubjectPayload } from '../lib/subjectPayload';
import { sanitizeAnswerFigureFile, sanitizeFigureMasks, sanitizeFigurePins, sanitizeFigureStrokes } from '../lib/figureAnnotations';
import { DEFAULT_BOTTOM_BAR_TABS, DEFAULT_HIDDEN_TABS, DEFAULT_TAB_ORDER, MAX_BOTTOM_BAR_TABS, PINNED_TAB_ID, TAB_LABELS } from '../lib/tabOrder';
import { loadQuickKeywords, saveQuickKeywords, DEFAULT_QUICK_KEYWORDS } from '../lib/quizUtils';
import { parseProblemFields, serializeProblemFields } from '../lib/tagUtils';
import { extractEffectiveStrategyAndBreakthrough, extractEffectiveMetaSolutionRule } from '../lib/problemUtils';
import {
  BackupDataFormat,
  BackupExtraCollections,
  analyzeBackupStats,
  formatLocalFileStamp,
  buildBackupPayload,
  createCompressedBackupZip,
  extractBackupJsonText,
  formatBytes,
  downloadBlobSafely
} from '../lib/backupUtils';
import { SubconsciousMemo } from '../hooks/useSubconsciousMemos';
import { repairAndParseJson } from '../lib/jsonRepairUtils';
import { parseTriggerCardsFromFlexibleText } from '../lib/triggerTextParser';
import { parseProblemsFromMarkdownDocument } from '../lib/markdownProblemParser';
import {
  partitionValid,
  mathProblemSchema,
  problemFolderSchema,
  crossProblemNoteSchema,
  triggerCardSchema,
  solutionThemeSchema,
  subconsciousMemoSchema,
  correctionRecordSchema,
} from '../lib/dataSchemas';
import {
  AutoBackupMeta,
  AutoBackupRestoreData,
  MAX_AUTO_BACKUP_GENERATIONS,
  listAutoSnapshots,
  loadAutoSnapshotPayload,
} from '../lib/autoBackup';

interface DataManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** AI解説プロンプト編集を開く（v156: ヘッダーからこの管理画面へ移設） */
  onOpenPromptEditor?: () => void;
  problems: MathProblem[];
  tags: string[];
  folders?: ProblemFolder[];
  crossNotes?: CrossProblemNote[];
  triggerCards?: TriggerCard[];
  solutionThemes?: SolutionTheme[];
  subconsciousMemos?: SubconsciousMemo[];
  /** バックアップに含める追加コレクション（ミス記録・付箋メモ等、v290） */
  backupExtra?: BackupExtraCollections;
  onImportMerge: (
    importedProblems: MathProblem[],
    importedTags: string[],
    importedCrossNotes?: CrossProblemNote[],
    importedFolders?: ProblemFolder[],
    importedTriggerCards?: TriggerCard[],
    importedSolutionThemes?: SolutionTheme[],
    importedSubconsciousMemos?: SubconsciousMemo[],
    importedExtra?: BackupExtraCollections
  ) => Promise<boolean | void> | boolean | void;
  onImportOverwrite: (
    importedProblems: MathProblem[],
    importedTags: string[],
    importedCrossNotes?: CrossProblemNote[],
    importedFolders?: ProblemFolder[],
    importedTriggerCards?: TriggerCard[],
    importedSolutionThemes?: SolutionTheme[],
    importedSubconsciousMemos?: SubconsciousMemo[],
    importedExtra?: BackupExtraCollections
  ) => Promise<boolean | void> | boolean | void;
  onResetToDefault: () => void;
  onCreateAutoBackup?: () => Promise<void>;
  onRestoreAutoBackup?: (restore: AutoBackupRestoreData) => Promise<boolean | void> | boolean | void;
  /** タブバーの並び順設定（App が保持し、localStorage + Gist に同期する） */
  tabOrder?: string[];
  hiddenTabs?: string[];
  onTabOrderChange?: (order: string[]) => void;
  onHiddenTabsChange?: (hidden: string[]) => void;
  /** 下タブバーに出すタブ（App が保持し、ui_settings として同期する） */
  bottomBarTabs?: string[];
  onBottomBarTabsChange?: (tabs: string[]) => void;
}

export type { BackupDataFormat };

/**
 * Universal JSON Parser for Math Problems, Folders, CrossNotes, TriggerCards, SolutionThemes, and SubconsciousMemos:
 * Supports:
 * - Pattern A: Single problem object { "id": ..., "title": ..., "analysisResult": ... }
 * - Pattern B: Array of problems [ { ... }, { ... } ]
 * - Pattern C: Full backup object { "problems": [...], "tags": [...], "folders": [...], "crossNotes": [...], "triggerCards": [...], "solutionThemes": [...], "subconsciousMemos": [...] }
 * - Pattern D: Section-only backup objects (where problems might be empty or omitted)
 * - Pattern E: Markdown fenced code blocks (from AI chat)
 */
export function parseImportJsonString(text: string): BackupDataFormat {
  if (!text || !text.trim()) {
    throw new Error('入力データが空です。JSON文字列を入力してください。');
  }

  let rawJson: any;

  // 1. Try robust JSON repair & parse first
  try {
    rawJson = repairAndParseJson(text);
  } catch (jsonErr: any) {
    // 2. Fallback: Check if the text is plain text / Markdown Trigger Cards
    // (e.g. TRIGGER: ... / ACTION: ... or ### 🎯 TRIGGER / ### 🎯 トリガー)
    const fallbackTriggerCards = parseTriggerCardsFromFlexibleText(text);
    if (fallbackTriggerCards.length > 0) {
      return {
        version: 1,
        appName: '理科の箱',
        exportedAt: new Date().toISOString(),
        tags: [],
        problems: [],
        folders: [],
        crossNotes: [],
        triggerCards: fallbackTriggerCards,
        solutionThemes: [],
        subconsciousMemos: [],
      };
    }

    // 3. Fallback: Check if the text is a Markdown problem document (e.g. exported from Gemini/NotebookLM)
    const fallbackProblems = parseProblemsFromMarkdownDocument(text);
    if (fallbackProblems.length > 0) {
      const extractedTags = Array.from(new Set(fallbackProblems.flatMap((p) => parseProblemFields(p.field))));
      return {
        version: 1,
        appName: '理科の箱',
        exportedAt: new Date().toISOString(),
        tags: extractedTags,
        problems: fallbackProblems,
        folders: [],
        crossNotes: [],
        triggerCards: [],
        solutionThemes: [],
        subconsciousMemos: [],
      };
    }

    // 4. If all fail, provide a human-friendly actionable error message
    if (/TRIGGER/i.test(text)) {
      throw new Error(
        '入力データ内に「TRIGGER（トリガー）」が検出されましたが、JSONまたは単語帳として読み取れませんでした。\n' +
        '【解決のヒント】\n' +
        '・トリガー単語帳をインポートしたい場合：\n' +
        '  「TRIGGER: ○○\nACTION: ○○\nTRAP: ○○」の形式、または有効なJSON形式で記述してください。\n' +
        '・バックアップから復元したい場合：\n' +
        '  保存した「.zip」または「.json」ファイルを直接選択してください。'
      );
    }

    throw new Error(`JSONの解析に失敗しました: ${jsonErr.message || '文法エラー'}`);
  }

  // Unwrap nested payload if data is wrapped inside a "data" or "backup" property
  if (rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson)) {
    if (rawJson.data && typeof rawJson.data === 'object' && !Array.isArray(rawJson.data)) {
      rawJson = { ...rawJson, ...rawJson.data };
    } else if (rawJson.backup && typeof rawJson.backup === 'object' && !Array.isArray(rawJson.backup)) {
      rawJson = { ...rawJson, ...rawJson.backup };
    }
  }

  let rawProblems: any[] = [];
  let rawTags: string[] = [];
  let rawQuickKeywords: string[] = [];
  let rawTriggerCardsList: any[] = [];
  let rawCrossNotesList: any[] = [];
  let rawFoldersList: any[] = [];
  let rawSolutionThemesList: any[] = [];
  let rawSubconsciousMemosList: any[] = [];

  if (Array.isArray(rawJson)) {
    // Check type of array elements
    const firstSample = rawJson.find((item: any) => item && typeof item === 'object') || {};
    if ('trigger' in firstSample || 'TRIGGER' in firstSample || ('action' in firstSample && !('problemText' in firstSample))) {
      rawTriggerCardsList = rawJson;
    } else if ('text' in firstSample && ('priority' in firstSample || 'isMastered' in firstSample)) {
      rawSubconsciousMemosList = rawJson;
    } else if ('content' in firstSample && ('relatedProblemIds' in firstSample || 'title' in firstSample) && !('problemText' in firstSample)) {
      rawCrossNotesList = rawJson;
    } else if ('themeTitle' in firstSample || 'algorithmFlow' in firstSample) {
      rawSolutionThemesList = rawJson;
    } else {
      rawProblems = rawJson;
    }
  } else if (typeof rawJson === 'object' && rawJson !== null) {
    if (Array.isArray(rawJson.problems)) {
      rawProblems = rawJson.problems;
    }
    if (Array.isArray(rawJson.tags)) {
      rawTags = rawJson.tags.filter((t: any) => typeof t === 'string' && t.trim().length > 0);
    }
    if (Array.isArray(rawJson.quickKeywords)) {
      rawQuickKeywords = rawJson.quickKeywords.filter((k: any) => typeof k === 'string' && k.trim().length > 0);
    }
    if (Array.isArray(rawJson.triggerCards) || Array.isArray(rawJson.TRIGGER_CARDS) || Array.isArray(rawJson.triggers)) {
      rawTriggerCardsList = rawJson.triggerCards || rawJson.TRIGGER_CARDS || rawJson.triggers;
    }
    if (Array.isArray(rawJson.crossNotes)) {
      rawCrossNotesList = rawJson.crossNotes;
    }
    if (Array.isArray(rawJson.folders)) {
      rawFoldersList = rawJson.folders;
    }
    if (Array.isArray(rawJson.solutionThemes)) {
      rawSolutionThemesList = rawJson.solutionThemes;
    }
    if (Array.isArray(rawJson.subconsciousMemos)) {
      rawSubconsciousMemosList = rawJson.subconsciousMemos;
    }

    // Single item detection if problems was not explicitly set
    if (rawProblems.length === 0 && rawTriggerCardsList.length === 0 && rawCrossNotesList.length === 0 && rawSubconsciousMemosList.length === 0) {
      if ('trigger' in rawJson || 'TRIGGER' in rawJson || ('action' in rawJson && !('problemText' in rawJson))) {
        rawTriggerCardsList = [rawJson];
      } else if ('text' in rawJson && ('priority' in rawJson || 'isMastered' in rawJson)) {
        rawSubconsciousMemosList = [rawJson];
      } else if ('content' in rawJson && !('problemText' in rawJson)) {
        rawCrossNotesList = [rawJson];
      } else if (
        'id' in rawJson || 
        'title' in rawJson || 
        'analysisResult' in rawJson || 
        'problemText' in rawJson || 
        'breakthroughPoint' in rawJson ||
        'university' in rawJson ||
        'field' in rawJson
      ) {
        rawProblems = [rawJson];
      }
    }
  } else {
    throw new Error('無効なJSONデータです。');
  }

  // Collect and normalize tags
  const extractedTagsSet = new Set<string>(rawTags);

  // Validate and clean each problem.
  // オブジェクトでない要素は、取り込み全体を止めずにその要素だけを飛ばす
  // （1件の壊れた要素で他の正常な問題まで取り込めなくなる事故を防ぐ）。
  const rawProblemObjects: any[] = rawProblems.filter((item: any) => {
    const ok = typeof item === 'object' && item !== null && !Array.isArray(item);
    if (!ok) {
      console.warn('[Import] オブジェクトでない問題データをスキップしました:', item);
    }
    return ok;
  });
  const validProblems: MathProblem[] = rawProblemObjects.map((item: any, idx: number) => {

    const rawChatHist = Array.isArray(item.chatHistory) ? item.chatHistory : [];
    const safeChatHistory: ChatMessage[] = rawChatHist
      .filter((chat: any) => chat !== null && typeof chat === 'object')
      .map((chat: any) => ({
        id: String(chat.id || `chat_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`),
        role: (chat.role === 'user' ? 'user' : 'model') as 'user' | 'model',
        text: typeof chat.text === 'string' ? chat.text : String(chat.text || ''),
        timestamp: typeof chat.timestamp === 'string' ? chat.timestamp : new Date().toLocaleTimeString(),
        attachedFile: null,
      }));

    // Normalize field tags: handle Array, JSON string, comma string, or plain string
    let normalizedField = serializeProblemFields(['その他']);
    if (Array.isArray(item.field)) {
      const valid = item.field.filter((t: any) => typeof t === 'string' && t.trim().length > 0);
      normalizedField = serializeProblemFields(valid.length > 0 ? valid : ['その他']);
      valid.forEach((t: string) => {
        if (t !== 'その他') extractedTagsSet.add(t);
      });
    } else if (typeof item.field === 'string') {
      const parsed = parseProblemFields(item.field);
      normalizedField = serializeProblemFields(parsed);
      parsed.forEach((t: string) => {
        if (t !== 'その他') extractedTagsSet.add(t);
      });
    }

    const problemTitle = String(
      item.title || 
      (item.university ? `${item.university}の問題` : `登録問題 #${idx + 1}`)
    );

    return {
      id: String(item.id || `math_import_${Date.now()}_${idx}_${Math.random().toString(36).substr(2, 4)}`),
      university: String(item.university || '出典未登録'),
      field: normalizedField,
      title: problemTitle,
      problemText: String(item.problemText || ''),
      problemFile: null,
      mode: 'normal',
      analysisResult: item.analysisResult ? String(item.analysisResult) : undefined,
      breakthroughPoint: item.breakthroughPoint ? String(item.breakthroughPoint) : undefined,
      strategyAndBreakthrough: (item.strategyAndBreakthrough && String(item.strategyAndBreakthrough).trim().length > 0)
        ? String(item.strategyAndBreakthrough).trim()
        : extractEffectiveStrategyAndBreakthrough(item) || undefined,
      metaSolutionRule: (item.metaSolutionRule && String(item.metaSolutionRule).trim().length > 0)
        ? String(item.metaSolutionRule).trim()
        : extractEffectiveMetaSolutionRule(item) || undefined,
      insightMemo: item.insightMemo ? String(item.insightMemo) : undefined,
      insightMemoFile: null,
      updatedAt: item.updatedAt ? String(item.updatedAt) : undefined,
      memoUpdatedAt: item.memoUpdatedAt
        ? String(item.memoUpdatedAt)
        : (item.insightMemo && String(item.insightMemo).trim().length > 0 ? String(item.updatedAt || item.createdAt || new Date().toISOString()) : undefined),
      chatHistory: safeChatHistory,
      createdAt: String(item.createdAt || new Date().toISOString()),
      isWeak: Boolean(item.isWeak),
      isFavorite: Boolean(item.isFavorite),
      masteryStatus: (item.masteryStatus === 'mastered' || item.masteryStatus === 'failed' || item.masteryStatus === 'unattempted')
        ? item.masteryStatus
        : (item.isWeak ? 'failed' : 'unattempted'),
      smallUnits: sanitizeSmallUnits(item.smallUnits, String(item.id || '')),
      guidanceChain: sanitizeGuidanceChain((item as any).guidanceChain),
      guidanceChainUpdatedAt: typeof (item as any).guidanceChainUpdatedAt === 'string' ? (item as any).guidanceChainUpdatedAt : undefined,
      subjectPayload: sanitizeSubjectPayload(item.subjectPayload),
      subjectPayloadUpdatedAt: item.subjectPayloadUpdatedAt ? String(item.subjectPayloadUpdatedAt) : undefined,
      figureMasks: sanitizeFigureMasks(item.figureMasks),
      figurePins: sanitizeFigurePins(item.figurePins),
      figureStrokes: sanitizeFigureStrokes(item.figureStrokes),
      answerFigureFile: sanitizeAnswerFigureFile(item.answerFigureFile),
      whiteOutputPhotoFile: sanitizeAnswerFigureFile(item.whiteOutputPhotoFile),
      whiteOutputPhotoUpdatedAt: item.whiteOutputPhotoUpdatedAt ? String(item.whiteOutputPhotoUpdatedAt) : undefined,
      answerFigureUpdatedAt: item.answerFigureUpdatedAt ? String(item.answerFigureUpdatedAt) : undefined,
      discourseSubmissions: sanitizeDiscourseSubmissions(item.discourseSubmissions),
      ...normalizeProblemFolderIds(item.folderIds, item.folderId),
    };
  });

  // Parse folders if present in backup JSON
  const validFolders: ProblemFolder[] = rawFoldersList
    .filter((f: any) => f && typeof f === 'object')
    .map((f: any, idx: number) => ({
      id: String(f.id || `folder_import_${Date.now()}_${idx}`),
      name: String(f.name || '無題のフォルダ'),
      color: String(f.color || 'blue'),
      description: f.description ? String(f.description) : undefined,
      createdAt: String(f.createdAt || new Date().toISOString()),
      updatedAt: String(f.updatedAt || new Date().toISOString()),
    }));

  // Parse crossNotes if present in backup JSON (preserving all existing fields)
  const validCrossNotes: CrossProblemNote[] = rawCrossNotesList
    .filter((n: any) => n && typeof n === 'object')
    .map((n: any, idx: number) => ({
      ...n,
      id: String(n.id || `cross_note_import_${Date.now()}_${idx}`),
      title: String(n.title || '無題の経験則'),
      content: String(n.content || ''),
      category: n.category ? String(n.category) : undefined,
      categories: Array.isArray(n.categories) ? n.categories.map(String) : (n.category ? [String(n.category)] : []),
      attachedFile: null,
      relatedProblemIds: Array.isArray(n.relatedProblemIds) ? n.relatedProblemIds.map((id: any) => String(id)) : [],
      chatHistory: Array.isArray(n.chatHistory)
        ? n.chatHistory.map((c: any) => {
            if (!c) return c;
            if (c.attachedFile) {
              return { ...c, attachedFile: null };
            }
            return c;
          })
        : [],
      createdAt: String(n.createdAt || new Date().toISOString()),
      updatedAt: String(n.updatedAt || new Date().toISOString()),
    }));

  // Parse triggerCards if present in backup JSON (supporting flexible keys like TRIGGER / ACTION / TRAP)
  const validTriggerCards: TriggerCard[] = rawTriggerCardsList
    .filter((tc: any) => tc && typeof tc === 'object')
    .map((tc: any, idx: number) => {
      const trig = String(tc.trigger || tc.TRIGGER || tc.title || tc.condition || '').trim();
      const act = String(tc.action || tc.ACTION || tc.solution || tc.actionText || '').trim();
      const trp = String(tc.trap || tc.TRAP || tc.pitfall || tc.PITFALL || tc.caution || '').trim();
      const cat = String(tc.category || tc.CATEGORY || 'その他').trim();
      const rawCats = Array.isArray(tc.categories) ? tc.categories.map(String) : [cat];
      return {
        id: String(tc.id || `tc_import_${Date.now()}_${idx}`),
        trigger: trig,
        action: act,
        trap: trp || undefined,
        category: cat || 'その他',
        categories: rawCats.length > 0 ? rawCats : ['その他'],
        mastered: Boolean(tc.mastered),
        createdAt: String(tc.createdAt || new Date().toISOString()),
        updatedAt: String(tc.updatedAt || new Date().toISOString()),
      };
    })
    .filter((tc) => tc.trigger.length > 0 || tc.action.length > 0);

  // Parse solutionThemes if present in backup JSON
  const validSolutionThemes: SolutionTheme[] = rawSolutionThemesList
    .filter((st: any) => st && typeof st === 'object')
    .map((st: any, idx: number) => {
      const title = String(st.title || st.themeTitle || '無題の解法');
      const content = typeof st.content === 'string' && st.content.trim().length > 0
        ? String(st.content)
        : [
            st.questionOverview ? `### 📝 典型的な問題文・式の形\n${st.questionOverview}` : '',
            st.algorithmFlow ? `### 💎 解法定石・ステップ手順\n${st.algorithmFlow}` : '',
            st.typeBranches ? `### 🌿 出題タイプの分岐\n${st.typeBranches}` : '',
            st.pointAndTraps ? `### ⚠️ 答案の減点防止チェック\n${st.pointAndTraps}` : '',
          ].filter(Boolean).join('\n\n');

      return {
        id: String(st.id || `theme_import_${Date.now()}_${idx}`),
        title,
        themeTitle: title,
        content,
        category: String(st.category || '全般'),
        categories: Array.isArray(st.categories) 
          ? st.categories.map(String) 
          : [String(st.category || '全般')],
        attachedFile: st.attachedFile || null,
        chatHistory: Array.isArray(st.chatHistory) ? st.chatHistory : [],
        questionOverview: String(st.questionOverview || ''),
        algorithmFlow: String(st.algorithmFlow || ''),
        typeBranches: st.typeBranches ? String(st.typeBranches) : undefined,
        pointAndTraps: st.pointAndTraps ? String(st.pointAndTraps) : undefined,
        relatedProblemIds: Array.isArray(st.relatedProblemIds) ? st.relatedProblemIds.map(String) : [],
        createdAt: String(st.createdAt || new Date().toISOString()),
        updatedAt: String(st.updatedAt || new Date().toISOString()),
      };
    });

  // Parse subconsciousMemos if present in backup JSON
  const validSubconsciousMemos: SubconsciousMemo[] = rawSubconsciousMemosList
    .filter((m: any) => m && typeof m === 'object' && typeof m.text === 'string' && m.text.trim().length > 0)
    .map((m: any, idx: number) => ({
      id: String(m.id || `memo_import_${Date.now()}_${idx}`),
      text: String(m.text),
      category: String(m.category || '全般'),
      priority: (m.priority === 'high' ? 'high' : 'normal') as 'high' | 'normal',
      isMastered: Boolean(m.isMastered),
      createdAt: Number(m.createdAt) || Date.now(),
      updatedAt: Number(m.updatedAt) || Date.now(),
    }));

  // 入り口の形式チェック（Zod）: 正規化後の各コレクションを要素ごとに仕分けし、
  // 形式が壊れた要素だけを除外する。正しい要素は必ず通す。
  const checkedProblems = partitionValid<MathProblem>(mathProblemSchema, validProblems, 'Import problems').valid;
  const checkedFolders = partitionValid<ProblemFolder>(problemFolderSchema, validFolders, 'Import folders').valid;
  const checkedCrossNotes = partitionValid<CrossProblemNote>(crossProblemNoteSchema, validCrossNotes, 'Import crossNotes').valid;
  const checkedTriggerCards = partitionValid<TriggerCard>(triggerCardSchema, validTriggerCards, 'Import triggerCards').valid;
  const checkedSolutionThemes = partitionValid<SolutionTheme>(solutionThemeSchema, validSolutionThemes, 'Import solutionThemes').valid;
  const checkedSubconsciousMemos = partitionValid<SubconsciousMemo>(subconsciousMemoSchema, validSubconsciousMemos, 'Import subconsciousMemos').valid;

  if (
    checkedProblems.length === 0 && 
    extractedTagsSet.size === 0 && 
    checkedCrossNotes.length === 0 && 
    checkedFolders.length === 0 &&
    checkedTriggerCards.length === 0 &&
    checkedSolutionThemes.length === 0 &&
    checkedSubconsciousMemos.length === 0
  ) {
    throw new Error('読み込める有効な問題、タグ、フォルダ、型メモ、合図と読み始め、手順メモ、または刷り込みメモが見つかりませんでした。');
  }

  // 追加コレクション（v290）: バックアップに項目がある時だけ引き継ぐ。
  // 旧バックアップ（項目なし）では undefined のままにして、復元側で
  // 現在の状態を触らないようにする。形式が壊れた要素は落とす。
  const extraArray = (value: unknown): any[] | undefined =>
    Array.isArray(value)
      ? value.filter((x) => x && typeof x === 'object')
      : undefined;
  const extraDoc = (value: unknown): any =>
    value === null
      ? null
      : value && typeof value === 'object' && !Array.isArray(value)
        ? value
        : undefined;
  const rawObj = rawJson && typeof rawJson === 'object' && !Array.isArray(rawJson) ? rawJson : {};

  return {
    version: rawJson.version || 1,
    appName: rawJson.appName || '理科の箱',
    exportedAt: rawJson.exportedAt || new Date().toISOString(),
    tags: Array.from(extractedTagsSet),
    quickKeywords: rawQuickKeywords,
    folders: checkedFolders,
    problems: checkedProblems,
    crossNotes: checkedCrossNotes,
    triggerCards: checkedTriggerCards,
    solutionThemes: checkedSolutionThemes,
    subconsciousMemos: checkedSubconsciousMemos,
    isLightweightTextOnly: Boolean(rawJson && rawJson.isLightweightTextOnly),
    correctionRecords: extraArray(rawObj.correctionRecords)
      ? partitionValid<CorrectionRecord>(correctionRecordSchema, extraArray(rawObj.correctionRecords)!, 'Import correctionRecords').valid
      : undefined,
    stuckEvents: extraArray(rawObj.stuckEvents),
    mistakeRecords: extraArray(rawObj.mistakeRecords),
    selectedMistakes: extraArray(rawObj.selectedMistakes),
    sideMemos: extraArray(rawObj.sideMemos),
    mistakePatterns: extraDoc(rawObj.mistakePatterns),
    mistakeJudgments: extraArray(rawObj.mistakeJudgments),
    musePatrol: extraDoc(rawObj.musePatrol),
    stuckMemos: extraDoc(rawObj.stuckMemos),
    ownReview: extraDoc(rawObj.ownReview),
    exerciseReservations: extraDoc(rawObj.exerciseReservations),
    exerciseSessions: extraDoc(rawObj.exerciseSessions),
    agentInbox: extraDoc(rawObj.agentInbox),
    agentTasks: extraDoc(rawObj.agentTasks),
    sources: Array.isArray(rawObj.sources)
      ? rawObj.sources.filter((x: any) => typeof x === 'string')
      : undefined,
  };
}

export default function DataManagementModal({
  isOpen,
  onClose,
  onOpenPromptEditor,
  problems,
  tags,
  folders = [],
  crossNotes = [],
  triggerCards = [],
  solutionThemes = [],
  subconsciousMemos = [],
  backupExtra,
  onImportMerge,
  onImportOverwrite,
  onResetToDefault,
  onCreateAutoBackup,
  onRestoreAutoBackup,
  tabOrder = [],
  hiddenTabs = [],
  onTabOrderChange,
  onHiddenTabsChange,
  bottomBarTabs = [],
  onBottomBarTabsChange,
}: DataManagementModalProps) {
  const [importMode, setImportMode] = useState<'file' | 'text'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pasteText, setPasteText] = useState<string>('');
  const [parsedData, setParsedData] = useState<BackupDataFormat | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [showOverwriteConfirm, setShowOverwriteConfirm] = useState(false);
  const [isExportingZip, setIsExportingZip] = useState(false);
  const [tabSettingsOpen, setTabSettingsOpen] = useState(false);
  // Flexible Markdown Export options (all / folder / tag)
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // ===== 自動バックアップ（端末内スナップショット） =====
  const [autoSnapshots, setAutoSnapshots] = useState<AutoBackupMeta[]>([]);
  const [autoBackupBusy, setAutoBackupBusy] = useState(false);
  const [autoBackupError, setAutoBackupError] = useState<string | null>(null);
  const [confirmRestoreSnapshotId, setConfirmRestoreSnapshotId] = useState<string | null>(null);

  const [storageEstimate, setStorageEstimate] = useState<StorageEstimateInfo | null>(null);
  const refreshStorageEstimate = useCallback(async () => {
    setStorageEstimate(await readStorageEstimate());
  }, []);

  const refreshAutoSnapshots = useCallback(async () => {
    try {
      setAutoSnapshots(await listAutoSnapshots());
    } catch {
      // IndexedDB が使えない環境では一覧を表示しない
      setAutoSnapshots([]);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void refreshAutoSnapshots();
      void refreshStorageEstimate();
    }
  }, [isOpen, refreshAutoSnapshots, refreshStorageEstimate]);

  const handleCreateAutoBackupNow = async () => {
    if (!onCreateAutoBackup || autoBackupBusy) return;
    setAutoBackupBusy(true);
    setAutoBackupError(null);
    try {
      await onCreateAutoBackup();
      await refreshAutoSnapshots();
      await refreshStorageEstimate();
      setStatusMessage({
        type: 'success',
        text: '自動バックアップを端末内に保存しました。',
      });
    } catch (err: any) {
      setAutoBackupError('自動バックアップの保存に失敗しました: ' + (err?.message || ''));
    } finally {
      setAutoBackupBusy(false);
    }
  };

  const handleRestoreAutoBackup = async (meta: AutoBackupMeta) => {
    if (!onRestoreAutoBackup || autoBackupBusy) return;
    setAutoBackupBusy(true);
    setAutoBackupError(null);
    try {
      const payload = await loadAutoSnapshotPayload(meta.id);
      const parsed = parseImportJsonString(JSON.stringify(payload));
      const restored = await onRestoreAutoBackup({
        parsed,
        correctionRecords: partitionValid<CorrectionRecord>(correctionRecordSchema, payload.correctionRecords || [], 'AutoBackup correctionRecords').valid,
        correctionMediaLocal: payload.correctionMediaLocal || {},
      });
      if (restored === false) {
        // 復元前の控えが取れず中止された（v290）
        setAutoBackupError(
          '復元前の控え（自動バックアップ）が保存できなかったため、復元を中止しました。空き容量を確認してからもう一度試してください。'
        );
        return;
      }
      setConfirmRestoreSnapshotId(null);
      await refreshAutoSnapshots();
      setStatusMessage({
        type: 'success',
        text: `自動バックアップ（${new Date(meta.createdAt).toLocaleString('ja-JP')} / ${meta.reason}）から復元しました。復元前の状態も「復元前」として自動保存されています。`,
      });
    } catch (err: any) {
      setAutoBackupError('自動バックアップからの復元に失敗しました: ' + (err?.message || ''));
    } finally {
      setAutoBackupBusy(false);
    }
  };

  const autoBackupTotalBytes = autoSnapshots.reduce((sum, s) => sum + (s.sizeBytes || 0), 0);

  // Count problems per folder
  // Option A & C: State for lightweight & compression options
  const [isExportingBackupZip, setIsExportingBackupZip] = useState(false);

  // Analyze backup size & images
  const backupStats = useMemo(() => {
    return analyzeBackupStats(problems, crossNotes || [], triggerCards || [], solutionThemes || []);
  }, [problems, crossNotes, triggerCards, solutionThemes]);

  if (!isOpen) return null;

  // Calculate stats
  const totalProblems = problems.length;
  const totalMemos = problems.filter(p => p.insightMemo && p.insightMemo.trim().length > 0).length;
  const totalChatInteractions = problems.reduce((acc, p) => acc + (p.chatHistory ? p.chatHistory.length : 0), 0);
  const totalCrossNotes = crossNotes ? crossNotes.length : 0;
  const totalTriggerCards = triggerCards ? triggerCards.length : 0;
  const totalSolutionThemes = solutionThemes ? solutionThemes.length : 0;

  // 1. Export JSON / ZIP functions (Option A & C)
  const handleExportFullJson = () => {
    try {
      const now = new Date();
      const dateStr = formatLocalFileStamp(now);
      const filename = `science_box_backup_${dateStr}.json`;

      const backupPayload = buildBackupPayload({
        problems,
        tags,
        folders,
        crossNotes,
        triggerCards,
        solutionThemes,
        subconsciousMemos,
        quickKeywords: loadQuickKeywords(),
        excludeImages: false,
        extra: backupExtra,
      });

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      downloadBlobSafely(blob, filename);

      setStatusMessage({
        type: 'success',
        text: `完全版バックアップ（${filename}）をダウンロードしました！`,
      });
    } catch (err: any) {
      console.error('Export error:', err);
      setStatusMessage({
        type: 'error',
        text: 'エクスポート中にエラーが発生しました: ' + (err?.message || '不明なエラー'),
      });
    }
  };

  const handleExportLightweightJson = () => {
    try {
      const now = new Date();
      const dateStr = formatLocalFileStamp(now);
      const filename = `science_box_lightweight_${dateStr}.json`;

      const backupPayload = buildBackupPayload({
        problems,
        tags,
        folders,
        crossNotes,
        triggerCards,
        solutionThemes,
        subconsciousMemos,
        quickKeywords: loadQuickKeywords(),
        excludeImages: true,
        extra: backupExtra,
      });

      const jsonStr = JSON.stringify(backupPayload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
      downloadBlobSafely(blob, filename);

      setStatusMessage({
        type: 'success',
        text: `⚡ 軽量テキストバックアップ（${filename} / 画像除外）をダウンロードしました！`,
      });
    } catch (err: any) {
      console.error('Lightweight export error:', err);
      setStatusMessage({
        type: 'error',
        text: 'エクスポート中にエラーが発生しました: ' + (err?.message || '不明なエラー'),
      });
    }
  };

  const handleExportCompressedBackupZip = async (excludeImages = false) => {
    if (problems.length === 0 && (!subconsciousMemos || subconsciousMemos.length === 0)) {
      setStatusMessage({ type: 'error', text: 'エクスポートするデータがありません。' });
      return;
    }
    setIsExportingBackupZip(true);
    setStatusMessage(null);
    try {
      const backupPayload = buildBackupPayload({
        problems,
        tags,
        folders,
        crossNotes,
        triggerCards,
        solutionThemes,
        subconsciousMemos,
        quickKeywords: loadQuickKeywords(),
        excludeImages,
        extra: backupExtra,
      });

      const { blob, filename } = await createCompressedBackupZip(backupPayload, { minify: false });
      downloadBlobSafely(blob, filename);

      setStatusMessage({
        type: 'success',
        text: `🗜️ ZIP圧縮バックアップ（${filename}）をダウンロードしました！復元時はこのZIPをそのまま選択できます。`,
      });
    } catch (err: any) {
      console.error('ZIP backup error:', err);
      setStatusMessage({
        type: 'error',
        text: 'ZIP圧縮バックアップの作成に失敗しました: ' + (err?.message || '不明なエラー'),
      });
    } finally {
      setIsExportingBackupZip(false);
    }
  };

  // 1.5 Export for Google Drive / Gemini (ZIP & Combined Markdown)
  // 2. Validate & parse uploaded JSON / ZIP from File
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setParseError(null);
    setStatusMessage(null);
    setParsedData(null);

    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);

    try {
      const text = await extractBackupJsonText(file);
      const parsed = parseImportJsonString(text);
      setParsedData(parsed);
    } catch (err: any) {
      console.error('Import file parse error:', err);
      setParseError(err.message || 'ファイル（JSON/ZIP）の解析に失敗しました。');
    }
  };

  // 2.5 Parse from pasted text
  const handleParsePastedText = (rawTextToParse?: string) => {
    const textToProcess = rawTextToParse !== undefined ? rawTextToParse : pasteText;
    setParseError(null);
    setStatusMessage(null);
    setParsedData(null);

    if (!textToProcess.trim()) {
      setParseError('貼り付けるJSONテキストを入力してください。');
      return;
    }

    try {
      const parsed = parseImportJsonString(textToProcess);
      setParsedData(parsed);
    } catch (err: any) {
      console.error('Pasted text parse error:', err);
      setParseError(err.message || '貼り付けられたテキストの解析に失敗しました。正しいJSON形式か確認してください。');
    }
  };

  const handlePasteFromClipboard = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        setPasteText(clipText);
        handleParsePastedText(clipText);
      }
    } catch (err) {
      console.warn('Clipboard read failed:', err);
    }
  };

  // 3. Execute Import (Merge)
  const handleExecuteMerge = async () => {
    if (!parsedData) return;
    try {
      const applied = await onImportMerge(
        parsedData.problems,
        parsedData.tags,
        parsedData.crossNotes,
        parsedData.folders,
        parsedData.triggerCards,
        parsedData.solutionThemes,
        parsedData.subconsciousMemos,
        parsedData
      );
      if (applied === false) {
        setParseError('統合・追加できませんでした。取り込みは行われていません。');
        return;
      }
      if (parsedData.quickKeywords && parsedData.quickKeywords.length > 0) {
        const currentKeywords = loadQuickKeywords();
        const mergedKeywords = Array.from(new Set([...currentKeywords, ...parsedData.quickKeywords]));
        saveQuickKeywords(mergedKeywords);
      }
      const crossNoteMsg = (parsedData.crossNotes && parsedData.crossNotes.length > 0)
        ? `、経験則ノート ${parsedData.crossNotes.length} 件`
        : '';
      const folderMsg = (parsedData.folders && parsedData.folders.length > 0)
        ? `、フォルダ ${parsedData.folders.length} 件`
        : '';
      const triggerMsg = (parsedData.triggerCards && parsedData.triggerCards.length > 0)
        ? `、トリガー単語帳 ${parsedData.triggerCards.length} 枚`
        : '';
      const solutionMsg = (parsedData.solutionThemes && parsedData.solutionThemes.length > 0)
        ? `、手順メモ ${parsedData.solutionThemes.length} 件`
        : '';
      const memoMsg = (parsedData.subconsciousMemos && parsedData.subconsciousMemos.length > 0)
        ? `、刷り込みメモ ${parsedData.subconsciousMemos.length} 件`
        : '';
      setStatusMessage({
        type: 'success',
        text: `既存データに ${parsedData.problems.length} 件の問題${folderMsg}${crossNoteMsg}${triggerMsg}${solutionMsg}${memoMsg}を安全に統合・追加しました！`,
      });
      setParsedData(null);
      setSelectedFile(null);
      setPasteText('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      setParseError('統合処理中にエラーが発生しました: ' + err.message);
    }
  };

  // 4. Execute Import (Overwrite)
  const handleExecuteOverwrite = () => {
    if (!parsedData) return;
    setShowOverwriteConfirm(true);
  };

  const performExecuteOverwrite = async () => {
    if (!parsedData) return;
    try {
      const applied = await onImportOverwrite(
        parsedData.problems,
        parsedData.tags,
        parsedData.crossNotes,
        parsedData.folders,
        parsedData.triggerCards,
        parsedData.solutionThemes,
        parsedData.subconsciousMemos,
        parsedData
      );
      if (applied === false) {
        setShowOverwriteConfirm(false);
        setParseError('上書き復元できませんでした。取り込みは行われていません。');
        return;
      }
      if (parsedData.quickKeywords && parsedData.quickKeywords.length > 0) {
        saveQuickKeywords(parsedData.quickKeywords);
      }
      const crossNoteMsg = (parsedData.crossNotes && parsedData.crossNotes.length > 0)
        ? `、経験則ノート ${parsedData.crossNotes.length} 件`
        : '';
      const folderMsg = (parsedData.folders && parsedData.folders.length > 0)
        ? `、フォルダ ${parsedData.folders.length} 件`
        : '';
      const triggerMsg = (parsedData.triggerCards && parsedData.triggerCards.length > 0)
        ? `、トリガー単語帳 ${parsedData.triggerCards.length} 枚`
        : '';
      const solutionMsg = (parsedData.solutionThemes && parsedData.solutionThemes.length > 0)
        ? `、手順メモ ${parsedData.solutionThemes.length} 件`
        : '';
      const memoMsg = (parsedData.subconsciousMemos && parsedData.subconsciousMemos.length > 0)
        ? `、刷り込みメモ ${parsedData.subconsciousMemos.length} 件`
        : '';
      setStatusMessage({
        type: 'success',
        text: `全 ${parsedData.problems.length} 件の問題${folderMsg}${crossNoteMsg}${triggerMsg}${solutionMsg}${memoMsg}で上書き復元を完了しました！`,
      });
      setParsedData(null);
      setSelectedFile(null);
      setPasteText('');
      setShowOverwriteConfirm(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err: any) {
      setParseError('上書き処理中にエラーが発生しました: ' + err.message);
    }
  };

  // 5. Reset to default
  const handleResetExecute = () => {
    onResetToDefault();
    saveQuickKeywords([...DEFAULT_QUICK_KEYWORDS]);
    setShowResetConfirm(false);
    setStatusMessage({
      type: 'success',
      text: '初期サンプル問題の状態にリセットしました。',
    });
  };

  return (
    <div data-testid="data-management-modal" role="dialog" aria-modal="true" aria-label="データ管理・バックアップ" className="fixed inset-0 z-[130] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div 
        id="data-management-modal"
        className="bg-white w-full max-w-xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150"
      >
        {/* Modal Header */}
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <span className="p-1.5 bg-blue-500/20 text-blue-400 rounded-xl flex items-center justify-center">
              <Database className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-extrabold text-base sm:text-lg tracking-tight">
                📦 データ管理・バックアップ
              </h3>
              <p className="text-[11px] text-slate-500 font-sans">
                問題、解説、ミス記録、合図と読み始め、手順メモのバックアップと復元
              </p>
            </div>
          </div>
          <button
            type="button"
            id="close-data-management-modal-btn"
            onClick={onClose}
            className="p-1.5 rounded-full text-slate-500 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
           aria-label="閉じる">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div data-testid="data-management-modal-body" className="p-4 sm:p-6 overflow-y-auto space-y-5 text-slate-800 text-xs sm:text-sm">
          
          {/* Status / Alert Banner */}
          {statusMessage && (
            <div className={`p-3 rounded-xl flex items-center gap-2 text-xs font-bold animate-fadeIn ${
              statusMessage.type === 'success' 
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' 
                : 'bg-red-50 text-red-800 border border-red-200'
            }`}>
              {statusMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* APIキー管理の一本化（v296） */}
          <ApiKeySettings />

          {/* Section 0.2: Import (JSON / ZIP Support) — most used, placed at top */}
          <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-gradient-to-b from-indigo-50/20 to-white">
            <div className="space-y-0.5">
              <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-indigo-600" />
                2. データを復元・追加インポート（JSON / ZIP対応）
              </h4>
              <p className="text-[11px] text-slate-500 leading-relaxed font-sans">
                バックアップファイル（<strong>.json</strong> または <strong>.zip</strong>）や、AI Studioが出力したJSONテキストを読み込めます。
              </p>
            </div>

            {/* Tab switch: File selection vs Direct Text Paste */}
            <div className="flex items-center p-1 bg-slate-100/90 rounded-xl border border-slate-200 gap-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setImportMode('file');
                  setParseError(null);
                  setParsedData(null);
                }}
                className={`flex-1 min-h-[44px] py-1.5 px-3 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  importMode === 'file'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileArchive className="w-3.5 h-3.5 text-indigo-500" />
                <span>📁 ファイルから選択 (.json / .zip)</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setImportMode('text');
                  setParseError(null);
                  setParsedData(null);
                }}
                className={`flex-1 min-h-[44px] py-1.5 px-3 rounded-lg font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                  importMode === 'text'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardPaste className="w-3.5 h-3.5 text-indigo-500" />
                <span>📋 テキスト直接貼り付け（コピペ）</span>
              </button>
            </div>

            {/* Mode A: File Upload (JSON or ZIP) */}
            {importMode === 'file' && (
              <div className="space-y-2 animate-fadeIn">
                <input
                  ref={fileInputRef}
                  type="file"
                  id="json-file-input"
                  accept=".json,.zip,application/json,application/zip,application/x-zip-compressed,application/octet-stream,text/plain,*/*"
                  onChange={handleFileChange}
                  className="hidden"
                />

                <button
                  type="button"
                  id="select-json-file-btn"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-3 px-4 border-2 border-dashed border-slate-300 hover:border-indigo-500 bg-white hover:bg-indigo-50/40 text-slate-700 font-bold text-xs sm:text-sm rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer min-h-[46px]"
                >
                  <FileArchive className="w-4 h-4 text-indigo-500" />
                  <span>{selectedFile ? `選択中: ${selectedFile.name}` : 'JSON または ZIPバックアップファイルを選択'}</span>
                </button>
                <p className="text-[10px] text-slate-500 text-center font-sans">
                  ※ZIP圧縮バックアップ (.zip) も解凍不要でそのまま選択・復元できます
                </p>
              </div>
            )}

            {/* Mode B: Text Direct Paste */}
            {importMode === 'text' && (
              <div className="space-y-2 animate-fadeIn">
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>AI Studioが出力したJSONコードを貼り付けてください：</span>
                  <div className="flex items-center gap-2">
                    {pasteText && (
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText('');
                          setParsedData(null);
                          setParseError(null);
                        }}
                        className="text-slate-500 hover:text-slate-600 font-bold cursor-pointer"
                      >
                        クリア
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handlePasteFromClipboard}
                      className="text-indigo-600 hover:text-indigo-800 font-bold flex items-center gap-0.5 cursor-pointer bg-white px-2 py-0.5 rounded border border-indigo-200"
                    >
                      <ClipboardPaste className="w-3 h-3" />
                      <span>クリップボードから貼付</span>
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <textarea
                    id="json-paste-textarea"
                    rows={4}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                      if (e.target.value.trim()) {
                        handleParsePastedText(e.target.value);
                      } else {
                        setParsedData(null);
                        setParseError(null);
                      }
                    }}
                    placeholder={`{\n  "title": "2024年 東大第1問",\n  "university": "東京大学",\n  "field": ["化学"],\n  "problemText": "物質Aと物質Bが完全に反応した...",\n  "analysisResult": "### 1. 読み始め・手順の着眼点..."\n}`}
                    className="w-full p-2.5 text-xs font-mono bg-slate-900 text-emerald-300 rounded-xl border border-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y leading-relaxed"
                  />
                </div>

                {!parsedData && pasteText.trim() && (
                  <button
                    type="button"
                    onClick={() => handleParsePastedText()}
                    className="w-full min-h-[44px] py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>📥 貼り付けた内容を解析する</span>
                  </button>
                )}
              </div>
            )}

            {/* Error Message */}
            {parseError && (
              <div className="p-2.5 bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs flex items-center gap-1.5 animate-fadeIn">
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            {/* Ready to Import Preview & Action Buttons */}
            {parsedData && (
              <div className="p-3.5 bg-indigo-50/80 border border-indigo-200 rounded-xl space-y-2.5 animate-fadeIn">
                <div className="flex items-center justify-between text-xs flex-wrap gap-1.5">
                  <span className="font-extrabold text-indigo-950 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-indigo-600" />
                    解析成功！ 検出されたデータ:
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap font-bold text-[11px]">
                    <span className="text-indigo-900 bg-white px-2 py-0.5 rounded-md border border-indigo-200 shadow-2xs">
                      問題 <strong className="text-blue-600 font-black">{parsedData.problems.length}</strong> 問
                    </span>
                    {parsedData.folders && parsedData.folders.length > 0 && (
                      <span className="text-amber-800 bg-white px-2 py-0.5 rounded-md border border-amber-200 shadow-2xs">
                        フォルダ <strong className="font-black">{parsedData.folders.length}</strong> 件
                      </span>
                    )}
                    {parsedData.crossNotes && parsedData.crossNotes.length > 0 && (
                      <span className="text-blue-800 bg-white px-2 py-0.5 rounded-md border border-blue-200 shadow-2xs">
                        経験則 <strong className="font-black">{parsedData.crossNotes.length}</strong> 件
                      </span>
                    )}
                    {parsedData.triggerCards && parsedData.triggerCards.length > 0 && (
                      <span className="text-violet-800 bg-white px-2 py-0.5 rounded-md border border-violet-200 shadow-2xs">
                        単語帳 <strong className="font-black">{parsedData.triggerCards.length}</strong> 枚
                      </span>
                    )}
                    {parsedData.solutionThemes && parsedData.solutionThemes.length > 0 && (
                      <span className="text-teal-800 bg-white px-2 py-0.5 rounded-md border border-teal-200 shadow-2xs">
                        手順メモ <strong className="font-black">{parsedData.solutionThemes.length}</strong> テーマ
                      </span>
                    )}
                    {parsedData.subconsciousMemos && parsedData.subconsciousMemos.length > 0 && (
                      <span className="text-purple-800 bg-white px-2 py-0.5 rounded-md border border-purple-200 shadow-2xs">
                        刷り込みメモ <strong className="font-black">{parsedData.subconsciousMemos.length}</strong> 件
                      </span>
                    )}
                    {parsedData.isLightweightTextOnly && (
                      <span className="text-indigo-700 bg-indigo-100/90 px-1.5 py-0.5 rounded border border-indigo-300 font-extrabold text-[10px]">
                        ⚡ 軽量テキスト (画像除外)
                      </span>
                    )}
                  </div>
                </div>

                {/* Problems preview snippet */}
                <div className="bg-white/90 border border-indigo-100 rounded-lg p-2 max-h-24 overflow-y-auto text-[11px] space-y-1 scrollbar-thin">
                  {parsedData.problems.slice(0, 5).map((p, i) => (
                    <div key={i} className="flex items-center justify-between text-slate-700 truncate gap-2">
                      <span className="truncate font-medium">・{p.title}</span>
                      <span className="text-[10px] text-slate-500 shrink-0">{p.university}</span>
                    </div>
                  ))}
                  {parsedData.problems.length > 5 && (
                    <div className="text-[10px] text-slate-500 text-center">
                      ...他 {parsedData.problems.length - 5} 問
                    </div>
                  )}
                  {parsedData.problems.length === 0 && (
                    <div className="text-[11px] text-slate-500 italic p-1">
                      （問題データなし / 合図と読み始め・手順メモ・刷り込みメモ等の復元）
                    </div>
                  )}
                </div>

                {/* Overwrite Confirmation Inline Panel */}
                {showOverwriteConfirm ? (
                  <div className="p-3.5 bg-amber-50 border-2 border-amber-300 rounded-xl space-y-2.5 animate-fadeIn">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="font-black text-xs sm:text-sm text-amber-950">
                          ⚠️ 本当に既存の全データを上書きして復元しますか？
                        </h4>
                        <p className="text-[11px] text-amber-800 mt-0.5 leading-relaxed">
                          現在登録されている問題（{problems.length}問）およびその他のデータは消去され、バックアップ内容で完全に置き換わります。
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setShowOverwriteConfirm(false)}
                        className="min-h-[44px] px-3 py-1.5 text-xs font-bold text-slate-600 hover:text-slate-800 bg-white border border-slate-300 rounded-lg cursor-pointer"
                      >
                        キャンセル
                      </button>
                      <button
                        type="button"
                        id="confirm-overwrite-btn"
                        onClick={performExecuteOverwrite}
                        className="min-h-[44px] px-3.5 py-1.5 text-xs font-black text-white bg-amber-600 hover:bg-amber-700 rounded-lg shadow-xs cursor-pointer active:scale-95 transition-all"
                      >
                        はい、上書き復元する
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      id="import-merge-btn"
                      onClick={handleExecuteMerge}
                      className="py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-md shadow-indigo-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 min-h-[44px]"
                    >
                      <span>📥 既存データに追加・統合 ({parsedData.problems.length}問)</span>
                    </button>

                    <button
                      type="button"
                      id="import-overwrite-btn"
                      onClick={handleExecuteOverwrite}
                      className="py-2.5 px-3 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-98 min-h-[44px]"
                      title="既存データを消去してこの内容で完全に置き換えます"
                    >
                      <span>⚠️ 全て上書きして復元</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Section 0.1: Export Options (JSON & ZIP Backup) — most used, placed at top */}
          <div className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-gradient-to-b from-blue-50/30 to-white">
            <div className="flex items-start justify-between">
              <div className="space-y-0.5">
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <Download className="w-4 h-4 text-blue-600" />
                  1. バックアップ保存（ZIP圧縮 & 軽量テキスト対応）
                </h4>
                <p className="text-[11px] text-slate-500 leading-relaxed font-sans">
                  すべての問題・定石・気づきメモを保存します。データ量削減のための<strong>「ZIP圧縮（可逆・情報損失なし）」</strong>や<strong>「軽量テキスト版（画像除外）」</strong>が利用可能です。
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              {/* Option C: Compressed ZIP Backup (Recommended) */}
              <button
                type="button"
                id="export-zip-backup-btn"
                disabled={isExportingBackupZip}
                onClick={() => handleExportCompressedBackupZip(false)}
                className="p-3 bg-white hover:bg-emerald-50/70 border-2 border-emerald-400 hover:border-emerald-600 text-left rounded-xl shadow-xs transition-all flex flex-col justify-between cursor-pointer active:scale-98 group disabled:opacity-50"
                title="全データをZIP圧縮してダウンロード。画像データもすべて含んだまま容量を約50-70%圧縮します。"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="p-1.5 bg-emerald-100 text-emerald-800 rounded-lg group-hover:scale-105 transition-transform">
                      <FileArchive className="w-4 h-4" />
                    </span>
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white shadow-2xs">
                      おすすめ (高圧縮)
                    </span>
                  </div>
                  <span className="font-extrabold text-xs text-slate-900 block group-hover:text-emerald-900">
                    {isExportingBackupZip ? 'ZIP作成中...' : '🗜️ ZIP圧縮バックアップ'}
                  </span>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    画像・全履歴を含みつつ可逆圧縮。復元時はこのZIPをそのまま選択可能
                  </p>
                </div>
                <div className="mt-2 text-[9.5px] font-bold text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> 情報損失ゼロ / 完全復元
                </div>
              </button>

              {/* Option A: Lightweight Text-Only JSON Backup */}
              <button
                type="button"
                id="export-lightweight-json-btn"
                onClick={handleExportLightweightJson}
                className="p-3 bg-white hover:bg-indigo-50/70 border border-indigo-300 hover:border-indigo-500 text-left rounded-xl shadow-xs transition-all flex flex-col justify-between cursor-pointer active:scale-98 group"
                title="画像データを除外したテキスト専用JSON。削減できる量は画像データの量によって変わります（推定サイズは下の表示どおりです）。"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="p-1.5 bg-indigo-100 text-indigo-800 rounded-lg group-hover:scale-105 transition-transform">
                      <Zap className="w-4 h-4" />
                    </span>
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 border border-indigo-200">
                      超軽量 (テキストのみ)
                    </span>
                  </div>
                  <span className="font-extrabold text-xs text-slate-900 block group-hover:text-indigo-900">
                    ⚡ 軽量テキストJSON
                  </span>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    手書き・問題画像を除外し、問題文・思考解説・メモのみを極小サイズで保存
                  </p>
                </div>
                <div className="mt-2 text-[9.5px] font-bold text-indigo-700 flex items-center gap-1">
                  <Zap className="w-3 h-3" /> 推定 {formatBytes(backupStats.estimatedTextOnlyBytes)}（完全版より約{backupStats.reductionRatioPercent}%削減）/ 共有向け
                </div>
              </button>

              {/* Standard Uncompressed JSON Backup */}
              <button
                type="button"
                id="export-json-backup-btn"
                onClick={handleExportFullJson}
                className="p-3 bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-400 text-left rounded-xl shadow-xs transition-all flex flex-col justify-between cursor-pointer active:scale-98 group"
                title="標準的な非圧縮JSONバックアップをダウンロード"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="p-1.5 bg-slate-100 text-slate-700 rounded-lg group-hover:scale-105 transition-transform">
                      <FileJson className="w-4 h-4" />
                    </span>
                    <span className="text-[9px] font-bold text-slate-500">標準</span>
                  </div>
                  <span className="font-extrabold text-xs text-slate-900 block group-hover:text-slate-900">
                    📄 通常JSONバックアップ
                  </span>
                  <p className="text-[10px] text-slate-500 leading-tight">
                    テキストエディタで直接開いて中身を確認できるプレーンな完全JSON
                  </p>
                </div>
                <div className="mt-2 text-[9.5px] font-medium text-slate-500">
                  全データ収録 (非圧縮)
                </div>
              </button>
            </div>
          </div>

          {/* AI解説プロンプト編集（v156: ヘッダーから移設） */}
          {onOpenPromptEditor && (
            <div className="border border-slate-200 rounded-2xl p-4 bg-gradient-to-b from-indigo-50/40 to-white flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <Sliders className="w-4 h-4 text-indigo-600" />
                  AI解説プロンプト
                </h4>
                <p className="text-[11px] text-slate-500 leading-relaxed font-sans">
                  外部AIへ送る解説プロンプトの編集・プレビューをします。
                </p>
              </div>
              <button
                type="button"
                id="data-management-prompt-editor-btn"
                onClick={onOpenPromptEditor}
                className="shrink-0 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-extrabold shadow-sm transition-all cursor-pointer active:scale-95"
              >
                プロンプト編集
              </button>
            </div>
          )}

          {/* Section 0: Tab Bar Order & Visibility (collapsed by default) */}
          {onTabOrderChange && (
            <div className="bg-slate-50 border border-slate-200/90 rounded-2xl p-3.5 space-y-2.5">
              <button
                type="button"
                data-testid="tab-order-section-toggle"
                onClick={() => setTabSettingsOpen((v) => !v)}
                className="w-full flex items-center justify-between gap-1 cursor-pointer"
                aria-expanded={tabSettingsOpen}
              >
                <span className="font-extrabold text-slate-900 text-xs flex items-center gap-1.5">
                  <Sliders className="w-3.5 h-3.5 text-blue-600" />
                  タブの並び順・表示
                </span>
                {tabSettingsOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-500" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-500" />
                )}
              </button>
              {tabSettingsOpen && (
                <>
                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      data-testid="tab-order-reset"
                      onClick={() => {
                        onTabOrderChange([...DEFAULT_TAB_ORDER]);
                        if (onHiddenTabsChange) onHiddenTabsChange([...DEFAULT_HIDDEN_TABS]);
                        if (onBottomBarTabsChange) onBottomBarTabsChange([...DEFAULT_BOTTOM_BAR_TABS]);
                      }}
                      className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-white text-[10px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      並びと表示を最初に戻す
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    タブの並び順と表示/非表示、下タブバーに出すタブの設定です。変更はすぐに反映され、同期すると他の端末でも同じになります。主タブは問題一覧・今日のおすすめ・候補箱・保管庫の4つです。「問題一覧」は常に表示されます。データ管理の入口はホームにあります。非表示にしてもデータは消えません。
                  </p>
                  <div className="space-y-1">
                    {tabOrder.map((tabId, idx) => {
                      const isPinned = tabId === PINNED_TAB_ID;
                      const isHidden = hiddenTabs.includes(tabId);
                      const isInBar = bottomBarTabs.includes(tabId);
                      return (
                        <div
                          key={tabId}
                          data-testid={`tab-order-row-${tabId}`}
                          className={`flex items-center gap-2 bg-white border border-slate-200 rounded-lg px-2 py-1.5 ${isHidden ? 'opacity-60' : ''}`}
                        >
                          <span className="text-[10px] font-mono text-slate-500 w-4 text-right shrink-0">{idx + 1}</span>
                          <span className="flex-1 font-bold text-slate-700 truncate">{TAB_LABELS[tabId] || tabId}</span>
                          {isPinned && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200 font-bold shrink-0">常に表示</span>
                          )}
                          {isHidden && (
                            <span className="text-[9px] px-1 py-0.5 rounded bg-slate-100 text-slate-500 font-bold shrink-0">非表示中</span>
                          )}
                          {onBottomBarTabsChange && (
                            <button
                              type="button"
                              data-testid={`tab-order-bar-${tabId}`}
                              disabled={!isInBar && bottomBarTabs.length >= MAX_BOTTOM_BAR_TABS}
                              onClick={() =>
                                onBottomBarTabsChange(
                                  isInBar
                                    ? bottomBarTabs.filter((t) => t !== tabId)
                                    : [...bottomBarTabs, tabId]
                                )
                              }
                              className={`px-1.5 py-1 rounded-md border text-[9px] font-black cursor-pointer shrink-0 disabled:opacity-30 disabled:cursor-not-allowed ${
                                isInBar
                                  ? 'bg-orange-700 border-orange-700 text-white'
                                  : 'border-slate-200 text-slate-500 hover:bg-slate-100'
                              }`}
                              title={isInBar ? '下タブバーから外す' : '下タブバーに出す'}
                            >
                              バー
                            </button>
                          )}
                          {(
                            <>
                              <button
                                type="button"
                                data-testid={`tab-order-up-${tabId}`}
                                disabled={idx === 0}
                                onClick={() => {
                                  const next = [...tabOrder];
                                  [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                                  onTabOrderChange(next);
                                }}
                                className="p-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0"
                                aria-label={`${TAB_LABELS[tabId] || tabId}を上へ`}
                              >
                                <ChevronUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                data-testid={`tab-order-down-${tabId}`}
                                disabled={idx === tabOrder.length - 1}
                                onClick={() => {
                                  const next = [...tabOrder];
                                  [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                                  onTabOrderChange(next);
                                }}
                                className="p-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer shrink-0"
                                aria-label={`${TAB_LABELS[tabId] || tabId}を下へ`}
                              >
                                <ChevronDown className="w-3.5 h-3.5" />
                              </button>
                              {!isPinned && onHiddenTabsChange && (
                                <button
                                  type="button"
                                  data-testid={`tab-order-visibility-${tabId}`}
                                  onClick={() =>
                                    onHiddenTabsChange(
                                      isHidden
                                        ? hiddenTabs.filter((t) => t !== tabId)
                                        : [...hiddenTabs, tabId]
                                    )
                                  }
                                  className="p-1 rounded-md border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
                                  aria-label={`${TAB_LABELS[tabId] || tabId}の表示切り替え`}
                                >
                                  {isHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Section 1.6: 自動バックアップ（端末内スナップショット） */}
          <div className="border border-emerald-200 rounded-2xl p-4 space-y-3 bg-gradient-to-b from-emerald-50/40 to-white">
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  自動バックアップ（端末内スナップショット）
                </h4>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  起動時（24時間ごと）と、取込み・Gist受信などの大きな変更の直前に、全データを圧縮してこの端末内に自動保存します（最大{MAX_AUTO_BACKUP_GENERATIONS}世代・Gistには送りません）。誤操作のときはここから復元できます。
                </p>
              </div>
              <button
                type="button"
                id="create-auto-backup-now-btn"
                onClick={handleCreateAutoBackupNow}
                disabled={autoBackupBusy || !onCreateAutoBackup}
                className="shrink-0 py-1.5 px-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold text-xs rounded-lg transition-all flex items-center gap-1 cursor-pointer active:scale-98"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoBackupBusy ? 'animate-spin' : ''}`} />
                今すぐバックアップ
              </button>
            </div>

            {autoBackupError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-[11px] font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{autoBackupError}</span>
              </div>
            )}

            {storageEstimate && (
              <div
                data-testid="storage-estimate"
                className={`p-2.5 rounded-lg border text-[11px] font-bold ${
                  storageEstimate.level === 'danger'
                    ? 'bg-red-50 border-red-200 text-red-800'
                    : storageEstimate.level === 'warn'
                      ? 'bg-amber-50 border-amber-200 text-amber-800'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                端末の保存使用量：約{formatBytes(storageEstimate.usage)} / 上限 約{formatBytes(storageEstimate.quota)}（{storageEstimate.percent}%）
                {storageEstimate.level === 'danger' && ' 上限に近づいています。バックアップを書き出して、不要な写真を減らしてください。'}
                {storageEstimate.level === 'warn' && ' 使用量が増えています。バックアップの書き出しを検討してください。'}
              </div>
            )}

            {autoSnapshots.length === 0 ? (
              <p className="text-[11px] text-slate-500 font-sans">
                まだ自動バックアップはありません。次回起動時（条件を満たす場合）または「今すぐバックアップ」で作成されます。
              </p>
            ) : (
              <div className="space-y-2">
                <div className="text-[10.5px] text-slate-500 font-bold">
                  保存済み： {autoSnapshots.length} 世代 / 合計 {formatBytes(autoBackupTotalBytes)}
                </div>
                {autoSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="auto-backup-snapshot-row flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                        <span>{new Date(snap.createdAt).toLocaleString('ja-JP')}</span>
                        <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 text-[10px] font-black">
                          {snap.reason}
                        </span>
                      </div>
                      <div className="text-[10.5px] text-slate-500">
                        {formatBytes(snap.sizeBytes)} / 問題 {snap.problemCount} 問 / ノート {snap.crossNoteCount} 件
                      </div>
                    </div>
                    {confirmRestoreSnapshotId === snap.id ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10.5px] text-red-600 font-bold">本当に復元？</span>
                        <button
                          type="button"
                          onClick={() => handleRestoreAutoBackup(snap)}
                          disabled={autoBackupBusy}
                          className="py-1 px-2.5 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-[11px] font-bold rounded-lg cursor-pointer"
                        >
                          復元する
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRestoreSnapshotId(null)}
                          disabled={autoBackupBusy}
                          className="py-1 px-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold rounded-lg cursor-pointer"
                        >
                          キャンセル
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmRestoreSnapshotId(snap.id)}
                        disabled={autoBackupBusy || !onRestoreAutoBackup}
                        className="shrink-0 py-1 px-2.5 bg-slate-800 hover:bg-slate-900 disabled:opacity-50 text-white text-[11px] font-bold rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <Undo2 className="w-3 h-3" />
                        復元
                      </button>
                    )}
                  </div>
                ))}
                <p className="text-[9.5px] text-slate-500 font-sans">
                  ※復元すると現在のデータはその世代の内容で上書きされます。復元の直前に現在状態が「復元前」として自動保存されるため、復元自体も取り消せます。
                </p>
              </div>
            )}
          </div>

          {/* Section 4: Reset all data */}
          <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="text-[11px] text-slate-500 font-sans">
              全データを初期サンプル状態に戻したい場合
            </div>
            
            {showResetConfirm ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  id="confirm-reset-btn"
                  onClick={handleResetExecute}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition-all active:scale-95 cursor-pointer"
                >
                  本当に初期化する
                </button>
                <button
                  type="button"
                  onClick={() => setShowResetConfirm(false)}
                  className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer"
                >
                  キャンセル
                </button>
              </div>
            ) : (
              <button
                type="button"
                id="initiate-reset-btn"
                onClick={() => setShowResetConfirm(true)}
                className="text-xs font-bold text-red-600 hover:text-red-700 hover:bg-red-50 px-2.5 py-1.5 rounded-xl transition-all flex items-center gap-1 self-start sm:self-auto cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>初期サンプルデータにリセット</span>
              </button>
            )}
          </div>

        </div>

        {/* Modal Footer */}
        <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex justify-end">
          <button
            type="button"
            id="close-modal-bottom-btn"
            onClick={onClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold text-xs rounded-xl transition-all cursor-pointer min-h-[44px]"
          >
            閉じる
          </button>
        </div>
      </div>

    </div>
  );
}
