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

/** 理科版の主タブは4つだけ（v26）。数学アプリに寄せ、問題一覧と今日のおすすめ問題を前面に出す。 */
export const PRIMARY_TAB_ORDER: string[] = ['materials', 'today', 'candidates', 'vault'];
export const DEFAULT_TAB_ORDER: string[] = [...PRIMARY_TAB_ORDER];

/**
 * 旧13タブの移行先。画面部品の内部IDは残し、保存済みの並び順・下タブ設定だけを
 * 主タブへ寄せる。旧ホーム・問題一覧・解説は問題一覧、旧「今日の復習」は今日のおすすめ、ノート類・演習は問題一覧側の補助へ寄せる。
 */
export const LEGACY_TAB_ID_MAP: Record<string, string> = {
  home: 'materials',
  problems: 'materials',
  catalog: 'materials',
  review: 'today',
  notes: 'materials',
  memoExercise: 'materials',
  examSet: 'materials',
  crossNotes: 'materials',
  myRules: 'materials',
  metaRules: 'materials',
  principles: 'materials',
  solutionDict: 'materials',
  triggerCards: 'materials',
  subconsciousMemo: 'materials',
  museNote: 'materials',
  examVault: 'vault',
};

export function mapLegacyTabId(id: string): string {
  return LEGACY_TAB_ID_MAP[id] ?? id;
}

/**
 * 設定の移行用（v26）。旧ホームは問題一覧へ、旧復習は今日のおすすめへ、旧ノート類は問題一覧側の補助へ寄せる。
 * 内部画面ID自体は残すので、素材側の入口から中身には届く。
 */
function mapTabIdForSettings(id: string, _legacyContext?: boolean): string {
  return mapLegacyTabId(id);
}
function hasLegacyOnlyTab(raw: unknown): boolean {
  return Array.isArray(raw) && raw.some((id) => typeof id === 'string' && id in LEGACY_TAB_ID_MAP);
}

/** 主タブID。内部画面IDも AppTab に残し、既存画面を壊さず主タブへ畳む。 */
export type PrimaryTab = 'today' | 'candidates' | 'materials' | 'vault';
export type AppTab =
  | PrimaryTab
  | 'home'
  | 'review'
  | 'notes'
  | 'problems'
  | 'catalog'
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
  | 'museNote';

/** 内部画面IDから主タブを引く（下タブの点灯用）。 */
export function primaryTabFor(tab: string): PrimaryTab {
  if (tab === 'today' || tab === 'candidates' || tab === 'materials' || tab === 'vault') return tab;
  const mapped = mapLegacyTabId(tab);
  return (mapped === 'today' || mapped === 'candidates' || mapped === 'materials' || mapped === 'vault'
    ? mapped : 'today') as PrimaryTab;
}

export const BOTTOM_BAR_TAB_IDS: AppTab[] = ['materials', 'today', 'candidates', 'vault'];

export const TAB_LABELS: Record<string, string> = {
  home: 'ホーム',
  today: '今日のおすすめ',
  candidates: '候補箱',
  materials: '問題一覧',
  review: '復習',
  notes: 'ノート',
  vault: '保管庫',
  // 内部画面名（ノート内切替・戻る表示用）
  problems: '問題・解説',
  catalog: '問題一覧',
  myRules: 'マイルール',
  crossNotes: '型メモ',
  memoExercise: '演習',
  museNote: 'Muse',
  metaRules: '読み方の型',
  principles: '用語・図の型',
  triggerCards: '単語帳',
  solutionDict: '手順メモ',
  subconsciousMemo: '刷り込みメモ',
};

/** 並び順を検証・補完する。未知IDを除き、不足分は既定順で後ろに補う。
 * 問題一覧は隠せない固定タブ。並び自体は保存順を保つ。 */
export const PINNED_TAB_ID = 'materials';

export function sanitizeTabOrder(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      const id = mapTabIdForSettings(rawId, hasLegacyOnlyTab(raw));
      if (known.has(id) && !seen.has(id)) {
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
export const DEFAULT_HIDDEN_TABS: string[] = [];
export const HIDDEN_TABS_STORAGE_KEY = 'science_hidden_tabs';

/** 非表示タブ一覧を検証する。固定タブは絶対に隠せない */
export function sanitizeHiddenTabs(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      // 旧タブの非表示（単語帳など）で主タブ全体を消さない。主タブIDだけ受ける。
      if (rawId !== PINNED_TAB_ID && known.has(rawId) && !seen.has(rawId)) {
        seen.add(rawId);
        result.push(rawId);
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
export const MAX_BOTTOM_BAR_TABS = 4;
/** 既定の下タブバーの顔ぶれ（v160までの固定表示と同じ並び） */
export const DEFAULT_BOTTOM_BAR_TABS: string[] = ['materials', 'today', 'candidates', 'vault'];

/** 下タブバーに出すタブ一覧を検証する（未知ID・重複を除き、上限で切る。並びは保存した順） */
export function sanitizeBottomBarTabs(raw: unknown): string[] {
  const known = new Set(DEFAULT_TAB_ORDER);
  const seen = new Set<string>();
  const result: string[] = [];
  let sawLegacy = false;
  if (Array.isArray(raw)) {
    for (const rawId of raw) {
      if (typeof rawId !== 'string') continue;
      if (rawId in LEGACY_TAB_ID_MAP) sawLegacy = true;
      const id = mapTabIdForSettings(rawId, hasLegacyOnlyTab(raw));
      if (known.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
        if (result.length >= MAX_BOTTOM_BAR_TABS) break;
      }
    }
  }
  // 旧設定からの移行時は、畳んで空いた枠へ新しい主タブを補う。
  if (sawLegacy) {
    for (const id of DEFAULT_BOTTOM_BAR_TABS) {
      if (!seen.has(id) && result.length < MAX_BOTTOM_BAR_TABS) {
        seen.add(id);
        result.push(id);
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
