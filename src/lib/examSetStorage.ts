/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  MemoExerciseFilterOptions,
  DEFAULT_MEMO_EXERCISE_FILTER,
} from './memoExerciseUtils';
import { notifyExerciseLocalChange } from './exerciseSyncSignal';

/**
 * 本番セット演習のセッション／タイマーのローカル保存
 * （memoExerciseStorage と同じ流儀。添削レコード本体は correctionStorage 側）。
 *
 * タイマーは「経過秒ベース」で持つ: 一時停止までの累積 (accumulatedSeconds) と、
 * 実行中なら開始時刻 (runningSince)。120分を超えても止めず、経過を表示し続ける。
 */

export interface ExamSetSession {
  id: string;
  createdAt: string;
  isConfirmed: boolean;
  problemIds: string[];
  excludedProblemIds: string[];
  filterSnapshot: MemoExerciseFilterOptions;
  /** このセッションの添削レコード（kind 'exam-set'）のID。取り込み前は null */
  recordId: string | null;
  /** メモ評価（答案を見る前のブラインド評価）を取り込み済みか */
  memoEvalImported?: boolean;
}

const STORAGE_KEY_ACTIVE_SESSION = 'science_exam_set_active_session';
const STORAGE_KEY_LAST_FILTER = 'science_exam_set_last_filter';
const STORAGE_KEY_TIMER_STATE = 'science_exam_set_timer_state';

export function loadActiveExamSetSession(): ExamSetSession | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_ACTIVE_SESSION);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.problemIds)) {
        return {
          id: typeof parsed.id === 'string' ? parsed.id : 'current',
          createdAt: typeof parsed.createdAt === 'string' ? parsed.createdAt : new Date().toISOString(),
          isConfirmed: !!parsed.isConfirmed,
          problemIds: parsed.problemIds.filter((x: unknown): x is string => typeof x === 'string'),
          excludedProblemIds: Array.isArray(parsed.excludedProblemIds)
            ? parsed.excludedProblemIds.filter((x: unknown): x is string => typeof x === 'string')
            : [],
          filterSnapshot: { ...DEFAULT_MEMO_EXERCISE_FILTER, ...(parsed.filterSnapshot || {}) },
          recordId: typeof parsed.recordId === 'string' ? parsed.recordId : null,
          memoEvalImported: !!parsed.memoEvalImported,
        } as ExamSetSession;
      }
    }
  } catch (err) {
    console.error('Failed to load active exam set session:', err);
  }
  return null;
}

export function saveActiveExamSetSession(session: ExamSetSession | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    if (session) {
      localStorage.setItem(STORAGE_KEY_ACTIVE_SESSION, JSON.stringify(session));
    } else {
      localStorage.removeItem(STORAGE_KEY_ACTIVE_SESSION);
    }
    notifyExerciseLocalChange('examSet');
  } catch (err) {
    console.error('Failed to save active exam set session:', err);
  }
}

export function loadLastExamSetFilter(): MemoExerciseFilterOptions {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_MEMO_EXERCISE_FILTER };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_LAST_FILTER);
    if (raw) {
      const parsed = JSON.parse(raw);
      // 本番セットではメモ済み絞り込みは使わない（常に 'all'）
      return { ...DEFAULT_MEMO_EXERCISE_FILTER, ...parsed, memoFilter: 'all', excludeMemoDone: false };
    }
  } catch (err) {
    console.error('Failed to load last exam set filter:', err);
  }
  return { ...DEFAULT_MEMO_EXERCISE_FILTER };
}

export function saveLastExamSetFilter(filter: MemoExerciseFilterOptions): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_LAST_FILTER, JSON.stringify(filter));
  } catch (err) {
    console.error('Failed to save last exam set filter:', err);
  }
}

// =========================================================================
// Timer (elapsed-seconds based; never auto-stops at 120 min)
// =========================================================================

export type ExamSetTimerStatus = 'idle' | 'running' | 'paused';

export interface ExamSetTimerState {
  status: ExamSetTimerStatus;
  /** 一時停止時点までの累積経過秒 */
  accumulatedSeconds: number;
  /** 実行中の開始時刻 (epoch ms)。実行中でなければ null */
  runningSince: number | null;
}

export const DEFAULT_EXAM_SET_TIMER_STATE: ExamSetTimerState = {
  status: 'idle',
  accumulatedSeconds: 0,
  runningSince: null,
};

/** 保存済みタイマー状態から現在の経過秒を計算する純関数 */
export function computeExamElapsedSeconds(state: ExamSetTimerState, nowMs: number): number {
  const base = Math.max(0, Math.floor(state.accumulatedSeconds || 0));
  if (state.status === 'running' && typeof state.runningSince === 'number') {
    return base + Math.max(0, Math.floor((nowMs - state.runningSince) / 1000));
  }
  return base;
}

export function loadExamSetTimerState(): ExamSetTimerState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_EXAM_SET_TIMER_STATE };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TIMER_STATE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.accumulatedSeconds === 'number') {
        return {
          status:
            parsed.status === 'running' || parsed.status === 'paused' ? parsed.status : 'idle',
          accumulatedSeconds: Math.max(0, Math.floor(parsed.accumulatedSeconds)),
          runningSince: typeof parsed.runningSince === 'number' ? parsed.runningSince : null,
        };
      }
    }
  } catch (err) {
    console.error('Failed to load exam set timer state:', err);
  }
  return { ...DEFAULT_EXAM_SET_TIMER_STATE };
}

export function saveExamSetTimerState(state: ExamSetTimerState): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(STORAGE_KEY_TIMER_STATE, JSON.stringify(state));
    notifyExerciseLocalChange('examSet');
  } catch (err) {
    console.error('Failed to save exam set timer state:', err);
  }
}
