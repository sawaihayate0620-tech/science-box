/**
 * 着せ替えテーマ（v387）。
 * 「今のアプリ」（ドット絵・オレンジ）と「シンプル」（線画・白基調・落ち着いた青）を
 * アプリの中で切り替える。選択は端末の localStorage にだけ保存し、同期データには入れない
 * （スマホとiPadで別々に選べる）。後でテーマを足せるよう、値は文字列のまま扱う。
 * 替えてよいのは色の役割の中身・アイコンの画風・角・影だけ（DESIGN.md 9章）。
 */
import { useSyncExternalStore } from 'react';

export type AppTheme = 'pixel' | 'simple';

export const THEME_STORAGE_KEY = 'science-box-theme';
const THEME_EVENT = 'science-box-theme-change';

export const THEME_OPTIONS: { id: AppTheme; label: string; note: string }[] = [
  { id: 'pixel', label: '今のアプリ', note: 'ドット絵・オレンジ' },
  { id: 'simple', label: 'シンプル', note: '線画・白基調・落ち着いた青' },
];

export function isAppTheme(value: unknown): value is AppTheme {
  return value === 'pixel' || value === 'simple';
}

export function loadTheme(): AppTheme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    return isAppTheme(saved) ? saved : 'pixel';
  } catch {
    return 'pixel';
  }
}

export function applyTheme(theme: AppTheme): void {
  document.documentElement.dataset.theme = theme;
}

export function saveTheme(theme: AppTheme): void {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // 保存できなくても切り替え自体は効かせる
  }
  applyTheme(theme);
  window.dispatchEvent(new Event(THEME_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(THEME_EVENT, onChange);
  return () => window.removeEventListener(THEME_EVENT, onChange);
}

/** 現在のテーマ。切り替えると購読している部品が即時再描画される。 */
export function useTheme(): AppTheme {
  return useSyncExternalStore(subscribe, loadTheme, () => 'pixel');
}
