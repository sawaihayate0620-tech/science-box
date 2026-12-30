/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * 📖 Dedicated Storage Layer for Solution Dictionary (典型解法インデックス辞典)
 * Completely isolated from main storage to guarantee 100% data safety.
 * IndexedDB backed for rich content/photo storage with LocalStorage mirror.
 */

import { SolutionTheme } from '../types';
import { composeSolutionMarkdown } from './solutionMarkdownUtils';
import { notifySaveFailure } from './saveNotice';

const DB_NAME = 'ScienceSolutionDictDB';
const DB_VERSION = 1;
const STORE_SOLUTION_THEMES = 'solution_themes';
const STORAGE_KEY_SOLUTION_THEMES = 'science_math_solution_themes_v1';

let dbInstance: IDBDatabase | null = null;

function openSolutionDictDB(): Promise<IDBDatabase> {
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
      if (!db.objectStoreNames.contains(STORE_SOLUTION_THEMES)) {
        db.createObjectStore(STORE_SOLUTION_THEMES, { keyPath: 'id' });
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
      reject(request.error || new Error('Failed to open SolutionDict IndexedDB'));
    };
  });
}

/**
 * Normalizes a SolutionTheme record to ensure full compatibility with CrossProblemNote-like features
 */
export function normalizeSolutionTheme(raw: any): SolutionTheme {
  const title = (raw.title || raw.themeTitle || '無題の解法').trim();
  const themeTitle = raw.themeTitle || title;
  
  let content = typeof raw.content === 'string' ? raw.content : '';
  if (!content) {
    content = composeSolutionMarkdown({
      questionOverview: typeof raw.questionOverview === 'string' ? raw.questionOverview : '',
      algorithmFlow: typeof raw.algorithmFlow === 'string' ? raw.algorithmFlow : '',
      typeBranches: typeof raw.typeBranches === 'string' ? raw.typeBranches : '',
      pointAndTraps: typeof raw.pointAndTraps === 'string' ? raw.pointAndTraps : '',
    });
  }

  const categories = Array.isArray(raw.categories)
    ? raw.categories.filter((c: any) => typeof c === 'string' && c.trim())
    : (raw.category ? [String(raw.category).trim()] : ['全般']);

  return {
    id: String(raw.id || `st_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`),
    title,
    themeTitle,
    content,
    category: raw.category || categories.join(', '),
    categories: categories.length > 0 ? categories : ['全般'],
    attachedFile: raw.attachedFile || null,
    relatedProblemIds: Array.isArray(raw.relatedProblemIds) ? raw.relatedProblemIds : [],
    chatHistory: Array.isArray(raw.chatHistory) ? raw.chatHistory : [],
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
    questionOverview: raw.questionOverview,
    algorithmFlow: raw.algorithmFlow,
    typeBranches: raw.typeBranches,
    pointAndTraps: raw.pointAndTraps,
    // 「今日の復習」のスケジュール。ここで落とすと保存・読み込みのたびに消えてしまう
    reviewState: raw.reviewState,
  };
}

/**
 * Backup/sync to localStorage safely (ignoring quota errors if pictures are large)
 */
function syncToLocalStorage(themes: SolutionTheme[]): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    localStorage.setItem(STORAGE_KEY_SOLUTION_THEMES, JSON.stringify(themes));
    return true;
  } catch {
    return false;
  }
}

/** v289: IndexedDB保存が成功したら全文ミラーを落とす（localStorage上限対策） */
function dropLocalStorageMirror() {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(STORAGE_KEY_SOLUTION_THEMES);
  } catch {
    /* 消せなくても動く */
  }
}

function loadFromLocalStorage(): SolutionTheme[] | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SOLUTION_THEMES);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.map(normalizeSolutionTheme);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Load all solution themes from storage (IndexedDB preferred, LocalStorage fallback).
 */
export async function loadSolutionThemes(): Promise<SolutionTheme[]> {
  try {
    const db = await openSolutionDictDB();
    return new Promise((resolve) => {
      const transaction = db.transaction([STORE_SOLUTION_THEMES], 'readonly');
      const store = transaction.objectStore(STORE_SOLUTION_THEMES);
      const request = store.getAll();

      request.onsuccess = () => {
        const idbData = request.result;
        if (Array.isArray(idbData) && idbData.length > 0) {
          resolve(idbData.map(normalizeSolutionTheme));
        } else {
          // If IndexedDB empty, check localStorage
          const localData = loadFromLocalStorage();
          if (localData && localData.length > 0) {
            // Migrate to IndexedDB
            saveSolutionThemes(localData).catch(console.error);
            resolve(localData);
          } else {
            resolve([]);
          }
        }
      };

      request.onerror = () => {
        const localData = loadFromLocalStorage();
        resolve(localData || []);
      };
    });
  } catch (err) {
    console.warn('Failed to open SolutionDict IndexedDB, falling back to localStorage:', err);
    const localData = loadFromLocalStorage();
    return localData || [];
  }
}

/**
 * Save solution themes list to IndexedDB and mirror to localStorage.
 */
export async function saveSolutionThemes(themes: SolutionTheme[]): Promise<boolean> {
  const normalized = themes.map(normalizeSolutionTheme);

  try {
    const db = await openSolutionDictDB();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction([STORE_SOLUTION_THEMES], 'readwrite');
      const store = transaction.objectStore(STORE_SOLUTION_THEMES);

      store.clear();
      normalized.forEach((theme) => {
        store.put(theme);
      });

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => {
        reject(transaction.error || new Error('Failed to save themes to IndexedDB'));
      };
    });
    // v289: 経験則ノート（v277）と同じ形。成功したら全文ミラーを落とし、
    // localStorage へは IndexedDB 保存に失敗した時の退避としてだけ書く。
    dropLocalStorageMirror();
    return true;
  } catch (err) {
    console.error('Failed to save themes to IndexedDB:', err);
    if (syncToLocalStorage(normalized)) return true;
    notifySaveFailure('解法辞典の保存', () => saveSolutionThemes(themes));
    return false;
  }
}

/**
 * Clear all solution themes from storage.
 */
export async function clearAllSolutionThemes(): Promise<void> {
  if (typeof window !== 'undefined' && window.localStorage) {
    localStorage.removeItem(STORAGE_KEY_SOLUTION_THEMES);
  }
  try {
    const db = await openSolutionDictDB();
    const transaction = db.transaction([STORE_SOLUTION_THEMES], 'readwrite');
    const store = transaction.objectStore(STORE_SOLUTION_THEMES);
    store.clear();
  } catch (err) {
    console.error('Failed to clear solution themes from IndexedDB:', err);
  }
}
