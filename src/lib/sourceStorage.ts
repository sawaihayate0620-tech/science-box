import { MathProblem } from '../types';

export const SOURCES_STORAGE_KEY = 'science_math_sources';

export const DEFAULT_POPULAR_SOURCES: string[] = [
  '東京大学',
  '京都大学',
  '大阪大学',
  '名古屋大学',
  '東北大学',
  '九州大学',
  '北海道大学',
  '東京科学大(東工大)',
  '一橋大学',
  '慶應義塾大学',
  '早稲田大学',
  '神戸大学',
  '筑波大学',
  '駿台全国模試',
  '全統記述模試',
  '東進東大本番レベル模試',
];

export const QUICK_YEARS: string[] = [
  '2025年',
  '2024年',
  '2023年',
  '2022年',
  '2021年',
  '2020年',
];

export const QUICK_CATEGORIES: string[] = [
  '理系',
  '文系',
  '前期',
  '後期',
  '第1問',
  '第2問',
  '第3問',
  '第4問',
  '第5問',
  '第6問',
];

export interface RegisteredSourceStat {
  source: string; // Exact registered string, e.g. "東京大学 2024年 理系"
  baseUniversity: string; // Base university name, e.g. "東京大学"
  count: number;
}

/**
 * Extract all unique registered sources from problems with counts, sorted by frequency
 */
export function getRegisteredSourcesWithStats(problems: MathProblem[] = []): RegisteredSourceStat[] {
  const map = new Map<string, number>();
  for (const p of problems) {
    const u = (p.university || '').trim();
    if (u && u !== '出典未設定' && u !== '出典不明' && u !== '出典未登録') {
      map.set(u, (map.get(u) || 0) + 1);
    }
  }

  return Array.from(map.entries())
    .map(([source, count]) => ({
      source,
      baseUniversity: extractBaseUniversityName(source),
      count,
    }))
    .sort((a, b) => b.count - a.count || a.source.localeCompare(b.source));
}

/**
 * Load stored custom sources from localStorage, automatically merging any sources
 * from currently registered problems so that existing sources are ready to use immediately.
 */
export function getStoredSources(problems: MathProblem[] = []): string[] {
  const resultSources = new Set<string>();

  // 1. FIRST PRIORITY: Sources already used in the actual registered problems!
  for (const p of problems) {
    const u = (p.university || '').trim();
    if (u && u !== '出典未設定' && u !== '出典不明' && u !== '出典未登録') {
      resultSources.add(u);
      const base = extractBaseUniversityName(u);
      if (base) resultSources.add(base);
    }
  }

  // 2. SECOND PRIORITY: Sources saved in localStorage
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = localStorage.getItem(SOURCES_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          for (const s of parsed) {
            if (typeof s === 'string' && s.trim().length > 0) {
              resultSources.add(s.trim());
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('Failed to read sources from localStorage:', err);
  }

  // 3. Fallback: If still empty or minimal, add default popular universities
  if (resultSources.size === 0) {
    for (const d of DEFAULT_POPULAR_SOURCES) {
      resultSources.add(d);
    }
  }

  return Array.from(resultSources);
}

/**
 * Save custom sources to localStorage
 */
export function saveStoredSources(sources: string[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const clean = sources.map(s => s.trim()).filter(s => s.length > 0);
      const unique = Array.from(new Set(clean));
      localStorage.setItem(SOURCES_STORAGE_KEY, JSON.stringify(unique));
    }
  } catch (err) {
    console.warn('Failed to save sources to localStorage:', err);
  }
}

/**
 * Extract all unique non-empty university/source names from the current problems list
 */
export function extractSourcesFromProblems(problems: MathProblem[]): string[] {
  const set = new Set<string>();
  for (const p of problems) {
    const u = (p.university || '').trim();
    if (u && u !== '出典未設定' && u !== '出典不明' && u !== '出典未登録') {
      set.add(u);
    }
  }
  return Array.from(set);
}

/**
 * Get merged unique sources (stored favorites + sources in problems),
 * with base university grouping
 */
export function getMergedSources(problems: MathProblem[] = [], storedSources: string[] = []): string[] {
  const merged = new Set<string>();

  // Add stored favorites first
  for (const s of storedSources) {
    if (s && s.trim()) merged.add(s.trim());
  }

  // Also include base names extracted from registered problems
  for (const p of problems) {
    const raw = (p.university || '').trim();
    if (raw && raw !== '出典未設定' && raw !== '出典不明') {
      // Add exact string if short, or extract university name
      const base = extractBaseUniversityName(raw);
      if (base) merged.add(base);
      merged.add(raw);
    }
  }

  return Array.from(merged).filter(s => s.length > 0);
}

/**
 * Extract base university / exam name from a detailed string like "東京大学 2024年 理系第1問" -> "東京大学"
 */
export function extractBaseUniversityName(sourceStr: string): string {
  if (!sourceStr) return '';
  const trimmed = sourceStr.trim();

  // Match major known universities if found in string
  for (const known of DEFAULT_POPULAR_SOURCES) {
    if (trimmed.includes(known)) {
      return known;
    }
  }

  // Split by whitespace or year patterns
  const tokens = trimmed.split(/[\s　]+/);
  return tokens[0] || trimmed;
}
