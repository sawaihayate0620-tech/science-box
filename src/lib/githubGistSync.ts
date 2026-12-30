/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  MathProblem,
  ProblemFolder,
  CrossProblemNote,
  TriggerCard,
  SolutionTheme,
  HeuristicRuleCard,
  CrossNoteTheme,
  LinkedCheatSheet,
  CorrectionRecord,
  FilePayload,
} from '../types';
import { SubconsciousMemo } from '../hooks/useSubconsciousMemos';
import { StoredAiPromptData } from './externalAiPromptUtils';
import { getLocalDeletedProblemIds, getLocalDeletedProblemTombstoneEntries, foldProblemTombstones, problemTombstoneEntries, parseProblemTombstone, getLocalDeletedCrossNoteIds, getLocalDeletedSubconsciousMemoIds, getLocalDeletedCorrectionRecordIds, getLocalDeletedTriggerCardIds, getLocalDeletedSolutionThemeIds, getLocalDeletedMistakeRecordIds, getLocalDeletedSelectedMistakeIds, getLocalDeletedFolderIds, getLocalDeletedSideMemoIds, getLocalDeletedLinkedSheetIds, getLocalDeletedHeuristicCardIds, getLocalDeletedChatMessageIds, getLocalRemovedRelatedLinks, getLocalAddedRelatedLinks, getLocalRemovedCardPlacements, getLocalAddedCardPlacements, chatMessageTombstoneKey, isTimedRemovalActive, parseTimeMs, absorbCloudDeletedIds, clearLocalDeletedIds, getLocalRestoredProblemEntries, absorbRestoredProblemEntries, foldTimedEntries, MAX_KEPT_DELETED_IDS } from './deletedIds';
import { sanitizeBottomBarTabs, sanitizeHiddenTabs, sanitizeTabOrder } from './tabOrder';
import { sanitizeReviewNewLimit } from './review';
import { syncFetch } from './syncTraffic';
import { mergeCorrectionRecords, getCorrectionMediaFileName } from './correctionStorage';
import { mergeStuckEvents, sanitizeStuckEvents, type StuckEvent } from './stuckEvents';
import { mergeMistakeRecords, sanitizeMistakeRecords, type MistakeRecord } from './mistakeRecords';
import { mergeSelectedMistakes, sanitizeSelectedMistakes, type SelectedMistake } from './selectedMistakes';
import { mergeSmallUnits } from './smallUnits';
import { mergeFigureMasks, mergeFigurePins, mergeFigureStrokes, mergeProblemAnswerFigure, mergeProblemWhiteOutputPhoto } from './figureAnnotations';
import { mergeGuidanceChain } from './guidanceChain';
import { mergeDiscourseSubmissions } from './discourseShelf';
import { mergeProblemSubjectPayload } from './subjectPayload';
import { mergeSideMemos, sanitizeSideMemos, type SideMemo } from './sideMemos';
import {
  mergeNoteComments,
  mergeBulletGroupLinks,
  mergeNoteProposalChanges,
  sanitizeNoteComments,
  sanitizeBulletGroupLinks,
  sanitizeNoteProposalChanges,
} from './noteAnnotations';
import { mergeMistakePatternDocs, sanitizeMistakePatternDoc, type MistakePatternDoc } from './mistakePatterns';
import { mergeMistakeJudgments, sanitizeMistakeJudgments, type MistakeJudgment } from './mistakeJudgments';
import { mergeExerciseSyncDocs, sanitizeExerciseSyncDoc, sanitizeSingleExerciseSyncSection, type ExerciseSyncDoc } from './exerciseSessions';
import { mergeMusePatrolDocs, sanitizeMusePatrolDoc, type MusePatrolDoc } from './musePatrol';
import { mergeStuckMemoDocs, sanitizeStuckMemoDoc, type StuckMemoDoc } from './stuckMemos';
import { mergeOwnReviewDocs, sanitizeOwnReviewDoc, type OwnReviewDoc } from './ownReview';
import {
  mergeAgentInboxDocs,
  mergeAgentTasksDocs,
  sanitizeAgentInboxDoc,
  sanitizeAgentTasksDoc,
  type AgentInboxDoc,
  type AgentTasksDoc,
} from './agentInbox';
import {
  combineReservationDocsFromSync,
  mergeReservationDocs,
  sanitizeReservationDoc,
  splitReservationDocForSync,
  type ExerciseReservationDoc,
} from './exerciseReservations';
import {
  partitionValid,
  mathProblemSchema,
  problemFolderSchema,
  crossProblemNoteSchema,
  triggerCardSchema,
  solutionThemeSchema,
  correctionRecordSchema,
  subconsciousMemoSchema,
} from './dataSchemas';
import {
  applyProblemMarks,
  extractProblemMarkEntry,
  mergeProblemMarks,
  mergeProblemMarksDocs,
  sanitizeProblemMarksDoc,
  stripProblemMarks,
} from './problemMarks';

export const GIST_TOKEN_STORAGE_KEY = 'science_github_gist_token';
export const GIST_ID_STORAGE_KEY = 'science_github_gist_id';
export const GIST_AUTOSYNC_STORAGE_KEY = 'science_github_gist_autosync_enabled';
export const GIST_USERNAME_STORAGE_KEY = 'science_github_gist_username';
export const GIST_AVATAR_STORAGE_KEY = 'science_github_gist_avatar';
export const GIST_LAST_SYNCED_STORAGE_KEY = 'science_github_gist_last_synced';
export const GIST_SYNC_SIGNATURE_STORAGE_KEY = 'science_github_gist_sync_signature';

// Multi-file Partition Architecture Constants
// 25問ずつ（v233、本人決定）。1問編集時に変わるファイルが約650KBで済む。
// 受信側 assembleMultiFileGist は manifest と実ファイルから動的に組み立てる
// ため、旧100問分割のデータもそのまま読める。逆に旧コードの端末が
// 25問分割を受け取っても全問読めるが、次に送信すると100問分割へ戻して
// 余ったpartを消すため、切り替え時は両端末を最新に開き直すこと。
export const PROBLEMS_PER_FILE = 25;
export const MANIFEST_FILE_NAME = 'manifest.json';
export const LEGACY_FILE_NAME = 'science_math_backup.json';
export const CROSS_NOTES_FILE_NAME = 'cross_notes.json';
export const SOLUTION_THEMES_FILE_NAME = 'solution_themes.json';
export const TRIGGER_CARDS_FILE_NAME = 'trigger_cards.json';
export const SUBCONSCIOUS_MEMOS_FILE_NAME = 'subconscious_memos.json';
export const AI_PROMPT_FILE_NAME = 'ai_prompt.json';
export const CORRECTION_RECORDS_FILE_NAME = 'correction_records.json';

/** 添削記録の分割ファイル（v278）。3件単位で割り、1件追加で送るのは末尾partだけにする */
export const CORRECTION_RECORDS_PER_FILE = 3;
export function getCorrectionRecordsPartFilename(partIndex: number): string {
  const num = String(partIndex + 1).padStart(2, '0');
  return `correction_records_part${num}.json`;
}
export function isCorrectionRecordsPartFilename(name: string): boolean {
  return /^correction_records_part\d+\.json$/.test(name);
}
export const DELETED_IDS_FILE_NAME = 'deleted_ids.json';
export const UI_SETTINGS_FILE_NAME = 'ui_settings.json';
export const STUCK_EVENTS_FILE_NAME = 'stuck_events.json';
export const MISTAKE_RECORDS_FILE_NAME = 'mistake_records.json';
export const SELECTED_MISTAKES_FILE_NAME = 'selected_mistakes.json';
export const SIDE_MEMOS_FILE_NAME = 'side_memos.json';
export const MISTAKE_PATTERNS_FILE_NAME = 'mistake_patterns.json';
export const MISTAKE_JUDGMENTS_FILE_NAME = 'mistake_judgments.json';
export const EXERCISE_SESSIONS_FILE_NAME = 'exercise_sessions.json';
export const MUSE_PATROL_FILE_NAME = 'muse_patrol.json';
export const STUCK_MEMOS_FILE_NAME = 'stuck_memos.json';
export const OWN_REVIEW_FILE_NAME = 'own_review.json';
export const EXERCISE_RESERVATIONS_FILE_NAME = 'exercise_reservations.json';
export const SINGLE_EXERCISE_SESSION_FILE_NAME = 'single_exercise_session.json';
export const SINGLE_EXERCISE_RESERVATIONS_FILE_NAME = 'single_exercise_reservations.json';
/** エージェント用提案受け口（v368〜。エージェントが提案だけを置く場所） */
export const AGENT_INBOX_FILE_NAME = 'agent_inbox.json';
/** エージェント用タスク箱（v368〜。アプリが自動でタスクを立てる場所） */
export const AGENT_TASKS_FILE_NAME = 'agent_tasks.json';
/** 印系・気づきメモの旧1ファイル形式（v237〜v273。v274で分割へ移行し、読む時だけ使う） */
export const PROBLEM_MARKS_FILE_NAME = 'problem_marks.json';

/**
 * 印系・気づきメモの分割ファイル名（v274）。問題partと同じ25問単位で割り、
 * 気づきメモ1つの変更で送るのは該当part分（各約6KB）だけにする。
 * 旧1ファイル形式（約0.44MB）は最初の送信で分割形式へ移り、旧ファイルは消す。
 */
export function getProblemMarksPartFilename(partIndex: number): string {
  const num = String(partIndex + 1).padStart(2, '0');
  return `problem_marks_part${num}.json`;
}

export function isProblemMarksPartFilename(name: string): boolean {
  return /^problem_marks_part\d+\.json$/.test(name);
}

export function getPartFilename(partIndex: number): string {
  const num = String(partIndex + 1).padStart(2, '0');
  return `problems_part${num}.json`;
}

/**
 * 同じIDの問題が複数入っていたら、最初の1件だけを残して残りを落とす。
 * 2026-11-22 に実際に起きた事故（既存100件のブロックが逆順でもう一度
 * 混ざり、件数だけ+100された）への恒常対策。IDが同じ問題は同一問題で
 * しかありえないので、タイトル等での照合はしない（同名の別問題を
 * 巻き込まないため）。IDを持たない要素はそのまま残す。
 * 重複が無ければ元の配列をそのまま返す。
 */
export function dedupeProblemsById(list: MathProblem[]): MathProblem[] {
  if (!Array.isArray(list) || list.length === 0) return list;
  const seen = new Set<string>();
  let removed = 0;
  const deduped = list.filter((p) => {
    const id = (p as any)?.id;
    if (typeof id !== 'string' || id.length === 0) return true;
    if (seen.has(id)) {
      removed += 1;
      return false;
    }
    seen.add(id);
    return true;
  });
  if (removed > 0) {
    console.warn(`[GistSync] Dropped ${removed} duplicate problem(s) sharing an existing ID.`);
    return deduped;
  }
  return list;
}

export interface GistManifest {
  version: 4;
  appName: string;
  format: 'multi-file';
  exportedAt: string;
  appVersion: string;
  totalProblems: number;
  totalParts: number;
  parts: Record<
    string,
    {
      filename: string;
      fromIndex: number;
      toIndex: number;
      count: number;
    }
  >;
  tags: string[];
  sources: string[];
  folders: ProblemFolder[];
  /**
   * ファイルごとの内容トークン（computeGistFileContentToken:
   * キー順を正規化してから computeGistFileContentHash をかけたもの）。
   * 軽い受信（差分ダウンロード）用: 受信側はこの一覧と自分の記録を比べて、
   * 変わったファイルだけを取りに行く。旧バージョンが書いた manifest には
   * 無いので、その場合は従来の全量受信にフォールバックする。
   */
  fileHashes?: Record<string, string>;
  counts: {
    problems: number;
    crossNotes: number;
    solutionThemes: number;
    triggerCards: number;
    subconsciousMemos: number;
    correctionRecords?: number;
  };
}

export interface GistBackupPayload {
  version: number;
  appName: string;
  exportedAt: string;
  appVersion?: string;
  tags: string[];
  sources?: string[];
  folders: ProblemFolder[];
  problems: MathProblem[];
  crossNotes: CrossProblemNote[];
  triggerCards: TriggerCard[];
  solutionThemes: SolutionTheme[];
  subconsciousMemos?: SubconsciousMemo[];
  aiPromptData?: StoredAiPromptData;
  correctionRecords?: CorrectionRecord[];
  /** 削除済みIDの墓標（端末間で削除を伝播させ、消したデータの復活を防ぐ） */
  deletedCrossNoteIds?: string[];
  deletedProblemIds?: string[];
  /** 退避箱restoreで復元済みの問題「ID@復元時刻」。復元より古い墓標を解く */
  restoredProblemIds?: string[];
  deletedSubconsciousMemoIds?: string[];
  deletedCorrectionRecordIds?: string[];
  deletedTriggerCardIds?: string[];
  deletedSolutionThemeIds?: string[];
  deletedMistakeRecordIds?: string[];
  deletedSelectedMistakeIds?: string[];
  deletedSideMemoIds?: string[];
  deletedFolderIds?: string[];
  /** ノート内の子要素の墓標（v227。旧データには無いので任意項目） */
  deletedLinkedSheetIds?: string[];
  deletedHeuristicCardIds?: string[];
  /** チャット削除の墓標「親ID:メッセージID」（v290。旧データには無い） */
  deletedChatMessageIds?: string[];
  /** 関連問題リンクの解除／付け直し「所有者ID:問題ID@時刻」（v290） */
  removedRelatedLinks?: string[];
  addedRelatedLinks?: string[];
  /** カード配置の解除／付け直し「ノートID:カードID@時刻」（v290） */
  removedCardPlacements?: string[];
  addedCardPlacements?: string[];
  /** タブバーの並び順（ui_settings.json に保存。競合は更新時刻が新しい方を採用） */
  tabOrder?: string[];
  /** 非表示タブ（タブ並び順と共通の更新時刻で競合解決する） */
  hiddenTabs?: string[];
  /** 下タブバーに出すタブ（ui_settings.json に保存し、タブ並び順と共通の更新時刻で競合解決する） */
  bottomBarTabs?: string[];
  tabOrderUpdatedAt?: string;
  /** 復習の新規上限（5/10/20。ui_settings.json に保存し、タブ並び順と共通の更新時刻で競合解決する） */
  reviewNewLimit?: number;
  /** 「詰まり」イベント履歴（stuck_events.json に保存。イベントIDの和集合でマージする） */
  stuckEvents?: StuckEvent[];
  /** 実戦ミス記録（mistake_records.json に保存。記録IDの和集合でマージし、削除は墓標で伝播する） */
  mistakeRecords?: MistakeRecord[];
  /** 選択式ミス記録（selected_mistakes.json に保存。記録IDの和集合でマージし、削除は墓標で伝播する） */
  selectedMistakes?: SelectedMistake[];
  /** 付箋メモ（side_memos.json に保存。記録IDの和集合でマージし、削除は墓標で伝播する。v211〜） */
  sideMemos?: SideMemo[];
  /** 外部AIフィードバックの判定用パターン（mistake_patterns.json に保存。ドキュメントは1つで、importedAt が新しい方を採用する） */
  mistakePatterns?: MistakePatternDoc | null;
  /** 内部AI「ミスりそう」判定キャッシュ（mistake_judgments.json に保存。問題IDごとに judgedAt が新しい方を採用する） */
  mistakeJudgments?: MistakeJudgment[];
  /** 演習の途中状態（exercise_sessions.json に保存。セクションごとに updatedAt が新しい方を採用する） */
  exerciseSessions?: ExerciseSyncDoc | null;
  /** Muse 巡回の書き込み（muse_patrol.json に保存。エントリ・短評はIDの和集合＋墓標、パターンは新しい方を採用する） */
  musePatrol?: MusePatrolDoc | null;
  /** 詰まりどころメモ（stuck_memos.json に保存。記録IDの和集合＋墓標でマージする） */
  stuckMemos?: StuckMemoDoc | null;
  /** 自分の復習リスト（own_review.json に保存。記録IDの和集合＋墓標でマージする） */
  ownReview?: OwnReviewDoc | null;
  /** 演習の予約ボックス（exercise_reservations.json に保存。記録IDの和集合＋墓標でマージする） */
  exerciseReservations?: ExerciseReservationDoc | null;
  /** エージェント用提案受け口（agent_inbox.json。提案IDの和集合、審査が進んだ方が勝つ。v368〜） */
  agentInbox?: AgentInboxDoc | null;
  /** エージェント用タスク箱（agent_tasks.json。タスクIDの和集合、完了が基本勝つ。v368〜） */
  agentTasks?: AgentTasksDoc | null;
}

export interface GitHubUser {
  login: string;
  name?: string;
  avatar_url?: string;
  html_url?: string;
}

export interface GistSyncLogEntry {
  id: string;
  timestamp: string;
  message: string;
  type: 'info' | 'success' | 'warn' | 'error';
}

/**
 * 同期の区間計測コールバック（v133）。呼び出し側（useGistSync）が同期ログへ
 * 「⏱ 計測」行として出すためのもので、計測だけで処理内容は変えない。
 * label は区間名、ms は performance.now() 差分、extra は任意の補足
 * （ファイルサイズや本数など）。
 */
export type GistTimingFn = (label: string, ms: number, extra?: string) => void;

/**
 * 同期ペイロードの内容署名（未同期チェック用）。
 * ローカル署名がクラウド確認済み署名と違えば未送信の変更がある。
 *
 * 旧方式は項目ごとに JSON.stringify して長さだけを取っていたため、
 * 全問題（解説全文込み約14MB）を操作のたびに文字列化していた。
 * 新方式は文字列化せず、値を再帰的に歩いて次の2つを積算する:
 *  - totalLen: JSON 文字列の長さに相当する量（文字列は生の長さ＋引用符、
 *    キーは長さ＋引用符＋コロン、数値・真偽・null は表記長、括弧と
 *    カンマも数える）。ただしエスケープで増える分（\" や \\ や改行等）は
 *    数えない。署名の末尾にそのまま出すので、長さが変わる変更・項目の
 *    追加削除はハッシュ衝突と無関係に必ず署名が変わる。
 *  - h1/h2: 内容ハッシュの積算。短い文字列（ID・更新時刻・状態など
 *    32文字以下）は全文字、長い文字列（解説本文など）は長さ＋等間隔
 *    8点のサンプル文字を混ぜる。同長でも短い項目の変更・更新時刻の
 *    変更は検出できる。長い本文の同長1文字変更はサンプル点に当たれば
 *    検出でき、当たらなければ旧方式（長さのみ）と同じく見逃すが、
 *    通常の編集では更新時刻が進むためそちらで検出される。
 *
 * 積算は交換法則が成り立つ形（和と XOR）にしてあるので、キー順・
 * コレクション内の項目順・配列内の要素順が違っても署名は変わらない
 * （旧方式の「長さ」も順序に依存しなかった。端末間・合体経路で順序が
 * 揃わなくても未同期ピンポンにならないため）。一方、値を別のキーへ
 * 移す変更はキー名を文脈として混ぜるので検出できる。
 *
 * 対象範囲は旧方式と同じ（tags / sources / aiPromptData / exportedAt は
 * 含めない）。主コレクション以外（詰まりイベント・ミス記録・巡回など）は
 * 従来の狭いトークン文字列をそのまま使い、正規化で付く既定値の差などで
 * 署名が揺れないようにしている。演習セッションもタイマー残秒のような
 * 揺れる値を拾わないよう従来トークンのまま。印（お気に入り・習得状態・
 * 気づきメモ・marksUpdatedAt）は問題オブジェクトの項目として再帰計測に
 * 含まれるため、旧方式の印専用トークンは廃止した（folderIds の並び順
 * だけの変更は集合としての意味が同じなので検出しない）。
 *
 * 署名形式は sig2_ に変えた。旧形式の保存済みクラウド署名とは一致
 * しないため、更新直後に1回だけ未同期扱いになって再送される
 * （安全側。送信・受信成功で新形式に置き換わる）。
 */

// キー名は項目ごとに繰り返し現れるのでハッシュを覚えておく。
// キーの種類はデータ形式で決まる有限集合だが、念のため上限を付ける。
const signatureKeyHashCache = new Map<string, number>();
function signatureKeyHash(key: string): number {
  let cached = signatureKeyHashCache.get(key);
  if (cached === undefined) {
    let h = 0x811c9dc5;
    for (let i = 0; i < key.length; i++) {
      h ^= key.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    cached = h | 0;
    if (signatureKeyHashCache.size < 4096) signatureKeyHashCache.set(key, cached);
  }
  return cached;
}

export function computePayloadSignature(payload: GistBackupPayload): string {
  let totalLen = 0;
  let h1 = 0;
  let h2 = 0;
  const addHash = (h: number): void => {
    h1 = (h1 + h) | 0;
    h2 ^= (h << 7) | (h >>> 25);
  };
  // 循環参照の検出用（歩いている経路上のオブジェクトだけを入れる）
  const seen = new Set<object>();

  const measureString = (s: string, ctx: number): void => {
    const len = s.length;
    totalLen += len + 2;
    let h = (ctx ^ Math.imul(len ^ 0x53545221, 0x9e3779b1)) | 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = (h ^ (h >>> 13)) | 0;
    if (len <= 32) {
      for (let i = 0; i < len; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
    } else {
      const step = len >> 3;
      for (let i = 0; i < 7; i++) {
        h = Math.imul(h ^ (s.charCodeAt(i * step) + i * 257), 0x01000193);
      }
      h = Math.imul(h ^ (s.charCodeAt(len - 1) + 7 * 257), 0x01000193);
    }
    h1 = (h1 + h) | 0;
    h2 ^= (h << 7) | (h >>> 25);
  };

  // 従来トークン文字列用: 要約済みの短い文字列なので全文字を混ぜる
  const addToken = (token: string, ctx: number): void => {
    totalLen += token.length;
    let h = ctx | 0;
    for (let i = 0; i < token.length; i++) {
      h = Math.imul(h ^ token.charCodeAt(i), 0x01000193);
    }
    addHash(h);
  };

  const measureValue = (value: any, ctx: number, depth: number): void => {
    if (value === null || value === undefined) {
      totalLen += 4;
      addHash((ctx ^ 0x4e554c4c) | 0);
      return;
    }
    const t = typeof value;
    if (t === 'string') {
      measureString(value, ctx);
      return;
    }
    if (t === 'number') {
      const s = String(value);
      totalLen += Number.isFinite(value) ? s.length : 4;
      let h = (ctx ^ 0x4e554d21) | 0;
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
      addHash(h);
      return;
    }
    if (t === 'boolean') {
      totalLen += value ? 4 : 5;
      addHash((ctx ^ (value ? 0x54525545 : 0x46414c53)) | 0);
      return;
    }
    // bigint / function / symbol は JSON 化できない。項目単位で旧方式の
    // 代替トークン（id@更新時刻#0）に落とすため例外にする。
    if (t !== 'object' || depth > 100) throw new Error('unmeasurable value');
    if (seen.has(value)) throw new Error('circular value');
    seen.add(value);
    if (Array.isArray(value)) {
      totalLen += 2 + Math.max(0, value.length - 1);
      addHash((ctx ^ (0x41525221 ^ value.length)) | 0);
      for (let i = 0; i < value.length; i++) {
        const el = value[i];
        if (el === undefined || typeof el === 'function' || typeof el === 'symbol') {
          measureValue(null, ctx, depth + 1);
        } else {
          measureValue(el, ctx, depth + 1);
        }
      }
      seen.delete(value);
      return;
    }
    if (typeof value.toJSON === 'function') {
      measureValue(value.toJSON(), ctx, depth + 1);
      seen.delete(value);
      return;
    }
    let included = 0;
    for (const key in value) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const v = value[key];
      // JSON.stringify と同じく undefined / function / symbol の項目は無いもの扱い
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      included++;
      totalLen += key.length + 3;
      let childCtx = (ctx ^ Math.imul(signatureKeyHash(key), 0x9e3779b1)) | 0;
      childCtx = Math.imul(childCtx ^ (childCtx >>> 15), 0x85ebca6b);
      childCtx = (childCtx ^ (childCtx >>> 13)) | 0;
      measureValue(v, childCtx, depth + 1);
    }
    totalLen += 2 + Math.max(0, included - 1);
    addHash((ctx ^ (0x4f424a21 ^ included)) | 0);
    seen.delete(value);
  };

  const measureCollection = (items: any[] | undefined, partIndex: number): void => {
    const list = Array.isArray(items) ? items : [];
    totalLen += list.length;
    const ctx = (0xc011ec70 ^ Math.imul(partIndex, 0x9e3779b1)) | 0;
    for (const item of list) {
      const savedLen = totalLen;
      const savedH1 = h1;
      const savedH2 = h2;
      try {
        measureValue(item, ctx, 0);
      } catch {
        // 循環・bigint 等で測れない項目は旧方式と同じ代替トークンにする
        totalLen = savedLen;
        h1 = savedH1;
        h2 = savedH2;
        seen.clear();
        measureString(
          `${item?.id ?? ''}@${item?.updatedAt || item?.createdAt || ''}#0`,
          ctx
        );
      }
    }
  };

  measureCollection(payload.problems, 1);
  measureCollection(payload.crossNotes, 2);
  measureCollection(payload.triggerCards, 3);
  measureCollection(payload.solutionThemes, 4);
  measureCollection(payload.subconsciousMemos, 5);
  measureCollection(payload.correctionRecords, 6);
  measureCollection(payload.folders, 7);
  addToken(
    `taborder:${(payload.tabOrder || []).join(',')}|hidden:${(payload.hiddenTabs || []).join(',')}@${payload.tabOrderUpdatedAt || ''}|reviewlimit:${payload.reviewNewLimit ?? ''}|bartabs:${(payload.bottomBarTabs || []).join(',')}`,
    0x7ab00001
  );
  addToken(
    `stuckevents:${(payload.stuckEvents || []).map((e) => `${e.id}@${e.at}#${e.result}`).sort().join(',')}`,
    0x7ab00002
  );
  addToken(
    `mistakerecords:${(payload.mistakeRecords || []).map((r) => `${r.id}@${r.createdAt}#${(r.whatWrong || '').length}:${r.subject || ''}:${r.subjectCategory || ''}`).sort().join(',')}`,
    0x7ab00003
  );
  addToken(
    `selectedmistakes:${(payload.selectedMistakes || []).map((r) => `${r.id}@${r.updatedAt || r.createdAt}#${(r.quoteText || '').length}:${(r.comment || '').length}`).sort().join(',')}`,
    0x7ab00004
  );
  addToken(
    `sidememos:${(payload.sideMemos || []).map((r) => `${r.id}@${r.updatedAt || r.createdAt}#${(r.quoteText || '').length}:${(r.comment || '').length}:${r.helpRequestedAt || ''}:${r.helpCancelledAt || ''}`).sort().join(',')}`,
    0x7ab00005
  );
  addToken(
    `mistakepatterns:${payload.mistakePatterns ? `${payload.mistakePatterns.versionId}@${payload.mistakePatterns.importedAt}#${payload.mistakePatterns.patterns.length}:${(payload.mistakePatterns.analysisText || '').length}` : ''}`,
    0x7ab00006
  );
  addToken(
    `mistakejudgments:${(payload.mistakeJudgments || []).map((j) => `${j.problemId}@${j.patternVersionId}#${j.judgedAt}`).sort().join(',')}`,
    0x7ab00007
  );
  addToken(
    `musepatrol:${payload.musePatrol ? `${payload.musePatrol.versionId}@${payload.musePatrol.updatedAt}#${payload.musePatrol.entries.length}:${payload.musePatrol.recordComments.length}:${(payload.musePatrol.replies || []).length}:${(payload.musePatrol.patternsText || '').length}:${(payload.musePatrol.recommendations || []).length}@${payload.musePatrol.recommendationsUpdatedAt || ''}` : ''}`,
    0x7ab00008
  );
  addToken(
    `stuckmemos:${payload.stuckMemos ? `${payload.stuckMemos.versionId}@${payload.stuckMemos.updatedAt}#${payload.stuckMemos.memos.length}` : ''}`,
    0x7ab00009
  );
  addToken(
    `ownreview:${payload.ownReview ? `${payload.ownReview.versionId}@${payload.ownReview.updatedAt}#${payload.ownReview.items.length}` : ''}`,
    0x7ab0000a
  );
  addToken(
        `exercisereservations:${payload.exerciseReservations ? `${payload.exerciseReservations.versionId}@${payload.exerciseReservations.updatedAt}#${(payload.exerciseReservations.items || []).map((it) => `${it.id}:${it.kind}:${it.problemId}:${it.priority ?? ''}`).join(',')}#${(payload.exerciseReservations.deletedItemIds || []).join(',')}` : ''}`,
    0x7ab0000b
  );
  addToken(
    `agentinbox:${payload.agentInbox ? `${payload.agentInbox.versionId}@${payload.agentInbox.updatedAt}#${payload.agentInbox.proposals.map((p) => `${p.id}:${p.status}`).join(',')}` : ''}`,
    0x7ab0000d
  );
  addToken(
    `agenttasks:${payload.agentTasks ? `${payload.agentTasks.versionId}@${payload.agentTasks.updatedAt}#${payload.agentTasks.tasks.map((t) => `${t.id}:${t.status}`).join(',')}` : ''}`,
    0x7ab0000e
  );
  addToken(
        `exercisesessions:${payload.exerciseSessions ? `${[payload.exerciseSessions.memo, payload.exerciseSessions.examSet].map((s) => s ? `${s.updatedAt}#${s.session ? `${s.session.id}:${(s.session.problemIds || []).join(',')}:${s.session.isConfirmed ? 1 : 0}` : 'null'}:${s.timer ? `${s.timer.status}` : 'null'}` : '').join('/')}/${payload.exerciseSessions.single ? `${payload.exerciseSessions.single.updatedAt}#${payload.exerciseSessions.single.session ? `${payload.exerciseSessions.single.session.id}:${payload.exerciseSessions.single.session.problemId}:${payload.exerciseSessions.single.session.mode}:${payload.exerciseSessions.single.session.durationMinutes}:${payload.exerciseSessions.single.session.modeDurations?.answer ?? ''}/${payload.exerciseSessions.single.session.modeDurations?.memo ?? ''}:${payload.exerciseSessions.single.session.recordId ?? ''}:${payload.exerciseSessions.single.session.memoEvalImported ? 1 : 0}${payload.exerciseSessions.single.session.gradingImported ? 1 : 0}` : 'null'}:${payload.exerciseSessions.single.timer ? `${payload.exerciseSessions.single.timer.status}:${payload.exerciseSessions.single.timer.durationMinutes}:${payload.exerciseSessions.single.timer.targetEndTime ?? ''}` : 'null'}` : ''}` : ''}`,
    0x7ab0000c
  );
  return `sig2_${(h1 >>> 0).toString(16)}_${(h2 >>> 0).toString(16)}_${totalLen}`;
}

export function getStoredSyncSignature(): string | null {
  try {
    return localStorage.getItem(GIST_SYNC_SIGNATURE_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredSyncSignature(signature: string): void {
  try {
    localStorage.setItem(GIST_SYNC_SIGNATURE_STORAGE_KEY, signature);
  } catch (err) {
    console.warn('[GistSync] Failed to store sync signature:', err);
  }
}

export function clearStoredSyncSignature(): void {
  try {
    localStorage.removeItem(GIST_SYNC_SIGNATURE_STORAGE_KEY);
  } catch {}
}

// ----------------------------------------------------------------------------
// Per-file upload hashes (差分送信)
// ----------------------------------------------------------------------------
// 「この端末が最後に送受信を成功させた時点で、クラウド側にあるはずの
// ファイル内容」のハッシュをファイル名ごとに localStorage へ記録する。
// 次回送信時、記録と一致するファイルは「クラウド側と同内容」とみなして
// 送らない。ハッシュは実際に送った/受け取った文字列そのものから計算する
// ので、記録が現実と食い違うのは「記録後にクラウドが変わった」場合だけで、
// その場合は呼び出し側のガードレール（復元・取り込み・強制送信での記録
// 無効化）が安全側に倒す。記録が無い・壊れている場合は null を返し、
// 送信計画は全ファイル送信にフォールバックする。

// ----------------------------------------------------------------------------
// 組み立て＋印計算のキャッシュ（v291、第2段階「重さ」）
// ----------------------------------------------------------------------------
// 送信・受信のたびに全156ファイル分を JSON 化し、全ファイルへ正規化印
// （parse→キー順正規化→stringify→FNV全走査）をかけていた。変わっていない
// 分は前回の結果を使い回す:
// - JSON 化: オブジェクト同一性（WeakMap）をキーにする。アプリの状態更新は
//   変更した項目だけ新しいオブジェクトを作る（React の不変更新）ので、
//   同じ参照＝中身も同じ。受信・合体で作り直されたオブジェクトは参照が
//   変わるため必ず作り直される（古い内容が残ることはない）。
// - 印・ハッシュ: 内容文字列そのものをキーにする（Map）。文字列が同じなら
//   印も定義上同じなので、誤判定は起きない。メモリ上限を超えたら丸ごと
//   捨てて作り直す（正しさには影響しない）。
const syncBuildCacheStats = {
  stringifyHits: 0,
  stringifyMisses: 0,
  tokenHits: 0,
  tokenMisses: 0,
  hashHits: 0,
  hashMisses: 0,
};

/** テスト・計測用: 組み立てキャッシュの当たり/外れ回数。 */
export function getSyncBuildCacheStats(): typeof syncBuildCacheStats {
  return { ...syncBuildCacheStats };
}

const stringifyCache = new WeakMap<object, string>();
const EMPTY_LIST: never[] = [];

/** 同じ参照の配列/ドキュメントは JSON 化を省略する。 */
function stringifyCached(value: object): string {
  const hit = stringifyCache.get(value);
  if (hit !== undefined) {
    syncBuildCacheStats.stringifyHits++;
    return hit;
  }
  syncBuildCacheStats.stringifyMisses++;
  const json = JSON.stringify(value);
  stringifyCache.set(value, json);
  return json;
}

// 問題1件分（印を除いた形）の JSON。part は25問分の連結で組み立てる。
const strippedProblemJsonCache = new WeakMap<object, string>();
function strippedProblemJson(p: MathProblem): string {
  const hit = strippedProblemJsonCache.get(p);
  if (hit !== undefined) {
    syncBuildCacheStats.stringifyHits++;
    return hit;
  }
  syncBuildCacheStats.stringifyMisses++;
  const json = JSON.stringify(stripProblemMarks(p));
  strippedProblemJsonCache.set(p, json);
  return json;
}

// 問題1件分の印エントリ（載せない問題は null）。
const problemMarkEntryCache = new WeakMap<object, ReturnType<typeof extractProblemMarkEntry>>();
function problemMarkEntryCached(p: MathProblem) {
  if (problemMarkEntryCache.has(p)) {
    syncBuildCacheStats.stringifyHits++;
    return problemMarkEntryCache.get(p) ?? null;
  }
  syncBuildCacheStats.stringifyMisses++;
  const entry = extractProblemMarkEntry(p);
  problemMarkEntryCache.set(p, entry);
  return entry;
}

// 添削記録1件分の JSON。part は3件分の連結で組み立てる。
const correctionRecordJsonCache = new WeakMap<object, string>();
function correctionRecordJson(record: object): string {
  const hit = correctionRecordJsonCache.get(record);
  if (hit !== undefined) {
    syncBuildCacheStats.stringifyHits++;
    return hit;
  }
  syncBuildCacheStats.stringifyMisses++;
  const json = JSON.stringify(record);
  correctionRecordJsonCache.set(record, json);
  return json;
}


// partファイル単位の内容キャッシュ（v291）。断片（問題1件分のJSON等）が
// 全て前回と同じなら、連結した大きな文字列自体を使い回す。連結し直すと
// 650KB級の文字列コピー＋印キャッシュのキー照合（全文字ハッシュ）が
// 毎回走ってしまうため。
const partContentCache = new Map<string, { pieces: unknown[]; content: string }>();
function cachedPartContent(
  name: string,
  pieces: unknown[],
  build: () => string
): string {
  const prev = partContentCache.get(name);
  if (
    prev &&
    prev.pieces.length === pieces.length &&
    prev.pieces.every((piece, i) => piece === pieces[i])
  ) {
    syncBuildCacheStats.stringifyHits++;
    return prev.content;
  }
  const content = build();
  partContentCache.set(name, { pieces: [...pieces], content });
  return content;
}

// 印・ハッシュの内容文字列キーキャッシュ（上限つき）。
const TOKEN_CACHE_MAX_CHARS = 96 * 1024 * 1024;
const tokenCache = new Map<string, string>();
let tokenCacheChars = 0;
const hashCache = new Map<string, string>();
let hashCacheChars = 0;

export const GIST_FILE_HASHES_STORAGE_KEY = 'science_github_gist_file_hashes';

/** FNV-1a ハッシュ＋文字数。内容が1文字でも変われば（実用上）変わる。 */
export function computeGistFileContentHash(content: string): string {
  const hit = hashCache.get(content);
  if (hit !== undefined) {
    syncBuildCacheStats.hashHits++;
    return hit;
  }
  syncBuildCacheStats.hashMisses++;
  let hash = 0x811c9dc5;
  for (let i = 0; i < content.length; i++) {
    hash ^= content.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const result = `h${(hash >>> 0).toString(16)}_${content.length}`;
  if (hashCacheChars + content.length > TOKEN_CACHE_MAX_CHARS) {
    hashCache.clear();
    hashCacheChars = 0;
  }
  hashCache.set(content, result);
  hashCacheChars += content.length;
  return result;
}

// ----------------------------------------------------------------------------
// Per-file content tokens (差分ダウンロード / 軽い受信用)
// ----------------------------------------------------------------------------
// manifest.json に載せる「ファイルの中身の印」。生の文字列のハッシュだと、
// JSON のキー順が端末・取り込み経路ごとに違うだけで印が変わってしまい、
// 中身が同じでも「変わった」と判定されてしまう。そのため JSON をパースして
// キーを決まった順に並べ替えた文字列にしてから computeGistFileContentHash
// をかける。中身が同じなら、どの端末が書いても同じ印になる。
// 送信側の差分判定（上のファイルハッシュ記録）とは別系統で、そちらは不変。

export const GIST_FILE_TOKENS_STORAGE_KEY = 'science_github_gist_file_tokens';

function canonicalizeJsonValue(value: any): any {
  if (Array.isArray(value)) return value.map(canonicalizeJsonValue);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(value).sort()) {
      // 「未設定」を表す null は、キー自体が無いこととアプリ上同じ意味で、
      // マージ処理が folderId: null のようなキーを付け足すこともあるため、
      // 印の計算では取り除く（中身の意味は変わらない）。
      if (value[key] === null) continue;
      out[key] = canonicalizeJsonValue(value[key]);
    }
    return out;
  }
  return value;
}

/** JSON文字列をキー順正規化する。JSONでなければ元の文字列をそのまま返す */
export function canonicalizeJsonForHash(content: string): string {
  try {
    return JSON.stringify(canonicalizeJsonValue(JSON.parse(content)));
  } catch {
    return content;
  }
}

/** ファイル内容の印（キー順正規化したうえでの FNV-1a ハッシュ） */
export function computeGistFileContentToken(content: string): string {
  const hit = tokenCache.get(content);
  if (hit !== undefined) {
    syncBuildCacheStats.tokenHits++;
    return hit;
  }
  syncBuildCacheStats.tokenMisses++;
  const result = computeGistFileContentHash(canonicalizeJsonForHash(content));
  if (tokenCacheChars + content.length > TOKEN_CACHE_MAX_CHARS) {
    tokenCache.clear();
    tokenCacheChars = 0;
  }
  tokenCache.set(content, result);
  tokenCacheChars += content.length;
  return result;
}

type AllFileTokenRecords = Record<string, Record<string, string>>;

function loadAllFileTokenRecords(): AllFileTokenRecords | null {
  try {
    const raw = localStorage.getItem(GIST_FILE_TOKENS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as AllFileTokenRecords;
  } catch {
    return null;
  }
}

/** 指定Gistのファイル別トークン記録。無い・壊れている場合は null */
export function getStoredFileTokens(gistId: string): Record<string, string> | null {
  if (!gistId) return null;
  const all = loadAllFileTokenRecords();
  if (!all) return null;
  const perGist = all[gistId];
  if (!perGist || typeof perGist !== 'object' || Array.isArray(perGist)) return null;
  for (const v of Object.values(perGist)) {
    if (typeof v !== 'string') return null;
  }
  return perGist;
}

/** 指定Gistのファイル別トークン記録を丸ごと差し替える */
export function setStoredFileTokens(gistId: string, tokens: Record<string, string>): void {
  if (!gistId) return;
  try {
    const all = loadAllFileTokenRecords() || {};
    all[gistId] = { ...tokens };
    localStorage.setItem(GIST_FILE_TOKENS_STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.warn('[GistSync] Failed to store file tokens:', err);
  }
}

type AllFileHashRecords = Record<string, Record<string, string>>;

function loadAllFileHashRecords(): AllFileHashRecords | null {
  try {
    const raw = localStorage.getItem(GIST_FILE_HASHES_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as AllFileHashRecords;
  } catch {
    return null;
  }
}

function saveAllFileHashRecords(all: AllFileHashRecords): void {
  try {
    localStorage.setItem(GIST_FILE_HASHES_STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.warn('[GistSync] Failed to store file hashes:', err);
  }
}

/**
 * 指定Gistのファイル別ハッシュ記録を返す。
 * 記録が無い、または壊れている場合は null（＝全送信フォールバック）。
 */
export function getStoredFileHashes(gistId: string): Record<string, string> | null {
  if (!gistId) return null;
  const all = loadAllFileHashRecords();
  if (!all) return null;
  const perGist = all[gistId];
  if (!perGist || typeof perGist !== 'object' || Array.isArray(perGist)) return null;
  for (const v of Object.values(perGist)) {
    if (typeof v !== 'string') return null;
  }
  return perGist;
}

export function setStoredFileHash(gistId: string, filename: string, hash: string): void {
  if (!gistId) return;
  const all = loadAllFileHashRecords() || {};
  if (!all[gistId] || typeof all[gistId] !== 'object') all[gistId] = {};
  all[gistId][filename] = hash;
  saveAllFileHashRecords(all);
}

export function removeStoredFileHash(gistId: string, filename: string): void {
  if (!gistId) return;
  const all = loadAllFileHashRecords();
  if (!all || !all[gistId]) return;
  delete all[gistId][filename];
  saveAllFileHashRecords(all);
}

/**
 * ハッシュ記録を無効化する（次回は全送信になる）。
 * データの取り込み・バックアップ復元・強制送信など、「この端末が知って
 * いるクラウド側の中身」が信用できなくなる場面で呼び出す。
 * gistId を省略すると全Gist分を消す。
 */
export function clearStoredFileHashes(gistId?: string): void {
  try {
    if (!gistId) {
      localStorage.removeItem(GIST_FILE_HASHES_STORAGE_KEY);
      return;
    }
    const all = loadAllFileHashRecords();
    if (all && all[gistId]) {
      delete all[gistId];
      saveAllFileHashRecords(all);
    }
  } catch {}
}

export interface GistUploadPlan {
  /** 実際に送信するファイル（順序は呼び出し側で付け直す） */
  toSend: [string, { content: string }][];
  /** ハッシュ一致で送信を省略するファイル名 */
  skipped: string[];
  /** 全ファイル分の内容ハッシュ（送信成功したファイルの記録用） */
  hashes: Record<string, string>;
}

/**
 * 差分送信の計画を立てる（純粋関数）。
 * - storedHashes が null（記録なし・破損）なら全送信。
 * - manifest.json は毎回送る（送信の確定印。もう片方の端末が更新検知に
 *   使う Gist の updated_at を進める役割もある）。
 * - ファイル削除（null エントリ）はこの計画の対象外で、常時実行される。
 * - storedTokens（中身の印）が渡された場合、生ハッシュが食い違っても
 *   中身の印が一致すれば省略する。受信→適用→再構築の往復で JSON の
 *   キー順や null 項目の有無が変わり、生バイト列だけが変わることが
 *   あるため（中身が同じなら送り直さない）。中身の印は受信側の差分
 *   ダウンロード判定と同じ computeGistFileContentToken を使う。
 *   トークンは、ハッシュ記録が有効な時だけ呼び出し側が渡す
 *   （記録の無効化＝全送信の時はトークンも無効として扱う）。
 */
export function planGistFileUpload(
  writeEntries: [string, { content: string }][],
  storedHashes: Record<string, string> | null,
  storedTokens?: Record<string, string> | null
): GistUploadPlan {
  const hashes: Record<string, string> = {};
  const toSend: [string, { content: string }][] = [];
  const skipped: string[] = [];
  for (const [name, file] of writeEntries) {
    const hash = computeGistFileContentHash(file.content);
    hashes[name] = hash;
    if (name === MANIFEST_FILE_NAME) {
      toSend.push([name, file]);
    } else if (storedHashes && storedHashes[name] === hash) {
      skipped.push(name);
    } else if (
      storedHashes &&
      storedTokens &&
      storedTokens[name] &&
      computeGistFileContentToken(file.content) === storedTokens[name]
    ) {
      skipped.push(name);
    } else {
      toSend.push([name, file]);
    }
  }
  return { toSend, skipped, hashes };
}

/**
 * 受信（Pull）成功時に、ハッシュ記録を「受け取った中身」から作り直す。
 * 送信側の古い記録は持ち越さず、そのGist分を丸ごと置き換える。
 * ただし再構築した内容がクラウド実物と食い違い得るファイルは記録しない
 * （次回送信で送り直される＝安全側）:
 * - manifest.json: exportedAt を含み毎回変わる。常時送信するので不要。
 * - deleted_ids.json: 再構築時にこの端末の削除記録が混ざるため、実物と
 *   一致する保証がない。小さいファイルなので常時送る。
 * - ui_settings.json: 受信時にサニタイズが入るため実物と変わり得る。
 * - stuck_events.json: 和集合マージで手元がクラウド実物のスーパーセットに
 *   なり得るため、実物と一致する保証がない。小さいファイルなので常時送る。
 * - mistake_records.json: 同上（和集合マージ＋墓標で手元が実物の
 *   スーパーセットにもサブセットにもなり得る）。小さいので常時送る。
 * - selected_mistakes.json: 同上（選択式ミス記録）。小さいので常時送る。
 * - mistake_patterns.json: マージ（新しい方を採用）で手元が実物と変わり
 *   得る。小さいので常時送る。
 * - mistake_judgments.json: 同上（問題IDごとに新しい方を採用）。常時送る。
 * - muse_patrol.json: 同上（和集合＋墓標マージで手元が実物と変わり得る）。
 *   小さいので常時送る。
 */
export function recordReceivedGistFileHashes(gistId: string, payload: GistBackupPayload): void {
  if (!gistId) return;
  try {
    const filesObj = buildMultiFileGistFiles(payload);
    const fresh: Record<string, string> = {};
    for (const [name, file] of Object.entries(filesObj)) {
      if (!file) continue;
      if (
        name === MANIFEST_FILE_NAME ||
        name === PROBLEM_MARKS_FILE_NAME ||
        isProblemMarksPartFilename(name) ||
        name === CORRECTION_RECORDS_FILE_NAME ||
        isCorrectionRecordsPartFilename(name) ||
        name === DELETED_IDS_FILE_NAME ||
        name === UI_SETTINGS_FILE_NAME ||
        name === STUCK_EVENTS_FILE_NAME ||
        name === MISTAKE_RECORDS_FILE_NAME ||
        name === SELECTED_MISTAKES_FILE_NAME ||
        name === SIDE_MEMOS_FILE_NAME ||
        name === MISTAKE_PATTERNS_FILE_NAME ||
        name === MISTAKE_JUDGMENTS_FILE_NAME ||
        name === MUSE_PATROL_FILE_NAME ||
        name === STUCK_MEMOS_FILE_NAME ||
        name === OWN_REVIEW_FILE_NAME ||
        name === EXERCISE_RESERVATIONS_FILE_NAME ||
        name === SINGLE_EXERCISE_RESERVATIONS_FILE_NAME ||
        name === AGENT_INBOX_FILE_NAME ||
        name === AGENT_TASKS_FILE_NAME
      ) {
        continue;
      }
      fresh[name] = computeGistFileContentHash(file.content);
    }
    const all = loadAllFileHashRecords() || {};
    all[gistId] = fresh;
    saveAllFileHashRecords(all);
  } catch (err) {
    console.warn('[GistSync] Failed to record received file hashes:', err);
  }
}

// ----------------------------------------------------------------------------
// Local Storage Accessors
// ----------------------------------------------------------------------------

export function getStoredGistToken(): string | null {
  try {
    return localStorage.getItem(GIST_TOKEN_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredGistToken(token: string): void {
  try {
    localStorage.setItem(GIST_TOKEN_STORAGE_KEY, token.trim());
  } catch (err) {
    console.warn('[GistSync] Failed to store token:', err);
  }
}

export function clearStoredGistToken(): void {
  try {
    localStorage.removeItem(GIST_TOKEN_STORAGE_KEY);
    localStorage.removeItem(GIST_USERNAME_STORAGE_KEY);
    localStorage.removeItem(GIST_AVATAR_STORAGE_KEY);
  } catch (err) {
    console.warn('[GistSync] Failed to clear token:', err);
  }
}

export function getStoredGistId(): string | null {
  try {
    return localStorage.getItem(GIST_ID_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredGistId(id: string): void {
  try {
    localStorage.setItem(GIST_ID_STORAGE_KEY, id.trim());
  } catch (err) {
    console.warn('[GistSync] Failed to store gist ID:', err);
  }
}

// v413: 保管庫写真の送り先Gist。同期用Gistと分けて覚える（送り先が
// 404で探し直し／写真専用Gist作成になった時に、同期先を巻き込まないため）。
export const PHOTO_GIST_ID_STORAGE_KEY = 'science_photo_gist_id';

export function getStoredPhotoGistId(): string | null {
  try {
    return localStorage.getItem(PHOTO_GIST_ID_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredPhotoGistId(id: string): void {
  try {
    localStorage.setItem(PHOTO_GIST_ID_STORAGE_KEY, id.trim());
  } catch (err) {
    console.warn('[GistSync] Failed to store photo gist ID:', err);
  }
}

export const GIST_OWNER_STORAGE_KEY = 'science_github_gist_owner';

/**
 * Gist のオーナー（GitHubユーザー名）を URL から取り出す。
 * 対応形式: https://gist.github.com/<owner>/<id> と
 * https://gist.githubusercontent.com/<owner>/<id>/raw/... の2つ。
 * 軽い受信では raw URL（<owner> が必要）を組み立てるために使う。
 */
export function parseGistOwnerFromUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const m =
    url.match(/^https:\/\/gist\.github\.com\/([^/]+)\//) ||
    url.match(/^https:\/\/gist\.githubusercontent\.com\/([^/]+)\//);
  return m ? m[1] : null;
}

export function getStoredGistOwner(): string | null {
  try {
    return localStorage.getItem(GIST_OWNER_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function setStoredGistOwner(owner?: string | null): void {
  if (!owner) return;
  try {
    localStorage.setItem(GIST_OWNER_STORAGE_KEY, owner);
  } catch {}
}

/** API応答（html_url / 各ファイルの raw_url）からオーナーを学んで保存する */
function learnGistOwnerFromGistData(gistData: any): void {
  const owner =
    parseGistOwnerFromUrl(gistData?.html_url) ||
    parseGistOwnerFromUrl(
      gistData?.files ? Object.values<any>(gistData.files)[0]?.raw_url : null
    );
  if (owner) setStoredGistOwner(owner);
}

export function clearStoredGistId(): void {
  try {
    localStorage.removeItem(GIST_ID_STORAGE_KEY);
    localStorage.removeItem(GIST_LAST_SYNCED_STORAGE_KEY);
    localStorage.removeItem(GIST_SYNC_SIGNATURE_STORAGE_KEY);
  } catch (err) {
    console.warn('[GistSync] Failed to clear gist ID:', err);
  }
}

export function getGistAutoSyncEnabled(): boolean {
  try {
    const v = localStorage.getItem(GIST_AUTOSYNC_STORAGE_KEY);
    return v === null ? true : v === 'true';
  } catch {
    return true;
  }
}

export function setGistAutoSyncEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(GIST_AUTOSYNC_STORAGE_KEY, String(enabled));
  } catch (err) {
    console.warn('[GistSync] Failed to store auto-sync setting:', err);
  }
}

export function getStoredGistUsername(): string | null {
  try {
    return localStorage.getItem(GIST_USERNAME_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

export function getStoredGistAvatar(): string | null {
  try {
    return localStorage.getItem(GIST_AVATAR_STORAGE_KEY) || null;
  } catch {
    return null;
  }
}

// ----------------------------------------------------------------------------
// GitHub Gist API Core Helpers
// ----------------------------------------------------------------------------

function getHeaders(token: string): Record<string, string> {
  const clean = token.trim();
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${clean}`,
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

/**
 * Validates a GitHub Personal Access Token (PAT) by fetching user profile.
 */
export async function validateGistToken(token: string): Promise<{
  valid: boolean;
  username?: string;
  avatarUrl?: string;
  name?: string;
  error?: string;
}> {
  const clean = token.trim();
  if (!clean) {
    return { valid: false, error: 'トークンが入力されていません' };
  }

  try {
    const res = await syncFetch('https://api.github.com/user', {
      headers: getHeaders(clean),
    }, '確認');

    if (!res.ok) {
      if (res.status === 401) {
        return { valid: false, error: 'トークンが無効または有効期限切れです。GitHubで再生成してください。' };
      }
      if (res.status === 403) {
        return { valid: false, error: 'API制限またはアクセス権限（gistスコープ）が不足しています。' };
      }
      return { valid: false, error: `GitHub APIエラー (${res.status} ${res.statusText})` };
    }

    // v414: gist権限の確認。権限なしでも /user は通るが、Gistの読み書きは
    // 404になるため、接続の時点で分かるようにする。
    const scopes = res.headers.get('x-oauth-scopes');
    if (scopes !== null && scopes.trim() !== '') {
      const granted = scopes.split(',').map((s) => s.trim());
      if (!granted.includes('gist')) {
        return {
          valid: false,
          error: 'このトークンにはgist権限がありません。作成画面で「gist」にチェックを入れて作り直してください。',
        };
      }
    } else {
      const probe = await syncFetch('https://api.github.com/gists?per_page=1', {
        headers: getHeaders(clean),
      }, '確認');
      if (probe.status === 404 || probe.status === 403) {
        return {
          valid: false,
          error: 'このトークンではGistにアクセスできません。クラシックトークンで「gist」にチェックを入れて作り直してください。',
        };
      }
    }

    const data = (await res.json()) as GitHubUser;
    if (data.login) {
      try {
        localStorage.setItem(GIST_USERNAME_STORAGE_KEY, data.login);
        if (data.avatar_url) {
          localStorage.setItem(GIST_AVATAR_STORAGE_KEY, data.avatar_url);
        }
      } catch {}
    }

    return {
      valid: true,
      username: data.login,
      avatarUrl: data.avatar_url,
      name: data.name || data.login,
    };
  } catch (err: any) {
    return {
      valid: false,
      error: `通信エラー: ${err.message || 'ネットワーク接続を確認してください'}`,
    };
  }
}

/**
 * Searches user's gists to find an existing Science Math Gist.
 * Supports both multi-file format (manifest.json) and legacy format.
 */
export async function findExistingScienceGist(token: string): Promise<{
  gistId: string | null;
  updatedAt?: string;
  description?: string;
  htmlUrl?: string;
}> {
  try {
    // v412: Gistが多いと同期用Gistが1ページ目（100件）に入らないことがある。
    // 写真用メディアファイルを持つGistも同じ送り先として認める。
    const gists: any[] = [];
    for (let page = 1; page <= 3; page += 1) {
      const res = await syncFetch(`https://api.github.com/gists?per_page=100&page=${page}`, {
        headers: getHeaders(token),
      }, '確認');
      if (!res.ok) {
        throw new Error(`Gist一覧の取得に失敗しました (${res.status})`);
      }
      const batch = await res.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      gists.push(...batch);
      if (batch.length < 100) break;
    }

    // 同期用Gist（manifest等）を優先し、写真メディアだけのGistは後回しにする
    // （写真専用Gistを同期先に誤認しないため）。
    const ordered = [
      ...gists.filter((gist) => {
        const files = gist.files || {};
        return files[MANIFEST_FILE_NAME] || files[LEGACY_FILE_NAME] ||
          gist.description?.includes('理科の箱');
      }),
      ...gists.filter((gist) => {
        const files = gist.files || {};
        return !files[MANIFEST_FILE_NAME] && !files[LEGACY_FILE_NAME] &&
          !gist.description?.includes('理科の箱') &&
          Object.keys(files).some((name) => name.startsWith('correction_media_'));
      }),
    ];
    for (const gist of ordered) {
      const files = gist.files || {};
      if (
        files[MANIFEST_FILE_NAME] ||
        files[LEGACY_FILE_NAME] ||
        Object.keys(files).some((name) => name.startsWith('correction_media_')) ||
        gist.description?.includes('理科の箱')
      ) {
        setStoredGistOwner(parseGistOwnerFromUrl(gist.html_url));
        return {
          gistId: gist.id,
          updatedAt: gist.updated_at,
          description: gist.description,
          htmlUrl: gist.html_url,
        };
      }
    }

    return { gistId: null };
  } catch (err: any) {
    console.warn('[GistSync] Error finding existing Gist:', err);
    return { gistId: null };
  }
}

/**
 * Lightweight check to fetch Gist's `updated_at` without downloading payload.
 */
export async function fetchGistMetadata(
  token: string,
  gistId: string
): Promise<{
  updatedAt: string;
  description?: string;
  htmlUrl: string;
  files?: Record<string, any>;
}> {
  const cleanToken = token.trim();
  const res = await syncFetch(`https://api.github.com/gists/${gistId}`, {
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: 'no-store',
  }, '受信');

  if (!res.ok) {
    if (res.status === 401) throw new Error('【認証エラー】トークンが無効または期限切れです');
    if (res.status === 404) throw new Error('【未検出】指定されたGistが見つかりません');
    if (res.status === 403) throw new Error('【API制限】GitHub APIレート制限に達しました');
    throw new Error(`Gistメタデータ取得失敗 (HTTP ${res.status}: ${res.statusText})`);
  }

  const data = await res.json();
  learnGistOwnerFromGistData(data);
  return {
    updatedAt: data.updated_at,
    description: data.description,
    htmlUrl: data.html_url,
    files: data.files,
  };
}

// ----------------------------------------------------------------------------
// Multi-File Partitioning & Assembly
// ----------------------------------------------------------------------------

/**
 * Builds the partitioned files dictionary for GitHub Gist API.
 * Automatically marks orphan files or legacy single files with `null` to delete them on GitHub!
 */
export function buildMultiFileGistFiles(
  payload: GistBackupPayload,
  existingFiles?: Record<string, any>
): Record<string, { content: string } | null> {
  const filesObj: Record<string, { content: string } | null> = {};
  // 送信直前にもID重複を落とす。端末側に重複が残っていても、Gistへは
  // 二度と書き出さない（重複が消えた分、余ったpartファイルは下の
  // 孤児削除で消える）。
  const problems = dedupeProblemsById(payload.problems || []);
  const totalParts = Math.max(1, Math.ceil(problems.length / PROBLEMS_PER_FILE));
  const partsRecord: Record<string, any> = {};

  // 1. Partition problems into 25-problem chunks (size varies with embedded
  //    images; ~650KB each in practice for this collection)
  for (let i = 0; i < totalParts; i++) {
    const chunk = problems.slice(i * PROBLEMS_PER_FILE, (i + 1) * PROBLEMS_PER_FILE);
    const filename = getPartFilename(i);
    partsRecord[filename] = {
      filename,
      fromIndex: i * PROBLEMS_PER_FILE + 1,
      toIndex: i * PROBLEMS_PER_FILE + chunk.length,
      count: chunk.length,
    };
    filesObj[filename] = {
      // 印系・気づきメモは problem_marks.json へ切り分ける（v237）。
      // 印だけ変えても part が変わらず、送信は小さいファイルだけで済む。
      // 問題1件分のJSONはキャッシュし、変わった問題の分だけ作り直す（v291）
      content: cachedPartContent(filename, chunk.map(strippedProblemJson), () =>
        `[${chunk.map(strippedProblemJson).join(',')}]`
      ),
    };
  }

  // 1b. Problem Marks (印系・気づきメモ。問題partと同じ単位で分割する v274。
  //     気づきメモ1つの変更で送るのは該当part分だけになる)
  for (let i = 0; i < totalParts; i++) {
    const chunk = problems.slice(i * PROBLEMS_PER_FILE, (i + 1) * PROBLEMS_PER_FILE);
    const entries = chunk.map(problemMarkEntryCached);
    filesObj[getProblemMarksPartFilename(i)] = {
      content: cachedPartContent(getProblemMarksPartFilename(i), entries, () => {
        const marks: Record<string, NonNullable<ReturnType<typeof extractProblemMarkEntry>>> = {};
        chunk.forEach((p, j) => {
          const entry = entries[j];
          if (entry && p?.id) marks[p.id] = entry;
        });
        return JSON.stringify({ version: 1, marks });
      }),
    };
  }

  // 2. Cross Problem Notes
  filesObj[CROSS_NOTES_FILE_NAME] = {
    content: stringifyCached(payload.crossNotes || EMPTY_LIST),
  };

  // 2b. Deleted-ID tombstones (削除の伝播用)
  filesObj[DELETED_IDS_FILE_NAME] = {
    content: JSON.stringify(
      {
        crossNotes: Array.from(
          new Set([...(payload.deletedCrossNoteIds || []), ...getLocalDeletedCrossNoteIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        problems: problemTombstoneEntries(
          foldProblemTombstones([
            ...(payload.deletedProblemIds || []),
            ...getLocalDeletedProblemTombstoneEntries(),
          ])
        ).slice(-MAX_KEPT_DELETED_IDS),
        subconsciousMemos: Array.from(
          new Set([...(payload.deletedSubconsciousMemoIds || []), ...getLocalDeletedSubconsciousMemoIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        correctionRecords: Array.from(
          new Set([...(payload.deletedCorrectionRecordIds || []), ...getLocalDeletedCorrectionRecordIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        triggerCards: Array.from(
          new Set([...(payload.deletedTriggerCardIds || []), ...getLocalDeletedTriggerCardIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        solutionThemes: Array.from(
          new Set([...(payload.deletedSolutionThemeIds || []), ...getLocalDeletedSolutionThemeIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        mistakeRecords: Array.from(
          new Set([...(payload.deletedMistakeRecordIds || []), ...getLocalDeletedMistakeRecordIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        selectedMistakes: Array.from(
          new Set([...(payload.deletedSelectedMistakeIds || []), ...getLocalDeletedSelectedMistakeIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        sideMemos: Array.from(
          new Set([...(payload.deletedSideMemoIds || []), ...getLocalDeletedSideMemoIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        folders: Array.from(
          new Set([...(payload.deletedFolderIds || []), ...getLocalDeletedFolderIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        linkedSheets: Array.from(
          new Set([...(payload.deletedLinkedSheetIds || []), ...getLocalDeletedLinkedSheetIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        heuristicCards: Array.from(
          new Set([...(payload.deletedHeuristicCardIds || []), ...getLocalDeletedHeuristicCardIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        chatMessages: Array.from(
          new Set([...(payload.deletedChatMessageIds || []), ...getLocalDeletedChatMessageIds()])
        ).slice(-MAX_KEPT_DELETED_IDS),
        removedRelatedLinks: foldTimedEntries([
          ...(payload.removedRelatedLinks || []),
          ...getLocalRemovedRelatedLinks(),
        ]).slice(-MAX_KEPT_DELETED_IDS),
        addedRelatedLinks: foldTimedEntries([
          ...(payload.addedRelatedLinks || []),
          ...getLocalAddedRelatedLinks(),
        ]).slice(-MAX_KEPT_DELETED_IDS),
        removedCardPlacements: foldTimedEntries([
          ...(payload.removedCardPlacements || []),
          ...getLocalRemovedCardPlacements(),
        ]).slice(-MAX_KEPT_DELETED_IDS),
        addedCardPlacements: foldTimedEntries([
          ...(payload.addedCardPlacements || []),
          ...getLocalAddedCardPlacements(),
        ]).slice(-MAX_KEPT_DELETED_IDS),
        restoredProblems: foldTimedEntries([
          ...(payload.restoredProblemIds || []),
          ...getLocalRestoredProblemEntries(),
        ]).slice(-MAX_KEPT_DELETED_IDS),
      }
    ),
  };

  // 2c. UI settings (tab order)
  if (payload.tabOrder || payload.tabOrderUpdatedAt || payload.hiddenTabs || payload.reviewNewLimit != null || payload.bottomBarTabs) {
    filesObj[UI_SETTINGS_FILE_NAME] = {
      content: JSON.stringify(
        {
          tabOrder: payload.tabOrder || [],
          hiddenTabs: payload.hiddenTabs || [],
          bottomBarTabs: payload.bottomBarTabs || [],
          tabOrderUpdatedAt: payload.tabOrderUpdatedAt || '',
          reviewNewLimit: payload.reviewNewLimit,
        }
      ),
    };
  }

  // 3. Solution Themes
  filesObj[SOLUTION_THEMES_FILE_NAME] = {
    content: stringifyCached(payload.solutionThemes || EMPTY_LIST),
  };

  // 4. Trigger Cards
  filesObj[TRIGGER_CARDS_FILE_NAME] = {
    content: stringifyCached(payload.triggerCards || EMPTY_LIST),
  };

  // 5. Subconscious Memos
  filesObj[SUBCONSCIOUS_MEMOS_FILE_NAME] = {
    content: stringifyCached(payload.subconsciousMemos || EMPTY_LIST),
  };

  // 6. AI Prompt Configuration
  if (payload.aiPromptData) {
    filesObj[AI_PROMPT_FILE_NAME] = {
      content: stringifyCached(payload.aiPromptData),
    };
  }

  // 6b. Correction Records (AI添削の保存レコード。写真の実データは含めない:
  //     写真は correction_media_<recordId>.json に分離され、この関数では一切触らない)
  {
    const records = payload.correctionRecords || [];
    const recordParts = Math.max(1, Math.ceil(records.length / CORRECTION_RECORDS_PER_FILE));
    for (let i = 0; i < recordParts; i++) {
      filesObj[getCorrectionRecordsPartFilename(i)] = {
        // 記録1件分のJSONはキャッシュし、変わった記録の分だけ作り直す（v291）
        content: cachedPartContent(
          getCorrectionRecordsPartFilename(i),
          records
            .slice(i * CORRECTION_RECORDS_PER_FILE, (i + 1) * CORRECTION_RECORDS_PER_FILE)
            .map(correctionRecordJson),
          () =>
            `[${records
              .slice(i * CORRECTION_RECORDS_PER_FILE, (i + 1) * CORRECTION_RECORDS_PER_FILE)
              .map(correctionRecordJson)
              .join(',')}]`
        ),
      };
    }
  }

  // 6c. Stuck Events (「詰まり」イベント履歴: クイズ自己判定・復習評価の記録。
  //      マージはイベントIDの和集合なので、ここでは保持している全件をそのまま書く)
  filesObj[STUCK_EVENTS_FILE_NAME] = {
    content: stringifyCached(payload.stuckEvents || EMPTY_LIST),
  };

  // 6d. Mistake Records (実戦ミス記録: 模試・過去問で間違えた問題の振り返り。
  //      マージは記録IDの和集合＋墓標なので、保持している全件をそのまま書く)
  filesObj[MISTAKE_RECORDS_FILE_NAME] = {
    content: stringifyCached(payload.mistakeRecords || EMPTY_LIST),
  };

  // 6e. Selected Mistakes (選択式ミス記録: 解説から選んだ「ここで間違えた」段落＋コメント。
  //      マージは記録IDの和集合＋墓標なので、保持している全件をそのまま書く)
  filesObj[SELECTED_MISTAKES_FILE_NAME] = {
    content: stringifyCached(payload.selectedMistakes || EMPTY_LIST),
  };

  // 6e2. Side Memos (付箋メモ。マージは記録IDの和集合＋墓標なので全件をそのまま書く。v211〜)
  filesObj[SIDE_MEMOS_FILE_NAME] = {
    content: stringifyCached(payload.sideMemos || EMPTY_LIST),
  };

  // 6f. Mistake Patterns (外部AIフィードバックの判定用パターン。ドキュメントは
  //      1つだけ。未取り込み（null）の間はファイル自体を作らない)
  if (payload.mistakePatterns) {
    filesObj[MISTAKE_PATTERNS_FILE_NAME] = {
      content: stringifyCached(payload.mistakePatterns),
    };
  }

  // 6g. Mistake Judgments (内部AI「ミスりそう」判定キャッシュ。保持している全件を書く)
  filesObj[MISTAKE_JUDGMENTS_FILE_NAME] = {
    content: stringifyCached(payload.mistakeJudgments || EMPTY_LIST),
  };

  // 6h. Muse Patrol (巡回 Muse の書き込み: ミスノート＋記録への短評。
  //      ドキュメントがある時だけ書く)
  if (payload.musePatrol) {
    filesObj[MUSE_PATROL_FILE_NAME] = {
      content: stringifyCached(payload.musePatrol),
    };
  }

  // 6h2. Stuck Memos (詰まりどころメモ。ドキュメントがある時だけ書く)
  if (payload.stuckMemos) {
    filesObj[STUCK_MEMOS_FILE_NAME] = {
      content: stringifyCached(payload.stuckMemos),
    };
  }

  // 6h3. Own Review (自分の復習リスト。ドキュメントがある時だけ書く)
  if (payload.ownReview) {
    filesObj[OWN_REVIEW_FILE_NAME] = {
      content: stringifyCached(payload.ownReview),
    };
  }

  // 6h4. Exercise Reservations (演習の予約ボックス。単問分は古い版に
  //      消されないよう別ファイルへ分ける v357)
  if (payload.exerciseReservations) {
    const split = splitReservationDocForSync(payload.exerciseReservations);
    if (split.main) {
      filesObj[EXERCISE_RESERVATIONS_FILE_NAME] = {
        content: stringifyCached(split.main),
      };
    }
    if (split.single) {
      filesObj[SINGLE_EXERCISE_RESERVATIONS_FILE_NAME] = {
        content: stringifyCached(split.single),
      };
    }
  }

  // 6h5. Agent Inbox / Tasks (エージェント用受け口とタスク箱 v368〜。
  //      ドキュメントがある時だけ書く)
  if (payload.agentInbox) {
    filesObj[AGENT_INBOX_FILE_NAME] = {
      content: stringifyCached(payload.agentInbox),
    };
  }
  if (payload.agentTasks) {
    filesObj[AGENT_TASKS_FILE_NAME] = {
      content: stringifyCached(payload.agentTasks),
    };
  }

  // 6i. Exercise Sessions (演習の途中状態。単問分は別ファイル v357)
  if (payload.exerciseSessions) {
    filesObj[EXERCISE_SESSIONS_FILE_NAME] = {
      content: stringifyCached({
        version: 1,
        memo: payload.exerciseSessions.memo,
        examSet: payload.exerciseSessions.examSet,
      }),
    };
    if (payload.exerciseSessions.single) {
      filesObj[SINGLE_EXERCISE_SESSION_FILE_NAME] = {
        content: stringifyCached({ version: 1, single: payload.exerciseSessions.single }),
      };
    }
  }

  // 7. Cleanup orphan files from existing Gist
  if (existingFiles) {
    // Delete legacy single-file if upgrading
    if (existingFiles[LEGACY_FILE_NAME]) {
      filesObj[LEGACY_FILE_NAME] = null;
    }

    // 旧1ファイル形式の印ファイルは分割形式への移行で消す（v274）
    if (existingFiles[PROBLEM_MARKS_FILE_NAME]) {
      filesObj[PROBLEM_MARKS_FILE_NAME] = null;
    }
    // 旧1ファイル形式の添削記録は分割形式への移行で消す（v278）
    if (existingFiles[CORRECTION_RECORDS_FILE_NAME]) {
      filesObj[CORRECTION_RECORDS_FILE_NAME] = null;
    }
    {
      const recordParts = Math.max(
        1,
        Math.ceil((payload.correctionRecords || []).length / CORRECTION_RECORDS_PER_FILE)
      );
      for (const existingFilename of Object.keys(existingFiles)) {
        const m = existingFilename.match(/^correction_records_part(\d+)\.json$/);
        if (m && parseInt(m[1], 10) > recordParts) {
          filesObj[existingFilename] = null;
        }
      }
    }

    // Delete obsolete part files if problem count shrank
    for (const existingFilename of Object.keys(existingFiles)) {
      const match = existingFilename.match(/^(?:problems|problem_marks)_part(\d+)\.json$/);
      if (match) {
        const partNum = parseInt(match[1], 10);
        if (partNum > totalParts) {
          // This part is no longer needed: delete it on Gist
          filesObj[existingFilename] = null;
        }
      }
    }
  }

  // 8. Manifest (TOC & metadata) — 最後に作る。
  // ファイルごとの内容ハッシュを載せる（軽い受信＝差分ダウンロード用）。
  // ハッシュは「この送信でクラウドに置かれるはずの内容」に対して計算する。
  const fileHashes: Record<string, string> = {};
  for (const [name, f] of Object.entries(filesObj)) {
    if (f && name !== MANIFEST_FILE_NAME) {
      fileHashes[name] = computeGistFileContentToken(f.content);
    }
  }
  const manifest: GistManifest = {
    version: 4,
    appName: '理科の箱',
    format: 'multi-file',
    exportedAt: new Date().toISOString(),
    appVersion: payload.appVersion || '4.0.0',
    totalProblems: problems.length,
    totalParts,
    parts: partsRecord,
    tags: payload.tags || [],
    sources: payload.sources || [],
    folders: payload.folders || [],
    fileHashes,
    counts: {
      problems: problems.length,
      crossNotes: (payload.crossNotes || []).length,
      solutionThemes: (payload.solutionThemes || []).length,
      triggerCards: (payload.triggerCards || []).length,
      subconsciousMemos: (payload.subconsciousMemos || []).length,
      correctionRecords: (payload.correctionRecords || []).length,
    },
  };

  filesObj[MANIFEST_FILE_NAME] = {
    content: JSON.stringify(manifest),
  };

  return filesObj;
}

/**
 * Helper to safely parse JSON without throwing exceptions.
 */
export function safeJsonParse<T = any>(text: string | null | undefined, fallback: T): T {
  if (!text || typeof text !== 'string') return fallback;
  const trimmed = text.trim();
  if (trimmed.length === 0) return fallback;
  try {
    return JSON.parse(trimmed) as T;
  } catch (err: any) {
    console.warn('[GistSync] safeJsonParse failed:', err?.message, 'Text snippet:', trimmed.slice(0, 80));
    return fallback;
  }
}

/**
 * Safely extracts the text content of a Gist file.
 * 1. If file.content is present, non-empty, and NOT truncated, uses it directly.
 * 2. If truncated or content is missing/empty, fetches from file.raw_url WITHOUT Authorization header
 *    to prevent Safari/WebKit CORS "TypeError: Load failed".
 * 3. Never returns truncated partial JSON string to prevent syntax errors.
 */
export async function extractGistFileContent(file: any): Promise<string> {
  if (!file) return '';

  // 1. Direct content if non-empty and not truncated
  if (typeof file.content === 'string' && file.content.trim().length > 0 && !file.truncated) {
    return file.content;
  }

  // 2. Fetch raw_url if content is truncated or missing
  if (file.raw_url) {
    try {
      const res = await syncFetch(file.raw_url, {
        method: 'GET',
        cache: 'no-store',
        headers: {}, // STRICT REQUIREMENT: No Authorization header to avoid CORS block
      }, '受信');
      if (res.ok) {
        const text = await res.text();
        if (text && text.trim().length > 0) {
          return text;
        }
      } else {
        console.warn(`[GistSync] raw_url fetch returned HTTP ${res.status} for ${file.filename || 'unknown'}`);
      }
    } catch (e: any) {
      console.warn(`[GistSync] Fallback raw fetch failed for ${file.filename || 'unknown'}:`, e?.message || e);
    }
  }

  // 3. Fallback: return file.content ONLY if it is not truncated
  if (typeof file.content === 'string' && !file.truncated) {
    return file.content;
  }

  // If file was truncated and raw_url fetch failed, do NOT return partial JSON (which would cause JSON parse error)
  if (file.truncated) {
    console.error(`[GistSync] File ${file.filename || 'unknown'} is truncated (>1MB) and raw_url fetch failed.`);
    return '';
  }

  return typeof file.content === 'string' ? file.content : '';
}

/**
 * Assembles a complete GistBackupPayload from a multi-file Gist (with backward compatibility).
 * Guaranteed to safely parse each file, flatten problem parts, and restore all application state.
 */
async function assembleMultiFileGistImpl(
  gistData: any,
  onTiming?: GistTimingFn
): Promise<GistBackupPayload> {
  const assembleStartedAt = performance.now();
  const files = gistData?.files || {};

  // 先読みキャッシュ: 全ファイル（写真メディアを除く）を同時6本までで
  // 並列に取得しておき、以降の直列な抽出処理はキャッシュから読む。
  // 問題パートが約1MBで切られて raw_url 取得が必要な場合に特に効く。
  const contentCache = new WeakMap<object, Promise<string>>();
  const extractCached = (file: any): Promise<string> => {
    if (!file || typeof file !== 'object') return extractGistFileContent(file);
    let p = contentCache.get(file);
    if (!p) {
      p = extractGistFileContent(file);
      contentCache.set(file, p);
    }
    return p;
  };
  {
    const targets = Object.entries(files)
      .filter(([name, f]) => f && typeof f === 'object' && !name.startsWith('correction_media_'))
      .map(([, f]) => f as any);
    let idx = 0;
    const workers = Array.from({ length: Math.min(6, targets.length) }, async () => {
      while (idx < targets.length) {
        const f = targets[idx++];
        await extractCached(f);
      }
    });
    await Promise.all(workers);
    onTiming?.('組み立て・先読み取得', performance.now() - assembleStartedAt, `${targets.length}ファイル`);
  }

  // Check if this Gist is a Multi-File partitioned format:
  // Identified by presence of manifest.json OR any problems_part*.json files
  const manifestFile = files[MANIFEST_FILE_NAME] || files['manifest.json'] || files['Manifest.json'];
  const hasPartFiles = Object.keys(files).some(
    (name) => /^problems_part\d+\.json$/i.test(name) || (name.startsWith('problems_part') && name.endsWith('.json'))
  );

  if (manifestFile || hasPartFiles) {
    // 1. Parse manifest if available (graceful fallback if corrupt or absent)
    let manifest: GistManifest | null = null;
    if (manifestFile) {
      const manifestText = await extractCached(manifestFile);
      if (manifestText && manifestText.trim().length > 0) {
        manifest = safeJsonParse<GistManifest | null>(manifestText, null);
      }
    }

    // 2. Discover and sort all problem part files numerically
    const partKeysSet = new Set<string>();
    for (const key of Object.keys(files)) {
      if (/^problems_part\d+\.json$/i.test(key) || (key.startsWith('problems_part') && key.endsWith('.json'))) {
        partKeysSet.add(key);
      }
    }

    // Also include any parts explicitly listed in manifest
    if (manifest?.parts && typeof manifest.parts === 'object') {
      for (const partKey of Object.keys(manifest.parts)) {
        if (files[partKey]) {
          partKeysSet.add(partKey);
        }
      }
    }

    const sortedPartFilenames = Array.from(partKeysSet).sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ''), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ''), 10) || 0;
      return numA - numB;
    });

    // Extract and flatten problems from all parts
    const allProblems: MathProblem[] = [];
    for (const partName of sortedPartFilenames) {
      const partFile = files[partName];
      if (!partFile) continue;

      const partText = await extractCached(partFile);
      if (!partText || partText.trim().length === 0) continue;

      const parsedChunk = safeJsonParse<any>(partText, null);
      if (Array.isArray(parsedChunk)) {
        allProblems.push(...parsedChunk);
      } else if (parsedChunk && typeof parsedChunk === 'object') {
        if (Array.isArray(parsedChunk.problems)) {
          allProblems.push(...parsedChunk.problems);
        } else if (Array.isArray(parsedChunk.data)) {
          allProblems.push(...parsedChunk.data);
        } else if (parsedChunk.id) {
          allProblems.push(parsedChunk as MathProblem);
        }
      }
    }

    // 3. Extract Cross Problem Notes
    let crossNotes: CrossProblemNote[] = [];
    const crossNotesFile = files[CROSS_NOTES_FILE_NAME] || files['cross_notes.json'];
    if (crossNotesFile) {
      const notesText = await extractCached(crossNotesFile);
      if (notesText && notesText.trim().length > 0) {
        const parsed = safeJsonParse<any>(notesText, null);
        if (Array.isArray(parsed)) {
          crossNotes = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.crossNotes)) {
          crossNotes = parsed.crossNotes;
        }
      }
    }

    // 4. Extract Solution Themes
    let solutionThemes: SolutionTheme[] = [];
    const solutionThemesFile = files[SOLUTION_THEMES_FILE_NAME] || files['solution_themes.json'];
    if (solutionThemesFile) {
      const themesText = await extractCached(solutionThemesFile);
      if (themesText && themesText.trim().length > 0) {
        const parsed = safeJsonParse<any>(themesText, null);
        if (Array.isArray(parsed)) {
          solutionThemes = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.solutionThemes)) {
          solutionThemes = parsed.solutionThemes;
        }
      }
    }

    // 5. Extract Trigger Cards
    let triggerCards: TriggerCard[] = [];
    const triggerCardsFile = files[TRIGGER_CARDS_FILE_NAME] || files['trigger_cards.json'];
    if (triggerCardsFile) {
      const cardsText = await extractCached(triggerCardsFile);
      if (cardsText && cardsText.trim().length > 0) {
        const parsed = safeJsonParse<any>(cardsText, null);
        if (Array.isArray(parsed)) {
          triggerCards = parsed;
        } else if (parsed && typeof parsed === 'object') {
          if (Array.isArray(parsed.triggerCards)) triggerCards = parsed.triggerCards;
          else if (Array.isArray(parsed.triggers)) triggerCards = parsed.triggers;
        }
      }
    }

    // 6. Extract Subconscious Memos
    let subconsciousMemos: SubconsciousMemo[] = [];
    const subconsciousMemosFile = files[SUBCONSCIOUS_MEMOS_FILE_NAME] || files['subconscious_memos.json'];
    if (subconsciousMemosFile) {
      const memosText = await extractCached(subconsciousMemosFile);
      if (memosText && memosText.trim().length > 0) {
        const parsed = safeJsonParse<any>(memosText, null);
        if (Array.isArray(parsed)) {
          subconsciousMemos = parsed;
        } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.subconsciousMemos)) {
          subconsciousMemos = parsed.subconsciousMemos;
        }
      }
    }

    // 7. Extract AI Prompt Configuration
    let aiPromptData: StoredAiPromptData | undefined = undefined;
    const aiPromptFile = files[AI_PROMPT_FILE_NAME] || files['ai_prompt.json'];
    if (aiPromptFile) {
      const promptText = await extractCached(aiPromptFile);
      if (promptText && promptText.trim().length > 0) {
        const parsed = safeJsonParse<any>(promptText, null);
        if (parsed && typeof parsed === 'object' && parsed.sections) {
          aiPromptData = parsed as StoredAiPromptData;
        }
      }
    }

    // 7b. Extract Correction Records (correction_media_*.json は意図的に無視する:
    //     写真は必要な時だけ fetchCorrectionMediaFile で個別に読み込む)
    let correctionRecords: CorrectionRecord[] = [];
    {
      // v278: 分割形式（correction_records_partNN.json）と旧1ファイル形式の
      // 両方を読み、IDの和集合で合体する（同じIDはupdatedAtが新しい方）。
      // 旧版端末が旧形式を送ってきても新しい記録が消えない。
      const byId = new Map<string, CorrectionRecord>();
      const order: string[] = [];
      const names = Object.keys(files)
        .filter((n) => n === CORRECTION_RECORDS_FILE_NAME || isCorrectionRecordsPartFilename(n))
        .sort();
      for (const name of names) {
        const recordsText = await extractCached(files[name]);
        if (!recordsText || recordsText.trim().length === 0) continue;
        const parsed = safeJsonParse<any>(recordsText, null);
        const list = Array.isArray(parsed)
          ? parsed
          : parsed && typeof parsed === 'object' && Array.isArray(parsed.correctionRecords)
            ? parsed.correctionRecords
            : [];
        for (const rec of list) {
          if (!rec || typeof rec.id !== 'string') continue;
          const prev = byId.get(rec.id);
          if (!prev) {
            byId.set(rec.id, rec);
            order.push(rec.id);
          } else if ((rec.updatedAt || '') > (prev.updatedAt || '')) {
            byId.set(rec.id, rec);
          }
        }
      }
      correctionRecords = order.map((id) => byId.get(id)!);
    }

    // 7c. Extract Stuck Events (「詰まり」イベント履歴。ファイルが無い旧データでは空)
    let stuckEvents: StuckEvent[] = [];
    const stuckEventsFile = files[STUCK_EVENTS_FILE_NAME];
    if (stuckEventsFile) {
      const eventsText = await extractCached(stuckEventsFile);
      if (eventsText && eventsText.trim().length > 0) {
        stuckEvents = sanitizeStuckEvents(safeJsonParse<any>(eventsText, null));
      }
    }

    // 7d. Extract Mistake Records (実戦ミス記録。ファイルが無い旧データでは空)
    let mistakeRecords: MistakeRecord[] = [];
    const mistakeRecordsFile = files[MISTAKE_RECORDS_FILE_NAME];
    if (mistakeRecordsFile) {
      const recordsText = await extractCached(mistakeRecordsFile);
      if (recordsText && recordsText.trim().length > 0) {
        mistakeRecords = sanitizeMistakeRecords(safeJsonParse<any>(recordsText, null));
      }
    }

    // 7e. Extract Selected Mistakes (選択式ミス記録。ファイルが無い旧データでは空)
    let selectedMistakes: SelectedMistake[] = [];
    const selectedMistakesFile = files[SELECTED_MISTAKES_FILE_NAME];
    if (selectedMistakesFile) {
      const selectedText = await extractCached(selectedMistakesFile);
      if (selectedText && selectedText.trim().length > 0) {
        selectedMistakes = sanitizeSelectedMistakes(safeJsonParse<any>(selectedText, null));
      }
    }

    // 7e2. Extract Side Memos (付箋メモ。ファイルが無い旧データでは空。v211〜)
    let sideMemos: SideMemo[] = [];
    const sideMemosFile = files[SIDE_MEMOS_FILE_NAME];
    if (sideMemosFile) {
      const sideText = await extractCached(sideMemosFile);
      if (sideText && sideText.trim().length > 0) {
        sideMemos = sanitizeSideMemos(safeJsonParse<any>(sideText, null));
      }
    }

    // 7f. Extract Mistake Patterns (判定用パターン。ファイルが無い旧データでは null)
    let mistakePatterns: MistakePatternDoc | null = null;
    const mistakePatternsFile = files[MISTAKE_PATTERNS_FILE_NAME];
    if (mistakePatternsFile) {
      const patternsText = await extractCached(mistakePatternsFile);
      if (patternsText && patternsText.trim().length > 0) {
        mistakePatterns = sanitizeMistakePatternDoc(safeJsonParse<any>(patternsText, null));
      }
    }

    // 7g. Extract Mistake Judgments (「ミスりそう」判定キャッシュ。ファイルが無い旧データでは空)
    let mistakeJudgments: MistakeJudgment[] = [];
    const mistakeJudgmentsFile = files[MISTAKE_JUDGMENTS_FILE_NAME];
    if (mistakeJudgmentsFile) {
      const judgmentsText = await extractCached(mistakeJudgmentsFile);
      if (judgmentsText && judgmentsText.trim().length > 0) {
        mistakeJudgments = sanitizeMistakeJudgments(safeJsonParse<any>(judgmentsText, null));
      }
    }

    // 7h. Extract Muse Patrol (巡回 Muse の書き込み。ファイルが無い旧データでは null)
    let musePatrol: MusePatrolDoc | null = null;
    const musePatrolFile = files[MUSE_PATROL_FILE_NAME];
    if (musePatrolFile) {
      const patrolText = await extractCached(musePatrolFile);
      if (patrolText && patrolText.trim().length > 0) {
        musePatrol = sanitizeMusePatrolDoc(safeJsonParse<any>(patrolText, null));
      }
    }

    // 7h2. Extract Stuck Memos (詰まりどころメモ。ファイルが無い旧データでは null)
    let stuckMemos: StuckMemoDoc | null = null;
    const stuckMemosFile = files[STUCK_MEMOS_FILE_NAME];
    if (stuckMemosFile) {
      const stuckText = await extractCached(stuckMemosFile);
      if (stuckText && stuckText.trim().length > 0) {
        stuckMemos = sanitizeStuckMemoDoc(safeJsonParse<any>(stuckText, null));
      }
    }

    // 7h3. Extract Own Review (自分の復習リスト。ファイルが無い旧データでは null)
    let ownReview: OwnReviewDoc | null = null;
    const ownReviewFile = files[OWN_REVIEW_FILE_NAME];
    if (ownReviewFile) {
      const ownReviewText = await extractCached(ownReviewFile);
      if (ownReviewText && ownReviewText.trim().length > 0) {
        ownReview = sanitizeOwnReviewDoc(safeJsonParse<any>(ownReviewText, null));
      }
    }

    // 7h4. Extract Exercise Reservations (単問分は別ファイル。旧manifestで
    //      載っていなくても実ファイルがあればここで合体する v357)
    let exerciseReservations: ExerciseReservationDoc | null = null;
    {
      let mainReservations: ExerciseReservationDoc | null = null;
      let singleReservations: ExerciseReservationDoc | null = null;
      const reservationsFile = files[EXERCISE_RESERVATIONS_FILE_NAME];
      if (reservationsFile) {
        const reservationsText = await extractCached(reservationsFile);
        if (reservationsText && reservationsText.trim().length > 0) {
          mainReservations = sanitizeReservationDoc(safeJsonParse<any>(reservationsText, null));
        }
      }
      const singleReservationsFile = files[SINGLE_EXERCISE_RESERVATIONS_FILE_NAME];
      if (singleReservationsFile) {
        const singleText = await extractCached(singleReservationsFile);
        if (singleText && singleText.trim().length > 0) {
          singleReservations = sanitizeReservationDoc(safeJsonParse<any>(singleText, null));
        }
      }
      exerciseReservations = combineReservationDocsFromSync(mainReservations, singleReservations);
    }

    // 7h5. Extract Agent Inbox / Tasks (エージェント用受け口とタスク箱 v368〜。
    //      ファイルが無い旧データでは null)
    let agentInbox: AgentInboxDoc | null = null;
    const agentInboxFile = files[AGENT_INBOX_FILE_NAME];
    if (agentInboxFile) {
      const agentInboxText = await extractCached(agentInboxFile);
      if (agentInboxText && agentInboxText.trim().length > 0) {
        agentInbox = sanitizeAgentInboxDoc(safeJsonParse<any>(agentInboxText, null));
      }
    }
    let agentTasks: AgentTasksDoc | null = null;
    const agentTasksFile = files[AGENT_TASKS_FILE_NAME];
    if (agentTasksFile) {
      const agentTasksText = await extractCached(agentTasksFile);
      if (agentTasksText && agentTasksText.trim().length > 0) {
        agentTasks = sanitizeAgentTasksDoc(safeJsonParse<any>(agentTasksText, null));
      }
    }

    // 7i. Extract Exercise Sessions (単問分は別ファイル v357)
    let exerciseSessions: ExerciseSyncDoc | null = null;
    {
      const exerciseSessionsFile = files[EXERCISE_SESSIONS_FILE_NAME];
      if (exerciseSessionsFile) {
        const sessionsText = await extractCached(exerciseSessionsFile);
        if (sessionsText && sessionsText.trim().length > 0) {
          exerciseSessions = sanitizeExerciseSyncDoc(safeJsonParse<any>(sessionsText, null));
        }
      }
      const singleSessionFile = files[SINGLE_EXERCISE_SESSION_FILE_NAME];
      if (singleSessionFile) {
        const singleText = await extractCached(singleSessionFile);
        if (singleText && singleText.trim().length > 0) {
          const parsedSingle = safeJsonParse<any>(singleText, null);
          const singleSection = sanitizeSingleExerciseSyncSection(parsedSingle?.single ?? parsedSingle);
          if (singleSection) {
            exerciseSessions = exerciseSessions
              ? { ...exerciseSessions, single: singleSection }
              : { version: 1, memo: null, examSet: null, single: singleSection };
          }
        }
      }
      // 旧形式で exercise_sessions.json 内に single が入っていた場合も
      // sanitizeExerciseSyncDoc が拾う（上の別ファイルがあればそちら優先）。
    }

    // 8. Collect and normalize tags
    const tagsSet = new Set<string>(manifest?.tags || []);
    for (const p of allProblems) {
      if (Array.isArray(p.field)) {
        p.field.forEach((f) => {
          if (typeof f === 'string' && f.trim() && f !== 'その他') tagsSet.add(f.trim());
        });
      } else if (typeof p.field === 'string') {
        try {
          const parsed = JSON.parse(p.field);
          if (Array.isArray(parsed)) {
            parsed.forEach((f) => {
              if (typeof f === 'string' && f.trim() && f !== 'その他') tagsSet.add(f.trim());
            });
          }
        } catch {
          p.field.split(',').forEach((f) => {
            const trimmed = f.trim();
            if (trimmed && trimmed !== 'その他') tagsSet.add(trimmed);
          });
        }
      }
    }

    // 3b. Extract Deleted-ID Tombstones
    let deletedCrossNoteIds: string[] = [];
    let deletedProblemIds: string[] = [];
    let restoredProblemIds: string[] = [];
    let deletedSubconsciousMemoIds: string[] = [];
    let deletedCorrectionRecordIds: string[] = [];
    let deletedTriggerCardIds: string[] = [];
    let deletedSolutionThemeIds: string[] = [];
    let deletedMistakeRecordIds: string[] = [];
    let deletedSelectedMistakeIds: string[] = [];
    let deletedFolderIds: string[] = [];
    let deletedSideMemoIds: string[] = [];
    let deletedLinkedSheetIds: string[] = [];
    let deletedHeuristicCardIds: string[] = [];
    let deletedChatMessageIds: string[] = [];
    let removedRelatedLinks: string[] = [];
    let addedRelatedLinks: string[] = [];
    let removedCardPlacements: string[] = [];
    let addedCardPlacements: string[] = [];
    const deletedIdsFile = files[DELETED_IDS_FILE_NAME];
    if (deletedIdsFile) {
      const delText = await extractCached(deletedIdsFile);
      if (delText && delText.trim().length > 0) {
        const parsedDel = safeJsonParse<any>(delText, null);
        if (parsedDel && typeof parsedDel === 'object') {
          if (Array.isArray(parsedDel.crossNotes)) deletedCrossNoteIds = parsedDel.crossNotes;
          if (Array.isArray(parsedDel.problems)) deletedProblemIds = parsedDel.problems;
          if (Array.isArray(parsedDel.restoredProblems)) restoredProblemIds = parsedDel.restoredProblems;
          if (Array.isArray(parsedDel.subconsciousMemos)) deletedSubconsciousMemoIds = parsedDel.subconsciousMemos;
          if (Array.isArray(parsedDel.correctionRecords)) deletedCorrectionRecordIds = parsedDel.correctionRecords;
          // 旧データ（この2キーが無い deleted_ids.json）でも壊れないよう存在チェックの上で読む
          if (Array.isArray(parsedDel.triggerCards)) deletedTriggerCardIds = parsedDel.triggerCards;
          if (Array.isArray(parsedDel.solutionThemes)) deletedSolutionThemeIds = parsedDel.solutionThemes;
          if (Array.isArray(parsedDel.mistakeRecords)) deletedMistakeRecordIds = parsedDel.mistakeRecords;
          if (Array.isArray(parsedDel.selectedMistakes)) deletedSelectedMistakeIds = parsedDel.selectedMistakes;
          if (Array.isArray(parsedDel.folders)) deletedFolderIds = parsedDel.folders;
          if (Array.isArray(parsedDel.sideMemos)) deletedSideMemoIds = parsedDel.sideMemos;
          // v227で追加。旧データ（この2キーが無い）でも壊れないよう存在チェックの上で読む
          if (Array.isArray(parsedDel.linkedSheets)) deletedLinkedSheetIds = parsedDel.linkedSheets;
          if (Array.isArray(parsedDel.heuristicCards)) deletedHeuristicCardIds = parsedDel.heuristicCards;
          // v290で追加。旧データ（このキーが無い）でも壊れないよう存在チェックの上で読む
          if (Array.isArray(parsedDel.chatMessages)) deletedChatMessageIds = parsedDel.chatMessages;
          if (Array.isArray(parsedDel.removedRelatedLinks)) removedRelatedLinks = parsedDel.removedRelatedLinks;
          if (Array.isArray(parsedDel.addedRelatedLinks)) addedRelatedLinks = parsedDel.addedRelatedLinks;
          if (Array.isArray(parsedDel.removedCardPlacements)) removedCardPlacements = parsedDel.removedCardPlacements;
          if (Array.isArray(parsedDel.addedCardPlacements)) addedCardPlacements = parsedDel.addedCardPlacements;
        }
      }
    }

    // 3c. Extract UI settings (tab order)
    let uiSettings: { tabOrder?: string[]; hiddenTabs?: string[]; bottomBarTabs?: string[]; tabOrderUpdatedAt?: string; reviewNewLimit?: number } = {};
    const uiSettingsFile = files[UI_SETTINGS_FILE_NAME];
    if (uiSettingsFile) {
      const uiText = await extractCached(uiSettingsFile);
      if (uiText && uiText.trim().length > 0) {
        const parsedUi = safeJsonParse<any>(uiText, null);
        if (parsedUi && typeof parsedUi === 'object') {
          if (Array.isArray(parsedUi.tabOrder)) {
            uiSettings.tabOrder = parsedUi.tabOrder.filter((x: any) => typeof x === 'string');
          }
          if (Array.isArray(parsedUi.hiddenTabs)) {
            uiSettings.hiddenTabs = parsedUi.hiddenTabs.filter((x: any) => typeof x === 'string');
          }
          if (Array.isArray(parsedUi.bottomBarTabs)) {
            uiSettings.bottomBarTabs = sanitizeBottomBarTabs(parsedUi.bottomBarTabs);
          }
          if (typeof parsedUi.tabOrderUpdatedAt === 'string') {
            uiSettings.tabOrderUpdatedAt = parsedUi.tabOrderUpdatedAt;
          }
          if (typeof parsedUi.reviewNewLimit === 'number') {
            uiSettings.reviewNewLimit = sanitizeReviewNewLimit(parsedUi.reviewNewLimit);
          }
        }
      }
    }

    // 入り口の形式チェック（Zod）: 要素ごとに仕分けし、形式が壊れた要素だけを
    // 除外する。正しい要素は必ず通し、検証失敗で全体を空に差し替えることはしない。
    // 印系・気づきメモ（v237〜。v274で問題part単位の分割形式へ移行）。
    // 旧1ファイル形式と分割形式の両方があれば項目ごとの時刻で合体する
    // （旧版端末が旧形式を送ってきても、新しい印やメモが消えたり戻ったりしない）。
    // どちらも無い旧データでは part 内の印を使う。
    const marksDocs: (ReturnType<typeof sanitizeProblemMarksDoc>)[] = [];
    const marksFileNames = Object.keys(files)
      .filter(
        (name) => name === PROBLEM_MARKS_FILE_NAME || isProblemMarksPartFilename(name)
      )
      .sort();
    for (const name of marksFileNames) {
      const marksText = await extractCached(files[name]);
      if (marksText && marksText.trim().length > 0) {
        marksDocs.push(sanitizeProblemMarksDoc(safeJsonParse<any>(marksText, null)));
      }
    }
    const problemMarksDoc = mergeProblemMarksDocs(marksDocs);
    const checkedProblems = applyProblemMarks(
      partitionValid<MathProblem>(mathProblemSchema, allProblems, 'Gist problems').valid,
      problemMarksDoc
    );
    const checkedCrossNotes = partitionValid<CrossProblemNote>(crossProblemNoteSchema, crossNotes, 'Gist crossNotes').valid;
    const checkedTriggerCards = partitionValid<TriggerCard>(triggerCardSchema, triggerCards, 'Gist triggerCards').valid;
    const checkedSolutionThemes = partitionValid<SolutionTheme>(solutionThemeSchema, solutionThemes, 'Gist solutionThemes').valid;
    const checkedSubconsciousMemos = partitionValid<SubconsciousMemo>(subconsciousMemoSchema, subconsciousMemos, 'Gist subconsciousMemos').valid;
    const checkedCorrectionRecords = partitionValid<CorrectionRecord>(correctionRecordSchema, correctionRecords, 'Gist correctionRecords').valid;
    const checkedFolders = partitionValid<ProblemFolder>(problemFolderSchema, manifest?.folders || [], 'Gist folders').valid;

    return {
      version: 4,
      appName: manifest?.appName || '理科の箱',
      exportedAt: manifest?.exportedAt || gistData.updated_at || new Date().toISOString(),
      appVersion: manifest?.appVersion || '4.0.0',
      tags: Array.from(tagsSet),
      sources: manifest?.sources || [],
      folders: checkedFolders,
      problems: dedupeProblemsById(checkedProblems),
      crossNotes: checkedCrossNotes,
      triggerCards: checkedTriggerCards,
      solutionThemes: checkedSolutionThemes,
      subconsciousMemos: checkedSubconsciousMemos,
      aiPromptData,
      correctionRecords: checkedCorrectionRecords,
      deletedCrossNoteIds,
      deletedProblemIds,
      restoredProblemIds,
      deletedSubconsciousMemoIds,
      deletedCorrectionRecordIds,
      deletedTriggerCardIds,
      deletedSolutionThemeIds,
      deletedMistakeRecordIds,
      deletedSelectedMistakeIds,
      deletedFolderIds,
      deletedSideMemoIds,
      deletedLinkedSheetIds,
      deletedHeuristicCardIds,
      deletedChatMessageIds,
      removedRelatedLinks,
      addedRelatedLinks,
      removedCardPlacements,
      addedCardPlacements,
      tabOrder: uiSettings.tabOrder,
      hiddenTabs: uiSettings.hiddenTabs,
      bottomBarTabs: uiSettings.bottomBarTabs,
      tabOrderUpdatedAt: uiSettings.tabOrderUpdatedAt,
      reviewNewLimit: uiSettings.reviewNewLimit,
      stuckEvents,
      mistakeRecords,
      selectedMistakes,
      sideMemos,
      mistakePatterns,
      mistakeJudgments,
      exerciseSessions,
      musePatrol,
      stuckMemos,
      ownReview,
      exerciseReservations,
      agentInbox,
      agentTasks,
    };
  }

  // Case B: Backward Compatibility with Legacy Single-File Format (science_math_backup.json or any candidate)
  const candidateFiles = [
    files[LEGACY_FILE_NAME],
    files['backup.json'],
    files['math_backup.json'],
    ...Object.values(files),
  ].filter(Boolean);

  for (const candidate of candidateFiles) {
    const rawText = await extractCached(candidate);
    if (!rawText || rawText.trim().length === 0) continue;

    let parsed = safeJsonParse<any>(rawText, null);
    if (!parsed) continue;

    // Unwrap if wrapped inside a "data" or "backup" container
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      if (parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
        parsed = { ...parsed, ...parsed.data };
      } else if (parsed.backup && typeof parsed.backup === 'object' && !Array.isArray(parsed.backup)) {
        parsed = { ...parsed, ...parsed.backup };
      }
    }

    if (Array.isArray(parsed)) {
      return {
        version: 3,
        appName: '理科の箱',
        exportedAt: gistData.updated_at || new Date().toISOString(),
        appVersion: '3.0.0',
        tags: [],
        sources: [],
        folders: [],
        problems: dedupeProblemsById(partitionValid<MathProblem>(mathProblemSchema, parsed, 'Gist legacy problems').valid),
        crossNotes: [],
        triggerCards: [],
        solutionThemes: [],
        subconsciousMemos: [],
        correctionRecords: [],
      };
    }

    if (
      parsed &&
      typeof parsed === 'object' &&
      (Array.isArray(parsed.problems) || Array.isArray(parsed.crossNotes) || Array.isArray(parsed.triggerCards))
    ) {
      return {
        version: parsed.version || 3,
        appName: parsed.appName || '理科の箱',
        exportedAt: parsed.exportedAt || gistData.updated_at || new Date().toISOString(),
        appVersion: parsed.appVersion || '3.0.0',
        tags: Array.isArray(parsed.tags) ? parsed.tags : [],
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
        folders: partitionValid<ProblemFolder>(problemFolderSchema, Array.isArray(parsed.folders) ? parsed.folders : [], 'Gist legacy folders').valid,
        problems: dedupeProblemsById(partitionValid<MathProblem>(mathProblemSchema, Array.isArray(parsed.problems) ? parsed.problems : [], 'Gist legacy problems').valid),
        crossNotes: partitionValid<CrossProblemNote>(crossProblemNoteSchema, Array.isArray(parsed.crossNotes) ? parsed.crossNotes : [], 'Gist legacy crossNotes').valid,
        deletedCrossNoteIds: Array.isArray(parsed.deletedCrossNoteIds) ? parsed.deletedCrossNoteIds : [],
        deletedProblemIds: Array.isArray(parsed.deletedProblemIds) ? parsed.deletedProblemIds : [],
        restoredProblemIds: Array.isArray(parsed.restoredProblemIds) ? parsed.restoredProblemIds : [],
        deletedSubconsciousMemoIds: Array.isArray(parsed.deletedSubconsciousMemoIds) ? parsed.deletedSubconsciousMemoIds : [],
        deletedCorrectionRecordIds: Array.isArray(parsed.deletedCorrectionRecordIds) ? parsed.deletedCorrectionRecordIds : [],
        deletedTriggerCardIds: Array.isArray(parsed.deletedTriggerCardIds) ? parsed.deletedTriggerCardIds : [],
        deletedSolutionThemeIds: Array.isArray(parsed.deletedSolutionThemeIds) ? parsed.deletedSolutionThemeIds : [],
        deletedFolderIds: Array.isArray(parsed.deletedFolderIds) ? parsed.deletedFolderIds : [],
        deletedLinkedSheetIds: Array.isArray(parsed.deletedLinkedSheetIds) ? parsed.deletedLinkedSheetIds : [],
        deletedHeuristicCardIds: Array.isArray(parsed.deletedHeuristicCardIds) ? parsed.deletedHeuristicCardIds : [],
        deletedChatMessageIds: Array.isArray(parsed.deletedChatMessageIds) ? parsed.deletedChatMessageIds : [],
        removedRelatedLinks: Array.isArray(parsed.removedRelatedLinks) ? parsed.removedRelatedLinks : [],
        addedRelatedLinks: Array.isArray(parsed.addedRelatedLinks) ? parsed.addedRelatedLinks : [],
        removedCardPlacements: Array.isArray(parsed.removedCardPlacements) ? parsed.removedCardPlacements : [],
        addedCardPlacements: Array.isArray(parsed.addedCardPlacements) ? parsed.addedCardPlacements : [],
        triggerCards: partitionValid<TriggerCard>(triggerCardSchema, Array.isArray(parsed.triggerCards) ? parsed.triggerCards : [], 'Gist legacy triggerCards').valid,
        solutionThemes: partitionValid<SolutionTheme>(solutionThemeSchema, Array.isArray(parsed.solutionThemes) ? parsed.solutionThemes : [], 'Gist legacy solutionThemes').valid,
        subconsciousMemos: partitionValid<SubconsciousMemo>(subconsciousMemoSchema, Array.isArray(parsed.subconsciousMemos) ? parsed.subconsciousMemos : [], 'Gist legacy subconsciousMemos').valid,
        correctionRecords: partitionValid<CorrectionRecord>(correctionRecordSchema, Array.isArray(parsed.correctionRecords) ? parsed.correctionRecords : [], 'Gist legacy correctionRecords').valid,
      };
    }
  }

  throw new Error('Gist内に有効なバックアップデータ (manifest.json, problems_part*.json, または backup.json) が見つかりませんでした');
}

/**
 * Assembles a complete GistBackupPayload from a multi-file Gist.
 * onTiming が渡された場合だけ、組み立て全体の時間を計測して報告する
 * （先読み取得の内訳は Impl 側が報告する）。
 */
export async function assembleMultiFileGist(
  gistData: any,
  onTiming?: GistTimingFn
): Promise<GistBackupPayload> {
  if (!onTiming) return assembleMultiFileGistImpl(gistData);
  const startedAt = performance.now();
  const payload = await assembleMultiFileGistImpl(gistData, onTiming);
  onTiming('組み立て全体', performance.now() - startedAt);
  return payload;
}

/**
 * Creates or updates the multi-file partitioned Gist.
 */
export async function createOrUpdateMultiFileGist(
  token: string,
  gistId: string | null,
  payload: GistBackupPayload,
  description = '理科の箱 - クラウド同期バックアップ (Multi-File Partitioned)',
  onTiming?: GistTimingFn,
  options?: { existingFiles?: Record<string, any> }
): Promise<{
  gistId: string;
  updatedAt: string;
  htmlUrl: string;
  totalParts: number;
}> {
  const cleanToken = token.trim();
  // 呼び出し側（useGistSync の競合チェック）が既にメタデータを取得している
  // 場合は、その files を使い回して二重取得をしない。渡されなかった時だけ
  // 従来どおりここで取得する。
  let existingFiles: Record<string, any> | undefined = options?.existingFiles;

  // If updating, get current files list to clean up orphan parts
  if (gistId && existingFiles === undefined) {
    const metaStartedAt = performance.now();
    try {
      const meta = await fetchGistMetadata(cleanToken, gistId);
      existingFiles = meta.files;
    } catch (e) {
      console.warn('[GistSync] Could not pre-fetch existing files for deletion check:', e);
    }
    onTiming?.('事前確認（既存ファイル一覧）', performance.now() - metaStartedAt);
  }

  const buildStartedAt = performance.now();
  const filesObj = buildMultiFileGistFiles(payload, existingFiles);
  const totalParts = Math.max(1, Math.ceil((payload.problems || []).length / PROBLEMS_PER_FILE));

  // --- Batched upload -------------------------------------------------------
  // The old implementation sent EVERY file in a single request (~40MB of
  // JSON for a full library), so one giant write decided the whole sync.
  // The next version sent one file per request, but v133 measurement showed
  // every Gist PATCH costs ~2s fixed regardless of size, so a 9-file push
  // took 26s. Compromise (v134): keep the order below, but group consecutive
  // entries into batches of at most ~5MB total (content.length) per request.
  // If a write is rejected the error names the exact step and its files.
  // Order matters:
  //   1. the smallest collection file first (a ~1KB probe: if even that is
  //      rejected with 401, the problem is write authorization, not size)
  //   2. problem parts
  //   3. the remaining collection files
  //   4. deletions of orphan files (one small request, after the batches)
  //   5. manifest.json rides in the LAST batch: files in one PATCH land
  //      atomically, so the table of contents only ever claims parts that
  //      land in the same request or earlier ones
  const writeEntries = Object.entries(filesObj).filter(
    ([, v]) => v !== null
  ) as [string, { content: string }][];
  const deleteNames = Object.entries(filesObj)
    .filter(([, v]) => v === null)
    .map(([k]) => k);

  // --- Differential upload --------------------------------------------------
  // Skip files whose content hash matches what this device last confirmed
  // on the cloud (sent by us or received via Pull). This keeps a small edit
  // from re-uploading ~27 files / tens of MB on every sync, which is what
  // burned through the GitHub API rate limit. manifest.json is always sent
  // (last), and file deletions are never skipped. With no usable hash
  // record (first sync, another Gist, corrupted record, or an explicit
  // invalidation after import/restore/force-push) everything is sent.
  const storedHashes = gistId ? getStoredFileHashes(gistId) : null;
  const uploadPlan = planGistFileUpload(
    writeEntries,
    storedHashes,
    storedHashes && gistId ? getStoredFileTokens(gistId) : null
  );
  const sendEntries = uploadPlan.toSend;
  if (uploadPlan.skipped.length > 0) {
    console.info(
      `[GistSync] 差分送信: ${uploadPlan.skipped.length}ファイルを省略 (${uploadPlan.skipped.join(', ')})`
    );
  }
  onTiming?.(
    '組み立て＋印計算',
    performance.now() - buildStartedAt,
    `送信${sendEntries.length}本／省略${uploadPlan.skipped.length}本`
  );

  const partEntries = sendEntries.filter(([name]) => /^problems_part\d+\.json$/.test(name));
  const manifestEntry = sendEntries.find(([name]) => name === MANIFEST_FILE_NAME);
  const collectionEntries = sendEntries.filter(
    ([name]) => name !== MANIFEST_FILE_NAME && !/^problems_part\d+\.json$/.test(name)
  );
  collectionEntries.sort((a, b) => a[1].content.length - b[1].content.length);

  const orderedEntries: [string, { content: string }][] = [
    ...collectionEntries.slice(0, 1),
    ...partEntries,
    ...collectionEntries.slice(1),
  ];

  // まとめ送信の束ね: 順序を保ったまま、合計サイズ（content.length）が
  // 上限を超えない範囲で連続するエントリを1リクエストにまとめる。
  // 1ファイルで上限を超えるものは単独の束になる。manifest は最後の束に
  // 合流させる（同じ PATCH 内のファイルは同時に反映されるため、manifest
  // がまだ届いていないパートを指すことはない。最後の束が失敗すれば
  // manifest は古いまま残る＝安全側で、従来と同じ）。
  const BATCH_SIZE_LIMIT = 5 * 1024 * 1024;
  const batches: [string, { content: string }][][] = [];
  {
    let current: [string, { content: string }][] = [];
    let currentSize = 0;
    for (const entry of orderedEntries) {
      const size = entry[1].content.length;
      if (current.length > 0 && currentSize + size > BATCH_SIZE_LIMIT) {
        batches.push(current);
        current = [];
        currentSize = 0;
      }
      current.push(entry);
      currentSize += size;
    }
    if (current.length > 0) batches.push(current);
  }
  if (manifestEntry) {
    if (batches.length > 0) {
      batches[batches.length - 1].push(manifestEntry);
    } else {
      batches.push([manifestEntry]);
    }
  }

  let currentGistId = gistId;
  let lastData: any = null;
  const totalSteps = batches.length + (deleteNames.length > 0 ? 1 : 0);
  let step = 0;

  const sendChunk = async (files: Record<string, { content: string } | null>, label: string) => {
    step += 1;
    const isCreate = !currentGistId;
    const url = isCreate
      ? 'https://api.github.com/gists'
      : `https://api.github.com/gists/${currentGistId}`;
    const res = await syncFetch(url, {
      method: isCreate ? 'POST' : 'PATCH',
      headers: {
        ...getHeaders(cleanToken),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(isCreate ? { description, public: false, files } : { files }),
    }, '送信');
    if (!res.ok) {
      if (res.status === 404 && currentGistId) {
        throw new Error('指定されたGistが存在しません（削除されたか別アカウントの可能性があります）');
      }
      const errObj = await res.json().catch(() => ({}));
      throw new Error(
        `Gistの分割送信に失敗しました (${res.status}): ${errObj.message || res.statusText} [${step}/${totalSteps}: ${label}]`
      );
    }
    lastData = await res.json();
    if (isCreate) currentGistId = lastData.id;
  };

  for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
    const batch = batches[batchIndex];
    const batchFiles: Record<string, { content: string }> = {};
    let batchSize = 0;
    for (const [name, file] of batch) {
      batchFiles[name] = file;
      batchSize += file.content.length;
    }
    const batchLabel = batch.map(([name]) => name).join(', ');
    const batchStartedAt = performance.now();
    await sendChunk(batchFiles, batchLabel);
    onTiming?.(
      `まとめ送信${batchIndex + 1}`,
      performance.now() - batchStartedAt,
      `${batch.length}本（${batch[0][0]}${batch.length > 1 ? ' 他' : ''}）${(batchSize / 1048576).toFixed(2)}MB`
    );
    // Record each file's hash as soon as ITS batch lands, so a failure
    // further down lets the next attempt resume from the remaining files
    // instead of re-sending everything.
    if (currentGistId) {
      for (const [name] of batch) {
        if (uploadPlan.hashes[name]) {
          setStoredFileHash(currentGistId, name, uploadPlan.hashes[name]);
        }
      }
    }
  }
  if (deleteNames.length > 0) {
    const deletions: Record<string, null> = {};
    for (const name of deleteNames) deletions[name] = null;
    const deleteStartedAt = performance.now();
    await sendChunk(deletions, `旧ファイル削除 (${deleteNames.length}件)`);
    onTiming?.('旧ファイル削除', performance.now() - deleteStartedAt, `${deleteNames.length}件`);
    if (currentGistId) {
      for (const name of deleteNames) removeStoredFileHash(currentGistId, name);
    }
  }

  if (!currentGistId || !lastData) {
    throw new Error('Gistの同期送信に失敗しました: 応答が空でした');
  }
  setStoredGistId(currentGistId);
  learnGistOwnerFromGistData(lastData);
  // 軽い受信用: 今送った manifest のファイル別トークンをこの端末にも記録する
  try {
    const manifestEntry = filesObj[MANIFEST_FILE_NAME];
    if (manifestEntry) {
      const sentManifest = safeJsonParse<GistManifest | null>(manifestEntry.content, null);
      if (sentManifest?.fileHashes) {
        setStoredFileTokens(currentGistId, sentManifest.fileHashes);
      }
    }
  } catch {}
  return {
    gistId: currentGistId,
    updatedAt: lastData.updated_at,
    htmlUrl: lastData.html_url,
    totalParts,
  };
}

// ----------------------------------------------------------------------------
// Light pull (差分ダウンロード / 軽い受信)
// ----------------------------------------------------------------------------
// 全量受信は問題パートだけで約42MBあり、端末では読み込みが非常に遅い。
// 軽い受信では:
//   1. 小さい commits API（約1KB）で最新コミット時刻とオーナーを取る
//   2. manifest.json だけを raw URL で取り、ファイルごとのハッシュ一覧を得る
//   3. ハッシュが「前回確認したクラウド内容」「この端末の現在の内容」と
//      両方一致するファイルは、端末内の内容をそのままクラウド側として使う
//      （3つ一致した時だけ再利用するので、内容の取り違えは起きない）
//   4. 変わったファイルだけ raw URL で取る（並列・最大6本）
//   5. deleted_ids.json（削除の墓標）は小さいので常時取り直す
// どれか1つでも合わない・失敗したら理由つきで失敗を返し、呼び出し側は
// 従来の全量受信にそのままフォールバックする。データの安全は速度より優先する。

export function buildGistRawFileUrl(owner: string, gistId: string, filename: string): string {
  return `https://gist.githubusercontent.com/${owner}/${gistId}/raw/${filename}`;
}

async function fetchGistRawFileText(owner: string, gistId: string, filename: string): Promise<string> {
  const res = await syncFetch(buildGistRawFileUrl(owner, gistId, filename), {
    method: 'GET',
    cache: 'no-store',
    headers: {}, // raw 取得は認証ヘッダなし（extractGistFileContent と同じ理由）
  }, '受信');
  if (!res.ok) {
    throw new Error(`raw fetch failed (${res.status}): ${filename}`);
  }
  const text = await res.text();
  if (!text || text.trim().length === 0) {
    throw new Error(`raw fetch empty: ${filename}`);
  }
  return text;
}

/** 最新コミット1件だけを取る小さいAPI。更新時刻とオーナーの取得に使う */
async function fetchLatestGistCommit(
  token: string,
  gistId: string
): Promise<{ committedAt: string; owner: string | null } | null> {
  try {
    const res = await syncFetch(`https://api.github.com/gists/${gistId}/commits?per_page=1`, {
      headers: getHeaders(token),
      cache: 'no-store',
    }, '確認');
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return null;
    const committedAt = data[0]?.committed_at;
    if (typeof committedAt !== 'string' || !committedAt) return null;
    const owner = typeof data[0]?.user?.login === 'string' ? data[0].user.login : null;
    return { committedAt, owner };
  } catch {
    return null;
  }
}

export interface LightPullPlan {
  /** 端末内の内容をそのまま使えるファイル */
  reuse: string[];
  /** raw URL で取り直すファイル */
  download: string[];
}

/**
 * 軽い受信の計画を立てる（純粋関数）。
 * 再利用は「端末の現在の内容＝manifest（クラウド最新）」の時。
 * 内容の印が一致するなら手元の写しはクラウドの実物と同一なので、
 * 保存済み記録が古い（分割数の変更でファイルの切り方が変わった等）場合でも
 * 取り直す必要がない。alwaysDownload のファイルは一致しても取り直す。
 */
export function planLightPullDownloads(
  manifestTokens: Record<string, string>,
  _storedTokens: Record<string, string> | null,
  localTokens: Record<string, string>,
  alwaysDownload?: Set<string>
): LightPullPlan {
  const reuse: string[] = [];
  const download: string[] = [];
  for (const [name, token] of Object.entries(manifestTokens)) {
    if (!alwaysDownload?.has(name) && localTokens[name] === token) {
      reuse.push(name);
    } else {
      download.push(name);
    }
  }
  return { reuse, download };
}

interface FetchScienceGistResult {
  payload: GistBackupPayload;
  updatedAt: string;
  gistUrl: string;
  totalParts: number;
  /** 軽い受信で成功した場合のみ: 実際に取り直したファイルと再利用したファイル */
  lightPull?: { downloadedFiles: string[]; reusedFiles: string[] };
  /** 軽い受信を試みたが全量受信にフォールバックした場合のみ: その理由（短い日本語） */
  lightFallbackReason?: string;
}

/** 軽い受信の試行結果。失敗時は全量フォールバックの理由を必ず持つ（v133 計測用） */
type LightPullAttempt =
  | { ok: true; result: FetchScienceGistResult }
  | { ok: false; reason: string };

async function tryFetchScienceGistLight(
  token: string,
  gistId: string,
  localPayload: GistBackupPayload,
  onTiming?: GistTimingFn
): Promise<LightPullAttempt> {
  // 保存済みトークン記録が無い端末は、再利用の根拠が無いので全量受信に任せる
  const storedTokens = getStoredFileTokens(gistId);
  if (!storedTokens) return { ok: false, reason: '印の記録が無い' };

  const commitManifestStartedAt = performance.now();
  const commit = await fetchLatestGistCommit(token, gistId);
  if (!commit) return { ok: false, reason: '最新コミット取得に失敗' };
  const owner = commit.owner || getStoredGistOwner();
  if (!owner) return { ok: false, reason: 'オーナー不明' };
  setStoredGistOwner(owner);

  let manifestText: string;
  try {
    manifestText = await fetchGistRawFileText(owner, gistId, MANIFEST_FILE_NAME);
  } catch {
    return { ok: false, reason: 'manifest取得に失敗' };
  }
  onTiming?.('軽い受信: コミット＋manifest取得', performance.now() - commitManifestStartedAt);
  const manifest = safeJsonParse<GistManifest | null>(manifestText, null);
  if (
    !manifest ||
    manifest.format !== 'multi-file' ||
    !manifest.fileHashes ||
    typeof manifest.fileHashes !== 'object' ||
    Array.isArray(manifest.fileHashes) ||
    Object.keys(manifest.fileHashes).length === 0 ||
    typeof manifest.totalProblems !== 'number' ||
    !manifest.totalParts ||
    !manifest.parts ||
    Object.keys(manifest.parts).length !== manifest.totalParts
  ) {
    return { ok: false, reason: 'manifestが想定形式でない' };
  }
  const manifestHashes = manifest.fileHashes;
  for (const partName of Object.keys(manifest.parts)) {
    if (!(partName in manifestHashes)) return { ok: false, reason: 'パートのハッシュがmanifestに無い' };
  }

  // この端末の現在の内容をファイル形式に組み立て直し、印（トークン）を比べる
  const localTokenStartedAt = performance.now();
  const localFiles = buildMultiFileGistFiles(localPayload);
  const localContents: Record<string, string> = {};
  const localTokens: Record<string, string> = {};
  for (const [name, f] of Object.entries(localFiles)) {
    if (f) {
      localContents[name] = f.content;
      localTokens[name] = computeGistFileContentToken(f.content);
    }
  }
  onTiming?.('軽い受信: 端末側の印計算', performance.now() - localTokenStartedAt);

  const plan = planLightPullDownloads(
    manifestHashes,
    storedTokens,
    localTokens,
    // muse_patrol.json は小さい上に「配列への追加だけ」の変更が命取りになる
    // （2026-11-27 に返信が取り込まれなかった事故）ため、常に取り直す（v128）
    new Set([DELETED_IDS_FILE_NAME, MUSE_PATROL_FILE_NAME, AGENT_INBOX_FILE_NAME])
  );

  const contents: Record<string, string> = { [MANIFEST_FILE_NAME]: manifestText };
  for (const name of plan.reuse) {
    contents[name] = localContents[name];
  }

  // 変わったファイルだけを並列（最大6本）で取る
  const downloadStartedAt = performance.now();
  const toDownload = [...plan.download];
  let dlIdx = 0;
  let downloadFailed = false;
  const workers = Array.from({ length: Math.min(6, Math.max(1, toDownload.length)) }, async () => {
    while (dlIdx < toDownload.length) {
      const name = toDownload[dlIdx++];
      try {
        contents[name] = await fetchGistRawFileText(owner, gistId, name);
      } catch {
        downloadFailed = true;
      }
    }
  });
  await Promise.all(workers);
  onTiming?.(
    '軽い受信: 変更ファイル取得',
    performance.now() - downloadStartedAt,
    `${plan.download.length}本取得／${plan.reuse.length}本再利用`
  );
  if (downloadFailed) return { ok: false, reason: '変更ファイルの取得に失敗' };

  // 旧版manifestには単問ファイルが載らない。実物が残っている可能性があるため
  // 小さい2ファイルだけ任意取得を試み、無ければ無視する（v357）。
  for (const name of [SINGLE_EXERCISE_SESSION_FILE_NAME, SINGLE_EXERCISE_RESERVATIONS_FILE_NAME, AGENT_INBOX_FILE_NAME, AGENT_TASKS_FILE_NAME]) {
    if (!(name in contents)) {
      try {
        contents[name] = await fetchGistRawFileText(owner, gistId, name);
        plan.download.push(name);
      } catch {
        // 無い場合は通常通り（単問データなし）
      }
    }
  }

  // 取り直したファイルが JSON として読めることだけは先に確かめる
  // （ハッシュが manifest と合わない場合はキー順などの表記差のことがあるので、
  //   それだけで落とさず、後段の件数チェックを最終判定にする）
  for (const name of plan.download) {
    if (safeJsonParse<any>(contents[name], undefined) === undefined)
      return { ok: false, reason: '取得ファイルがJSONとして読めない' };
  }

  // 合成したファイル一覧を、従来の組み立て処理にそのまま通す
  const files: Record<string, any> = {};
  for (const [name, content] of Object.entries(contents)) {
    files[name] = { filename: name, content, truncated: false };
  }
  let payload: GistBackupPayload;
  try {
    payload = await assembleMultiFileGist(
      {
        files,
        updated_at: commit.committedAt,
        html_url: `https://gist.github.com/${owner}/${gistId}`,
      },
      onTiming
    );
  } catch {
    return { ok: false, reason: '組み立てに失敗' };
  }

  // 最終判定: manifest の件数と組み立て結果が合わなければ全量受信に任せる
  if ((payload.problems || []).length !== manifest.totalProblems)
    return { ok: false, reason: '件数がmanifestと合わない' };
  const counts = manifest.counts || ({} as GistManifest['counts']);
  const countChecks: [number | undefined, number][] = [
    [counts.crossNotes, (payload.crossNotes || []).length],
    [counts.solutionThemes, (payload.solutionThemes || []).length],
    [counts.triggerCards, (payload.triggerCards || []).length],
    [counts.subconsciousMemos, (payload.subconsciousMemos || []).length],
    [counts.correctionRecords, (payload.correctionRecords || []).length],
  ];
  for (const [expected, actual] of countChecks) {
    if (typeof expected === 'number' && expected !== actual)
      return { ok: false, reason: '件数がmanifestと合わない' };
  }

  // クラウドの最新トークンをこの端末の記録として保存する（次回の軽い受信で使う）
  setStoredFileTokens(gistId, manifestHashes);

  return {
    ok: true,
    result: {
      payload,
      updatedAt: commit.committedAt,
      gistUrl: `https://gist.github.com/${owner}/${gistId}`,
      totalParts: manifest.totalParts,
      lightPull: {
        downloadedFiles: [MANIFEST_FILE_NAME, ...plan.download],
        reusedFiles: plan.reuse,
      },
    },
  };
}

/**
 * Fetches and assembles application data from GitHub Gist.
 * Multi-file format: truncated file contents are re-fetched from raw_url
 * (see extractGistFileContent), so large part files assemble safely.
 *
 * options.localPayload が渡された場合は、まず軽い受信（差分ダウンロード）を
 * 試し、条件が合わなければ自動で従来の全量受信にフォールバックする。
 */
export async function fetchScienceGist(
  token: string,
  gistId: string,
  options?: { localPayload?: GistBackupPayload | null; onTiming?: GistTimingFn }
): Promise<FetchScienceGistResult> {
  const cleanToken = token.trim();
  const onTiming = options?.onTiming;
  let lightFallbackReason: string | undefined;

  if (options?.localPayload) {
    try {
      const attempt = await tryFetchScienceGistLight(cleanToken, gistId, options.localPayload, onTiming);
      if (attempt.ok) {
        const light = attempt.result;
        console.info(
          `[GistSync] 軽い受信: ${light.lightPull?.downloadedFiles.length ?? 0}ファイルだけ取得 (${(light.lightPull?.downloadedFiles || []).join(', ')}), ${light.lightPull?.reusedFiles.length ?? 0}ファイルは端末内のコピーを再利用`
        );
        return light;
      }
      // tsconfig が non-strict のため判別共用体の絞り込みが効かないので明示キャスト
      lightFallbackReason = (attempt as { ok: false; reason: string }).reason;
    } catch (err) {
      console.warn('[GistSync] Light pull failed; falling back to full pull:', err);
      lightFallbackReason = '軽い受信で例外が発生';
    }
  }

  const apiFetchStartedAt = performance.now();
  const res = await syncFetch(`https://api.github.com/gists/${gistId}`, {
    headers: {
      Authorization: `Bearer ${cleanToken}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    cache: 'no-store',
  }, '受信');

  if (!res.ok) {
    if (res.status === 401) throw new Error('【認証エラー】GitHubトークンが無効または有効期限切れです');
    if (res.status === 404) throw new Error(`【Gist未検出】指定されたGist (ID: ${gistId}) が存在しません`);
    if (res.status === 403) throw new Error('【API制限】GitHub APIレート制限またはアクセス権限（gistスコープ）が不足しています');
    throw new Error(`GitHub API通信エラー (HTTP ${res.status}: ${res.statusText})`);
  }

  const gistData = await res.json();
  onTiming?.('全量受信: Gist API取得', performance.now() - apiFetchStartedAt);
  learnGistOwnerFromGistData(gistData);
  const payload = await assembleMultiFileGist(gistData, onTiming);
  // 軽い受信用: manifest にファイル別トークンがあれば、そのまま記録する
  try {
    const manifestFile = gistData?.files?.[MANIFEST_FILE_NAME];
    if (manifestFile) {
      const manifestText = await extractGistFileContent(manifestFile);
      const receivedManifest = safeJsonParse<GistManifest | null>(manifestText, null);
      if (receivedManifest?.fileHashes) {
        setStoredFileTokens(gistId, receivedManifest.fileHashes);
      }
    }
  } catch {}
  // 差分送信用のハッシュ記録を「受け取った中身」から作り直す（古い送信側
  // 記録は持ち越さない）。失敗しても受信自体は成功扱いにする。
  recordReceivedGistFileHashes(gistId, payload);
  const totalParts = Math.max(1, Math.ceil((payload.problems || []).length / PROBLEMS_PER_FILE));

  return {
    payload,
    updatedAt: gistData.updated_at,
    gistUrl: gistData.html_url,
    totalParts,
    ...(lightFallbackReason ? { lightFallbackReason } : {}),
  };
}

// ----------------------------------------------------------------------------
// Smart Merge Algorithms (双方向の編集・追加を生かす合体)
// ----------------------------------------------------------------------------

export function mergeProblem(
  local: MathProblem,
  cloud: MathProblem,
  deletedChatMessageIds?: Set<string>
): MathProblem {
  const localTime = new Date(local.updatedAt || local.createdAt || 0).getTime();
  const cloudTime = new Date(cloud.updatedAt || cloud.createdAt || 0).getTime();

  const base = cloudTime >= localTime ? cloud : local;
  const other = cloudTime >= localTime ? local : cloud;

  const chatMap = new Map<string, any>();
  (other.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
  (base.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
  // チャット削除の墓標（v290）: 消したメッセージを和集合で復活させない
  const mergedChat = Array.from(chatMap.values()).filter(
    (c) => !deletedChatMessageIds?.has(chatMessageTombstoneKey(base.id, c.id))
  );

  // 印系・気づきメモは項目ごとに最後に変えた時刻で合体する（v237）。
  // 本文の新しさ（base）とは独立で、解除も伝わる
  const marks = mergeProblemMarks(local, cloud);
  const memoFromLocal = marks.insightMemo === local.insightMemo && marks.memoUpdatedAt === local.memoUpdatedAt;

  return {
    ...base,
    ...marks,
    insightMemoFile: memoFromLocal ? local.insightMemoFile : cloud.insightMemoFile,
    chatHistory:
      mergedChat.length > 0 || base.chatHistory || other.chatHistory
        ? mergedChat
        : base.chatHistory,
    smallUnits: mergeSmallUnits(local.smallUnits, cloud.smallUnits),
    figureMasks: mergeFigureMasks(local.figureMasks, cloud.figureMasks),
    figurePins: mergeFigurePins(local.figurePins, cloud.figurePins),
    figureStrokes: mergeFigureStrokes(local.figureStrokes, cloud.figureStrokes),
    discourseSubmissions: mergeDiscourseSubmissions(local.discourseSubmissions, cloud.discourseSubmissions),
    // 誘導連鎖: 全消し（新しい guidanceChainUpdatedAt で空）は伝わり、通常は段ごとの和集合
    ...((local.guidanceChainUpdatedAt || '') > (cloud.guidanceChainUpdatedAt || '')
      && !(local.guidanceChain || []).length
      ? { guidanceChain: undefined, guidanceChainUpdatedAt: local.guidanceChainUpdatedAt }
      : (cloud.guidanceChainUpdatedAt || '') > (local.guidanceChainUpdatedAt || '')
        && !(cloud.guidanceChain || []).length
        ? { guidanceChain: undefined, guidanceChainUpdatedAt: cloud.guidanceChainUpdatedAt }
        : {
            guidanceChain: mergeGuidanceChain(local.guidanceChain, cloud.guidanceChain),
            guidanceChainUpdatedAt: [local.guidanceChainUpdatedAt, cloud.guidanceChainUpdatedAt]
              .filter(Boolean).sort().pop(),
          }),
    ...mergeProblemAnswerFigure(local, cloud),
    ...mergeProblemWhiteOutputPhoto(local, cloud),
    ...mergeProblemSubjectPayload(local, cloud),
  };
}

export function mergeProblems(
  localList: MathProblem[],
  cloudList: MathProblem[],
  knownDeletedIds?: Set<string>,
  deletedChatMessageIds?: Set<string>,
  revivedProblemIds?: Set<string>
): MathProblem[] {
  const localMap = new Map(localList.map((p) => [p.id, p]));
  const merged: MathProblem[] = [];

  // Retrieve locally deleted problem IDs once per merge operation to prevent zombie revival
  let localTombstoneIds: Set<string>;
  try {
    localTombstoneIds = new Set(getLocalDeletedProblemIds());
  } catch {
    localTombstoneIds = new Set<string>();
  }
  const deletedIds = new Set(localTombstoneIds);
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  // 本体と墓標の両方が同じ側にある矛盾は「復活した問題」として残し、
  // 墓標を消す（v302）。矛盾の判定は吸収前の状態で
  // mergeGistPayloadIntoLocal が確定させて渡す。吸収後のローカル墓標で
  // 判定し直すと、他端末の通常の削除まで矛盾に見えて伝わらなくなる。
  if (revivedProblemIds && revivedProblemIds.size > 0) {
    revivedProblemIds.forEach((id) => deletedIds.delete(id));
    try {
      clearLocalDeletedIds('problems', Array.from(revivedProblemIds));
    } catch {}
  }

  const emittedIds = new Set<string>();
  for (const cp of cloudList) {
    // クラウド側に同じIDが2件入っていたら、2件目は「クラウドにだけある
    // 問題」と誤認して残してしまう。マージ済みのIDは丸ごと飛ばす。
    if (cp?.id && emittedIds.has(cp.id)) {
      continue;
    }
    const lp = localMap.get(cp.id);
    if (lp) {
      // 墓標がある問題は両側に本体があっても残さない（v385）。
      // 復活と判定された分は deletedIds から既に除かれている。
      if (deletedIds.has(cp.id)) {
        localMap.delete(cp.id);
        continue;
      }
      merged.push(mergeProblem(lp, cp, deletedChatMessageIds));
      if (cp.id) emittedIds.add(cp.id);
      localMap.delete(cp.id);
    } else {
      // If problem was deleted locally on this device, skip it so it is not resurrected
      if (deletedIds.has(cp.id)) {
        continue;
      }
      merged.push(stripTombstonedChat(cp, deletedChatMessageIds));
      if (cp.id) emittedIds.add(cp.id);
    }
  }

  for (const remainingLocal of localMap.values()) {
    // この端末にだけ残っている問題でも、削除済みID（墓標）にあれば復活させない。
    // 他端末での削除を取りこぼすと、削除した問題が同期のたびに戻ってくる。
    if (deletedIds.has(remainingLocal.id)) {
      continue;
    }
    merged.unshift(stripTombstonedChat(remainingLocal, deletedChatMessageIds));
  }

  return merged;
}

/** 墓標のあるチャットメッセージを取り除く（v290）。片側にしか無い親でも効かせる */
function stripTombstonedChat<T extends { id: string; chatHistory?: any[] }>(
  parent: T,
  deletedChatMessageIds?: Set<string>
): T {
  if (!deletedChatMessageIds || deletedChatMessageIds.size === 0 || !parent.chatHistory?.length) {
    return parent;
  }
  const filtered = parent.chatHistory.filter(
    (c) => !deletedChatMessageIds.has(chatMessageTombstoneKey(parent.id, c.id))
  );
  return filtered.length === parent.chatHistory.length
    ? parent
    : { ...parent, chatHistory: filtered };
}

/** 解除が生きている関連問題リンクを取り除く（v290） */
function stripRemovedRelatedLinks(
  ownerId: string,
  relatedProblemIds: string[] | undefined,
  removedRelatedLinks?: string[],
  addedRelatedLinks?: string[]
): string[] {
  const list = relatedProblemIds || [];
  if (!removedRelatedLinks || removedRelatedLinks.length === 0) return list;
  return list.filter(
    (problemId) =>
      !isTimedRemovalActive(`${ownerId}:${problemId}`, removedRelatedLinks, addedRelatedLinks || [])
  );
}

/**
 * Safely extracts a numeric timestamp from a card for reliable Last-Write-Wins comparison.
 * Works seamlessly whether updatedAt or createdAt is used, and handles legacy data without error.
 */
export function getCardTimestamp(card: Partial<HeuristicRuleCard> | null | undefined): number {
  if (!card) return 0;
  if (card.updatedAt) {
    const t = new Date(card.updatedAt).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  if (card.createdAt) {
    const t = new Date(card.createdAt).getTime();
    if (!isNaN(t) && t > 0) return t;
  }
  return 0;
}

/**
 * Merges heuristic cards from local and cloud notes independently by card ID.
 * - When same ID exists on both sides: adopts the card with newer updatedAt.
 * - If neither has updatedAt (legacy data), preserves without artificial timestamp overwrite.
 * - Preserves cards present on only one side (unions new cards from either device).
 * - Preserves order stably.
 */
export function mergeHeuristicCards(
  localCards: HeuristicRuleCard[] = [],
  cloudCards: HeuristicRuleCard[] = [],
  deletedCardIds?: Set<string>,
  relatedLinkTombstones?: { removed?: string[]; added?: string[] }
): HeuristicRuleCard[] {
  // 墓標のあるカードは、どちらの側に残っていても復活させない（v227）
  const alive = (cards: HeuristicRuleCard[]) =>
    (Array.isArray(cards) ? cards : []).filter((c) => c && c.id && !deletedCardIds?.has(c.id));
  const stripLinks = (cards: HeuristicRuleCard[]) =>
    cards.map((c) => ({
      ...c,
      relatedProblemIds: stripRemovedRelatedLinks(
        c.id,
        c.relatedProblemIds,
        relatedLinkTombstones?.removed,
        relatedLinkTombstones?.added
      ),
    }));
  localCards = alive(localCards);
  cloudCards = alive(cloudCards);
  if (localCards.length === 0) return stripLinks(cloudCards);
  if (cloudCards.length === 0) return stripLinks(localCards);

  const localMap = new Map<string, HeuristicRuleCard>();
  for (const c of localCards) {
    if (c && c.id) localMap.set(c.id, c);
  }

  const merged: HeuristicRuleCard[] = [];

  for (const cc of cloudCards) {
    if (!cc || !cc.id) continue;
    const lc = localMap.get(cc.id);
    if (lc) {
      const lcTime = getCardTimestamp(lc);
      const ccTime = getCardTimestamp(cc);

      let adopted: HeuristicRuleCard;
      if (ccTime > lcTime) {
        adopted = cc;
      } else if (lcTime > ccTime) {
        adopted = lc;
      } else {
        // Equal timestamps or both 0: adopt cloud as base, but preserve non-empty fields
        adopted = cc;
      }

      merged.push({
        ...adopted,
        relatedProblemIds: stripRemovedRelatedLinks(
          adopted.id,
          Array.from(
            new Set([...(adopted.relatedProblemIds || []), ...(lc.relatedProblemIds || []), ...(cc.relatedProblemIds || [])])
          ),
          relatedLinkTombstones?.removed,
          relatedLinkTombstones?.added
        ),
      });
      localMap.delete(cc.id);
    } else {
      merged.push(...stripLinks([cc]));
    }
  }

  // Any cards that exist only in local are kept
  for (const remaining of localMap.values()) {
    merged.push(...stripLinks([remaining]));
  }

  // Sort by order index if present to maintain stable visual layout
  return merged.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * Merges themes from local and cloud notes independently.
 * - Matches primarily by theme.id, with fallback to normalized theme.name to prevent duplicates.
 * - Adopts newer theme when IDs match.
 * - Retains themes present on only one side.
 */
export function mergeCrossNoteThemes(
  localThemes: CrossNoteTheme[] = [],
  cloudThemes: CrossNoteTheme[] = []
): CrossNoteTheme[] {
  if (!Array.isArray(localThemes) || localThemes.length === 0) return Array.isArray(cloudThemes) ? cloudThemes : [];
  if (!Array.isArray(cloudThemes) || cloudThemes.length === 0) return localThemes;

  const localMap = new Map<string, CrossNoteTheme>();
  const localNameMap = new Map<string, CrossNoteTheme>();

  for (const t of localThemes) {
    if (t && t.id) {
      localMap.set(t.id, t);
      if (t.name && t.name.trim()) {
        localNameMap.set(t.name.trim().toLowerCase(), t);
      }
    }
  }

  const merged: CrossNoteTheme[] = [];

  for (const ct of cloudThemes) {
    if (!ct || !ct.id) continue;
    const normName = (ct.name || '').trim().toLowerCase();
    const lt = localMap.get(ct.id) || (normName ? localNameMap.get(normName) : undefined);

    if (lt) {
      const ltTime = new Date(lt.updatedAt || lt.createdAt || 0).getTime();
      const ctTime = new Date(ct.updatedAt || ct.createdAt || 0).getTime();
      const adopted = ctTime >= ltTime ? ct : lt;

      merged.push({
        ...adopted,
        id: lt.id, // Keep consistent local ID if matched by name
      });

      localMap.delete(lt.id);
      if (normName) localNameMap.delete(normName);
    } else {
      merged.push(ct);
    }
  }

  for (const remaining of localMap.values()) {
    merged.push(remaining);
  }

  return merged.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}

/**
 * 紐づけチートシートのマージ（カードと同じくID単位で和集合、新しい方を採用）
 */
export function mergeLinkedCheatSheets(
  localSheets: LinkedCheatSheet[] = [],
  cloudSheets: LinkedCheatSheet[] = [],
  deletedSheetIds?: Set<string>
): LinkedCheatSheet[] {
  // 墓標のあるシートは、どちらの側に残っていても復活させない（v227。
  // 古い端末が後から同期しても、消したシートが戻らないようにする）
  const alive = (sheets: LinkedCheatSheet[]) =>
    (Array.isArray(sheets) ? sheets : []).filter((sh) => sh && sh.id && !deletedSheetIds?.has(sh.id));
  localSheets = alive(localSheets);
  cloudSheets = alive(cloudSheets);
  if (localSheets.length === 0) return cloudSheets;
  if (cloudSheets.length === 0) return localSheets;

  const map = new Map<string, LinkedCheatSheet>();
  for (const s of localSheets) {
    if (s && s.id) map.set(s.id, s);
  }
  for (const s of cloudSheets) {
    if (!s || !s.id) continue;
    const existing = map.get(s.id);
    if (!existing) {
      map.set(s.id, s);
    } else {
      const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
      const cloudTime = new Date(s.updatedAt || s.createdAt || 0).getTime();
      if (cloudTime > existingTime) map.set(s.id, s);
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime()
  );
}

export function mergeCrossNotes(
  localList: CrossProblemNote[],
  cloudList: CrossProblemNote[],
  knownDeletedIds?: Set<string>,
  childTombstones?: {
    linkedSheets?: Set<string>;
    heuristicCards?: Set<string>;
    chatMessages?: Set<string>;
    removedRelatedLinks?: string[];
    addedRelatedLinks?: string[];
    removedCardPlacements?: string[];
    addedCardPlacements?: string[];
  }
): CrossProblemNote[] {
  // ノート内の子要素（シート・カード）の墓標。この端末の記録と
  // 他端末から伝播した分を合わせ、合体の全経路で除外する（v227）
  const deletedSheetIds = new Set<string>(childTombstones?.linkedSheets || []);
  const deletedCardIds = new Set<string>(childTombstones?.heuristicCards || []);
  try {
    getLocalDeletedLinkedSheetIds().forEach((id) => deletedSheetIds.add(id));
    getLocalDeletedHeuristicCardIds().forEach((id) => deletedCardIds.add(id));
  } catch {}
  const stripTombstonedChildren = (note: CrossProblemNote): CrossProblemNote => ({
    ...note,
    cards: (note.cards || [])
      .filter((c) => c && !deletedCardIds.has(c.id))
      // 別ノートへ移動済みのカードは元のノートへ復活させない（v290）
      .filter(
        (c) =>
          !isTimedRemovalActive(
            `${note.id}:${c.id}`,
            childTombstones?.removedCardPlacements || [],
            childTombstones?.addedCardPlacements || []
          )
      )
      .map((c) => ({
        ...c,
        relatedProblemIds: stripRemovedRelatedLinks(
          c.id,
          c.relatedProblemIds,
          childTombstones?.removedRelatedLinks,
          childTombstones?.addedRelatedLinks
        ),
      })),
    linkedSheets: (note.linkedSheets || []).filter((sh) => sh && !deletedSheetIds.has(sh.id)),
    chatHistory: (note.chatHistory || []).filter(
      (m) => !childTombstones?.chatMessages?.has(chatMessageTombstoneKey(note.id, m.id))
    ),
    relatedProblemIds: stripRemovedRelatedLinks(
      note.id,
      note.relatedProblemIds,
      childTombstones?.removedRelatedLinks,
      childTombstones?.addedRelatedLinks
    ),
    // コメント・グループ紐付け（v321〜）は削除済み記録も含めて保持する
    noteComments: sanitizeNoteComments(note.noteComments),
    bulletGroupLinks: sanitizeBulletGroupLinks(note.bulletGroupLinks),
    recentProposalChanges: sanitizeNoteProposalChanges(note.recentProposalChanges),
  });
  const localMap = new Map(localList.map((n) => [n.id, n]));
  const merged: CrossProblemNote[] = [];

  // 削除済みID（墓標）: この端末で消したもの＋他端末から伝播したものを復活させない
  let deletedIds: Set<string>;
  try {
    deletedIds = new Set(getLocalDeletedCrossNoteIds());
  } catch {
    deletedIds = new Set<string>();
  }
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  for (const cn of cloudList) {
    const ln = localMap.get(cn.id);
    if (ln) {
      // 墓標があるノートは両側に本体があっても残さない（v407、問題側と同じ）。
      // この4種の墓標には時刻が無いため、意図的復活の区別はできない。
      if (deletedIds.has(cn.id)) {
        localMap.delete(cn.id);
        continue;
      }
      const lnTime = new Date(ln.updatedAt || ln.createdAt || 0).getTime();
      const cnTime = new Date(cn.updatedAt || cn.createdAt || 0).getTime();
      const base = cnTime >= lnTime ? cn : ln;
      const other = cnTime >= lnTime ? ln : cn;

      // Phase 2: Independent card and theme merging
      const mergedCards = mergeHeuristicCards(ln.cards || [], cn.cards || [], deletedCardIds, {
        removed: childTombstones?.removedRelatedLinks,
        added: childTombstones?.addedRelatedLinks,
      }).filter(
        (c) =>
          !isTimedRemovalActive(
            `${cn.id}:${c.id}`,
            childTombstones?.removedCardPlacements || [],
            childTombstones?.addedCardPlacements || []
          )
      );
      const mergedThemes = mergeCrossNoteThemes(ln.themes || [], cn.themes || []);
      const mergedSheets = mergeLinkedCheatSheets(ln.linkedSheets || [], cn.linkedSheets || [], deletedSheetIds);

      const chatMap = new Map<string, any>();
      (other.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
      (base.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
      // チャット削除の墓標（v290）
      for (const msgId of Array.from(chatMap.keys())) {
        if (childTombstones?.chatMessages?.has(chatMessageTombstoneKey(cn.id, msgId))) {
          chatMap.delete(msgId);
        }
      }

      const mergedHashes = Array.from(
        new Set([...(base.convertedBulletHashes || []), ...(other.convertedBulletHashes || [])])
      );

      const mergedRelatedProblemIds = stripRemovedRelatedLinks(
        cn.id,
        Array.from(
          new Set([...(base.relatedProblemIds || []), ...(other.relatedProblemIds || [])])
        ),
        childTombstones?.removedRelatedLinks,
        childTombstones?.addedRelatedLinks
      );

      merged.push({
        ...base,
        cards: mergedCards.length > 0 ? mergedCards : (base.cards || other.cards ? [] : undefined),
        linkedSheets: mergedSheets.length > 0 ? mergedSheets : (base.linkedSheets || other.linkedSheets ? [] : undefined),
        themes: mergedThemes.length > 0 ? mergedThemes : (base.themes || other.themes ? [] : undefined),
        chatHistory: Array.from(chatMap.values()),
        convertedBulletHashes: mergedHashes.length > 0 ? mergedHashes : undefined,
        relatedProblemIds: mergedRelatedProblemIds,
        // コメント・グループ紐付けは本文の新旧によらずID和集合で合体する
        // （古い版の端末が本文を編集して送っても消えない。削除はdeletedAtで伝播）
        noteComments: mergeNoteComments(ln.noteComments, cn.noteComments),
        bulletGroupLinks: mergeBulletGroupLinks(ln.bulletGroupLinks, cn.bulletGroupLinks),
        recentProposalChanges: mergeNoteProposalChanges(
          ln.recentProposalChanges,
          cn.recentProposalChanges
        ),
      });
      localMap.delete(cn.id);
    } else {
      // 削除済みのノートはクラウドに残っていても復活させない
      if (deletedIds.has(cn.id)) {
        continue;
      }
      merged.push(stripTombstonedChildren(cn));
    }
  }

  for (const remaining of localMap.values()) {
    // 他端末で削除されたローカルの残骸も取り込まない
    if (deletedIds.has(remaining.id)) {
      continue;
    }
    merged.unshift(stripTombstonedChildren(remaining));
  }

  return merged;
}

export function mergeSolutionThemes(
  localList: SolutionTheme[],
  cloudList: SolutionTheme[],
  knownDeletedIds?: Set<string>,
  extraTombstones?: {
    chatMessages?: Set<string>;
    removedRelatedLinks?: string[];
    addedRelatedLinks?: string[];
  }
): SolutionTheme[] {
  const localMap = new Map(localList.map((t) => [t.id, t]));
  const merged: SolutionTheme[] = [];

  // 削除済みID（墓標）：問題と同じく、消したテーマを合体で復活させない
  let deletedIds: Set<string>;
  try {
    deletedIds = new Set(getLocalDeletedSolutionThemeIds());
  } catch {
    deletedIds = new Set<string>();
  }
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  for (const ct of cloudList) {
    const lt = localMap.get(ct.id);
    if (lt) {
      // 墓標があるテーマは両側に本体があっても残さない（v407）
      if (deletedIds.has(ct.id)) {
        localMap.delete(ct.id);
        continue;
      }
      const ltTime = new Date(lt.updatedAt || lt.createdAt || 0).getTime();
      const ctTime = new Date(ct.updatedAt || ct.createdAt || 0).getTime();
      const base = ctTime >= ltTime ? ct : lt;
      const other = ctTime >= ltTime ? lt : ct;
      const chatMap = new Map<string, any>();
      (other.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
      (base.chatHistory || []).forEach((c) => chatMap.set(c.id, c));
      merged.push({
        ...base,
        chatHistory: Array.from(chatMap.values()).filter(
          (c) => !extraTombstones?.chatMessages?.has(chatMessageTombstoneKey(ct.id, c.id))
        ),
        relatedProblemIds: stripRemovedRelatedLinks(
          ct.id,
          base.relatedProblemIds,
          extraTombstones?.removedRelatedLinks,
          extraTombstones?.addedRelatedLinks
        ),
      });
      localMap.delete(ct.id);
    } else {
      // 削除済みのテーマはクラウドに残っていても復活させない
      if (deletedIds.has(ct.id)) {
        continue;
      }
      merged.push(
        stripTombstonedChat(
          {
            ...ct,
            relatedProblemIds: stripRemovedRelatedLinks(
              ct.id,
              ct.relatedProblemIds,
              extraTombstones?.removedRelatedLinks,
              extraTombstones?.addedRelatedLinks
            ),
          },
          extraTombstones?.chatMessages
        )
      );
    }
  }

  for (const remaining of localMap.values()) {
    // この端末にだけ残っているテーマでも、墓標にあれば復活させない
    if (deletedIds.has(remaining.id)) {
      continue;
    }
    merged.unshift(
      stripTombstonedChat(
        {
          ...remaining,
          relatedProblemIds: stripRemovedRelatedLinks(
            remaining.id,
            remaining.relatedProblemIds,
            extraTombstones?.removedRelatedLinks,
            extraTombstones?.addedRelatedLinks
          ),
        },
        extraTombstones?.chatMessages
      )
    );
  }

  return merged;
}

export function mergeTriggerCards(
  localList: TriggerCard[],
  cloudList: TriggerCard[],
  knownDeletedIds?: Set<string>
): TriggerCard[] {
  const localMap = new Map(localList.map((c) => [c.id, c]));
  const merged: TriggerCard[] = [];

  // 削除済みID（墓標）：問題と同じく、消したカードを合体で復活させない
  let deletedIds: Set<string>;
  try {
    deletedIds = new Set(getLocalDeletedTriggerCardIds());
  } catch {
    deletedIds = new Set<string>();
  }
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  for (const cc of cloudList) {
    const lc = localMap.get(cc.id);
    if (lc) {
      // 墓標があるカードは両側に本体があっても残さない（v407）
      if (deletedIds.has(cc.id)) {
        localMap.delete(cc.id);
        continue;
      }
      const lcTime = new Date(lc.updatedAt || lc.createdAt || 0).getTime();
      const ccTime = new Date(cc.updatedAt || cc.createdAt || 0).getTime();
      merged.push(ccTime >= lcTime ? cc : lc);
      localMap.delete(cc.id);
    } else {
      // 削除済みのカードはクラウドに残っていても復活させない
      if (deletedIds.has(cc.id)) {
        continue;
      }
      merged.push(cc);
    }
  }

  for (const remaining of localMap.values()) {
    // この端末にだけ残っているカードでも、墓標にあれば復活させない
    if (deletedIds.has(remaining.id)) {
      continue;
    }
    merged.unshift(remaining);
  }

  return merged;
}

export function mergeSubconsciousMemos(
  localList: SubconsciousMemo[],
  cloudList: SubconsciousMemo[],
  knownDeletedIds?: Set<string>
): SubconsciousMemo[] {
  const localMap = new Map(localList.map((m) => [m.id, m]));
  const merged: SubconsciousMemo[] = [];

  let deletedIds: Set<string>;
  try {
    deletedIds = new Set(getLocalDeletedSubconsciousMemoIds());
  } catch {
    deletedIds = new Set<string>();
  }
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  for (const cm of cloudList) {
    const lm = localMap.get(cm.id);
    if (lm) {
      // 墓標があるメモは両側に本体があっても残さない（v407）
      if (deletedIds.has(cm.id)) {
        localMap.delete(cm.id);
        continue;
      }
      merged.push(parseTimeMs(cm.updatedAt) >= parseTimeMs(lm.updatedAt) ? cm : lm);
      localMap.delete(cm.id);
    } else {
      if (deletedIds.has(cm.id)) {
        continue;
      }
      merged.push(cm);
    }
  }

  for (const remaining of localMap.values()) {
    if (deletedIds.has(remaining.id)) {
      continue;
    }
    merged.unshift(remaining);
  }

  return merged;
}

// アプリ同梱のサンプルフォルダ（初期フォルダ）。実フォルダが存在する環境では
// 同期のたびに復活するゾンビになるため、マージ・読み込み時に取り除く。
export const SAMPLE_FOLDER_IDS = ['folder_hokudai', 'folder_weakness', 'folder_calculus'];

export function mergeFolders(localList: ProblemFolder[], cloudList: ProblemFolder[], deletedFolderIds?: Set<string>): ProblemFolder[] {
  const localMap = new Map(
    localList.filter((f) => !deletedFolderIds?.has(f.id)).map((f) => [f.id, f])
  );
  const merged: ProblemFolder[] = [];

  for (const cf of cloudList) {
    if (deletedFolderIds?.has(cf.id)) continue;
    const lf = localMap.get(cf.id);
    if (lf) {
      const lfTime = new Date(lf.updatedAt || lf.createdAt || 0).getTime();
      const cfTime = new Date(cf.updatedAt || cf.createdAt || 0).getTime();
      merged.push(cfTime >= lfTime ? cf : lf);
      localMap.delete(cf.id);
    } else {
      merged.push(cf);
    }
  }

  for (const remaining of localMap.values()) {
    merged.push(remaining);
  }

  // 実フォルダがあるのにサンプルだけが残り続ける状態を防ぐ（ゾンビサンプル除去）。
  // サンプルしか無い場合は初期状態としてそのまま残す。
  if (merged.some((f) => !SAMPLE_FOLDER_IDS.includes(f.id))) {
    return merged.filter((f) => !SAMPLE_FOLDER_IDS.includes(f.id));
  }
  return merged;
}

export function mergeAiPromptData(
  local?: StoredAiPromptData,
  cloud?: StoredAiPromptData
): StoredAiPromptData | undefined {
  if (!cloud) return local;
  if (!local) return cloud;

  const localTime = new Date(local.updatedAt || 0).getTime();
  const cloudTime = new Date(cloud.updatedAt || 0).getTime();

  return cloudTime >= localTime ? cloud : local;
}

/**
 * High-level Smart Merge: Combines cloud and local payloads safely without data loss.
 */

/** 合体結果の墓標にある問題を除く（適用直前の最終確認用、v405） */
export function filterProblemsByTombstoneEntries<T extends { id: string }>(
  problems: T[],
  tombstoneEntries: string[] | undefined
): T[] {
  if (!tombstoneEntries || tombstoneEntries.length === 0) return problems;
  const ids = new Set(tombstoneEntries.map((e) => parseProblemTombstone(e).id));
  return problems.filter((p) => !ids.has(p.id));
}

export function mergeGistPayloadIntoLocal(
  local: GistBackupPayload,
  cloud: GistBackupPayload
): GistBackupPayload {
  // 他端末で削除されたIDをこの端末の墓標にも取り込む（削除の伝播）
  const cloudDeletedCrossNoteIds = cloud.deletedCrossNoteIds || [];
  const cloudDeletedProblemIds = cloud.deletedProblemIds || [];
  // 本体と墓標の両方がある矛盾の判定（v302→v385で時刻付きに）。
  // 墓標に削除時刻がある場合は、問題の更新時刻が削除より後の時だけ
  // 「復活した問題」として残し、そうでなければ削除を勝たせる。
  // 時刻の無い旧墓標は従来通り本体を残す（既存データを壊さない）。
  // 墓標だけあって本体が無い場合は従来通り削除が伝わる。
  const problemTombstones = foldProblemTombstones([
    ...getLocalDeletedProblemTombstoneEntries(),
    ...(local.deletedProblemIds || []),
    ...cloudDeletedProblemIds,
  ]);
  // 退避箱restoreの復元記録（最終監査1）: 復元時刻より古い墓標は解く。
  // 読まないと、ローカル墓標を持つ他端末の受信合体で復元問題が除外され、
  // 直後の自動送信でクラウド実体ごと再削除される。
  const restoredProblemEntries = foldTimedEntries([
    ...getLocalRestoredProblemEntries(),
    ...(local.restoredProblemIds || []),
    ...(cloud.restoredProblemIds || []),
  ]).slice(-MAX_KEPT_DELETED_IDS);
  absorbRestoredProblemEntries(restoredProblemEntries);
  const restoredAtById = new Map<string, number>();
  for (const entry of restoredProblemEntries) {
    const { id, at } = parseProblemTombstone(entry);
    if (id && at) restoredAtById.set(id, parseTimeMs(at));
  }
  const restoredRevivedIds = new Set<string>();
  for (const [id, deletedAt] of Array.from(problemTombstones.entries())) {
    const restoredMs = restoredAtById.get(id);
    if (restoredMs !== undefined && restoredMs > parseTimeMs(deletedAt)) {
      problemTombstones.delete(id);
      restoredRevivedIds.add(id);
    }
  }
  const problemUpdatedAt = new Map<string, string>();
  const problemCreatedAt = new Map<string, string>();
  for (const p of [...(local.problems || []), ...(cloud.problems || [])]) {
    if (!p?.id) continue;
    const at = (p as MathProblem).updatedAt || '';
    const prev = problemUpdatedAt.get(p.id);
    if (!prev || parseTimeMs(at) > parseTimeMs(prev)) problemUpdatedAt.set(p.id, at);
    const created = (p as MathProblem).createdAt || '';
    const prevCreated = problemCreatedAt.get(p.id);
    if (created && (!prevCreated || parseTimeMs(created) < parseTimeMs(prevCreated))) problemCreatedAt.set(p.id, created);
  }
  // 矛盾（本体と墓標が同じ側にある）分だけが復活候補。片側に本体、
  // 反対側に墓標だけの場合は通常の削除伝播で、復活にはならない。
  const cloudTombstoneIds = new Set(
    cloudDeletedProblemIds.map((entry) => parseProblemTombstone(entry).id)
  );
  const localTombstoneIds = new Set([
    ...getLocalDeletedProblemIds(),
    ...(local.deletedProblemIds || []).map((entry) => parseProblemTombstone(entry).id),
  ]);
  const cloudPresentIds = new Set((cloud.problems || []).map((p) => p?.id).filter(Boolean));
  const localPresentIds = new Set((local.problems || []).map((p) => p?.id).filter(Boolean));
  const revivedProblemIds = new Set<string>(restoredRevivedIds);
  for (const [id, deletedAt] of problemTombstones) {
    const contradiction =
      (cloudPresentIds.has(id) && cloudTombstoneIds.has(id)) ||
      (localPresentIds.has(id) && localTombstoneIds.has(id));
    const updatedAt = problemUpdatedAt.get(id) || '';
    const createdAt = problemCreatedAt.get(id) || '';
    // 時刻付き墓標は、削除前から存在し削除後に編集された本体だけが復活する（v403）。
    // 削除後に生まれた本体（古い端末が後から取り込み箱を適用して作った等）は
    // 更新時刻が削除より後でも復活させない。2026-12-27、削除済み10問が
    // iPadで後から生まれ、受信合体で残って自動送信でクラウドへ戻った事故の対策。
    // 時刻なし旧墓標は、同じ側に本体と墓標がある矛盾の時だけ復活する。
    // 時刻なし旧墓標の復活は、クラウド側の矛盾（本体と墓標が同居）か、
    // クラウドに墓標が無い端末側の矛盾だけ（v405）。受信合体で墓標を
    // 吸収した直後の再合体では端末側に本体と墓標が同居して矛盾に見えるが、
    // それは1回目の合体で削除が勝った結果なので復活させない。
    const untimedRevival =
      (cloudPresentIds.has(id) && cloudTombstoneIds.has(id)) ||
      (localPresentIds.has(id) && localTombstoneIds.has(id) && !cloudTombstoneIds.has(id));
    // 時刻比較は数値で行う（+09:00等のオフセット表記で文字列比較が逆転するため）。
    // createdAtが無い本体は「削除前から存在した」証明が無いので復活させない
    // （2026-12-27 監査指摘3。意図的復活はcreatedAtのある本体で従来通り）。
    if (
      deletedAt
        ? parseTimeMs(updatedAt) > parseTimeMs(deletedAt) &&
          !!createdAt &&
          parseTimeMs(createdAt) <= parseTimeMs(deletedAt)
        : untimedRevival
    ) {
      revivedProblemIds.add(id);
    }
  }
  if (cloudDeletedCrossNoteIds.length > 0) absorbCloudDeletedIds('crossNotes', cloudDeletedCrossNoteIds);
  const cloudProblemTombstonesToAbsorb = cloudDeletedProblemIds.filter(
    (entry) => !revivedProblemIds.has(parseProblemTombstone(entry).id)
  );
  if (cloudProblemTombstonesToAbsorb.length > 0) {
    absorbCloudDeletedIds('problems', cloudProblemTombstonesToAbsorb);
  }
  if (revivedProblemIds.size > 0) {
    clearLocalDeletedIds('problems', Array.from(revivedProblemIds));
  }
  const cloudDeletedSubconsciousMemoIds = cloud.deletedSubconsciousMemoIds || [];
  if (cloudDeletedSubconsciousMemoIds.length > 0) absorbCloudDeletedIds('subconsciousMemos', cloudDeletedSubconsciousMemoIds);
  const cloudDeletedCorrectionRecordIds = cloud.deletedCorrectionRecordIds || [];
  if (cloudDeletedCorrectionRecordIds.length > 0) absorbCloudDeletedIds('correctionRecords', cloudDeletedCorrectionRecordIds);
  const cloudDeletedTriggerCardIds = cloud.deletedTriggerCardIds || [];
  if (cloudDeletedTriggerCardIds.length > 0) absorbCloudDeletedIds('triggerCards', cloudDeletedTriggerCardIds);
  const cloudDeletedSolutionThemeIds = cloud.deletedSolutionThemeIds || [];
  if (cloudDeletedSolutionThemeIds.length > 0) absorbCloudDeletedIds('solutionThemes', cloudDeletedSolutionThemeIds);
  const cloudDeletedMistakeRecordIds = cloud.deletedMistakeRecordIds || [];
  if (cloudDeletedMistakeRecordIds.length > 0) absorbCloudDeletedIds('mistakeRecords', cloudDeletedMistakeRecordIds);
  const cloudDeletedSelectedMistakeIds = cloud.deletedSelectedMistakeIds || [];
  if (cloudDeletedSelectedMistakeIds.length > 0) absorbCloudDeletedIds('selectedMistakes', cloudDeletedSelectedMistakeIds);
  const cloudDeletedFolderIds = cloud.deletedFolderIds || [];
  if (cloudDeletedFolderIds.length > 0) absorbCloudDeletedIds('folders', cloudDeletedFolderIds);
  const cloudDeletedSideMemoIds = cloud.deletedSideMemoIds || [];
  if (cloudDeletedSideMemoIds.length > 0) absorbCloudDeletedIds('sideMemos', cloudDeletedSideMemoIds);
  const cloudDeletedLinkedSheetIds = cloud.deletedLinkedSheetIds || [];
  if (cloudDeletedLinkedSheetIds.length > 0) absorbCloudDeletedIds('linkedSheets', cloudDeletedLinkedSheetIds);
  const cloudDeletedHeuristicCardIds = cloud.deletedHeuristicCardIds || [];
  if (cloudDeletedHeuristicCardIds.length > 0) absorbCloudDeletedIds('heuristicCards', cloudDeletedHeuristicCardIds);
  // チャット・関連リンク・カード配置の墓標（v290）
  const cloudDeletedChatMessageIds = cloud.deletedChatMessageIds || [];
  if (cloudDeletedChatMessageIds.length > 0) absorbCloudDeletedIds('chatMessages', cloudDeletedChatMessageIds);
  const cloudRemovedRelatedLinks = cloud.removedRelatedLinks || [];
  if (cloudRemovedRelatedLinks.length > 0) absorbCloudDeletedIds('removedRelatedLinks', cloudRemovedRelatedLinks);
  const cloudAddedRelatedLinks = cloud.addedRelatedLinks || [];
  if (cloudAddedRelatedLinks.length > 0) absorbCloudDeletedIds('addedRelatedLinks', cloudAddedRelatedLinks);
  const cloudRemovedCardPlacements = cloud.removedCardPlacements || [];
  if (cloudRemovedCardPlacements.length > 0) absorbCloudDeletedIds('removedCardPlacements', cloudRemovedCardPlacements);
  const cloudAddedCardPlacements = cloud.addedCardPlacements || [];
  if (cloudAddedCardPlacements.length > 0) absorbCloudDeletedIds('addedCardPlacements', cloudAddedCardPlacements);
  const deletedFolderIdSet = new Set<string>([
    ...getLocalDeletedFolderIds(),
    ...(local.deletedFolderIds || []),
    ...cloudDeletedFolderIds,
  ]);
  const deletedCorrectionRecordIdSet = new Set<string>([
    ...getLocalDeletedCorrectionRecordIds(),
    ...(local.deletedCorrectionRecordIds || []),
    ...cloudDeletedCorrectionRecordIds,
  ]);
  const deletedTriggerCardIdSet = new Set<string>([
    ...getLocalDeletedTriggerCardIds(),
    ...(local.deletedTriggerCardIds || []),
    ...cloudDeletedTriggerCardIds,
  ]);
  const deletedSolutionThemeIdSet = new Set<string>([
    ...getLocalDeletedSolutionThemeIds(),
    ...(local.deletedSolutionThemeIds || []),
    ...cloudDeletedSolutionThemeIds,
  ]);
  const deletedSubconsciousMemoIdSet = new Set<string>([
    ...getLocalDeletedSubconsciousMemoIds(),
    ...(local.deletedSubconsciousMemoIds || []),
    ...cloudDeletedSubconsciousMemoIds,
  ]);
  const deletedCrossNoteIdSet = new Set<string>([
    ...getLocalDeletedCrossNoteIds(),
    ...(local.deletedCrossNoteIds || []),
    ...cloudDeletedCrossNoteIds,
  ]);
  const deletedProblemIdSet = new Set<string>(
    Array.from(problemTombstones.keys()).filter((id) => !revivedProblemIds.has(id))
  );
  const deletedProblemTombstoneEntries = problemTombstoneEntries(
    new Map(
      Array.from(problemTombstones.entries()).filter(([id]) => !revivedProblemIds.has(id))
    )
  );
  const deletedMistakeRecordIdSet = new Set<string>([
    ...getLocalDeletedMistakeRecordIds(),
    ...(local.deletedMistakeRecordIds || []),
    ...cloudDeletedMistakeRecordIds,
  ]);
  const deletedSelectedMistakeIdSet = new Set<string>([
    ...getLocalDeletedSelectedMistakeIds(),
    ...(local.deletedSelectedMistakeIds || []),
    ...cloudDeletedSelectedMistakeIds,
  ]);
  const deletedSideMemoIdSet = new Set<string>([
    ...getLocalDeletedSideMemoIds(),
    ...(local.deletedSideMemoIds || []),
    ...cloudDeletedSideMemoIds,
  ]);
  const deletedLinkedSheetIdSet = new Set<string>([
    ...getLocalDeletedLinkedSheetIds(),
    ...(local.deletedLinkedSheetIds || []),
    ...cloudDeletedLinkedSheetIds,
  ]);
  const deletedHeuristicCardIdSet = new Set<string>([
    ...getLocalDeletedHeuristicCardIds(),
    ...(local.deletedHeuristicCardIds || []),
    ...cloudDeletedHeuristicCardIds,
  ]);
  const deletedChatMessageIdSet = new Set<string>([
    ...getLocalDeletedChatMessageIds(),
    ...(local.deletedChatMessageIds || []),
    ...cloudDeletedChatMessageIds,
  ]);
  const removedRelatedLinks = foldTimedEntries([
      ...getLocalRemovedRelatedLinks(),
      ...(local.removedRelatedLinks || []),
      ...cloudRemovedRelatedLinks,
    ]).slice(-MAX_KEPT_DELETED_IDS);
  const addedRelatedLinks = foldTimedEntries([
      ...getLocalAddedRelatedLinks(),
      ...(local.addedRelatedLinks || []),
      ...cloudAddedRelatedLinks,
    ]).slice(-MAX_KEPT_DELETED_IDS);
  const removedCardPlacements = foldTimedEntries([
      ...getLocalRemovedCardPlacements(),
      ...(local.removedCardPlacements || []),
      ...cloudRemovedCardPlacements,
    ]).slice(-MAX_KEPT_DELETED_IDS);
  const addedCardPlacements = foldTimedEntries([
      ...getLocalAddedCardPlacements(),
      ...(local.addedCardPlacements || []),
      ...cloudAddedCardPlacements,
    ]).slice(-MAX_KEPT_DELETED_IDS);

  return {
    version: 4,
    appName: '理科の箱',
    exportedAt: new Date().toISOString(),
    appVersion: '4.0.0',
    tags: Array.from(new Set([...(cloud.tags || []), ...(local.tags || [])])),
    sources: Array.from(new Set([...(cloud.sources || []), ...(local.sources || [])])),
    folders: mergeFolders(local.folders || [], cloud.folders || [], deletedFolderIdSet),
    problems: mergeProblems(local.problems || [], cloud.problems || [], deletedProblemIdSet, deletedChatMessageIdSet, revivedProblemIds),
    crossNotes: mergeCrossNotes(local.crossNotes || [], cloud.crossNotes || [], deletedCrossNoteIdSet, {
      linkedSheets: deletedLinkedSheetIdSet,
      heuristicCards: deletedHeuristicCardIdSet,
      chatMessages: deletedChatMessageIdSet,
      removedRelatedLinks,
      addedRelatedLinks,
      removedCardPlacements,
      addedCardPlacements,
    }),
    triggerCards: mergeTriggerCards(local.triggerCards || [], cloud.triggerCards || [], deletedTriggerCardIdSet),
    solutionThemes: mergeSolutionThemes(local.solutionThemes || [], cloud.solutionThemes || [], deletedSolutionThemeIdSet, {
      chatMessages: deletedChatMessageIdSet,
      removedRelatedLinks,
      addedRelatedLinks,
    }),
    subconsciousMemos: mergeSubconsciousMemos(local.subconsciousMemos || [], cloud.subconsciousMemos || [], deletedSubconsciousMemoIdSet),
    aiPromptData: mergeAiPromptData(local.aiPromptData, cloud.aiPromptData),
    correctionRecords: mergeCorrectionRecords(local.correctionRecords || [], cloud.correctionRecords || [], deletedCorrectionRecordIdSet),
    deletedCrossNoteIds: Array.from(deletedCrossNoteIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedProblemIds: deletedProblemTombstoneEntries.slice(-MAX_KEPT_DELETED_IDS),
    restoredProblemIds: restoredProblemEntries,
    deletedSubconsciousMemoIds: Array.from(deletedSubconsciousMemoIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedCorrectionRecordIds: Array.from(deletedCorrectionRecordIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedTriggerCardIds: Array.from(deletedTriggerCardIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedSolutionThemeIds: Array.from(deletedSolutionThemeIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedFolderIds: Array.from(deletedFolderIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedMistakeRecordIds: Array.from(deletedMistakeRecordIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedSelectedMistakeIds: Array.from(deletedSelectedMistakeIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedSideMemoIds: Array.from(deletedSideMemoIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedLinkedSheetIds: Array.from(deletedLinkedSheetIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedHeuristicCardIds: Array.from(deletedHeuristicCardIdSet).slice(-MAX_KEPT_DELETED_IDS),
    deletedChatMessageIds: Array.from(deletedChatMessageIdSet).slice(-MAX_KEPT_DELETED_IDS),
    removedRelatedLinks,
    addedRelatedLinks,
    removedCardPlacements,
    addedCardPlacements,
    tabOrder:
      (cloud.tabOrderUpdatedAt || '') > (local.tabOrderUpdatedAt || '')
        ? sanitizeTabOrder(cloud.tabOrder)
        : sanitizeTabOrder(local.tabOrder),
    hiddenTabs:
      (cloud.tabOrderUpdatedAt || '') > (local.tabOrderUpdatedAt || '')
        ? sanitizeHiddenTabs(cloud.hiddenTabs)
        : sanitizeHiddenTabs(local.hiddenTabs),
    // 下タブバーの顔ぶれもタブ順と同じ更新時刻で新しい方を採用する。
    // 同時刻はクラウド側を勝たせて決定的にし、端末を行き来するたびに
    // 印が合わず「未同期あり」が復活するピンポンを防ぐ（v230）。
    // 片方が未定義（旧データ）の時はもう片方へフォールバックする。
    bottomBarTabs: sanitizeBottomBarTabs(
      (cloud.tabOrderUpdatedAt || '') >= (local.tabOrderUpdatedAt || '')
        ? cloud.bottomBarTabs ?? local.bottomBarTabs
        : local.bottomBarTabs ?? cloud.bottomBarTabs
    ),
    tabOrderUpdatedAt:
      (cloud.tabOrderUpdatedAt || '') > (local.tabOrderUpdatedAt || '')
        ? cloud.tabOrderUpdatedAt || ''
        : local.tabOrderUpdatedAt || '',
    reviewNewLimit:
      (cloud.tabOrderUpdatedAt || '') > (local.tabOrderUpdatedAt || '')
        ? cloud.reviewNewLimit != null
          ? sanitizeReviewNewLimit(cloud.reviewNewLimit)
          : local.reviewNewLimit
        : local.reviewNewLimit,
    // 「詰まり」イベント履歴はイベントIDの和集合でマージする（重複しない）
    stuckEvents: mergeStuckEvents(local.stuckEvents || [], cloud.stuckEvents || []),
    // 実戦ミス記録は記録IDの和集合でマージし、墓標済みは除外する（削除の伝播）
    mistakeRecords: mergeMistakeRecords(local.mistakeRecords || [], cloud.mistakeRecords || [], deletedMistakeRecordIdSet),
    // 選択式ミス記録も記録IDの和集合でマージし、墓標済みは除外する（削除の伝播）
    selectedMistakes: mergeSelectedMistakes(local.selectedMistakes || [], cloud.selectedMistakes || [], deletedSelectedMistakeIdSet),
    // 付箋メモも記録IDの和集合でマージし、墓標済みは除外する（v211〜）
    sideMemos: mergeSideMemos(local.sideMemos || [], cloud.sideMemos || [], deletedSideMemoIdSet),
    // 判定用パターンはドキュメント1つを importedAt の新しい方で採用する
    mistakePatterns: mergeMistakePatternDocs(local.mistakePatterns ?? null, cloud.mistakePatterns ?? null),
    // 「ミスりそう」判定キャッシュは問題IDごとに judgedAt の新しい方を採用する
    mistakeJudgments: mergeMistakeJudgments(local.mistakeJudgments || [], cloud.mistakeJudgments || []),
    // 演習の途中状態はセクションごとに updatedAt が新しい方を採用する
    // （session: null の新しいセクションが勝てば、終了・破棄が他端末にも伝わる）
    exerciseSessions: mergeExerciseSyncDocs(local.exerciseSessions ?? null, cloud.exerciseSessions ?? null),
    // Muse 巡回の書き込みはエントリ・短評をIDの和集合＋墓標でマージし、
    // パターン一覧と見た印は新しい方を採用する
    musePatrol: mergeMusePatrolDocs(local.musePatrol ?? null, cloud.musePatrol ?? null),
    // 詰まりどころメモは記録IDの和集合＋墓標でマージする
    stuckMemos: mergeStuckMemoDocs(local.stuckMemos ?? null, cloud.stuckMemos ?? null),
    // 自分の復習リストは記録IDの和集合＋墓標でマージする
    ownReview: mergeOwnReviewDocs(local.ownReview ?? null, cloud.ownReview ?? null),
    // 演習の予約ボックスは記録IDの和集合＋墓標でマージする
    exerciseReservations: mergeReservationDocs(
      local.exerciseReservations ?? null,
      cloud.exerciseReservations ?? null
    ),
    // エージェント提案はIDの和集合、審査が進んだ方が勝つ（v368〜）
    agentInbox: mergeAgentInboxDocs(local.agentInbox ?? null, cloud.agentInbox ?? null),
    // タスク箱はIDの和集合、完了が基本勝つ（v368〜）
    agentTasks: mergeAgentTasksDocs(local.agentTasks ?? null, cloud.agentTasks ?? null),
  };
}

// ----------------------------------------------------------------------------
// Correction Media (手書きメモ写真) — separate per-record Gist files
// ----------------------------------------------------------------------------
// 写真は correction_media_<recordId>.json という専用ファイルに分離する。
// - createOrUpdateMultiFileGist はファイル単位の PATCH で送るため、言及しない
//   ファイル（＝メディアファイル）は GitHub 側で変更されない。
// - buildMultiFileGistFiles の孤児削除は LEGACY ファイルと problems_part*.json
//   のみが対象で、メディアファイルは削除対象にならない。
// - assembleMultiFileGist はメディアファイルを無視する（必要な時だけ下の
//   fetchCorrectionMediaFile でオンデマンド取得する）。
// よって通常同期に写真の転送コストは一切乗らない。

/**
 * Uploads one record's compressed memo photos as a single dedicated Gist file.
 * Called ONLY when a correction record is saved — never from the main sync.
 */
export async function uploadCorrectionMediaFile(
  token: string,
  gistId: string,
  recordId: string,
  photos: FilePayload[]
): Promise<{ fileName: string }> {
  const cleanToken = token.trim();
  if (!cleanToken) throw new Error('Gistトークンがありません');
  if (!gistId) throw new Error('Gist IDがありません');
  const fileName = getCorrectionMediaFileName(recordId);
  const res = await syncFetch(`https://api.github.com/gists/${gistId}`, {
    method: 'PATCH',
    headers: { ...getHeaders(cleanToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      files: {
        [fileName]: { content: JSON.stringify({ recordId, photos }) },
      },
    }),
  }, '送信');
  if (!res.ok) {
    const errObj = await res.json().catch(() => ({} as any));
    throw new Error(`写真のクラウド保存に失敗しました (${res.status}): ${(errObj as any).message || res.statusText}`);
  }
  return { fileName };
}

/** 写真専用Gistを新しく作る（v413。既存の送り先が404で見つからない時だけ） */
export async function createCorrectionPhotoGist(token: string): Promise<string> {
  const cleanToken = token.trim();
  const res = await syncFetch('https://api.github.com/gists', {
    method: 'POST',
    headers: { ...getHeaders(cleanToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      description: '理科アプリ 保管庫写真用',
      public: false,
      files: {
        'correction_media__marker.json': {
          content: JSON.stringify({ purpose: 'correction-photos', createdAt: new Date().toISOString() }),
        },
      },
    }),
  }, '送信');
  if (!res.ok) {
    const errObj = await res.json().catch(() => ({} as any));
    throw new Error(`写真用Gistの作成に失敗しました (${res.status}): ${(errObj as any).message || res.statusText}`);
  }
  const data = await res.json();
  if (!data?.id) throw new Error('写真用Gistの作成に失敗しました（IDが返りませんでした）');
  return data.id as string;
}

/**
 * 写真アップロード（v413）。送り先が404（古いIDが残っている等）の時は、
 * Gist一覧を探し直して正しい送り先で1回だけ送り直す。見つからなければ
 * 写真専用Gistを作ってそこへ送る。実際に使ったGist IDを写真用として保存する。
 */
export async function uploadCorrectionMediaWithRecovery(
  token: string,
  gistId: string,
  recordId: string,
  photos: FilePayload[]
): Promise<{ fileName: string; gistId: string; recovered: boolean }> {
  try {
    const result = await uploadCorrectionMediaFile(token, gistId, recordId, photos);
    return { ...result, gistId, recovered: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes('(404)')) throw err;
    const found = await findExistingScienceGist(token);
    const candidate =
      found.gistId && found.gistId !== gistId
        ? found.gistId
        : await createCorrectionPhotoGist(token);
    const result = await uploadCorrectionMediaFile(token, candidate, recordId, photos);
    setStoredPhotoGistId(candidate);
    return { ...result, gistId: candidate, recovered: true };
  }
}

/**
 * Fetches one record's memo photos on demand (when the user expands them).
 * Returns null when the media file does not exist on the Gist.
 */
export async function fetchCorrectionMediaFile(
  token: string,
  gistId: string,
  recordId: string
): Promise<FilePayload[] | null> {
  const cleanToken = token.trim();
  if (!cleanToken || !gistId) return null;
  const meta = await fetchGistMetadata(cleanToken, gistId);
  const fileName = getCorrectionMediaFileName(recordId);
  const file = meta.files?.[fileName];
  if (!file) return null;
  const text = await extractGistFileContent(file);
  if (!text || text.trim().length === 0) return null;
  const parsed = safeJsonParse<any>(text, null);
  const photos = parsed && Array.isArray(parsed.photos) ? parsed.photos : null;
  if (!photos) return null;
  return photos.filter(
    (p: any) => p && typeof p === 'object' && typeof p.data === 'string'
  ) as FilePayload[];
}
