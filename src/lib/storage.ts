/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem } from '../types';
import { diagStart, diagEnd, diagError } from './diagnostics';
import { repairBrokenQuoteText } from './selectionQuoteUtils';

const DB_NAME = 'ScienceMathDB';
const DB_VERSION = 1;
const STORE_PROBLEMS = 'problems';
const STORE_SETTINGS = 'settings';

// Legacy key - used only for one-time migration to IndexedDB
const LOCAL_STORAGE_KEY_PROBLEMS = 'science_math_problems';
const LOCAL_STORAGE_KEY_APP_INITIALIZED = 'science_math_app_initialized';

let dbInstance: IDBDatabase | null = null;

/**
 * Open or upgrade the IndexedDB database
 */
export function openDB(): Promise<IDBDatabase> {
  if (dbInstance) {
    return Promise.resolve(dbInstance);
  }

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onblocked = (event) => {
      diagError('idb_open_blocked', {
        name: 'IndexedDBBlocked',
        message: 'openDB request blocked by open connections in other tabs or windows',
      }, { dbName: DB_NAME, version: DB_VERSION });
    };

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_PROBLEMS)) {
        db.createObjectStore(STORE_PROBLEMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) {
        db.createObjectStore(STORE_SETTINGS, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => {
      dbInstance = request.result;
      dbInstance.onclose = () => {
        dbInstance = null;
      };
      dbInstance.onversionchange = () => {
        dbInstance?.close();
        dbInstance = null;
      };
      resolve(dbInstance);
    };

    request.onerror = () => {
      reject(request.error || new Error('Failed to open IndexedDB'));
    };
  });
}

// In-memory cache of saved problem references to perform true differential persistence
let savedProblemsMap = new Map<string, MathProblem>();

// 保存済みレコードのスナップショット（サニタイズ後の浅い写し＋入れ子の複製）。
// 差分保存のスキップ判定は、updatedAt 等の代表フィールドではなく内容全体の
// 比較で行う。updatedAt を上げない書き換え（例：一括スキャン＆補完が
// strategyAndBreakthrough / metaSolutionRule だけを差し替える変更）を
// 「未変更」と誤判定して保存を省略し、再読み込みで巻き戻る事故を防ぐため。
// v246: 以前は起動時に全問題をJSON化して署名を作っていた（1,787問で実測
// 約240ms）。文字列は参照のまま持つ浅い写しなら約25msで済み、同じ
// オブジェクトをその場で書き換えた変更（入れ子の中身含む）も検出できる。
let savedProblemSnapshots = new Map<string, Record<string, unknown>>();

/** 保存形へのサニタイズ（写真・キャンバスの生データは保存しない） */
function sanitizeProblemForStorage(prob: MathProblem): MathProblem {
  return {
    ...prob,
    problemFile: null,
    insightMemoFile: null,
    // 引用の箇条書き崩れ（マーカーだけの行など）で保存されたメモは保存時に修復する
    insightMemo:
      typeof prob.insightMemo === 'string' ? repairBrokenQuoteText(prob.insightMemo) : prob.insightMemo,
    chatHistory: Array.isArray(prob.chatHistory)
      ? prob.chatHistory.map((c) => (c ? { ...c, attachedFile: null } : c))
      : [],
  };
}

/** 入れ子（配列・オブジェクト）だけ複製する。文字列は不変なので参照のまま。 */
function cloneNestedValue(value: unknown): unknown {
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // 複製できない値はJSON経由に落とす
    }
  }
  return JSON.parse(JSON.stringify(value));
}

/** 保存形のスナップショットを作る（差分判定用。テストからも使う） */
export function createProblemStorageSnapshot(prob: MathProblem): Record<string, unknown> {
  const clean = sanitizeProblemForStorage(prob) as unknown as Record<string, unknown>;
  const snapshot: Record<string, unknown> = {};
  for (const key of Object.keys(clean)) {
    const value = clean[key];
    snapshot[key] = value !== null && typeof value === 'object' ? cloneNestedValue(value) : value;
  }
  return snapshot;
}

/**
 * 現在の問題が保存済みスナップショットと内容一致するか（差分判定用）。
 * undefined の項目は「無い」と同じ扱い（JSON保存でも落ちるため）。
 * 入れ子はJSON文字列で比べる（質疑応答・フォルダ等の小さい項目だけ）。
 */
export function isProblemUnchangedFromSnapshot(
  prob: MathProblem,
  snapshot: Record<string, unknown> | undefined
): boolean {
  if (!snapshot) return false;
  const clean = sanitizeProblemForStorage(prob) as unknown as Record<string, unknown>;
  const keys = new Set([...Object.keys(clean), ...Object.keys(snapshot)]);
  for (const key of keys) {
    const current = clean[key];
    const saved = snapshot[key];
    if (current === saved) continue;
    if (current === undefined || saved === undefined) return false;
    if (
      current !== null &&
      saved !== null &&
      typeof current === 'object' &&
      typeof saved === 'object'
    ) {
      if (JSON.stringify(current) !== JSON.stringify(saved)) return false;
      continue;
    }
    return false;
  }
  return true;
}

/**
 * Update the in-memory saved cache (used on load and direct sync)
 */
export function setCachedSavedProblems(problems: MathProblem[]): void {
  savedProblemsMap.clear();
  savedProblemSnapshots.clear();
  for (const prob of problems) {
    if (prob && prob.id) {
      savedProblemsMap.set(prob.id, prob);
      // キャッシュ実体＝保存済み内容としてスナップショットも記録しておく。
      // これにより次回保存時は「同一オブジェクトだから未変更」という
      // 参照ベースの早期スキップに頼らず、内容比較で差分判定できる
      // （同じオブジェクトをその場で書き換えた変更も検出できる）。
      savedProblemSnapshots.set(prob.id, createProblemStorageSnapshot(prob));
    }
  }
}

/**
 * Execute atomic differential save into IndexedDB:
 * - Reads existing keys to find removed IDs
 * - Deletes only removed IDs
 * - Puts ONLY modified or new problems (skips unchanged objects by reference)
 * - Drastically eliminates thread lock and large structured clone overhead
 */
async function executeSaveToIndexedDB(problems: MathProblem[]): Promise<boolean> {
  const diagId = diagStart('idb_save', { count: problems.length });
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_PROBLEMS], 'readwrite');
      const store = transaction.objectStore(STORE_PROBLEMS);
      // この保存でディスクに着地する内容のスナップショット（コミット成功時に反映）
      const snapshotsThisSave = new Map<string, Record<string, unknown>>();

      transaction.oncomplete = () => {
        // Transaction committed successfully: update in-memory cache to latest references
        savedProblemsMap.clear();
        for (const prob of problems) {
          if (prob && prob.id) {
            savedProblemsMap.set(prob.id, prob);
          }
        }
        savedProblemSnapshots.clear();
        snapshotsThisSave.forEach((snapshot, id) => {
          if (savedProblemsMap.has(id)) {
            savedProblemSnapshots.set(id, snapshot);
          }
        });
        diagEnd(diagId, { success: true, count: problems.length });
        resolve(true);
      };

      transaction.onerror = () => {
        console.error('IndexedDB transaction error:', transaction.error);
        diagError('idb_save', transaction.error || new Error('Transaction failed'), { count: problems.length });
        diagEnd(diagId, { success: false, count: problems.length });
        // 呼び出し側は boolean で成否を受ける契約。reject すると
        // デバウンス側の Promise が永久に解決せず、失敗も伝わらないため、
        // ここでは false で解決する（失敗は呼び出し側が画面表示する）。
        resolve(false);
      };
      transaction.onabort = () => {
        console.error('IndexedDB transaction aborted:', transaction.error);
        diagError('idb_save', transaction.error || new Error('Transaction aborted'), { count: problems.length });
        diagEnd(diagId, { success: false, aborted: true, count: problems.length });
        resolve(false);
      };

      // Differential update to prevent full store clear
      const getKeysReq = store.getAllKeys();

      getKeysReq.onsuccess = () => {
        const existingKeys = (getKeysReq.result as (string | number)[]) || [];
        const newKeys = new Set(problems.map((p) => p.id));

        // 1. Delete records that are no longer present
        for (const key of existingKeys) {
          if (!newKeys.has(key as string)) {
            store.delete(key);
            savedProblemsMap.delete(key as string);
            savedProblemSnapshots.delete(key as string);
          }
        }

        // 2. Differential Put: Only write items whose stored content actually changed.
        //    判断は代表フィールドではなく、サニタイズ後レコード全体と保存済み
        //    スナップショットの内容比較で行う。updatedAt を上げない変更
        //    （突破口・メタ解法だけの書き換え等）も必ず書く。
        const isFreshCache = savedProblemsMap.size === 0 && existingKeys.length > 0;

        for (const prob of problems) {
          if (!prob || !prob.id) continue;
          const snapshot = savedProblemSnapshots.get(prob.id);
          // 参照が同一でも、その場で書き換えられている可能性があるため、
          // 参照ベースの早期スキップはせず、必ず内容比較で判定する。
          // スナップショットが無い（新規・読み込み前保存）場合は必ず書く。
          if (!isFreshCache && snapshot && isProblemUnchangedFromSnapshot(prob, snapshot)) {
            snapshotsThisSave.set(prob.id, snapshot);
            continue;
          }
          // Ensure bulky photo and raw canvas data are abolished
          store.put(sanitizeProblemForStorage(prob));
          snapshotsThisSave.set(prob.id, createProblemStorageSnapshot(prob));
        }
      };

      getKeysReq.onerror = () => {
        // Fallback: put sanitized problems directly
        for (const prob of problems) {
          if (!prob || !prob.id) continue;
          store.put(sanitizeProblemForStorage(prob));
          snapshotsThisSave.set(prob.id, createProblemStorageSnapshot(prob));
        }
      };
    });
  } catch (err) {
    console.error('Failed to execute save to IndexedDB:', err);
    diagError('idb_save', err, { count: problems.length });
    diagEnd(diagId, { success: false, error: true });
    return false;
  }
}

/**
 * Queue/mutex mechanism to serialize writes, debounce rapid bursts, and prevent concurrent transaction collisions
 */
let saveQueuePromise: Promise<boolean> = Promise.resolve(true);
let nextProblemsToSave: MathProblem[] | null = null;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
const DEBOUNCE_DELAY_MS = 150;

/**
 * Flush any pending queued problems to IndexedDB immediately
 */
export async function flushPendingSaves(): Promise<boolean> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (!nextProblemsToSave) return true;

  const toSave = nextProblemsToSave;
  nextProblemsToSave = null;

  saveQueuePromise = saveQueuePromise
    .catch(() => true)
    .then(async () => {
      return await executeSaveToIndexedDB(toSave);
    });

  return saveQueuePromise;
}

// Auto-flush on page unload or visibility change
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    if (nextProblemsToSave) {
      flushPendingSaves().catch(console.error);
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && nextProblemsToSave) {
      flushPendingSaves().catch(console.error);
    }
  });
}

/**
 * Save all problems directly to IndexedDB (single source of truth)
 */
export function saveProblemsToIndexedDB(problems: MathProblem[]): Promise<boolean> {
  return persistProblemsMaster(problems);
}

/**
 * Master persistent save: writes differentially to IndexedDB with 150ms debouncing.
 * Single problem edits, tags, stars, and mastery status updates are written with zero UI stutter.
 */
export function persistProblemsMaster(problems: MathProblem[], immediate = false): Promise<boolean> {
  nextProblemsToSave = problems;

  if (immediate) {
    return flushPendingSaves();
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  return new Promise((resolve) => {
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      // 万一 flush 側が reject しても、この Promise が宙に浮いて
      // 呼び出し側が成否を受け取れなくならないよう false で解決する
      flushPendingSaves().then(resolve, () => resolve(false));
    }, DEBOUNCE_DELAY_MS);
  });
}

/**
 * Load all problems from IndexedDB directly
 */
export async function loadProblemsFromIndexedDB(): Promise<MathProblem[]> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction([STORE_PROBLEMS], 'readonly');
      const store = transaction.objectStore(STORE_PROBLEMS);
      const request = store.getAll();

      request.onsuccess = () => {
        const results = request.result;
        if (Array.isArray(results)) {
          resolve(results as MathProblem[]);
        } else {
          resolve([]);
        }
      };

      request.onerror = () => {
        console.error('IndexedDB read error:', request.error);
        reject(request.error || new Error('IndexedDB read failed'));
      };
    });
  } catch (err) {
    console.error('IndexedDB open/read error:', err);
    return [];
  }
}

/**
 * Check if the application was ever initialized on this browser
 */
export function isAppAlreadyInitialized(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return localStorage.getItem(LOCAL_STORAGE_KEY_APP_INITIALIZED) === 'true';
  } catch {
    return false;
  }
}

/**
 * Mark the application as initialized
 */
export function markAppInitialized(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY_APP_INITIALIZED, 'true');
  } catch {
    // Ignore localStorage errors
  }
}

/**
 * Load legacy problems from localStorage (one-time migration only)
 */
function loadLegacyProblemsFromLocalStorage(): MathProblem[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEY_PROBLEMS);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as MathProblem[];
    }
  } catch (e) {
    console.warn('Failed to parse legacy problems from localStorage:', e);
  }
  return null;
}

/**
 * Clean up legacy localStorage problem cache to free browser storage
 */
function cleanupLegacyLocalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (localStorage.getItem(LOCAL_STORAGE_KEY_PROBLEMS)) {
      localStorage.removeItem(LOCAL_STORAGE_KEY_PROBLEMS);
      console.info('Cleaned up legacy localStorage problem cache to free browser storage.');
    }
  } catch {
    // Ignore error
  }
}

export interface StorageLoadResult {
  problems: MathProblem[];
  isFirstTimeUser: boolean;
}

/**
 * Master persistent load:
 * 1. Reads from IndexedDB (Single Source of Truth)
 * 2. If IndexedDB has 0 problems, checks if legacy localStorage data exists and migrates it
 * 3. Never overwrites user data with sample data on reload
 */
export async function loadProblemsMaster(): Promise<StorageLoadResult> {
  // 1. Load from IndexedDB
  try {
    const idbProblems = await loadProblemsFromIndexedDB();
    if (idbProblems.length > 0) {
      let hadBulkyMedia = false;
      const cleanProblems: MathProblem[] = idbProblems.map((prob) => {
        let probModified = false;
        if (prob.problemFile !== null && prob.problemFile !== undefined) {
          probModified = true;
        }
        if (prob.insightMemoFile !== null && prob.insightMemoFile !== undefined) {
          probModified = true;
        }
        const safeChat = Array.isArray(prob.chatHistory)
          ? prob.chatHistory.map((c) => {
              if (c && (c.attachedFile || (c as any).file)) {
                probModified = true;
                return { ...c, attachedFile: null };
              }
              return c;
            })
          : [];

        if (probModified) {
          hadBulkyMedia = true;
        }

        return {
          ...prob,
          problemFile: null,
          insightMemoFile: null,
          chatHistory: safeChat,
        };
      });

      if (hadBulkyMedia) {
        console.info('[Storage] Stripped remaining bulky canvas/photo files from existing problems to free storage.');
        await executeSaveToIndexedDB(cleanProblems);
      }

      setCachedSavedProblems(cleanProblems);
      markAppInitialized();
      cleanupLegacyLocalStorage();
      return { problems: cleanProblems, isFirstTimeUser: false };
    }
  } catch (err) {
    console.error('Failed to load from IndexedDB:', err);
  }

  // 2. Check for legacy localStorage data to migrate
  const legacyProblems = loadLegacyProblemsFromLocalStorage();
  if (legacyProblems && legacyProblems.length > 0) {
    console.info(`Migrating ${legacyProblems.length} problems from legacy localStorage to IndexedDB...`);
    await executeSaveToIndexedDB(legacyProblems);
    markAppInitialized();
    cleanupLegacyLocalStorage();
    return { problems: legacyProblems, isFirstTimeUser: false };
  }

  // 3. Both are empty. Check if user already used the app previously
  if (isAppAlreadyInitialized()) {
    // Existing user who has 0 problems or cleared them
    return { problems: [], isFirstTimeUser: false };
  }

  // 4. Truly first-time user
  return { problems: [], isFirstTimeUser: true };
}
