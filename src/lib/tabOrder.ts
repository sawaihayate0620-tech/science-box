/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * ヘッダーのタブバーの並び順（ユーザー設定）。
 *
 * - 既定の並びは DEFAULT_TAB_ORDER。ユーザーがデータ管理モーダルで
 *   並び替えた順序を localStorage に保存し、Gist の ui_settings.json にも
 *   同期して iPhone / iPad で同じ並びにする。
 * - 同期の競合解決は「更新時刻が新しい方を採用」の単純ルール。
 * - 未知のIDは捨て、未知のタブ（将来追加分）は既定順の位置に補完する。
 */

export const TAB_ORDER_STORAGE_KEY = 'science_tab_order';
export const TAB_ORDER_UPDATED_AT_STORAGE_KEY = 'science_tab_order_updated_at';

export const DEFAULT_TAB_ORDER: string[] = [
  'problems',
  'catalog',
  'review',
  'memoExercise',
  'crossNotes',
  'myRules',
  'metaRules',
  'principles',
  'solutionDict',
  'vault',
  'museNote',
  'triggerCards',
  'subconsciousMemo',
];

/**
 * 統合で廃止した旧タブIDの移行先（本番セット→演習タブの本番モード、
 * 本番保管庫→保管庫タブの本番モード）。保存済みの並び順・非表示・下タブ設定に
 * 旧IDが残っていたら、読み込み時に移行先へ置き換える（重複は検証側で除く）。
 */
export const LEGACY_TAB_ID_MAP: Record<string, string> = {
  examSet: 'memoExercise',
  examVault: 'vault',
};

export function mapLegacyTabId(id: string): string {
  return LEGACY_TAB_ID_MAP[id] ?? id;
}

/** アプリのタブID（'home' は並び順の対象外の独立タブ） */
export type AppTab =
  | 'home'
  | 'problems'
  | 'catalog'
  | 'review'
  | 'principles'
  | 'myRules'
  | 'crossNotes'
  | 'triggerCards'
  | 'solutionDict'
  | 'subconsciousMemo'
  | 'metaRules'
  | 'memoExercise'
  | 'examSet'
  | 'examVault'
  | 'vault'
  | 'museNote';

/** 下タブバーの既定の顔ぶれ（v145〜v160は固定表示だった。v161からユーザーが選ぶ） */
export const BOTTOM_BAR_TAB_IDS: AppTab[] = ['home', 'review', 'catalog', 'problems', 'memoExercise'];

export const TAB_LABELS: Record<string, string> = {
  problems: '問題解説',
  catalog: '問題一覧',
  review: '今日の復習',
  myRules: 'マイルール',
  crossNotes: '経験則ノート',
  memoExercise: '演習',
  vault: '保管庫',
  museNote: 'Muse',
  metaRules: 'メタ解法',
  principles: '定石カード集',
  triggerCards: '単語帳',
  solutionDict: '解法メモ',
  subconsciousMemo: '刷り込みメモ',
};

/** 並び順を検証・補完する。未知IDを除き、不足分は既定順で後ろに補う。
 * 「問題解説」(problems) はデータ管理への入り口を含むため、常に先頭に固定する。 */
export const PINNED_TAB_ID = 'problems';

export function sanitizeTabOrder(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>([PINNED_TAB_ID]);
  const result: string[] = [PINNED_TAB_ID];
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      const id = mapLegacyTabId(rawId);
      if (id !== PINNED_TAB_ID && known.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  for (const id of DEFAULT_TAB_ORDER) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

/** 既定で非表示のタブ（従来コードで隠していた2つ） */
export const DEFAULT_HIDDEN_TABS: string[] = ['triggerCards', 'subconsciousMemo'];
export const HIDDEN_TABS_STORAGE_KEY = 'science_hidden_tabs';

/** 非表示タブ一覧を検証する。固定タブは絶対に隠せない */
export function sanitizeHiddenTabs(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      const id = mapLegacyTabId(rawId);
      if (id !== PINNED_TAB_ID && known.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }
  return result;
}

export function loadHiddenTabs(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_TABS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_HIDDEN_TABS];
    return sanitizeHiddenTabs(JSON.parse(raw));
  } catch {
    return [...DEFAULT_HIDDEN_TABS];
  }
}

export function saveHiddenTabs(hidden: string[]): void {
  try {
    localStorage.setItem(HIDDEN_TABS_STORAGE_KEY, JSON.stringify(sanitizeHiddenTabs(hidden)));
  } catch {
    /* storage unavailable */
  }
}

export const BOTTOM_BAR_TABS_STORAGE_KEY = 'science_bottom_bar_tabs';
/** 下タブバーに出せるタブの上限（ホーム＋その他を除く。これ以上はボタンが小さくなりすぎる） */
export const MAX_BOTTOM_BAR_TABS = 5;
/** 既定の下タブバーの顔ぶれ（v160までの固定表示と同じ並び） */
export const DEFAULT_BOTTOM_BAR_TABS: string[] = ['review', 'catalog', 'problems', 'memoExercise'];

/** 下タブバーに出すタブ一覧を検証する（未知ID・重複を除き、上限で切る。並びは保存した順） */
export function sanitizeBottomBarTabs(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      const id = mapLegacyTabId(rawId);
      if (known.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
        if (result.length >= MAX_BOTTOM_BAR_TABS) break;
      }
    }
  }
  return result;
}

export function loadBottomBarTabs(): string[] {
  try {
    const raw = localStorage.getItem(BOTTOM_BAR_TABS_STORAGE_KEY);
    if (!raw) return [...DEFAULT_BOTTOM_BAR_TABS];
    return sanitizeBottomBarTabs(JSON.parse(raw));
  } catch {
    return [...DEFAULT_BOTTOM_BAR_TABS];
  }
}

export function saveBottomBarTabs(tabs: string[]): void {
  try {
    localStorage.setItem(BOTTOM_BAR_TABS_STORAGE_KEY, JSON.stringify(sanitizeBottomBarTabs(tabs)));
  } catch {
    /* storage unavailable */
  }
}

export function loadTabOrder(): string[] {
  try {
    const raw = localStorage.getItem(TAB_ORDER_STORAGE_KEY);
    if (!raw) return [...DEFAULT_TAB_ORDER];
    return sanitizeTabOrder(JSON.parse(raw));
  } catch {
    return [...DEFAULT_TAB_ORDER];
  }
}

export function loadTabOrderUpdatedAt(): string {
  try {
    return localStorage.getItem(TAB_ORDER_UPDATED_AT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveTabOrder(order: string[], updatedAt: string): void {
  try {
    localStorage.setItem(TAB_ORDER_STORAGE_KEY, JSON.stringify(sanitizeTabOrder(order)));
    localStorage.setItem(TAB_ORDER_UPDATED_AT_STORAGE_KEY, updatedAt);
  } catch {
    /* storage unavailable */
  }
}
