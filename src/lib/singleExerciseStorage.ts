import {
  DEFAULT_MEMO_EXERCISE_FILTER,
  type MemoExerciseFilterOptions,
} from './memoExerciseUtils';
import { notifyExerciseLocalChange } from './exerciseSyncSignal';

export type SingleExerciseMode = 'memo' | 'answer';
/** 時間設定は1〜120分の自由調整（v359）。旧版の3/15/20/25/30もそのまま読める。 */
export type SingleExerciseDuration = number;

export const SINGLE_EXERCISE_MIN_DURATION_MINUTES = 1;
export const SINGLE_EXERCISE_MAX_DURATION_MINUTES = 120;
/** 新しい単問演習のデフォルト: 答案まで20分・メモだけ3分（本人指定 2026-12-22）。 */
export const SINGLE_EXERCISE_DEFAULT_DURATIONS: Record<SingleExerciseMode, number> = {
  answer: 20,
  memo: 3,
};

export function clampSingleExerciseDuration(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(
    SINGLE_EXERCISE_MAX_DURATION_MINUTES,
    Math.max(SINGLE_EXERCISE_MIN_DURATION_MINUTES, Math.round(value))
  );
}

export interface SingleExerciseSession {
  id: string;
  createdAt: string;
  problemId: string;
  mode: SingleExerciseMode;
  durationMinutes: SingleExerciseDuration;
  /** モードごとの時間設定。その単問演習中は切替えても覚えている。旧版セッションには無い。 */
  modeDurations: Record<SingleExerciseMode, number>;
  filterSnapshot: MemoExerciseFilterOptions;
  recordId: string | null;
  memoEvalImported: boolean;
  gradingImported: boolean;
}

export interface SingleExerciseTimerState {
  durationMinutes: SingleExerciseDuration;
  remainingSeconds: number;
  status: 'idle' | 'running' | 'paused' | 'completed';
  targetEndTime: number | null;
}

export const DEFAULT_SINGLE_EXERCISE_TIMER_STATE: SingleExerciseTimerState = {
  durationMinutes: SINGLE_EXERCISE_DEFAULT_DURATIONS.answer,
  remainingSeconds: SINGLE_EXERCISE_DEFAULT_DURATIONS.answer * 60,
  status: 'idle',
  targetEndTime: null,
};

const SESSION_KEY = 'science_single_exercise_active_session';
const TIMER_KEY = 'science_single_exercise_timer_state';
const FILTER_KEY = 'science_single_exercise_last_filter';

export function isSingleExerciseDuration(value: unknown): value is SingleExerciseDuration {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= SINGLE_EXERCISE_MIN_DURATION_MINUTES &&
    value <= SINGLE_EXERCISE_MAX_DURATION_MINUTES
  );
}

export function createSingleExerciseSession(
  problemId: string,
  filterSnapshot: MemoExerciseFilterOptions = DEFAULT_MEMO_EXERCISE_FILTER,
  now: string = new Date().toISOString()
): SingleExerciseSession {
  return {
    id: `single_${Date.parse(now).toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    problemId,
    mode: 'answer',
    durationMinutes: SINGLE_EXERCISE_DEFAULT_DURATIONS.answer,
    modeDurations: { ...SINGLE_EXERCISE_DEFAULT_DURATIONS },
    filterSnapshot: { ...DEFAULT_MEMO_EXERCISE_FILTER, ...filterSnapshot },
    recordId: null,
    memoEvalImported: false,
    gradingImported: false,
  };
}

export function sanitizeSingleExerciseSession(raw: unknown): SingleExerciseSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<SingleExerciseSession>;
  if (typeof s.problemId !== 'string' || !s.problemId.trim()) return null;
  const mode: SingleExerciseMode = s.mode === 'memo' ? 'memo' : 'answer';
  // 既存セッションの時間は勝手にデフォルトへ戻さない。壊れている時だけモードのデフォルト。
  const duration = clampSingleExerciseDuration(
    s.durationMinutes,
    SINGLE_EXERCISE_DEFAULT_DURATIONS[mode]
  );
  const rawModeDurations =
    s.modeDurations && typeof s.modeDurations === 'object'
      ? (s.modeDurations as Partial<Record<SingleExerciseMode, unknown>>)
      : null;
  const modeDurations: Record<SingleExerciseMode, number> = {
    answer: clampSingleExerciseDuration(
      rawModeDurations?.answer,
      SINGLE_EXERCISE_DEFAULT_DURATIONS.answer
    ),
    memo: clampSingleExerciseDuration(
      rawModeDurations?.memo,
      SINGLE_EXERCISE_DEFAULT_DURATIONS.memo
    ),
  };
  // 現在モードの設定と durationMinutes を必ず一致させる（同期で食い違わせない）。
  // 旧版セッション（modeDurationsなし）は durationMinutes が現在の設定そのもの。
  modeDurations[mode] = duration;
  return {
    id: typeof s.id === 'string' && s.id ? s.id : 'current',
    createdAt:
      typeof s.createdAt === 'string' && !Number.isNaN(Date.parse(s.createdAt))
        ? s.createdAt
        : new Date(0).toISOString(),
    problemId: s.problemId,
    mode,
    durationMinutes: duration,
    modeDurations,
    filterSnapshot:
      s.filterSnapshot && typeof s.filterSnapshot === 'object'
        ? { ...DEFAULT_MEMO_EXERCISE_FILTER, ...s.filterSnapshot }
        : { ...DEFAULT_MEMO_EXERCISE_FILTER },
    recordId: typeof s.recordId === 'string' && s.recordId ? s.recordId : null,
    memoEvalImported: !!s.memoEvalImported,
    gradingImported: !!s.gradingImported,
  };
}

export function sanitizeSingleExerciseTimer(raw: unknown): SingleExerciseTimerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<SingleExerciseTimerState>;
  if (typeof t.remainingSeconds !== 'number' || !Number.isFinite(t.remainingSeconds)) return null;
  const duration = clampSingleExerciseDuration(
    t.durationMinutes,
    SINGLE_EXERCISE_DEFAULT_DURATIONS.answer
  );
  const status =
    t.status === 'running' || t.status === 'paused' || t.status === 'completed'
      ? t.status
      : 'idle';
  return {
    durationMinutes: duration,
    remainingSeconds: Math.max(0, Math.min(duration * 60, Math.round(t.remainingSeconds))),
    status,
    targetEndTime: typeof t.targetEndTime === 'number' ? t.targetEndTime : null,
  };
}

function hasLocalStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage;
}

export function loadActiveSingleExerciseSession(): SingleExerciseSession | null {
  if (!hasLocalStorage()) return null;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? sanitizeSingleExerciseSession(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveActiveSingleExerciseSession(session: SingleExerciseSession | null): void {
  if (!hasLocalStorage()) return;
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
    notifyExerciseLocalChange('single');
  } catch (err) {
    console.error('Failed to save active single exercise session:', err);
  }
}

export function loadSingleExerciseTimerState(): SingleExerciseTimerState {
  if (!hasLocalStorage()) return { ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE };
  try {
    const raw = localStorage.getItem(TIMER_KEY);
    if (!raw) return { ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE };
    const parsed = sanitizeSingleExerciseTimer(JSON.parse(raw));
    if (!parsed) return { ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE };
    if (parsed.status === 'running' && parsed.targetEndTime) {
      const left = Math.max(0, Math.round((parsed.targetEndTime - Date.now()) / 1000));
      if (left <= 0) {
        return { ...parsed, remainingSeconds: 0, status: 'completed', targetEndTime: null };
      }
      return { ...parsed, remainingSeconds: left };
    }
    return parsed;
  } catch {
    return { ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE };
  }
}

export function saveSingleExerciseTimerState(state: SingleExerciseTimerState): void {
  if (!hasLocalStorage()) return;
  try {
    let prev: Partial<SingleExerciseTimerState> | null = null;
    try {
      const rawPrev = localStorage.getItem(TIMER_KEY);
      if (rawPrev) prev = JSON.parse(rawPrev);
    } catch {
      prev = null;
    }
    localStorage.setItem(TIMER_KEY, JSON.stringify(state));
    const meaningfulChange =
      !prev ||
      prev.durationMinutes !== state.durationMinutes ||
      prev.status !== state.status ||
      (prev.targetEndTime ?? null) !== (state.targetEndTime ?? null) ||
      (state.status !== 'running' && prev.remainingSeconds !== state.remainingSeconds);
    if (meaningfulChange) notifyExerciseLocalChange('single');
  } catch (err) {
    console.error('Failed to save single exercise timer state:', err);
  }
}

export function loadLastSingleExerciseFilter(): MemoExerciseFilterOptions {
  if (!hasLocalStorage()) return { ...DEFAULT_MEMO_EXERCISE_FILTER };
  try {
    const raw = localStorage.getItem(FILTER_KEY);
    if (raw) return { ...DEFAULT_MEMO_EXERCISE_FILTER, ...JSON.parse(raw) };
  } catch {
    // ignore
  }
  return { ...DEFAULT_MEMO_EXERCISE_FILTER };
}

export function saveLastSingleExerciseFilter(filter: MemoExerciseFilterOptions): void {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(filter));
  } catch {
    // ignore
  }
}
