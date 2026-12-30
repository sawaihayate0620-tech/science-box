/**
 * 自動ローカルバックアップ（世代スナップショット）
 *
 * 目的: 誤操作・取込み事故・同期事故から、端末内で直近の状態へ戻れるようにする。
 *
 * 設計:
 * - 保存先は本体DB（ScienceMathDB）とは別の専用 IndexedDB `ScienceBackupDB`。
 *   Gist には一切送らない（Gist の誤上書きからも独立に守る）。
 * - 中身は手動バックアップ／Gist 同期ペイロードと同等の全コレクション
 *   （buildBackupPayload を再利用）＋添削レコード＋端末内にローカル保持された
 *   添削メディア（localStorage フォールバック分のみ。Gist 側のメディアは
 *   Gist 自体が保管しているため、ダウンロードしてまでは含めない）。
 * - JSZip で DEFLATE 圧縮した Blob を保存する（手動バックアップZIPと同じ方式）。
 * - 世代管理: 最大3世代・合計30MBまで（実データ1世代は圧縮後も約8.6MBあり、
 *   旧上限の5世代・60MBでは本体DBと合わせてSafariの容量上限に当たったため
 *   v228で引き下げ）。新しい世代を書く前に古い世代を落として空きを作る。
 * - 既存コレクション・localStorage キー・Gist 形式には一切変更を加えない。
 *   スナップショットは読み取り専用の複製である。
 */

import {
  BackupDataFormat,
  BackupExtraCollections,
  buildBackupPayload,
  createCompressedBackupZip,
  readFileAsArrayBuffer,
} from './backupUtils';
import { loadQuickKeywords } from './quizUtils';
import {
  CORRECTION_MEDIA_LOCAL_KEY_PREFIX,
  loadLocalCorrectionMedia,
} from './correctionStorage';
import {
  CorrectionRecord,
  CrossProblemNote,
  FilePayload,
  MathProblem,
  ProblemFolder,
  SolutionTheme,
  TriggerCard,
} from '../types';
import { SubconsciousMemo } from '../hooks/useSubconsciousMemos';
import JSZip from 'jszip';

export type AutoBackupReason =
  | '起動時'
  | '一括取込み前'
  | 'データ取込み前'
  | 'Gist受信前'
  | '自動受信前'
  | '復元前'
  | '初期化前'
  | '一括書換前'
  | '解説上書き前'
  | '問題削除前'
  | '問題文修正前'
  | '競合した編集に戻す前'
  | '手動';

/** スナップショット取得に必要な全コレクション（App の最新状態） */
export interface AutoBackupSourceData extends BackupExtraCollections {
  problems: MathProblem[];
  tags: string[];
  folders: ProblemFolder[];
  crossNotes: CrossProblemNote[];
  triggerCards: TriggerCard[];
  solutionThemes: SolutionTheme[];
  subconsciousMemos: SubconsciousMemo[];
  correctionRecords: CorrectionRecord[];
}

/** ZIP 内 JSON の形式（手動バックアップ形式 + 添削まわり + メタ情報） */
export interface AutoBackupPayload extends BackupDataFormat {
  correctionRecords: CorrectionRecord[];
  correctionMediaLocal: Record<string, FilePayload[]>;
  autoBackupReason: string;
  autoBackupCreatedAt: string;
}

/** 世代一覧表示用のメタ情報（Blob 本体を含まない） */
export interface AutoBackupMeta {
  id: string;
  createdAt: string;
  reason: string;
  sizeBytes: number;
  problemCount: number;
  crossNoteCount: number;
}

/** 復元時に App へ渡すデータ（parsed は既存インポート用サニタイザ通過済み） */
export interface AutoBackupRestoreData {
  parsed: BackupDataFormat;
  correctionRecords: CorrectionRecord[];
  correctionMediaLocal: Record<string, FilePayload[]>;
}

interface AutoBackupRecord extends AutoBackupMeta {
  blob: Blob;
}

const BACKUP_DB_NAME = 'ScienceBackupDB';
const BACKUP_DB_VERSION = 1;
const SNAPSHOT_STORE_NAME = 'snapshots';

export const MAX_AUTO_BACKUP_GENERATIONS = 3;
export const MAX_AUTO_BACKUP_TOTAL_BYTES = 30 * 1024 * 1024;
export const STARTUP_SNAPSHOT_INTERVAL_MS = 24 * 60 * 60 * 1000;
/** 自動受信前のスナップショット取得間隔（起動時と同じ24時間に1回まで） */
export const AUTO_PULL_SNAPSHOT_INTERVAL_MS = STARTUP_SNAPSHOT_INTERVAL_MS;
const LAST_SNAPSHOT_AT_STORAGE_KEY = 'science_last_auto_snapshot_at';

// ---------------------------------------------------------------------------
// IndexedDB（専用DB）
// ---------------------------------------------------------------------------

let backupDbPromise: Promise<IDBDatabase> | null = null;

function openBackupDB(): Promise<IDBDatabase> {
  if (backupDbPromise) return backupDbPromise;

  backupDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }
    const request = window.indexedDB.open(BACKUP_DB_NAME, BACKUP_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE_NAME)) {
        db.createObjectStore(SNAPSHOT_STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        backupDbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        backupDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      backupDbPromise = null;
      reject(request.error || new Error('Failed to open backup DB'));
    };
  });

  return backupDbPromise;
}

function idbGetAllRecords(db: IDBDatabase): Promise<AutoBackupRecord[]> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SNAPSHOT_STORE_NAME], 'readonly');
    const req = tx.objectStore(SNAPSHOT_STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result || []) as AutoBackupRecord[]);
    req.onerror = () => reject(req.error || new Error('Failed to read snapshots'));
  });
}

function idbPutRecord(db: IDBDatabase, record: AutoBackupRecord): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SNAPSHOT_STORE_NAME], 'readwrite');
    tx.objectStore(SNAPSHOT_STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save snapshot'));
    tx.onabort = () => reject(tx.error || new Error('Snapshot save aborted'));
  });
}

function idbDeleteRecord(db: IDBDatabase, id: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SNAPSHOT_STORE_NAME], 'readwrite');
    tx.objectStore(SNAPSHOT_STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to delete snapshot'));
  });
}

// ---------------------------------------------------------------------------
// ペイロード構築
// ---------------------------------------------------------------------------

/** 端末内にローカル保持されている添削メディア（フォールバック分）を集める */
function collectLocalCorrectionMedia(): Record<string, FilePayload[]> {
  const result: Record<string, FilePayload[]> = {};
  try {
    const recordIds: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CORRECTION_MEDIA_LOCAL_KEY_PREFIX)) {
        recordIds.push(key.slice(CORRECTION_MEDIA_LOCAL_KEY_PREFIX.length));
      }
    }
    for (const recordId of recordIds) {
      const photos = loadLocalCorrectionMedia(recordId);
      if (photos && photos.length > 0) {
        result[recordId] = photos;
      }
    }
  } catch (err) {
    console.warn('[AutoBackup] Failed to collect local correction media:', err);
  }
  return result;
}

export function buildAutoBackupPayload(
  data: AutoBackupSourceData,
  reason: AutoBackupReason
): AutoBackupPayload {
  const base = buildBackupPayload({
    problems: data.problems,
    tags: data.tags,
    folders: data.folders,
    crossNotes: data.crossNotes,
    triggerCards: data.triggerCards,
    solutionThemes: data.solutionThemes,
    subconsciousMemos: data.subconsciousMemos,
    quickKeywords: loadQuickKeywords(),
    // ミス記録・付箋メモ・復習リスト・巡回ドキュメント等も世代に含める（v290）
    extra: {
      correctionRecords: data.correctionRecords || [],
      stuckEvents: data.stuckEvents,
      mistakeRecords: data.mistakeRecords,
      selectedMistakes: data.selectedMistakes,
      sideMemos: data.sideMemos,
      mistakePatterns: data.mistakePatterns,
      mistakeJudgments: data.mistakeJudgments,
      musePatrol: data.musePatrol,
      stuckMemos: data.stuckMemos,
      ownReview: data.ownReview,
      exerciseReservations: data.exerciseReservations,
      exerciseSessions: data.exerciseSessions,
      agentInbox: data.agentInbox,
      agentTasks: data.agentTasks,
      sources: data.sources,
    },
  });
  return {
    ...base,
    correctionRecords: data.correctionRecords || [],
    correctionMediaLocal: collectLocalCorrectionMedia(),
    autoBackupReason: reason,
    autoBackupCreatedAt: new Date().toISOString(),
  };
}

/** 全コレクションが空ならスナップショットを取る意味がない */
export function isAutoBackupSourceEmpty(data: AutoBackupSourceData): boolean {
  return (
    data.problems.length === 0 &&
    (data.crossNotes?.length ?? 0) === 0 &&
    (data.triggerCards?.length ?? 0) === 0 &&
    (data.solutionThemes?.length ?? 0) === 0 &&
    (data.subconsciousMemos?.length ?? 0) === 0 &&
    (data.correctionRecords?.length ?? 0) === 0 &&
    (data.mistakeRecords?.length ?? 0) === 0 &&
    (data.selectedMistakes?.length ?? 0) === 0 &&
    (data.sideMemos?.length ?? 0) === 0 &&
    (data.stuckEvents?.length ?? 0) === 0 &&
    !data.musePatrol &&
    !data.stuckMemos &&
    !data.ownReview &&
    !data.exerciseReservations
  );
}

// ---------------------------------------------------------------------------
// 世代管理
// ---------------------------------------------------------------------------

/**
 * 新しい1世代（incomingBytes）を書く前に落とす古い世代のIDを決める。
 * 書き終わった時点で「最大世代数・合計上限」の内側に収まるよう、新しい順に
 * 残せる分だけ残し、残りは書く前に消す（書いてから消す旧方式では、容量が
 * いっぱいの端末で新しい世代自体が書けなかった）。新しい世代だけで上限を
 * 超える場合は既存を全部落としてでも最新1世代を残す。
 */
export function planSnapshotPruneBeforeStore(
  existing: Array<Pick<AutoBackupMeta, 'id' | 'createdAt' | 'sizeBytes'>>,
  incomingBytes: number,
  maxGenerations: number = MAX_AUTO_BACKUP_GENERATIONS,
  maxTotalBytes: number = MAX_AUTO_BACKUP_TOTAL_BYTES
): string[] {
  const sorted = [...existing].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const toDelete: string[] = [];
  let keptCount = 0;
  let keptBytes = 0;
  for (const record of sorted) {
    const size = record.sizeBytes || 0;
    const fitsCount = keptCount + 1 < maxGenerations;
    const fitsSize = keptBytes + size + incomingBytes <= maxTotalBytes;
    if (fitsCount && fitsSize) {
      keptCount += 1;
      keptBytes += size;
    } else {
      toDelete.push(record.id);
    }
  }
  return toDelete;
}

/** 自動受信前にスナップショットを取るべきか（直近24時間以内に取っていれば不要） */
export function shouldCaptureAutoPullSnapshot(
  lastSnapshotAtMs: number | null,
  nowMs: number
): boolean {
  if (lastSnapshotAtMs === null || !Number.isFinite(lastSnapshotAtMs)) return true;
  return nowMs - lastSnapshotAtMs >= AUTO_PULL_SNAPSHOT_INTERVAL_MS;
}

function readLastSnapshotAtMs(): number | null {
  try {
    const raw = localStorage.getItem(LAST_SNAPSHOT_AT_STORAGE_KEY);
    if (!raw) return null;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

function rememberLastSnapshotAt(iso: string): void {
  try {
    localStorage.setItem(LAST_SNAPSHOT_AT_STORAGE_KEY, iso);
  } catch {}
}

/** 新しい順に並べ替え、最大世代数と合計サイズ上限を超えた古い世代を削除する */
async function rotateSnapshots(db: IDBDatabase): Promise<void> {
  const records = await idbGetAllRecords(db);
  records.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  let totalBytes = 0;
  const toDelete: AutoBackupRecord[] = [];
  records.forEach((record, index) => {
    totalBytes += record.sizeBytes || 0;
    const overCount = index >= MAX_AUTO_BACKUP_GENERATIONS;
    const overSize = totalBytes > MAX_AUTO_BACKUP_TOTAL_BYTES;
    // 最新の1世代は上限を超えても残す（最低限の復旧点を確保）
    if (index > 0 && (overCount || overSize)) {
      toDelete.push(record);
    }
  });

  for (const record of toDelete) {
    try {
      await idbDeleteRecord(db, record.id);
    } catch (err) {
      console.warn('[AutoBackup] Failed to delete old snapshot:', record.id, err);
    }
  }
}

// ---------------------------------------------------------------------------
// 公開API
// ---------------------------------------------------------------------------

interface PreparedSnapshot {
  reason: AutoBackupReason;
  payload: AutoBackupPayload;
  zipPromise: Promise<{ blob: Blob; filename: string }>;
}

/**
 * スナップショットの「中身」を呼び出し時点の状態で同期的に固定する。
 * ペイロード構築とZIP内JSONの確定はここで終わるため、この後に呼び出し側が
 * データを変更しても、スナップショットは変更前の状態を保持する。
 */
function prepareSnapshot(
  reason: AutoBackupReason,
  data: AutoBackupSourceData
): PreparedSnapshot | null {
  if (isAutoBackupSourceEmpty(data)) return null;
  const payload = buildAutoBackupPayload(data, reason);
  // createCompressedBackupZip は内部で JSON 文字列を同期的に確定してから
  // 非同期の圧縮に進むため、ここで呼び出すことで複製が固定される。
  const zipPromise = createCompressedBackupZip(payload, {
    minify: true,
    filename: 'math_thinking_autobackup.zip',
  });
  // 保存キュー待ちの間に失敗しても unhandled rejection にならないよう保険を掛ける
  // （実際の失敗は storePreparedSnapshot の await で呼び出し側へ伝わる）
  zipPromise.catch(() => {});
  return { reason, payload, zipPromise };
}

/** 固定済みスナップショットを IndexedDB へ書き込み、世代管理まで行う */
async function storePreparedSnapshot(prepared: PreparedSnapshot): Promise<AutoBackupMeta> {
  const { blob } = await prepared.zipPromise;
  const { payload } = prepared;

  const record: AutoBackupRecord = {
    id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: payload.autoBackupCreatedAt,
    reason: prepared.reason,
    sizeBytes: blob.size,
    problemCount: payload.problems.length,
    crossNoteCount: payload.crossNotes?.length ?? 0,
    blob,
  };

  const db = await openBackupDB();
  // 書く前に古い世代を落として空きを作る（容量がいっぱいでも書けるように）
  const existing = await idbGetAllRecords(db);
  const pruneIds = new Set(planSnapshotPruneBeforeStore(existing, record.sizeBytes));
  for (const old of existing) {
    if (!pruneIds.has(old.id)) continue;
    try {
      await idbDeleteRecord(db, old.id);
    } catch (err) {
      console.warn('[AutoBackup] Failed to prune old snapshot:', old.id, err);
    }
  }
  try {
    await idbPutRecord(db, record);
  } catch (err) {
    // それでも容量不足なら、残りの古い世代も落として1回だけ再試行する
    const isQuota =
      (err as any)?.name === 'QuotaExceededError' ||
      /quota/i.test(String((err as any)?.message || err));
    if (!isQuota) throw err;
    for (const old of existing) {
      if (pruneIds.has(old.id)) continue;
      try {
        await idbDeleteRecord(db, old.id);
      } catch {}
    }
    await idbPutRecord(db, record);
  }
  await rotateSnapshots(db);
  rememberLastSnapshotAt(record.createdAt);

  const { blob: _blob, ...meta } = record;
  return meta;
}

/**
 * スナップショットを1世代作成する。
 * ペイロード構築とZIP内のJSON確定は、この関数が呼ばれた時点の状態で
 * 同期的に行われる（呼び出し側がこの直後にデータを変更しても影響しない）。
 */
export async function createAutoSnapshot(
  reason: AutoBackupReason,
  data: AutoBackupSourceData
): Promise<AutoBackupMeta | null> {
  const prepared = prepareSnapshot(reason, data);
  if (!prepared) return null;
  return storePreparedSnapshot(prepared);
}

// 事前スナップショットの保存を直列化するキュー（A3対応）
let preOperationQueue: Promise<unknown> = Promise.resolve();

/**
 * 破壊的操作の直前に呼ぶスナップショット取得（A3対応で作り直し）。
 *
 * 以前は実行中の Promise を共有していたため、破壊的操作が連続すると
 * 2件目の「直前状態」が残らなかった。また失敗は console のみで握り潰され、
 * 操作が無保険に進んでいた。現在は:
 * - 中身は呼び出し時点の状態で同期的に固定する（操作ごとの直前状態が残る）
 * - IndexedDB への保存はキューで直列化する
 * - 失敗したら reject する。呼び出し側は操作を中止し、画面に知らせること
 *   （データが空で取る意味がない場合は null で解決する＝失敗ではない）
 */
export function ensurePreOperationSnapshot(
  reason: AutoBackupReason,
  data: AutoBackupSourceData
): Promise<AutoBackupMeta | null> {
  const prepared = prepareSnapshot(reason, data);
  if (!prepared) return Promise.resolve(null);
  const result = preOperationQueue.then(() => storePreparedSnapshot(prepared));
  // 1件の失敗で後続の保存まで止めない（失敗自体は result 経由で呼び出し側へ）
  preOperationQueue = result.catch(() => {});
  return result;
}

/**
 * 自動受信（端末間直通）の直前スナップショット。
 *
 * 自動受信は合体（記録IDの和集合＋墓標）で守られていて、手動の大きな
 * 操作と違って「受け取る前の状態」へ戻す必要性は低い。毎回1世代取ると
 * 世代を回して手動操作前の復旧点を押し出してしまうため、直近24時間以内に
 * スナップショットがあれば取らない。失敗したら reject するが、呼び出し側は
 * 受信を止めずログだけ残すこと（v227で容量不足の失敗が自動受信を止め、
 * 何も操作していないのに赤い保存失敗通知が出た）。
 */
export async function ensureAutoPullSnapshot(
  data: AutoBackupSourceData
): Promise<AutoBackupMeta | null> {
  if (isAutoBackupSourceEmpty(data)) return null;
  if (!shouldCaptureAutoPullSnapshot(readLastSnapshotAtMs(), Date.now())) {
    return null;
  }
  try {
    return await ensurePreOperationSnapshot('自動受信前', data);
  } catch (err) {
    // 失敗のたびに毎回（2分ごと）重い圧縮を繰り返さないよう試行時刻を残す
    rememberLastSnapshotAt(new Date().toISOString());
    throw err;
  }
}

/**
 * 起動時スナップショット：最後の取得から24時間以上経過（または無し）で、
 * データが空でなければ1世代取る。
 */
export async function ensureStartupSnapshot(
  data: AutoBackupSourceData
): Promise<AutoBackupMeta | null> {
  if (isAutoBackupSourceEmpty(data)) return null;
  const snapshots = await listAutoSnapshots();
  const latest = snapshots[0];
  if (latest) {
    const elapsed = Date.now() - new Date(latest.createdAt).getTime();
    if (Number.isFinite(elapsed) && elapsed < STARTUP_SNAPSHOT_INTERVAL_MS) {
      return null;
    }
  }
  return createAutoSnapshot('起動時', data);
}

/** 世代一覧（新しい順、Blob本体は含まない） */
export async function listAutoSnapshots(): Promise<AutoBackupMeta[]> {
  const db = await openBackupDB();
  const records = await idbGetAllRecords(db);
  return records
    .map(({ blob: _blob, ...meta }) => meta)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** 1世代分のペイロードを読み戻す（復元用） */
export async function loadAutoSnapshotPayload(id: string): Promise<AutoBackupPayload> {
  const db = await openBackupDB();
  const records = await idbGetAllRecords(db);
  const record = records.find((r) => r.id === id);
  if (!record) {
    throw new Error('指定された自動バックアップが見つかりませんでした。');
  }

  const arrayBuffer = await readFileAsArrayBuffer(record.blob);
  const zip = await JSZip.loadAsync(arrayBuffer);

  let jsonEntry: JSZip.JSZipObject | null = null;
  zip.forEach((path, entry) => {
    if (jsonEntry || entry.dir) return;
    const lower = path.toLowerCase();
    if (lower.endsWith('.json') && lower.includes('math_thinking')) {
      jsonEntry = entry;
    }
  });
  if (!jsonEntry) {
    zip.forEach((path, entry) => {
      if (jsonEntry || entry.dir) return;
      if (path.toLowerCase().endsWith('.json')) jsonEntry = entry;
    });
  }
  if (!jsonEntry) {
    throw new Error('自動バックアップ内にデータJSONが見つかりませんでした。');
  }

  const text = await (jsonEntry as JSZip.JSZipObject).async('string');
  const payload = JSON.parse(text) as AutoBackupPayload;
  if (!payload || !Array.isArray(payload.problems)) {
    throw new Error('自動バックアップの形式が不正です。');
  }
  return payload;
}
