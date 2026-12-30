/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { TriggerCard } from '../types';
import { notifySaveFailure } from './saveNotice';

export const TRIGGER_CARD_STORAGE_KEY = 'science_trigger_cards_v1';
// 初期サンプルを出したことがあるかの印（v290）。全削除後の空を
// 「まだ何も無い」と誤認してサンプルを復活させないため。
const TRIGGER_CARD_INITIALIZED_KEY = 'science_trigger_cards_initialized_v1';

function markTriggerCardsInitialized(): void {
  try {
    localStorage.setItem(TRIGGER_CARD_INITIALIZED_KEY, '1');
  } catch {}
}

function triggerCardsInitialized(): boolean {
  try {
    return localStorage.getItem(TRIGGER_CARD_INITIALIZED_KEY) === '1';
  } catch {
    return false;
  }
}
const DB_NAME = 'ScienceTriggerCardsDB';
const STORE_NAME = 'trigger_cards';
const DB_VERSION = 1;

/**
 * Initial Default Sample Trigger Cards (10 Core Math Principles)
 */
// 理科版は中身空で開始する（数学の初期サンプルは入れない）
export const INITIAL_TRIGGER_CARDS: TriggerCard[] = [];

// Helper to open IndexedDB
function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event: any) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Load all trigger cards from localStorage / IndexedDB.
 * 戻り値 null は「本当に初回（保存データも初期化の印も無い）」を表す。
 * 空配列は全削除済みの正しい状態としてそのまま返す（v290）。
 */
export async function loadTriggerCards(): Promise<TriggerCard[] | null> {
  try {
    // 1. Check localStorage first for instant hydration
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = localStorage.getItem(TRIGGER_CARD_STORAGE_KEY);
      if (stored !== null) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          markTriggerCardsInitialized();
          return parsed;
        }
      }
    }

    // 2. Try IndexedDB
    try {
      const db = await openDB();
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      const cards = await new Promise<TriggerCard[]>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });

      if (cards && cards.length > 0) {
        markTriggerCardsInitialized();
        // Sync to localStorage
        try {
          localStorage.setItem(TRIGGER_CARD_STORAGE_KEY, JSON.stringify(cards));
        } catch (_) {}
        return cards;
      }
    } catch (_) {
      // IndexedDB fallback
    }

    // 3. 保存データが無い。初期化の印があれば全削除済みの空、
    // 無ければ本当に初回（呼び出し側が初期サンプルを出す）。
    if (triggerCardsInitialized()) return [];
    return null;
  } catch (err) {
    console.error('Failed to load trigger cards:', err);
    return [];
  }
}

/**
 * Save trigger cards to both localStorage & IndexedDB
 */
export async function saveTriggerCards(cards: TriggerCard[]): Promise<void> {
  markTriggerCardsInitialized();
  let localOk = false;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(TRIGGER_CARD_STORAGE_KEY, JSON.stringify(cards));
      localOk = true;
    }
  } catch (_) {
    // localStorage が満杯でも IndexedDB 側の保存は試みる（v289）
  }

  let idbOk = false;
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
      for (const card of cards) {
        store.put(card);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    idbOk = true;
  } catch (_) {
    // localStorage 側が成功していれば記録は残る
  }

  if (!localOk && !idbOk) {
    // v289: 両方失敗したら無言にせず保存失敗を通知する
    notifySaveFailure('定石カードの保存', async () => {
      await saveTriggerCards(cards);
      try {
        return localStorage.getItem(TRIGGER_CARD_STORAGE_KEY) === JSON.stringify(cards);
      } catch {
        return false;
      }
    });
  }
}

/**
 * Clear all trigger cards from both localStorage & IndexedDB
 */
export async function clearAllTriggerCards(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.removeItem(TRIGGER_CARD_STORAGE_KEY);
    }
    try {
      const db = await openDB();
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.clear();
    } catch (_) {
      // ignore
    }
  } catch (err) {
    console.error('Failed to clear trigger cards:', err);
  }
}
