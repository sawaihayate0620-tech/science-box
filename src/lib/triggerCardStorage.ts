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
export const INITIAL_TRIGGER_CARDS: TriggerCard[] = [
  {
    id: 'tc-sample-1',
    trigger: '2つ以上の変数が動く最大・最小',
    action: '同時に動かすな！まず1文字固定（予選決勝法）。または $= k$ と置いて領域・逆手流。',
    trap: '2変数を同時に動かして混沌に陥る。独立変数か従属変数（制約条件の有無）を見極めずにいきなり微分しようとする。',
    category: '微積分',
    categories: ['微積分'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-2',
    trigger: '正の実数条件（$a, b, c > 0$）＋積が一定または逆数の和',
    action: '微分ではなく真っ先に「相加・相乗平均の大小関係」を疑え！（等号成立条件 $a=b$ を必ず確認）',
    trap: '等号成立条件（$a = b$）の成立確認を怠り、存在しない最小値を答えて大減点される。',
    category: 'その他',
    categories: ['その他'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-3',
    trigger: '$xy$ などの積の項と1次の項が混在する不定方程式',
    action: '無理やり因数分解して $(\\text{式})(\\text{式}) = (\\text{整数})$ の形に持ち込み、約数で有限個に絞り込め！',
    trap: 'そのまま1文字について解いて分数式にしてしまい、整数の離散的な性質を活かせなくなる。',
    category: '整数',
    categories: ['整数'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-4',
    trigger: '試行を $n$ 回繰り返す確率 $P_n$',
    action: '直接計算を捨て、$n$ 回目と $n+1$ 回目の状態遷移図を描いて「確率漸化式」を立てろ！',
    trap: '$n$ 回の全事象を直接数え上げようとして組み合わせの爆発に圧倒される。',
    category: '確率',
    categories: ['確率', '数列'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-5',
    trigger: '結論が「〜でない」「有理数でない」「解をもたない」など否定命題',
    action: '迷わず「背理法」！結論を否定（肯定形）にして仮定と連立し、矛盾を突け！',
    trap: '否定命題のまま直接証明しようとして手がかりが掴めず立ち往生する。',
    category: 'その他',
    categories: ['その他', '整数'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-6',
    trigger: '「すべての実数 $x$ で成立」という全称命題',
    action: 'グラフの配置（軸・判別式・端点）か、「最小値 $\\ge 0$」の最大最小問題へすり替えろ！',
    trap: '特定の $x$（$x=0$ など）を代入しただけの必要条件で満足し、十分性の議論を忘れる。',
    category: 'その他',
    categories: ['その他', '微積分'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-7',
    trigger: '一般項 $a_n$ が直接求まらない数列の極限',
    action: '不等式で上下から挟んで「はさみうちの原理」か、区分求積法を狙え！',
    trap: '求まらない $a_n$ の一般項を求めようと時間を浪費し、挟み込みの不等式評価を作らない。',
    category: '極限',
    categories: ['極限', '数列'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-8',
    trigger: '点 $P$ が直線 $AB$ 上にある',
    action: '$\\vec{OP} = (1-t)\\vec{OA} + t\\vec{OB}$（係数の和が 1）。',
    trap: '共線条件（$\\vec{AP} = k\\vec{AB}$）と内分・外分の混同、基準点（始点）の不統一。',
    category: 'ベクトル',
    categories: ['ベクトル'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-9',
    trigger: '積の形に因数分解できない高次方程式',
    action: '不等式で挟み込んで変数の範囲を有限個に絞り込め！（最高次や絶対値に着目）',
    trap: '無限に解を探そうとやみくもに代入を繰り返し、範囲の限定を行わない。',
    category: '整数',
    categories: ['整数'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'tc-sample-10',
    trigger: '和 $S_n$ と一般項 $a_n$ が混在する漸化式',
    action: '$a_n = S_n - S_{n-1}\\ (n \\ge 2)$ を用いて $S_n$ か $a_n$ のどちらか1方に統一せよ！（$n=1$ の確認を忘れるな）',
    trap: '$n=1$ のときの $a_1 = S_1$ との整合性確認を省略して初期条件を間違える。',
    category: '数列',
    categories: ['数列'],
    mastered: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
];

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
