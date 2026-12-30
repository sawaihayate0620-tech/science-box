/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MemoExerciseFilterOptions, MemoExerciseSession, DEFAULT_MEMO_EXERCISE_FILTER } from './memoExerciseUtils';
import { notifyExerciseLocalChange } from './exerciseSyncSignal';

const STORAGE_KEY_MEMO_DONE_IDS = 'science_memo_exercise_done_problem_ids';
const STORAGE_KEY_LAST_FILTER = 'science_memo_exercise_last_filter';
const STORAGE_KEY_ACTIVE_SESSION = 'science_memo_exercise_active_session';

/**
 * 旧「メモ済み」手動印の削除（v324）。
 * メモ済みかどうかはメモ演習の添削履歴の有無だけで判断するようになったため、
 * 端末内に残っていた手動印のID一覧は黙って消す（知らせは出さない）。
 */
export function clearLegacyMemoDoneProblemIds(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.removeItem(STORAGE_KEY_MEMO_DONE_IDS);
  } catch {
    // 消せなくても判定には使われないので、そのまま進める
  }
}

/**
 * Load the last used filter for memo exercises.
 */
export function loadLastMemoExerciseFilter(): MemoExerciseFilterOptions {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_MEMO_EXERCISE_FILTER;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LAST_FILTER);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_MEMO_EXERCISE_FILTER, ...parsed };
    }
  } catch (err) {
    console.error('Failed to load last memo exercise filter:', err);
  }
  return DEFAULT_MEMO_EXERCISE_FILTER;
}

/**
 * Save the last used filter for memo exercises.
 */
export function saveLastMemoExerciseFilter(filter: MemoExerciseFilterOptions): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_LAST_FILTER, JSON.stringify(filter));
  } catch (err) {
    console.error('Failed to save last memo exercise filter:', err);
  }
}

/**
 * Load the currently active exercise session (if any).
 */
export function loadActiveMemoExerciseSession(): MemoExerciseSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACTIVE_SESSION);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.problemIds)) {
        return parsed as MemoExerciseSession;
      }
    }
  } catch (err) {
    console.error('Failed to load active memo exercise session:', err);
  }
  return null;
}

/**
 * Save the currently active exercise session.
 */
export function saveActiveMemoExerciseSession(session: MemoExerciseSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (session) {
      localStorage.setItem(STORAGE_KEY_ACTIVE_SESSION, JSON.stringify(session));
    } else {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_SESSION);
    }
    notifyExerciseLocalChange('memo');
  } catch (err) {
    console.error('Failed to save active memo exercise session:', err);
  }
}

export type MemoExerciseTimerDuration = 3 | 15 | 20;

export interface MemoExerciseTimerState {
  durationMinutes: MemoExerciseTimerDuration;
  remainingSeconds: number;
  status: 'idle' | 'running' | 'paused' | 'completed';
  targetEndTime: number | null; // epoch ms when running
}

const STORAGE_KEY_TIMER_STATE = 'science_memo_exercise_timer_state';

/**
 * Load the timer state from localStorage. Recalculates remaining time if running.
 */
export function loadMemoExerciseTimerState(): MemoExerciseTimerState {
  const defaultState: MemoExerciseTimerState = {
    durationMinutes: 15,
    remainingSeconds: 15 * 60,
    status: 'idle',
    targetEndTime: null,
  };

  if (typeof window === 'undefined' || !window.localStorage) {
    return defaultState;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TIMER_STATE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.remainingSeconds === 'number') {
        const rawDur = parsed.durationMinutes;
        const duration: MemoExerciseTimerDuration = rawDur === 3 || rawDur === 20 ? rawDur : 15;
        // If it was running and has a targetEndTime, re-calculate remainingSeconds against current time
        if (parsed.status === 'running' && typeof parsed.targetEndTime === 'number') {
          const now = Date.now();
          const left = Math.max(0, Math.round((parsed.targetEndTime - now) / 1000));
          if (left <= 0) {
            return {
              durationMinutes: duration,
              remainingSeconds: 0,
              status: 'completed',
              targetEndTime: null,
            };
          } else {
            return {
              durationMinutes: duration,
              remainingSeconds: left,
              status: 'running',
              targetEndTime: parsed.targetEndTime,
            };
          }
        }
        return {
          durationMinutes: duration,
          remainingSeconds: typeof parsed.remainingSeconds === 'number' ? parsed.remainingSeconds : duration * 60,
          status: ['idle', 'running', 'paused', 'completed'].includes(parsed.status) ? parsed.status : 'idle',
          targetEndTime: parsed.targetEndTime || null,
        };
      }
    }
  } catch (err) {
    console.error('Failed to load memo exercise timer state:', err);
  }
  return defaultState;
}

/**
 * Save the timer state to localStorage.
 */
export function saveMemoExerciseTimerState(state: MemoExerciseTimerState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    // 実行中は remainingSeconds が毎秒変わるが、それは targetEndTime から
    // 導かれる値なので同期通知の対象にしない（毎秒 push が走るのを防ぐ）。
    let prev: Partial<MemoExerciseTimerState> | null = null;
    try {
      const rawPrev = localStorage.getItem(STORAGE_KEY_TIMER_STATE);
      if (rawPrev) prev = JSON.parse(rawPrev);
    } catch {}
    localStorage.setItem(STORAGE_KEY_TIMER_STATE, JSON.stringify(state));
    const meaningfulChange =
      !prev ||
      prev.durationMinutes !== state.durationMinutes ||
      prev.status !== state.status ||
      (prev.targetEndTime ?? null) !== (state.targetEndTime ?? null) ||
      (state.status !== 'running' && prev.remainingSeconds !== state.remainingSeconds);
    if (meaningfulChange) notifyExerciseLocalChange('memo');
  } catch (err) {
    console.error('Failed to save memo exercise timer state:', err);
  }
}

// ==========================================
// Field Frequency Weights Storage (Mode B)
// ==========================================
export const HOKUDAI_CATEGORY_WEIGHT_DEFAULTS: Record<number, number> = {
  1: 3.5, // 微分・積分・極限
  2: 3.0, // 確率・場合の数
  3: 2.5, // ベクトル・空間図形
  4: 2.5, // 複素数平面
  5: 2.2, // 数列
  6: 1.8, // 図形と方程式・軌跡・領域
  7: 1.4, // その他の融合問題
  8: 1.0, // その他
};

const STORAGE_KEY_DEFAULT_CATEGORY_WEIGHTS = 'science_memo_exercise_default_category_weights';
const STORAGE_KEY_CATEGORY_WEIGHTS = 'science_memo_exercise_category_weights';

/**
 * Load user-defined default category weights from localStorage.
 * If not customized, returns the standard HOKUDAI_CATEGORY_WEIGHT_DEFAULTS.
 */
export function loadMemoExerciseDefaultCategoryWeights(): Record<number, number> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...HOKUDAI_CATEGORY_WEIGHT_DEFAULTS };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DEFAULT_CATEGORY_WEIGHTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const result = { ...HOKUDAI_CATEGORY_WEIGHT_DEFAULTS };
        for (let i = 1; i <= 8; i++) {
          if (typeof parsed[i] === 'number' && !isNaN(parsed[i]) && parsed[i] >= 0) {
            result[i] = Number(parsed[i]);
          }
        }
        return result;
      }
    }
  } catch (err) {
    console.error('Failed to load memo exercise default category weights:', err);
  }
  return { ...HOKUDAI_CATEGORY_WEIGHT_DEFAULTS };
}

/**
 * Save user-defined default category weights to localStorage.
 */
export function saveMemoExerciseDefaultCategoryWeights(weights: Record<number, number>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_DEFAULT_CATEGORY_WEIGHTS, JSON.stringify(weights));
  } catch (err) {
    console.error('Failed to save memo exercise default category weights:', err);
  }
}

/**
 * Reset user-defined default category weights back to standard Hokkaido University defaults.
 */
export function resetMemoExerciseDefaultCategoryWeightsToHokudai(): Record<number, number> {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      localStorage.removeItem(STORAGE_KEY_DEFAULT_CATEGORY_WEIGHTS);
    } catch (err) {
      console.error('Failed to reset memo exercise default category weights:', err);
    }
  }
  return { ...HOKUDAI_CATEGORY_WEIGHT_DEFAULTS };
}

/**
 * Load user-defined category weights for Mode B from localStorage.
 * Falls back to the user's custom default weights (or Hokudai defaults if none).
 */
export function loadMemoExerciseCategoryWeights(): Record<number, number> {
  const defaultWeights = loadMemoExerciseDefaultCategoryWeights();
  if (typeof window === 'undefined' || !window.localStorage) {
    return defaultWeights;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CATEGORY_WEIGHTS);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const result = { ...defaultWeights };
        for (let i = 1; i <= 8; i++) {
          if (typeof parsed[i] === 'number' && !isNaN(parsed[i]) && parsed[i] >= 0) {
            result[i] = Number(parsed[i]);
          }
        }
        return result;
      }
    }
  } catch (err) {
    console.error('Failed to load memo exercise category weights:', err);
  }
  return defaultWeights;
}

/**
 * Save user-defined category weights for Mode B to localStorage.
 */
export function saveMemoExerciseCategoryWeights(weights: Record<number, number>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_CATEGORY_WEIGHTS, JSON.stringify(weights));
  } catch (err) {
    console.error('Failed to save memo exercise category weights:', err);
  }
}

const STORAGE_KEY_LOTTERY_MODE = 'science_memo_exercise_lottery_mode';

export type MemoExerciseLotteryMode = 'coverage' | 'frequency';

/**
 * Load lottery mode from localStorage. Default is 'frequency' (Mode B: 出題頻度反映型).
 */
export function loadMemoExerciseLotteryMode(): MemoExerciseLotteryMode {
  if (typeof window === 'undefined' || !window.localStorage) {
    return 'frequency';
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LOTTERY_MODE);
    if (raw === 'coverage' || raw === 'frequency') {
      return raw;
    }
  } catch (err) {
    console.error('Failed to load memo exercise lottery mode:', err);
  }
  return 'frequency';
}

/**
 * Save lottery mode to localStorage.
 */
export function saveMemoExerciseLotteryMode(mode: MemoExerciseLotteryMode): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_LOTTERY_MODE, mode);
  } catch (err) {
    console.error('Failed to save memo exercise lottery mode:', err);
  }
}

/**
 * Trigger physical device vibration if supported by browser/device.
 * Fails silently without error on unsupported devices (e.g., iPad Safari).
 */
export function triggerVibration(pattern: number[] = [200, 100, 200, 100, 400]): void {
  try {
    if (typeof window !== 'undefined' && 'navigator' in window && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Graceful fallback for environments like iPad Safari where Vibration API is unsupported
  }
}

/**
 * Robust clipboard copy function supporting both modern clipboard API and textarea fallback.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof window !== 'undefined' && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    console.warn('navigator.clipboard failed, attempting fallback textarea:', err);
  }

  // Fallback for Safari iframe or older environments
  try {
    if (typeof document === 'undefined') return false;
    const textArea = document.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-999999px';
    textArea.style.top = '-999999px';
    textArea.setAttribute('readonly', '');
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    const successful = document.execCommand('copy');
    document.body.removeChild(textArea);
    return successful;
  } catch (err) {
    console.error('Fallback clipboard copy failed:', err);
    return false;
  }
}
