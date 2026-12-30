/**
 * 最近の検索（検索履歴の軽い版）。
 *
 * 問題一覧タブと問題解説画面の大きい検索画面の両方で、検索窓の下に
 * チップとして出すための保存・読み込み。最大8件、新しい順、重複なし。
 *
 * 保存先は localStorage のみ（端末ごと）。Gist 同期には入れない:
 * 検索のたびに同期ファイルが変わると、その都度 Gist へ送信が走って
 * API 制限に当たりやすくなるため（並び順など他の軽い設定と同じ扱い）。
 */

export const SEARCH_HISTORY_STORAGE_KEY = 'science_search_history';
export const SEARCH_HISTORY_LIMIT = 8;
export const SEARCH_HISTORY_CHANGED_EVENT = 'shisou-search-history-changed';

const MAX_TERM_LENGTH = 100;

export function sanitizeSearchHistory(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const term = item.trim().slice(0, MAX_TERM_LENGTH);
    if (!term || seen.has(term)) continue;
    seen.add(term);
    result.push(term);
    if (result.length >= SEARCH_HISTORY_LIMIT) break;
  }
  return result;
}

export function loadSearchHistory(): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const saved = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    if (!saved) return [];
    return sanitizeSearchHistory(JSON.parse(saved));
  } catch {
    return [];
  }
}

function saveSearchHistory(history: string[]): void {
  try {
    localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // 保存できなくても検索自体は続ける
  }
  try {
    window.dispatchEvent(new CustomEvent(SEARCH_HISTORY_CHANGED_EVENT));
  } catch {
    // 通知できなくても保存は済んでいる
  }
}

/** 検索が実行されたら先頭に記録する（同じ言葉は先頭へ移動）。記録後の履歴を返す。 */
export function recordSearchTerm(term: string): string[] {
  const trimmed = term.trim().slice(0, MAX_TERM_LENGTH);
  if (!trimmed) return loadSearchHistory();
  const next = [trimmed, ...loadSearchHistory().filter((t) => t !== trimmed)].slice(
    0,
    SEARCH_HISTORY_LIMIT
  );
  saveSearchHistory(next);
  return next;
}

/** 履歴を全部消す。 */
export function clearSearchHistory(): void {
  saveSearchHistory([]);
}
