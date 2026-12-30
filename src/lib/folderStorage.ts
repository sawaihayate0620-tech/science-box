/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ProblemFolder } from '../types';
import { notifySaveFailure } from './saveNotice';

const DB_NAME = 'ScienceFoldersDB';
const DB_VERSION = 1;
const STORE_FOLDERS = 'folders';
const LOCAL_STORAGE_KEY_FOLDERS = 'science_math_problem_folders';
const LOCAL_STORAGE_KEY_INITIALIZED = 'science_folders_initialized';

// Initial default folders for high school / university exam prep
export const INITIAL_FOLDERS: ProblemFolder[] = [
  {
    id: 'folder_hokudai',
    name: '北大理系・二次試験対策',
    color: 'blue',
    description: '北海道大学を中心とした難関国公立の記述対策問題集',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    order: 0,
  },
  {
    id: 'folder_weakness',
    name: '要復習・弱点克服',
    color: 'rose',
    description: '初手で方針が立たなかった問題や要見直しの重要問題',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    order: 1,
  },
  {
    id: 'folder_chemistry',
    name: '化学・反応と計算特訓',
    color: 'emerald',
    description: '頻出の反応計算・物質量・単位処理の問題',
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    order: 2,
  },
];

let dbInstance: IDBDatabase | null = null;

function openFolderDB(): Promise<IDBDatabase> {
  if (dbInstance) {
    return Promise.resolve(dbInstance);
  }

  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB is not supported in this environment.'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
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
      reject(request.error || new Error('Failed to open Folder IndexedDB'));
    };
  });
}

export const LOCAL_STORAGE_KEY_CUSTOM_ORDER = 'science_folders_custom_order';

/**
 * Sort folders by user-defined order index or saved order ID list
 */
export function sortFoldersByOrder(folders: ProblemFolder[]): ProblemFolder[] {
  let savedOrderMap: Map<string, number> | null = null;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const orderRaw = localStorage.getItem(LOCAL_STORAGE_KEY_CUSTOM_ORDER);
      if (orderRaw) {
        const ids: string[] = JSON.parse(orderRaw);
        if (Array.isArray(ids)) {
          savedOrderMap = new Map(ids.map((id, index) => [id, index]));
        }
      }
    } catch {}
  }

  return [...folders].sort((a, b) => {
    if (savedOrderMap) {
      const hasA = savedOrderMap.has(a.id);
      const hasB = savedOrderMap.has(b.id);
      if (hasA && hasB) {
        return savedOrderMap.get(a.id)! - savedOrderMap.get(b.id)!;
      }
      if (hasA) return -1;
      if (hasB) return 1;
    }
    if (typeof a.order === 'number' && typeof b.order === 'number') {
      if (a.order !== b.order) return a.order - b.order;
    }
    if (typeof a.order === 'number') return -1;
    if (typeof b.order === 'number') return 1;

    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

/**
 * Backup/sync folders to localStorage safely
 */
function syncFoldersToLocalStorage(folders: ProblemFolder[]): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    const ordered = folders.map((f, idx) => ({
      ...f,
      order: typeof f.order === 'number' ? f.order : idx,
    }));
    localStorage.setItem(LOCAL_STORAGE_KEY_FOLDERS, JSON.stringify(ordered));
    localStorage.setItem(LOCAL_STORAGE_KEY_CUSTOM_ORDER, JSON.stringify(ordered.map((f) => f.id)));
    localStorage.setItem(LOCAL_STORAGE_KEY_INITIALIZED, 'true');
    return true;
  } catch (e) {
    console.warn('Failed to sync folders to localStorage:', e);
    return false;
  }
}

/**
 * Read folders from localStorage fallback
 */
function readFoldersFromLocalStorage(): ProblemFolder[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY_FOLDERS);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return sortFoldersByOrder(parsed);
    }
  } catch (e) {
    console.warn('Failed to parse folders from localStorage:', e);
  }
  return null;
}

/**
 * Save Folder array to IndexedDB (with localStorage backup mirror)
 */
export async function saveFolders(folders: ProblemFolder[]): Promise<void> {
  const normalized = folders.map((f, idx) => ({ ...f, order: idx }));
  const mirrorOk = syncFoldersToLocalStorage(normalized);

  try {
    const db = await openFolderDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_FOLDERS], 'readwrite');
      const store = tx.objectStore(STORE_FOLDERS);

      const getAllKeysReq = store.getAllKeys();
      getAllKeysReq.onsuccess = () => {
        const existingKeys = new Set((getAllKeysReq.result as string[]) || []);
        const newKeys = new Set(normalized.map(f => f.id));

        for (const oldKey of existingKeys) {
          if (!newKeys.has(oldKey)) {
            store.delete(oldKey);
          }
        }

        for (const f of normalized) {
          store.put(f);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('IndexedDB folders save failed, localStorage used as mirror:', err);
    if (!mirrorOk) {
      // v289: 両方失敗したら無言にせず保存失敗を通知する
      notifySaveFailure('フォルダの保存', async () => {
        await saveFolders(folders);
        return syncFoldersToLocalStorage(normalized);
      });
    }
  }
}

/**
 * Load Folder array from IndexedDB or localStorage
 */
export async function loadFolders(): Promise<ProblemFolder[]> {
  try {
    const db = await openFolderDB();
    const idbFolders = await new Promise<ProblemFolder[]>((resolve, reject) => {
      const tx = db.transaction([STORE_FOLDERS], 'readonly');
      const store = tx.objectStore(STORE_FOLDERS);
      const req = store.getAll();

      req.onsuccess = () => {
        resolve((req.result as ProblemFolder[]) || []);
      };
      req.onerror = () => reject(req.error);
    });

    if (idbFolders && idbFolders.length > 0) {
      const isPurelySampleFolders = idbFolders.every((f) =>
        f.id === 'folder_hokudai' || f.id === 'folder_weakness' || f.id === 'folder_calculus'
      );
      if (isPurelySampleFolders) {
        saveFolders([]).catch(console.error);
        return [];
      }
      // 実フォルダがある環境ではサンプルはゾンビなので読み込み時に取り除く
      const realFolders = idbFolders.filter(
        (f) => f.id !== 'folder_hokudai' && f.id !== 'folder_weakness' && f.id !== 'folder_calculus'
      );
      const sorted = sortFoldersByOrder(realFolders);
      syncFoldersToLocalStorage(sorted);
      return sorted;
    }
  } catch (err) {
    console.warn('IndexedDB folders read failed, checking localStorage fallback:', err);
  }

  // Fallback to localStorage
  const localFolders = readFoldersFromLocalStorage();
  if (localFolders && localFolders.length > 0) {
    const isPurelySampleFolders = localFolders.every((f) =>
      f.id === 'folder_hokudai' || f.id === 'folder_weakness' || f.id === 'folder_calculus'
    );
    if (isPurelySampleFolders) {
      saveFolders([]).catch(console.error);
      return [];
    }
    return sortFoldersByOrder(
      localFolders.filter(
        (f) => f.id !== 'folder_hokudai' && f.id !== 'folder_weakness' && f.id !== 'folder_calculus'
      )
    );
  }

  // First time or empty: start clean
  if (typeof window !== 'undefined' && window.localStorage) {
    localStorage.setItem(LOCAL_STORAGE_KEY_INITIALIZED, 'true');
  }
  return [];
}

/**
 * Folder color configuration with styling classes
 */
export interface FolderColorConfig {
  id: string;
  name: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
  accentBg: string;
  dotColor: string;
  pillColor: string;
}

export const FOLDER_COLORS: Record<string, FolderColorConfig> = {
  blue: {
    id: 'blue',
    name: 'ブルー',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-700',
    badgeBorder: 'border-blue-200',
    accentBg: 'bg-blue-600',
    dotColor: 'bg-blue-500',
    pillColor: 'bg-blue-100 text-blue-800',
  },
  indigo: {
    id: 'indigo',
    name: 'インディゴ',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-700',
    badgeBorder: 'border-indigo-200',
    accentBg: 'bg-indigo-600',
    dotColor: 'bg-indigo-500',
    pillColor: 'bg-indigo-100 text-indigo-800',
  },
  emerald: {
    id: 'emerald',
    name: 'エメラルド',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-700',
    badgeBorder: 'border-emerald-200',
    accentBg: 'bg-emerald-600',
    dotColor: 'bg-emerald-500',
    pillColor: 'bg-emerald-100 text-emerald-800',
  },
  amber: {
    id: 'amber',
    name: 'アンバー',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-800',
    badgeBorder: 'border-amber-200',
    accentBg: 'bg-amber-500',
    dotColor: 'bg-amber-500',
    pillColor: 'bg-amber-100 text-amber-900',
  },
  rose: {
    id: 'rose',
    name: 'ローズ',
    badgeBg: 'bg-rose-50',
    badgeText: 'text-rose-700',
    badgeBorder: 'border-rose-200',
    accentBg: 'bg-rose-500',
    dotColor: 'bg-rose-500',
    pillColor: 'bg-rose-100 text-rose-800',
  },
  purple: {
    id: 'purple',
    name: 'パープル',
    badgeBg: 'bg-purple-50',
    badgeText: 'text-purple-700',
    badgeBorder: 'border-purple-200',
    accentBg: 'bg-purple-600',
    dotColor: 'bg-purple-500',
    pillColor: 'bg-purple-100 text-purple-800',
  },
  sky: {
    id: 'sky',
    name: 'スカイ',
    badgeBg: 'bg-sky-50',
    badgeText: 'text-sky-700',
    badgeBorder: 'border-sky-200',
    accentBg: 'bg-sky-500',
    dotColor: 'bg-sky-500',
    pillColor: 'bg-sky-100 text-sky-800',
  },
  slate: {
    id: 'slate',
    name: 'スレート',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-700',
    badgeBorder: 'border-slate-300',
    accentBg: 'bg-slate-600',
    dotColor: 'bg-slate-500',
    pillColor: 'bg-slate-200 text-slate-800',
  },
};

export function getFolderColorConfig(colorId?: string): FolderColorConfig {
  if (colorId && FOLDER_COLORS[colorId]) {
    return FOLDER_COLORS[colorId];
  }
  return FOLDER_COLORS.blue;
}

export const LAST_USED_IMPORT_FOLDER_KEY = 'science_last_used_import_folder_ids';

/**
 * Retrieve the last selected folder IDs used across Markdown & JSON import modals.
 * Validates against availableFolders so removed folders are automatically excluded.
 */
export function getLastUsedImportFolderIds(availableFolders?: ProblemFolder[]): string[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = localStorage.getItem(LAST_USED_IMPORT_FOLDER_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          if (availableFolders && availableFolders.length > 0) {
            const valid = parsed.filter((id) => typeof id === 'string' && availableFolders.some((f) => f.id === id));
            return valid;
          }
          return parsed.filter((id) => typeof id === 'string');
        }
      }
    }
  } catch (err) {
    console.warn('Failed to get last used import folder ids:', err);
  }
  return [];
}

/**
 * Persist the last selected folder IDs used across Markdown & JSON import modals.
 */
export function saveLastUsedImportFolderIds(folderIds: string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const sanitized = Array.isArray(folderIds)
        ? folderIds.filter((id) => typeof id === 'string' && id.trim().length > 0)
        : [];
      localStorage.setItem(LAST_USED_IMPORT_FOLDER_KEY, JSON.stringify(sanitized));
    }
  } catch (err) {
    console.warn('Failed to save last used import folder ids:', err);
  }
}
