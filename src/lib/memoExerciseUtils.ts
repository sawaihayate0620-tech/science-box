/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem } from '../types';
import { parseProblemFields } from './tagUtils';
import { problemMatchesFolder } from './folderUtils';
import { getMasteryStatus, MasteryFilter } from './masteryUtils';
import { extractEffectiveProblemText } from './problemUtils';
import { MemoExerciseLotteryMode, HOKUDAI_CATEGORY_WEIGHT_DEFAULTS } from './memoExerciseStorage';
import { sortReservationItems, type ExerciseReservationItem } from './exerciseReservations';

export type MemoDoneFilterMode = 'all' | 'memoDone' | 'unmemo';

export interface MemoExerciseFilterOptions {
  keyword: string;
  tags: string[];
  tagMatchMode: 'all' | 'any';
  folderIds: string[];
  masteryFilter: MasteryFilter;
  onlyWeak: boolean;
  onlyFavorites: boolean;
  memoFilter: MemoDoneFilterMode; // 1. すべて ('all'), 2. メモ済みのみ ('memoDone'), 3. 未メモのみ ('unmemo')
  excludeMemoDone?: boolean; // backwards compatibility fallback
}

export const DEFAULT_MEMO_EXERCISE_FILTER: MemoExerciseFilterOptions = {
  keyword: '',
  tags: [],
  tagMatchMode: 'all',
  folderIds: [],
  masteryFilter: 'all',
  onlyWeak: false,
  onlyFavorites: false,
  memoFilter: 'all',
  excludeMemoDone: false,
};

export function formatTimerDigital(seconds: number): string {
  if (seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

export interface MemoExerciseSession {
  id: string;
  createdAt: string;
  isConfirmed: boolean;
  problemIds: string[];
  excludedProblemIds: string[];
  filterSnapshot: MemoExerciseFilterOptions;
}

/**
 * Filter problems that are valid candidates for the 15/20 min memo exercise.
 */
export function filterMemoExerciseCandidates(
  problems: MathProblem[],
  filter: MemoExerciseFilterOptions,
  // メモ演習の添削履歴に含まれる問題IDの集合（v324: メモ済みの判定はこれだけ）
  memoCorrectionProblemIds: Set<string>
): MathProblem[] {
  const normKeyword = (filter.keyword || '').trim().normalize('NFKC').toLowerCase();
  const keywordTokens = normKeyword.split(/\s+/).filter(Boolean);
  const selectedTags = (filter.tags || []).filter((t) => t !== 'すべて');
  const selectedFolderIds = (filter.folderIds || []).filter((f) => f !== 'すべて');

  return problems.filter((prob) => {
    // Must have at least some problem text or content
    const hasContent = !!(prob.problemText || prob.analysisResult || prob.breakthroughPoint);
    if (!hasContent) return false;

    // 1. メモ済み絞り込み (3 choices: 'all' | 'memoDone' | 'unmemo')。
    //    メモ済み = メモ演習の添削履歴にその問題が含まれていること（v324）
    const effectiveMemoFilter: MemoDoneFilterMode =
      filter.memoFilter || (filter.excludeMemoDone ? 'unmemo' : 'all');

    if (effectiveMemoFilter === 'memoDone' && !memoCorrectionProblemIds.has(prob.id)) {
      return false;
    }
    if (effectiveMemoFilter === 'unmemo' && memoCorrectionProblemIds.has(prob.id)) {
      return false;
    }

    // 2. Favorite filter
    if (filter.onlyFavorites && !prob.isFavorite) {
      return false;
    }

    // 3. Mastery status & Weak filter
    if (filter.masteryFilter && filter.masteryFilter !== 'all') {
      if (getMasteryStatus(prob) !== filter.masteryFilter) {
        return false;
      }
    } else if (filter.onlyWeak && !prob.isWeak) {
      return false;
    }

    // 4. Tag / Field filter (AND / OR)
    if (selectedTags.length > 0) {
      const parsedFields = parseProblemFields(prob.field);
      const isMatch =
        filter.tagMatchMode === 'any'
          ? selectedTags.some((t) => parsedFields.includes(t))
          : selectedTags.every((t) => parsedFields.includes(t));
      if (!isMatch) return false;
    }

    // 5. Keyword filter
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
      if (!matchesAllTokens) return false;
    }

    // 6. Folder filter (OR across selected folders)
    if (selectedFolderIds.length > 0) {
      const matchesAnyFolder = selectedFolderIds.some((fId) => problemMatchesFolder(prob, fId));
      if (!matchesAnyFolder) return false;
    }

    return true;
  });
}

/**
 * Shuffle an array using Fisher-Yates algorithm.
 */
export function shuffleArray<T>(array: T[], rng: () => number = Math.random): T[] {
  const copy = [...array];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * 予約ボックスから再抽選へ入れる問題を選ぶ（v232でランダム化、
 * v334で優先順位対応・本人決定「順位は押す順番で決めたい」）。
 * 順位付きは1番から順に先に入れ、残り枠は順位なしの中から
 * ランダムに埋める。今の条件に合う予約だけが対象。
 * 返した問題は呼び出し側で予約ボックスから消費する（従来通り）。
 */
export function pickReservedProblemsRandomly(
  reservationItems: ExerciseReservationItem[],
  candidateProblems: MathProblem[],
  limit: number = 5,
  rng: () => number = Math.random
): MathProblem[] {
  const candidateById = new Map(candidateProblems.map((p) => [p.id, p]));
  const sorted = sortReservationItems(reservationItems);
  const ranked: MathProblem[] = [];
  const unranked: MathProblem[] = [];
  for (const it of sorted) {
    const prob = candidateById.get(it.problemId);
    if (!prob) continue;
    if (typeof it.priority === 'number' && it.priority >= 1) ranked.push(prob);
    else unranked.push(prob);
  }
  return [...ranked, ...shuffleArray(unranked, rng)].slice(0, limit);
}

/**
 * 1問入れ替えで予約ボックスから入れる問題IDを選ぶ（v232、v334で優先順位対応）。
 * まだセットに入っておらず、実在する問題だけが対象。条件適合は見ない
 * （v179以来の範囲を変えない）。対象が無ければ null。
 */
export function pickReservedProblemIdForSwap(
  reservationItems: ExerciseReservationItem[],
  selectedProblemIds: string[],
  problems: MathProblem[],
  rng: () => number = Math.random
): string | null {
  const problemIds = new Set(problems.map((p) => p.id));
  const selected = new Set(selectedProblemIds);
  const eligible = sortReservationItems(
    reservationItems.filter(
      (it) => !selected.has(it.problemId) && problemIds.has(it.problemId)
    )
  );
  if (eligible.length === 0) return null;
  // 順位付きがあれば1番から使う。無ければ従来通りランダム（v334）
  const ranked = eligible.filter(
    (it) => typeof it.priority === 'number' && it.priority >= 1
  );
  if (ranked.length > 0) return ranked[0].problemId;
  return shuffleArray(eligible, rng)[0].problemId;
}

// =========================================================================
// Hokkaido University Science Mathematics Field Classification & Weights
// =========================================================================

export interface MathFieldCategory {
  priority: number; // 1 to 7 (lower is higher priority)
  label: string;
  weight: number;
  regex: RegExp;
}

export const HOKUDAI_MATH_CATEGORIES: MathFieldCategory[] = [
  {
    priority: 1,
    label: '微分・積分・極限',
    weight: 3.5,
    regex: /微積|微分|積分|極限/i,
  },
  {
    priority: 2,
    label: '確率・場合の数',
    weight: 3.0,
    regex: /確率|場合の数|期待値|反復試行|順列|組合せ|組み合わせ/i,
  },
  {
    priority: 3,
    label: 'ベクトル・空間図形',
    weight: 2.5,
    regex: /ベクトル|空間図形|空間座標|空間ベクトル|平面ベクトル/i,
  },
  {
    priority: 4,
    label: '複素数平面',
    weight: 2.5,
    regex: /複素数|複素数平面/i,
  },
  {
    priority: 5,
    label: '数列',
    weight: 2.2,
    regex: /数列|漸化式|数学的帰納法/i,
  },
  {
    priority: 6,
    label: '図形と方程式・軌跡・領域',
    weight: 1.8,
    regex: /軌跡|領域|図形と方程式|円と直線|２次曲線|2次曲線/i,
  },
  {
    priority: 7,
    label: 'その他の融合問題',
    weight: 1.4,
    regex: /整数|整数の性質|三角関数|指数|対数|方程式|多項式|三次関数|二次関数|関数/i,
  },
];

export interface CategoryWeightSettingItem {
  priority: number;
  label: string;
  defaultWeight: number;
}

export const CATEGORY_WEIGHT_SETTING_ITEMS: CategoryWeightSettingItem[] = [
  { priority: 1, label: '微分・積分・極限', defaultWeight: 3.5 },
  { priority: 2, label: '確率・場合の数', defaultWeight: 3.0 },
  { priority: 3, label: 'ベクトル・空間図形', defaultWeight: 2.5 },
  { priority: 4, label: '複素数平面', defaultWeight: 2.5 },
  { priority: 5, label: '数列', defaultWeight: 2.2 },
  { priority: 6, label: '図形と方程式・軌跡・領域', defaultWeight: 1.8 },
  { priority: 7, label: 'その他の融合問題', defaultWeight: 1.4 },
  { priority: 8, label: 'その他', defaultWeight: 1.0 },
];

/**
 * Determine if a problem belongs to Calculus / Limits (微積分系).
 */
export function isCalculusProblem(problem: MathProblem): boolean {
  const fields = parseProblemFields(problem.field);
  const searchable = `${problem.field || ''} ${problem.title || ''} ${fields.join(' ')}`;
  return /微積|微分|積分|極限/i.test(searchable);
}

/**
 * Classify a problem into the Hokkaido University Science Math priority category.
 * Each problem receives a single scalar category and base weight (not cumulative across tags).
 */
export function getProblemCategoryPriority(problem: MathProblem): { priority: number; label: string; weight: number } {
  const fields = parseProblemFields(problem.field);
  const searchable = `${problem.field || ''} ${problem.title || ''} ${fields.join(' ')}`;

  for (const cat of HOKUDAI_MATH_CATEGORIES) {
    if (cat.regex.test(searchable)) {
      return { priority: cat.priority, label: cat.label, weight: cat.weight };
    }
  }

  return { priority: 8, label: 'その他', weight: 1.0 };
}

/**
 * Get problem's effective weight under user's custom weight configuration.
 * Returns 0 if category weight is 0 (excluded from Mode B).
 */
export function getProblemEffectiveWeight(
  problem: MathProblem,
  weights: Record<number, number> = HOKUDAI_CATEGORY_WEIGHT_DEFAULTS
): number {
  const cat = getProblemCategoryPriority(problem);
  const w = weights[cat.priority];
  if (typeof w === 'number' && !isNaN(w) && w >= 0) {
    return w;
  }
  return cat.weight;
}

/**
 * Weighted random draw for 1 problem from pool, taking into account user weights
 * and current selection to prevent excessive concentration in a single category.
 */
function weightedDrawOne(
  pool: MathProblem[],
  selectedSoFar: MathProblem[],
  weightsConfig: Record<number, number> = HOKUDAI_CATEGORY_WEIGHT_DEFAULTS
): MathProblem | null {
  if (pool.length === 0) return null;

  // Filter pool to only problems with effective weight > 0
  const eligiblePool = pool.filter((p) => getProblemEffectiveWeight(p, weightsConfig) > 0);
  if (eligiblePool.length === 0) return null;

  // Track category counts already in selected set
  const categoryCounts = new Map<number, number>();
  for (const p of selectedSoFar) {
    const cat = getProblemCategoryPriority(p).priority;
    categoryCounts.set(cat, (categoryCounts.get(cat) || 0) + 1);
  }

  const weights: number[] = eligiblePool.map((p) => {
    const catInfo = getProblemCategoryPriority(p);
    let w = getProblemEffectiveWeight(p, weightsConfig);
    const countInSet = categoryCounts.get(catInfo.priority) || 0;
    // Suppress excessive clustering: if same category is already chosen >= 2 times, damp weight
    if (countInSet >= 2) {
      w *= 0.25;
    }
    return Math.max(w, 0.0001);
  });

  const totalWeight = weights.reduce((acc, w) => acc + w, 0);
  if (totalWeight <= 0) {
    return eligiblePool[Math.floor(Math.random() * eligiblePool.length)];
  }

  let rand = Math.random() * totalWeight;
  for (let i = 0; i < eligiblePool.length; i++) {
    rand -= weights[i];
    if (rand <= 0) {
      return eligiblePool[i];
    }
  }
  return eligiblePool[eligiblePool.length - 1];
}

/**
 * Enhanced drawing function supporting Mode A (分野網羅型) and Mode B (出題頻度反映型).
 * In Mode B, user-customized weights are applied, 0-weight categories are excluded,
 * and calculus guarantee is applied only if calculus weight > 0.
 */
export function drawMemoExerciseProblems(
  candidates: MathProblem[],
  mode: MemoExerciseLotteryMode = 'frequency',
  selectedTags: string[] = [],
  targetCount = 5,
  excludedIds: Set<string> = new Set(),
  weightsConfig: Record<number, number> = HOKUDAI_CATEGORY_WEIGHT_DEFAULTS
): MathProblem[] {
  const eligible = candidates.filter((p) => !excludedIds.has(p.id));
  if (eligible.length === 0) return [];

  const cleanSelectedTags = (selectedTags || []).filter((t) => t && t !== 'すべて');
  const selected: MathProblem[] = [];

  if (mode === 'coverage') {
    // Mode A: 分野網羅型 (Prioritizes breadth, unaffected by custom weights)
    if (eligible.length <= targetCount) {
      return shuffleArray(eligible);
    }

    if (cleanSelectedTags.length === 0) {
      // 1. Guarantee at least 1 calculus problem
      const calculus = eligible.filter(isCalculusProblem);
      if (calculus.length > 0) {
        const picked = calculus[Math.floor(Math.random() * calculus.length)];
        selected.push(picked);
      }

      // 2. Pick remaining from distinct categories as much as possible
      while (selected.length < targetCount && selected.length < eligible.length) {
        const chosenCategories = new Set(selected.map((p) => getProblemCategoryPriority(p).priority));
        const remaining = eligible.filter((p) => !selected.some((s) => s.id === p.id));
        const diversePool = remaining.filter((p) => !chosenCategories.has(getProblemCategoryPriority(p).priority));

        if (diversePool.length > 0) {
          const next = diversePool[Math.floor(Math.random() * diversePool.length)];
          selected.push(next);
        } else if (remaining.length > 0) {
          const next = remaining[Math.floor(Math.random() * remaining.length)];
          selected.push(next);
        } else {
          break;
        }
      }
    } else {
      // Tags are selected: distribute evenly across selected tags
      let tagIndex = 0;
      while (selected.length < targetCount && selected.length < eligible.length) {
        const targetTag = cleanSelectedTags[tagIndex % cleanSelectedTags.length];
        const remaining = eligible.filter((p) => !selected.some((s) => s.id === p.id));
        const tagPool = remaining.filter((p) => parseProblemFields(p.field).includes(targetTag));

        if (tagPool.length > 0) {
          const next = tagPool[Math.floor(Math.random() * tagPool.length)];
          selected.push(next);
        } else if (remaining.length > 0) {
          const next = remaining[Math.floor(Math.random() * remaining.length)];
          selected.push(next);
        } else {
          break;
        }
        tagIndex++;
      }
    }
    return selected;
  } else {
    // Mode B: 出題頻度反映型 (Applies user weights, 0-weight excludes problem)
    const modeBEligible = eligible.filter((p) => getProblemEffectiveWeight(p, weightsConfig) > 0);
    if (modeBEligible.length === 0) {
      // All candidate problems have weight 0
      return [];
    }

    if (modeBEligible.length <= targetCount) {
      return shuffleArray(modeBEligible);
    }

    if (cleanSelectedTags.length === 0) {
      // 1. Calculus guarantee: ONLY if calculus weight (priority 1) > 0!
      // If calculus weight is 0, do NOT force calculus.
      const calculusWeight = weightsConfig[1] ?? HOKUDAI_CATEGORY_WEIGHT_DEFAULTS[1];
      if (calculusWeight > 0) {
        const calculus = modeBEligible.filter(isCalculusProblem);
        if (calculus.length > 0) {
          const picked = calculus[Math.floor(Math.random() * calculus.length)];
          selected.push(picked);
        }
      }

      // 2. Pick remaining using weighted sampling
      while (selected.length < targetCount && selected.length < modeBEligible.length) {
        const remaining = modeBEligible.filter((p) => !selected.some((s) => s.id === p.id));
        const next = weightedDrawOne(remaining, selected, weightsConfig);
        if (next) {
          selected.push(next);
        } else {
          break;
        }
      }
    } else {
      // Tags are selected: candidates are strictly within selected tags
      while (selected.length < targetCount && selected.length < modeBEligible.length) {
        const remaining = modeBEligible.filter((p) => !selected.some((s) => s.id === p.id));
        const next = weightedDrawOne(remaining, selected, weightsConfig);
        if (next) {
          selected.push(next);
        } else {
          break;
        }
      }
    }

    return selected;
  }
}

/**
 * Draw up to targetCount (default 5) problems from candidates, avoiding excluded IDs (simple fallback).
 */
export function drawRandomProblems(
  candidates: MathProblem[],
  targetCount = 5,
  excludedIds: Set<string> = new Set()
): MathProblem[] {
  return drawMemoExerciseProblems(candidates, 'frequency', [], targetCount, excludedIds);
}

/**
 * Swap a single problem with another candidate respecting the active lottery mode,
 * keeping the other 4 problems strictly intact.
 */
export function swapSingleProblemWithMode(
  candidates: MathProblem[],
  currentProblemIds: string[],
  targetId: string,
  excludedIds: Set<string> = new Set(),
  mode: MemoExerciseLotteryMode = 'frequency',
  selectedTags: string[] = [],
  weightsConfig: Record<number, number> = HOKUDAI_CATEGORY_WEIGHT_DEFAULTS
): MathProblem | null {
  const other4Ids = currentProblemIds.filter((id) => id !== targetId);
  const other4Set = new Set(other4Ids);
  const eligible = candidates.filter(
    (p) => !other4Set.has(p.id) && !excludedIds.has(p.id) && p.id !== targetId
  );

  if (eligible.length === 0) return null;

  const other4Problems = candidates.filter((p) => other4Set.has(p.id));

  if (mode === 'frequency') {
    const modeBEligible = eligible.filter((p) => getProblemEffectiveWeight(p, weightsConfig) > 0);
    if (modeBEligible.length === 0) return null;
    return weightedDrawOne(modeBEligible, other4Problems, weightsConfig) || modeBEligible[0];
  } else {
    // Mode A: try to find a problem whose category isn't in other4
    const otherCategories = new Set(other4Problems.map((p) => getProblemCategoryPriority(p).priority));
    const diverse = eligible.filter((p) => !otherCategories.has(getProblemCategoryPriority(p).priority));
    if (diverse.length > 0) {
      return diverse[Math.floor(Math.random() * diverse.length)];
    }
    return eligible[Math.floor(Math.random() * eligible.length)];
  }
}

/**
 * Backwards compatibility swap wrapper.
 */
export function swapSingleProblem(
  candidates: MathProblem[],
  currentProblemIds: string[],
  targetId: string,
  excludedIds: Set<string> = new Set()
): MathProblem | null {
  return swapSingleProblemWithMode(candidates, currentProblemIds, targetId, excludedIds, 'frequency');
}

/**
 * Replenish 1 problem to fill an empty slot.
 */
export function replenishProblem(
  candidates: MathProblem[],
  currentProblemIds: string[],
  excludedIds: Set<string> = new Set(),
  lotteryMode: MemoExerciseLotteryMode = 'frequency',
  weightsConfig?: Record<number, number>
): MathProblem | null {
  const currentSet = new Set(currentProblemIds);
  let eligible = candidates.filter((p) => !currentSet.has(p.id) && !excludedIds.has(p.id));

  if (lotteryMode === 'frequency' && weightsConfig) {
    eligible = eligible.filter((p) => getProblemEffectiveWeight(p, weightsConfig) > 0);
  }

  if (eligible.length === 0) return null;

  if (lotteryMode === 'frequency') {
    return weightedDrawOne(eligible, [], weightsConfig);
  }

  const randomIndex = Math.floor(Math.random() * eligible.length);
  return eligible[randomIndex];
}

// =========================================================================
// AI Studio Formatter & Breakthrough Extraction
// =========================================================================

/**
 * Retrieve the registered breakthrough point without altering or synthesizing fallback text.
 * Returns '登録なし' if not registered.
 */
export function getProblemBreakthroughText(problem: MathProblem): string {
  // 1. Explicit strategyAndBreakthrough
  if (problem.strategyAndBreakthrough && problem.strategyAndBreakthrough.trim().length > 0) {
    return problem.strategyAndBreakthrough.trim();
  }
  // 2. Explicit breakthroughPoint
  if (problem.breakthroughPoint && problem.breakthroughPoint.trim().length > 0) {
    return problem.breakthroughPoint.trim();
  }
  // 3. Section 2 extracted from analysisResult if present (without default synthetic string)
  if (problem.analysisResult && problem.analysisResult.trim().length > 0) {
    const match = problem.analysisResult.match(
      /(?:(?:^|\n)(?:#{1,4}\s*)?(?:【\s*2\s*】|2\s*[\.．\s]|【\s*本番戦略と突破口|本番戦略と突破口|思考の突破口|合否を分ける初手|ここさえ分かれば|突破口ポイント)[^\n]*\n)([\s\S]*?)(?=(?:\n#{1,4}\s*|\n【\s*[3-9]\s*】|\n[3-9]\s*[\.．\s]|\n##|$))/i
    );
    if (match && match[1] && match[1].trim().length > 0) {
      return match[1].trim();
    }
  }
  return '登録なし';
}

/**
 * Formats the confirmed 5 problems into structured Markdown ready to paste into Google AI Studio.
 */
export function formatProblemsForAiStudio(problems: MathProblem[]): string {
  const titleHeader = '# 15・20分メモ演習：問題データ\n';
  const problemBlocks = problems.map((problem, index) => {
    const qNum = index + 1;
    const fieldText = problem.field?.trim() || '（未設定）';
    const sourceText = problem.university?.trim() || '（未設定）';
    const titleText = problem.title?.trim() || '（無題の問題）';

    // Problem statement text (full)
    const directText = (problem.problemText || '').trim();
    const effectiveText = (extractEffectiveProblemText(problem) || '').trim();
    const fullProblemText = directText || effectiveText || '（問題文なし）';

    // Breakthrough text verbatim
    const breakthroughText = getProblemBreakthroughText(problem);

    return [
      `第${qNum}問`,
      '',
      `* 分野：${fieldText}`,
      `* 出典：${sourceText}`,
      `* 問題名：${titleText}`,
      '',
      '問題文',
      '',
      fullProblemText,
      '',
      '思考の突破口',
      '',
      breakthroughText,
    ].join('\n');
  });

  return `${titleHeader}\n${problemBlocks.join('\n\n⸻\n\n')}`;
}
