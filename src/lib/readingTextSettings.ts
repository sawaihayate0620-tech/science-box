/**
 * 解説本文・問題文の文字サイズと行間の設定（端末ごと・localStorage）。
 * 同期データには入れない。CSS 変数 --reading-font-size / --reading-line-height
 * として documentElement に反映し、index.css の .explanation-reading-body /
 * .problem-statement-body が参照する。未設定の間は変数を置かず、従来の
 * レスポンシブ既定（スマホ16px / 768px以上17px・行間1.9前後）のまま。
 */
export const READING_FONT_SIZES = [14, 15, 16, 17, 19] as const;
export const READING_LINE_HEIGHTS = [1.6, 1.9, 2.2] as const;

export interface ReadingTextSettings {
  fontSize: number;
  lineHeight: number;
}

export const READING_TEXT_SETTINGS_KEY = 'science_reading_text_settings';

/** 既定の選択位置（未設定時のパネル表示用。スマホ16px・広い画面17px、行間1.9） */
export function defaultReadingTextSettings(viewportWidth: number): ReadingTextSettings {
  return { fontSize: viewportWidth >= 768 ? 17 : 16, lineHeight: 1.9 };
}

/** 保存値の検証: 段階に無い値は既定へ寄せる */
export function normalizeReadingTextSettings(
  raw: unknown,
  viewportWidth: number,
): ReadingTextSettings {
  const fallback = defaultReadingTextSettings(viewportWidth);
  if (!raw || typeof raw !== 'object') return fallback;
  const obj = raw as Record<string, unknown>;
  const fontSize = (READING_FONT_SIZES as readonly number[]).includes(obj.fontSize as number)
    ? (obj.fontSize as number)
    : fallback.fontSize;
  const lineHeight = (READING_LINE_HEIGHTS as readonly number[]).includes(obj.lineHeight as number)
    ? (obj.lineHeight as number)
    : fallback.lineHeight;
  return { fontSize, lineHeight };
}

export function loadReadingTextSettings(): ReadingTextSettings | null {
  try {
    const raw = localStorage.getItem(READING_TEXT_SETTINGS_KEY);
    if (!raw) return null;
    return normalizeReadingTextSettings(JSON.parse(raw), window.innerWidth);
  } catch {
    return null;
  }
}

export function saveReadingTextSettings(settings: ReadingTextSettings): void {
  try {
    localStorage.setItem(READING_TEXT_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // 保存できなくても表示への反映は続ける
  }
}

export function applyReadingTextSettings(settings: ReadingTextSettings | null): void {
  const root = document.documentElement;
  if (!settings) {
    root.style.removeProperty('--reading-font-size');
    root.style.removeProperty('--reading-line-height');
    return;
  }
  root.style.setProperty('--reading-font-size', `${settings.fontSize}px`);
  root.style.setProperty('--reading-line-height', String(settings.lineHeight));
}
