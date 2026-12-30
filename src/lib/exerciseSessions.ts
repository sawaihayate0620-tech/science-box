/**
 * 演習の「途中」状態の端末間同期ドキュメント（exercise_sessions.json）。
 *
 * メモ演習と本番セット、それぞれの { session, timer, updatedAt } を
 * セクションとして持ち、マージはセクションごとに updatedAt が新しい方を採用する。
 * session: null（演習を終了・破棄した）も updatedAt 付きで保持されるため、
 * 「片端末で終了したら他端末でも消える」が伝播する。
 *
 * タイマーは両方とも絶対時刻ベース（メモ=targetEndTime、本番=runningSince）なので、
 * 状態をそのまま渡せば他端末でも時刻計算が成立する。
 */

import type { MemoExerciseSession } from './memoExerciseUtils';
import { notifySaveFailure } from './saveNotice';
import {
  loadActiveMemoExerciseSession,
  loadMemoExerciseTimerState,
  saveActiveMemoExerciseSession,
  saveMemoExerciseTimerState,
  type MemoExerciseTimerState,
} from './memoExerciseStorage';
import {
  loadActiveExamSetSession,
  loadExamSetTimerState,
  saveActiveExamSetSession,
  saveExamSetTimerState,
  DEFAULT_EXAM_SET_TIMER_STATE,
  type ExamSetSession,
  type ExamSetTimerState,
} from './examSetStorage';
import { DEFAULT_MEMO_EXERCISE_FILTER } from './memoExerciseUtils';
import {
  suppressExerciseSyncNotifications,
  withApplyingRemoteExerciseSync,
} from './exerciseSyncSignal';
import {
  DEFAULT_SINGLE_EXERCISE_TIMER_STATE,
  loadActiveSingleExerciseSession,
  loadSingleExerciseTimerState,
  sanitizeSingleExerciseSession,
  sanitizeSingleExerciseTimer,
  saveActiveSingleExerciseSession,
  saveSingleExerciseTimerState,
  type SingleExerciseSession,
  type SingleExerciseTimerState,
} from './singleExerciseStorage';

export interface MemoExerciseSyncSection {
  session: MemoExerciseSession | null;
  timer: MemoExerciseTimerState | null;
  updatedAt: string;
}

export interface ExamSetSyncSection {
  session: ExamSetSession | null;
  timer: ExamSetTimerState | null;
  updatedAt: string;
}

export interface SingleExerciseSyncSection {
  session: SingleExerciseSession | null;
  timer: SingleExerciseTimerState | null;
  updatedAt: string;
}

export interface ExerciseSyncDoc {
  version: 1;
  memo: MemoExerciseSyncSection | null;
  examSet: ExamSetSyncSection | null;
  single: SingleExerciseSyncSection | null;
}

export const EXERCISE_SYNC_DOC_STORAGE_KEY = 'science_exercise_sessions_sync_doc';
const EPOCH_ISO = '1970-01-01T00:00:00.000Z';

export const DEFAULT_MEMO_TIMER_STATE: MemoExerciseTimerState = {
  durationMinutes: 15,
  remainingSeconds: 15 * 60,
  status: 'idle',
  targetEndTime: null,
};

// ---------------------------------------------------------------------------
// sanitize
// ---------------------------------------------------------------------------

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

function stringArray(raw: unknown): string[] {
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
}

export function sanitizeMemoSession(raw: unknown): MemoExerciseSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<MemoExerciseSession>;
  if (!Array.isArray(s.problemIds)) return null;
  return {
    id: typeof s.id === 'string' && s.id ? s.id : 'current',
    createdAt: validIso(s.createdAt) || EPOCH_ISO,
    isConfirmed: !!s.isConfirmed,
    problemIds: stringArray(s.problemIds),
    excludedProblemIds: stringArray(s.excludedProblemIds),
    filterSnapshot:
      s.filterSnapshot && typeof s.filterSnapshot === 'object'
        ? { ...DEFAULT_MEMO_EXERCISE_FILTER, ...s.filterSnapshot }
        : { ...DEFAULT_MEMO_EXERCISE_FILTER },
  };
}

export function sanitizeMemoTimer(raw: unknown): MemoExerciseTimerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<MemoExerciseTimerState>;
  if (typeof t.remainingSeconds !== 'number') return null;
  return {
    durationMinutes: t.durationMinutes === 3 || t.durationMinutes === 20 ? t.durationMinutes : 15,
    remainingSeconds: t.remainingSeconds,
    status:
      t.status === 'running' || t.status === 'paused' || t.status === 'completed' ? t.status : 'idle',
    targetEndTime: typeof t.targetEndTime === 'number' ? t.targetEndTime : null,
  };
}

export function sanitizeExamSession(raw: unknown): ExamSetSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<ExamSetSession>;
  if (!Array.isArray(s.problemIds)) return null;
  return {
    id: typeof s.id === 'string' && s.id ? s.id : 'current',
    createdAt: validIso(s.createdAt) || EPOCH_ISO,
    isConfirmed: !!s.isConfirmed,
    problemIds: stringArray(s.problemIds),
    excludedProblemIds: stringArray(s.excludedProblemIds),
    filterSnapshot:
      s.filterSnapshot && typeof s.filterSnapshot === 'object'
        ? { ...DEFAULT_MEMO_EXERCISE_FILTER, ...s.filterSnapshot }
        : { ...DEFAULT_MEMO_EXERCISE_FILTER },
    recordId: typeof s.recordId === 'string' ? s.recordId : null,
    memoEvalImported: !!s.memoEvalImported,
  };
}

export function sanitizeExamTimer(raw: unknown): ExamSetTimerState | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Partial<ExamSetTimerState>;
  if (typeof t.accumulatedSeconds !== 'number') return null;
  return {
    status: t.status === 'running' || t.status === 'paused' ? t.status : 'idle',
    accumulatedSeconds: Math.max(0, Math.floor(t.accumulatedSeconds)),
    runningSince: typeof t.runningSince === 'number' ? t.runningSince : null,
  };
}

function sanitizeMemoSection(raw: unknown): MemoExerciseSyncSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const sec = raw as Partial<MemoExerciseSyncSection>;
  const updatedAt = validIso(sec.updatedAt);
  if (!updatedAt) return null;
  return {
    session: sanitizeMemoSession(sec.session ?? null),
    timer: sanitizeMemoTimer(sec.timer ?? null),
    updatedAt,
  };
}

function sanitizeExamSection(raw: unknown): ExamSetSyncSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const sec = raw as Partial<ExamSetSyncSection>;
  const updatedAt = validIso(sec.updatedAt);
  if (!updatedAt) return null;
  return {
    session: sanitizeExamSession(sec.session ?? null),
    timer: sanitizeExamTimer(sec.timer ?? null),
    updatedAt,
  };
}

function sanitizeSingleSection(raw: unknown): SingleExerciseSyncSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const sec = raw as Partial<SingleExerciseSyncSection>;
  const updatedAt = validIso(sec.updatedAt);
  if (!updatedAt) return null;
  return {
    session: sanitizeSingleExerciseSession(sec.session ?? null),
    timer: sanitizeSingleExerciseTimer(sec.timer ?? null),
    updatedAt,
  };
}

export function sanitizeSingleExerciseSyncSection(raw: unknown): SingleExerciseSyncSection | null {
  return sanitizeSingleSection(raw);
}

export function sanitizeExerciseSyncDoc(raw: unknown): ExerciseSyncDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<ExerciseSyncDoc>;
  const memo = sanitizeMemoSection(d.memo ?? null);
  const examSet = sanitizeExamSection(d.examSet ?? null);
  const single = sanitizeSingleSection(d.single ?? null);
  if (!memo && !examSet && !single) return null;
  return { version: 1, memo, examSet, single };
}

// ---------------------------------------------------------------------------
// merge（セクションごとに updatedAt が新しい方。同刻はローカル優先）
// ---------------------------------------------------------------------------

function mergeSection<T extends { updatedAt: string }>(local: T | null, cloud: T | null): T | null {
  if (!local) return cloud;
  if (!cloud) return local;
  return Date.parse(cloud.updatedAt) > Date.parse(local.updatedAt) ? cloud : local;
}

export function mergeExerciseSyncDocs(
  local: ExerciseSyncDoc | null | undefined,
  cloud: ExerciseSyncDoc | null | undefined
): ExerciseSyncDoc | null {
  const l = sanitizeExerciseSyncDoc(local ?? null);
  const c = sanitizeExerciseSyncDoc(cloud ?? null);
  if (!l) return c;
  if (!c) return l;
  return {
    version: 1,
    memo: mergeSection(l.memo, c.memo),
    examSet: mergeSection(l.examSet, c.examSet),
    single: mergeSection(l.single, c.single),
  };
}

// ---------------------------------------------------------------------------
// ローカル（localStorage）との出し入れ
// ---------------------------------------------------------------------------

export function buildMemoSectionFromLocal(updatedAt: string): MemoExerciseSyncSection {
  return {
    session: loadActiveMemoExerciseSession(),
    timer: loadMemoExerciseTimerState(),
    updatedAt,
  };
}

export function buildExamSetSectionFromLocal(updatedAt: string): ExamSetSyncSection {
  return {
    session: loadActiveExamSetSession(),
    timer: loadExamSetTimerState(),
    updatedAt,
  };
}

export function buildSingleSectionFromLocal(updatedAt: string): SingleExerciseSyncSection {
  return {
    session: loadActiveSingleExerciseSession(),
    timer: loadSingleExerciseTimerState(),
    updatedAt,
  };
}

/**
 * 同期ドキュメントのローカル控えを読む。無い場合は現在のローカル演習から
 * updatedAt=epoch で組み立てる（クラウド側の実データがあれば必ずそちらが勝ち、
 * クラウドが無ければこの控えがそのまま初回 push に乗る）。
 */
export function loadOrBuildExerciseSyncDoc(): ExerciseSyncDoc {
  try {
    const raw = localStorage.getItem(EXERCISE_SYNC_DOC_STORAGE_KEY);
    if (raw) {
      const doc = sanitizeExerciseSyncDoc(JSON.parse(raw));
      if (doc) {
        return {
          version: 1,
          memo: doc.memo ?? buildMemoSectionFromLocal(EPOCH_ISO),
          examSet: doc.examSet ?? buildExamSetSectionFromLocal(EPOCH_ISO),
          single: doc.single ?? buildSingleSectionFromLocal(EPOCH_ISO),
        };
      }
    }
  } catch {
    /* fall through to build */
  }
  return {
    version: 1,
    memo: buildMemoSectionFromLocal(EPOCH_ISO),
    examSet: buildExamSetSectionFromLocal(EPOCH_ISO),
    single: buildSingleSectionFromLocal(EPOCH_ISO),
  };
}

export function saveStoredExerciseSyncDoc(doc: ExerciseSyncDoc): void {
  try {
    localStorage.setItem(EXERCISE_SYNC_DOC_STORAGE_KEY, JSON.stringify(doc));
  } catch {
    // v289: 無言にせず保存失敗を通知する
    notifySaveFailure('演習の途中状態の保存', async () => {
      try {
        localStorage.setItem(EXERCISE_SYNC_DOC_STORAGE_KEY, JSON.stringify(doc));
        return true;
      } catch {
        return false;
      }
    });
  }
}

/**
 * セクションの中身（updatedAt を除く）の比較キー。
 * メモ演習の session.createdAt は保存のたびに振り直される意味のない値なので除外する。
 */
export function exerciseSectionContentKey(
  section: MemoExerciseSyncSection | ExamSetSyncSection | SingleExerciseSyncSection | null,
  kind: 'memo' | 'examSet' | 'single'
): string {
  if (!section) return 'null';
  const session: any = section.session ? { ...section.session } : null;
  if (kind === 'memo' && session) delete session.createdAt;
  return JSON.stringify({ session, timer: section.timer });
}

/**
 * リモートで新しいセクションだけを localStorage へ書き戻す。
 * 通知は抑止される（適用中フラグ＋抑止窓）ので、再通知で updatedAt が跳ねない。
 * 書き戻したセクションがあれば true。
 */
export function applyExerciseSectionsToLocal(
  doc: ExerciseSyncDoc,
  kinds: Array<'memo' | 'examSet' | 'single'>
): boolean {
  if (kinds.length === 0) return false;
  suppressExerciseSyncNotifications(3000);
  withApplyingRemoteExerciseSync(() => {
    for (const kind of kinds) {
      if (kind === 'memo' && doc.memo) {
        saveActiveMemoExerciseSession(doc.memo.session);
        saveMemoExerciseTimerState(doc.memo.timer ?? DEFAULT_MEMO_TIMER_STATE);
      }
      if (kind === 'examSet' && doc.examSet) {
        saveActiveExamSetSession(doc.examSet.session);
        saveExamSetTimerState(doc.examSet.timer ?? { ...DEFAULT_EXAM_SET_TIMER_STATE });
      }
      if (kind === 'single' && doc.single) {
        saveActiveSingleExerciseSession(doc.single.session);
        saveSingleExerciseTimerState(doc.single.timer ?? { ...DEFAULT_SINGLE_EXERCISE_TIMER_STATE });
      }
    }
  });
  return true;
}
