/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem } from '../types';
import { parseProblemFields } from './tagUtils';
import { problemMatchesFolder } from './folderUtils';
import { getMasteryStatus, MasteryFilter } from './masteryUtils';

export interface QuizFilterOptions {
  tag?: string;       // 'すべて' or specific tag like '確率' (legacy single)
  tags?: string[];    // multi-select tags, e.g. ['確率', '微積分']
  tagMatchMode?: 'all' | 'any'; // 'all' (AND: すべて含む) | 'any' (OR: いずれか含む)
  keyword: string;   // search keyword, e.g. '相加相乗'
  onlyWeak: boolean; // only weak / difficult problems
  onlyFavorites?: boolean; // only favorite / bookmark problems
  masteryFilter?: MasteryFilter; // 'all' | 'unattempted' | 'failed' | 'mastered'
  folderId?: string; // 'すべて' | 'uncategorized' | specific folder ID (legacy single)
  folderIds?: string[]; // multi-select folder IDs, e.g. ['folder1', 'uncategorized']
  timerDurationSeconds?: number; // 0 for untimed, or seconds like 10, 30, 60, 120, 180 (3 min), 300 (5 min)
}

export interface QuizTimerPreset {
  seconds: number;
  label: string;
  badge: string;
  description: string;
}

export const QUIZ_TIMER_PRESETS: QuizTimerPreset[] = [
  { seconds: 10, label: '10秒', badge: '超瞬発', description: '大原則・突破口の瞬発想起' },
  { seconds: 30, label: '30秒', badge: '基本', description: '条件整理と初手の方針立て' },
  { seconds: 60, label: '1分', badge: '標準', description: '解法のアプローチと骨組み' },
  { seconds: 120, label: '2分', badge: '実戦', description: '方針の比較検討と検算見通し' },
  { seconds: 180, label: '3分', badge: 'じっくり', description: '初手から概略計算まで組み立て' },
  { seconds: 300, label: '5分', badge: '徹底演習', description: '難関大の記述構成を熟考' },
  { seconds: 0, label: '無制限', badge: 'マイペース', description: 'タイマーなしでじっくり' },
];

export const DEFAULT_QUIZ_DURATION = 10;
export const QUIZ_TIMER_STORAGE_KEY = 'science_math_quiz_duration';

export function loadQuizTimerDuration(): number {
  try {
    const saved = localStorage.getItem(QUIZ_TIMER_STORAGE_KEY);
    if (saved !== null) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed) && parsed >= 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Failed to load quiz timer duration:', e);
  }
  return DEFAULT_QUIZ_DURATION;
}

export function saveQuizTimerDuration(seconds: number): void {
  try {
    localStorage.setItem(QUIZ_TIMER_STORAGE_KEY, seconds.toString());
  } catch (e) {
    console.error('Failed to save quiz timer duration:', e);
  }
}

export function formatTimeDigital(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatTimeShort(seconds: number): string {
  if (seconds <= 0) return '0秒';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}秒`;
  if (s === 0) return `${m}分`;
  return `${m}分${s}秒`;
}

export const DEFAULT_QUIZ_FILTER_OPTIONS: QuizFilterOptions = {
  tag: 'すべて',
  tags: [],
  tagMatchMode: 'all',
  keyword: '',
  onlyWeak: false,
  onlyFavorites: false,
  masteryFilter: 'all',
  folderId: 'すべて',
  folderIds: [],
  timerDurationSeconds: 10,
};

export const DEFAULT_QUICK_KEYWORDS: string[] = [
  '対称性',
  '相加相乗',
  '漸化式',
  '余事象',
  '極限',
  '背理法',
  '整数問題',
  'ベクトル',
  '京大',
  '東大',
];

const QUICK_KEYWORDS_STORAGE_KEY = 'science_math_quick_keywords';

export function loadQuickKeywords(): string[] {
  try {
    const saved = localStorage.getItem(QUICK_KEYWORDS_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.filter((k): k is string => typeof k === 'string' && k.trim().length > 0);
      }
    }
  } catch (e) {
    console.error('Failed to load quick keywords:', e);
  }
  return DEFAULT_QUICK_KEYWORDS;
}

export function saveQuickKeywords(keywords: string[]): void {
  try {
    localStorage.setItem(QUICK_KEYWORDS_STORAGE_KEY, JSON.stringify(keywords));
  } catch (e) {
    console.error('Failed to save quick keywords:', e);
  }
}

/**
 * Filter problems that are valid quiz candidates according to the given QuizFilterOptions.
 */
export function filterQuizCandidates(
  problems: MathProblem[],
  filter: QuizFilterOptions
): MathProblem[] {
  const normKeyword = (filter.keyword || '').trim().normalize('NFKC').toLowerCase();
  const selectedTags = filter.tags && filter.tags.length > 0
    ? filter.tags.filter(t => t !== 'すべて')
    : (filter.tag && filter.tag !== 'すべて' ? [filter.tag] : []);
  const onlyWeak = !!filter.onlyWeak;
  const selectedFolderIds = filter.folderIds && filter.folderIds.length > 0
    ? filter.folderIds.filter(f => f !== 'すべて')
    : (filter.folderId && filter.folderId !== 'すべて' ? [filter.folderId] : []);

  const keywordTokens = normKeyword.split(/\s+/).filter(Boolean);

  return problems.filter((prob) => {
    // Must have at least some content (analysis result, breakthrough point, or problem text)
    const hasContent = !!(prob.analysisResult || prob.breakthroughPoint || prob.problemText);
    if (!hasContent) return false;

    // 1. Mastery & Weak & Favorite filter
    if (filter.onlyFavorites && !prob.isFavorite) {
      return false;
    }

    if (filter.masteryFilter && filter.masteryFilter !== 'all') {
      if (getMasteryStatus(prob) !== filter.masteryFilter) {
        return false;
      }
    } else if (onlyWeak && !prob.isWeak) {
      return false;
    }

    // 2. Tag filter (AND / OR matching)
    if (selectedTags.length > 0) {
      const parsedFields = parseProblemFields(prob.field);
      const isMatch = filter.tagMatchMode === 'any'
        ? selectedTags.some(t => parsedFields.includes(t))
        : selectedTags.every(t => parsedFields.includes(t)); // Default: AND (すべて一致)
      if (!isMatch) {
        return false;
      }
    }

    // 3. Keyword filter
    if (keywordTokens.length > 0) {
      const searchable = [
        prob.university,
        prob.field,
        prob.title,
        prob.problemText,
        prob.analysisResult,
        prob.breakthroughPoint,
        prob.insightMemo,
        ...(prob.chatHistory || []).map((c) => c.text),
      ]
        .filter(Boolean)
        .join(' ')
        .normalize('NFKC')
        .toLowerCase();

      const matchesAllTokens = keywordTokens.every((tok) => searchable.includes(tok));
      if (!matchesAllTokens) {
        return false;
      }
    }

    // 4. Folder filter (OR matching if multiple folders selected)
    if (selectedFolderIds.length > 0) {
      const matchesAnyFolder = selectedFolderIds.some(fId => problemMatchesFolder(prob, fId));
      if (!matchesAnyFolder) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Formats a clean human-readable summary badge string for current quiz conditions.
 */
export function formatQuizFilterLabel(filter: QuizFilterOptions, count: number): string {
  const parts: string[] = [];

  const selectedTags = filter.tags && filter.tags.length > 0
    ? filter.tags.filter(t => t !== 'すべて')
    : (filter.tag && filter.tag !== 'すべて' ? [filter.tag] : []);

  if (selectedTags.length > 0) {
    const modeSeparator = filter.tagMatchMode === 'any' ? ' OR ' : ' AND ';
    parts.push(`分野: ${selectedTags.join(modeSeparator)}`);
  }

  const selectedFolderIds = filter.folderIds && filter.folderIds.length > 0
    ? filter.folderIds.filter(f => f !== 'すべて')
    : (filter.folderId && filter.folderId !== 'すべて' ? [filter.folderId] : []);

  if (selectedFolderIds.length > 0) {
    parts.push(`フォルダ: ${selectedFolderIds.length}個指定`);
  }

  if (filter.keyword && filter.keyword.trim()) {
    parts.push(`「${filter.keyword.trim()}」`);
  }

  if (filter.onlyFavorites) {
    parts.push(`❤️お気に入り`);
  }

  if (filter.masteryFilter === 'failed' || filter.onlyWeak) {
    parts.push(`✕要復習`);
  } else if (filter.masteryFilter === 'unattempted') {
    parts.push(`−未挑戦`);
  } else if (filter.masteryFilter === 'mastered') {
    parts.push(`〇できた`);
  }

  if (parts.length === 0) {
    return `全ジャンル（対象: ${count}問）`;
  }

  return `${parts.join(' / ')}（対象: ${count}問）`;
}
