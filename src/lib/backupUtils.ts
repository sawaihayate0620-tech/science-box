/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import JSZip from 'jszip';
import { MathProblem, ProblemFolder, CrossProblemNote, TriggerCard, SolutionTheme, CorrectionRecord, FilePayload } from '../types';
import { SubconsciousMemo } from '../hooks/useSubconsciousMemos';
import type { StuckEvent } from './stuckEvents';
import type { MistakeRecord } from './mistakeRecords';
import type { SelectedMistake } from './selectedMistakes';
import type { SideMemo } from './sideMemos';
import type { MistakePatternDoc } from './mistakePatterns';
import type { MistakeJudgment } from './mistakeJudgments';
import type { MusePatrolDoc } from './musePatrol';
import type { StuckMemoDoc } from './stuckMemos';
import type { OwnReviewDoc } from './ownReview';
import type { ExerciseReservationDoc } from './exerciseReservations';
import type { ExerciseSyncDoc } from './exerciseSessions';
import type { AgentInboxDoc, AgentTasksDoc } from './agentInbox';

/**
 * バックアップに含める追加コレクション（v290）。
 * 以前は問題・ノート等の基本コレクションしか入っておらず、ミス記録・
 * 付箋メモ・復習リスト・巡回ドキュメント等が復元で戻らなかった。
 * 旧バックアップには無い項目なので全て任意。復元側は「項目がある時だけ」
 * 適用し、無い旧バックアップでは現在の状態を触らない。
 */
export interface BackupExtraCollections {
  correctionRecords?: CorrectionRecord[];
  stuckEvents?: StuckEvent[];
  mistakeRecords?: MistakeRecord[];
  selectedMistakes?: SelectedMistake[];
  sideMemos?: SideMemo[];
  mistakePatterns?: MistakePatternDoc | null;
  mistakeJudgments?: MistakeJudgment[];
  musePatrol?: MusePatrolDoc | null;
  stuckMemos?: StuckMemoDoc | null;
  ownReview?: OwnReviewDoc | null;
  exerciseReservations?: ExerciseReservationDoc | null;
  exerciseSessions?: ExerciseSyncDoc | null;
  agentInbox?: AgentInboxDoc | null;
  agentTasks?: AgentTasksDoc | null;
  sources?: string[];
}

export interface BackupDataFormat extends BackupExtraCollections {
  version: number;
  appName: string;
  exportedAt: string;
  tags: string[];
  quickKeywords?: string[];
  folders?: ProblemFolder[];
  problems: MathProblem[];
  crossNotes?: CrossProblemNote[];
  triggerCards?: TriggerCard[];
  solutionThemes?: SolutionTheme[];
  subconsciousMemos?: SubconsciousMemo[];
  isLightweightTextOnly?: boolean;
}

/**
 * Remove base64 image data from a single problem to dramatically reduce payload size
 */
export function stripImagesFromProblem(problem: MathProblem): MathProblem {
  return {
    ...problem,
    problemFile: null,
    insightMemoFile: null,
    // 正解図も画像として落とす。時刻も落として、取り込み合体で
    // 「消した」扱いになって元の図を消さないようにする。
    answerFigureFile: null,
    answerFigureUpdatedAt: undefined,
    whiteOutputPhotoFile: null,
    whiteOutputPhotoUpdatedAt: undefined,
    chatHistory: (problem.chatHistory || []).map((chat) => ({
      ...chat,
      attachedFile: null,
    })),
  };
}

/**
 * Remove base64 image data from an array of problems
 */
export function stripImagesFromProblems(problems: MathProblem[]): MathProblem[] {
  return problems.map(stripImagesFromProblem);
}

/**
 * Remove base64 image data from crossNotes
 */
export function stripImagesFromCrossNotes(notes: CrossProblemNote[] = []): CrossProblemNote[] {
  return notes.map((note) => ({
    ...note,
    attachedFile: null,
  }));
}

/**
 * Remove base64 image data from solutionThemes
 */
export function stripImagesFromSolutionThemes(themes: SolutionTheme[] = []): SolutionTheme[] {
  return themes.map((theme) => ({
    ...theme,
    attachedFile: null,
  }));
}

/**
 * Estimate size of full backup vs lightweight backup and count total images
 */
export function analyzeBackupStats(
  problems: MathProblem[],
  crossNotes: CrossProblemNote[] = [],
  triggerCards: TriggerCard[] = [],
  solutionThemes: SolutionTheme[] = []
): {
  totalImages: number;
  estimatedFullBytes: number;
  estimatedTextOnlyBytes: number;
  estimatedZipBytes: number;
  reductionRatioPercent: number;
} {
  let totalImages = 0;
  let rawFullLength = 0;
  let rawTextOnlyLength = 0;

  for (const p of problems) {
    if (p.problemFile?.data) totalImages++;
    if (p.insightMemoFile?.data) totalImages++;
    if (p.chatHistory) {
      for (const c of p.chatHistory) {
        if (c.attachedFile?.data) totalImages++;
      }
    }
  }

  for (const n of crossNotes) {
    if (n.attachedFile?.data) totalImages++;
  }

  // Measure both variants in the SAME unit: actual UTF-8 byte size of the
  // JSON that would be downloaded. (Previously the full size used
  // length * 2 while the stripped size used length * 1, which inflated
  // the reduction ratio far beyond reality.)
  try {
    const encoder = new TextEncoder();
    const fullPayload = {
      problems,
      crossNotes,
      triggerCards,
      solutionThemes,
    };
    const fullJson = JSON.stringify(fullPayload);
    rawFullLength = encoder.encode(fullJson).length;

    const stripped = {
      problems: stripImagesFromProblems(problems),
      crossNotes: stripImagesFromCrossNotes(crossNotes),
      triggerCards,
      // 解法テーマの画像も除去対象に含める（見積もり漏れの修正）
      solutionThemes: stripImagesFromSolutionThemes(solutionThemes),
    };
    const strippedJson = JSON.stringify(stripped);
    rawTextOnlyLength = encoder.encode(strippedJson).length;
  } catch {
    rawFullLength = 1000;
    rawTextOnlyLength = 500;
  }

  // Deflate typically achieves 50-70% reduction on text/JSON with base64
  const estimatedZipBytes = Math.round(rawFullLength * 0.35);

  const reductionRatioPercent = rawFullLength > 0
    ? Math.max(0, Math.round((1 - rawTextOnlyLength / rawFullLength) * 100))
    : 0;

  return {
    totalImages,
    estimatedFullBytes: rawFullLength,
    estimatedTextOnlyBytes: rawTextOnlyLength,
    estimatedZipBytes,
    reductionRatioPercent,
  };
}

/**
 * Format bytes into human readable string (KB, MB)
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** ローカル時刻（端末のタイムゾーン）の日付 YYYY-MM-DD */
export function formatLocalDate(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * ファイル名用のローカル時刻スタンプ YYYYMMDD_HHmm（withSeconds で秒まで）。
 * toISOString() は UTC 基準のため、JST の深夜0時台に前日の日付になる事故を防ぐ。
 * 時刻まで含めることで同日内の同名上書きも避ける。
 */
export function formatLocalFileStamp(date: Date = new Date(), withSeconds = false): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const base = `${formatLocalDate(date).replace(/-/g, '')}_${pad(date.getHours())}${pad(date.getMinutes())}`;
  return withSeconds ? `${base}${pad(date.getSeconds())}` : base;
}

/**
 * Build backup payload object
 */
export function buildBackupPayload(params: {
  problems: MathProblem[];
  tags: string[];
  folders?: ProblemFolder[];
  crossNotes?: CrossProblemNote[];
  triggerCards?: TriggerCard[];
  solutionThemes?: SolutionTheme[];
  subconsciousMemos?: SubconsciousMemo[];
  quickKeywords?: string[];
  excludeImages?: boolean;
  /** ミス記録・付箋メモ等の追加コレクション（v290） */
  extra?: BackupExtraCollections;
}): BackupDataFormat {
  const problems = params.excludeImages ? stripImagesFromProblems(params.problems) : params.problems;
  const crossNotes = params.excludeImages ? stripImagesFromCrossNotes(params.crossNotes) : (params.crossNotes || []);
  const solutionThemes = params.excludeImages ? stripImagesFromSolutionThemes(params.solutionThemes) : (params.solutionThemes || []);

  return {
    version: 1,
    appName: '理科の箱',
    exportedAt: new Date().toISOString(),
    tags: params.tags,
    quickKeywords: params.quickKeywords || [],
    folders: params.folders || [],
    problems,
    crossNotes,
    triggerCards: params.triggerCards || [],
    solutionThemes,
    subconsciousMemos: params.subconsciousMemos || [],
    isLightweightTextOnly: Boolean(params.excludeImages),
    ...(params.extra || {}),
  };
}

/**
 * Safely trigger browser file download without premature URL revocation.
 * Synchronous URL.revokeObjectURL immediately after link.click() causes corrupted or 0-byte
 * file downloads in Safari (macOS & iOS), Firefox, and Android Chrome download manager.
 */
export function downloadBlobSafely(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  // Keep the blob URL valid for 60 seconds so the OS/browser download pipeline
  // has ample time to stream all bytes to disk before memory revocation
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore
    }
  }, 60000);
}

/**
 * Universally read File / Blob content as text with FileReader fallback
 * (guarantees compatibility across older Safari, iPadOS, and Android WebViews)
 */
export async function readFileAsText(file: File | Blob): Promise<string> {
  if (typeof file.text === 'function') {
    try {
      return await file.text();
    } catch {
      // Fallback to FileReader below
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('ファイルのテキスト読み取りに失敗しました。'));
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * Universally read File / Blob content as ArrayBuffer with FileReader fallback
 */
export async function readFileAsArrayBuffer(file: File | Blob): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') {
    try {
      return await file.arrayBuffer();
    } catch {
      // Fallback to FileReader below
    }
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error || new Error('ファイルのバイナリ読み取りに失敗しました。'));
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Check if the file starts with ZIP magic header (PK\x03\x04, PK\x05\x06, PK\x07\x08)
 */
async function isZipByMagicHeader(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 4);
    const buffer = await readFileAsArrayBuffer(slice);
    const bytes = new Uint8Array(buffer);
    // Standard PK magic numbers
    return bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b;
  } catch {
    return false;
  }
}

/**
 * Generate a ZIP blob containing the backup JSON (Reversible compression)
 */
export async function createCompressedBackupZip(
  payload: BackupDataFormat,
  options?: { minify?: boolean; filename?: string }
): Promise<{ blob: Blob; filename: string }> {
  const zip = new JSZip();
  const dateStr = formatLocalFileStamp();
  const prefix = payload.isLightweightTextOnly ? 'math_thinking_lightweight' : 'math_thinking_backup';
  const innerJsonFilename = `${prefix}_${dateStr}.json`;
  const zipFilename = options?.filename || `${prefix}_${dateStr}.zip`;

  // Minify JSON if specified (or remove extra indentation for high compression)
  const jsonContent = options?.minify 
    ? JSON.stringify(payload) 
    : JSON.stringify(payload, null, 2);

  // Add JSON file to ZIP with maximum DEFLATE compression
  zip.file(innerJsonFilename, jsonContent, {
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  // Add a friendly README inside the ZIP
  const triggerCardsCount = payload.triggerCards?.length ?? 0;
  const solutionThemesCount = payload.solutionThemes?.length ?? 0;
  const subconsciousMemosCount = payload.subconsciousMemos?.length ?? 0;
  const readmeContent = `# 理科の箱 バックアップデータ
- 出力日時: ${new Date().toLocaleString('ja-JP')}
- 収録問題数: ${payload.problems.length} 問
- フォルダ数: ${payload.folders?.length ?? 0} 個
- 経験則ノート: ${payload.crossNotes?.length ?? 0} 件
- トリガー単語帳: ${triggerCardsCount} 枚
- 解法インデックス辞典: ${solutionThemesCount} テーマ
- 刷り込みメモ: ${subconsciousMemosCount} 項目
- 画像データ: ${payload.isLightweightTextOnly ? '除外（軽量テキスト専用）' : '完全保持（手書き・問題画像含む）'}
- データ形式: ZIP可逆圧縮 (内部ファイル: ${innerJsonFilename})

このZIPファイルは「データ管理・バックアップ」画面の「ファイルを選択」から、解凍せずそのまま直接インポートして復元できます。
`;
  zip.file('README_復元方法.txt', readmeContent);

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  return { blob, filename: zipFilename };
}

/**
 * Extract JSON text from an uploaded file (supporting both raw .json and compressed .zip)
 * Guaranteed resilient across all browsers, mobile devices, and MIME type anomalies.
 */
export async function extractBackupJsonText(file: File): Promise<string> {
  if (!file) {
    throw new Error('ファイルが指定されていません。');
  }

  // 1. Determine if the file is a ZIP archive
  // Check magic header bytes first (PK..), followed by extension and MIME types
  const hasMagicZip = await isZipByMagicHeader(file);
  const hasZipExtension = file.name.toLowerCase().endsWith('.zip');
  const hasZipMime = file.type === 'application/zip' || 
                     file.type === 'application/x-zip-compressed' ||
                     file.type === 'application/x-zip';

  const isZip = hasMagicZip || hasZipExtension || hasZipMime;

  if (!isZip) {
    const rawText = await readFileAsText(file);
    // Strip UTF-8 BOM if present
    return rawText.replace(/^\uFEFF/, '').trim();
  }

  // 2. Handle ZIP decompression via ArrayBuffer (universally supported by JSZip)
  try {
    const arrayBuffer = await readFileAsArrayBuffer(file);
    const zip = await JSZip.loadAsync(arrayBuffer);

    let primaryJsonEntry: JSZip.JSZipObject | null = null;
    let fallbackJsonEntry: JSZip.JSZipObject | null = null;
    const allJsonEntries: JSZip.JSZipObject[] = [];

    zip.forEach((path, entry) => {
      if (entry.dir || path.startsWith('__MACOSX') || path.startsWith('.') || path.includes('/.')) {
        return;
      }

      const lowerPath = path.toLowerCase();
      if (lowerPath.endsWith('.json')) {
        allJsonEntries.push(entry);
        if (lowerPath.includes('backup') || lowerPath.includes('math_thinking')) {
          primaryJsonEntry = entry;
        } else if (!fallbackJsonEntry) {
          fallbackJsonEntry = entry;
        }
      }
    });

    const targetEntry = primaryJsonEntry || fallbackJsonEntry || allJsonEntries[0];

    if (!targetEntry) {
      // Check if user uploaded a Gemini Markdown ZIP or folder export ZIP
      let hasMarkdown = false;
      zip.forEach((path) => {
        if (path.toLowerCase().endsWith('.md')) hasMarkdown = true;
      });

      if (hasMarkdown) {
        throw new Error(
          '選択されたZIPは「Markdownまとめ（NotebookLM用）」です。復元には「完全版バックアップ（.jsonまたは.zip）」を選択してください。'
        );
      }

      throw new Error('ZIPアーカイブ内に有効なバックアップJSONファイル（.json）が見つかりませんでした。');
    }

    const text = await (targetEntry as JSZip.JSZipObject).async('string');
    return text.replace(/^\uFEFF/, '').trim();
  } catch (err: any) {
    if (err.message && err.message.includes('NotebookLM')) {
      throw err;
    }
    // If ZIP decompression fails, attempt reading as plain text JSON as a last resort
    try {
      const fallbackText = await readFileAsText(file);
      const cleaned = fallbackText.replace(/^\uFEFF/, '').trim();
      if (cleaned.startsWith('{') || cleaned.startsWith('[')) {
        return cleaned;
      }
    } catch {
      // Ignore
    }
    throw new Error(`ZIPアーカイブの展開に失敗しました: ${err.message || 'データ破損または非対応フォーマット'}`);
  }
}
