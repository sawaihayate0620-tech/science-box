/**
 * 演習セッション同期のための小さな通知モジュール。
 * storage 層（memoExerciseStorage / examSetStorage）と App の間を
 * 循環 import なしでつなぐために、import を一切持たない。
 *
 * - ローカル保存 → notifyExerciseLocalChange(section) で App に知らせる
 * - リモート適用中は withApplyingRemoteExerciseSync / suppress で通知を抑止し、
 *   「適用 → 保存 → 再通知 → updatedAt が跳ね上がる」無限ループを防ぐ
 */

export type ExerciseSyncSectionKind = 'memo' | 'examSet' | 'single';

export const EXERCISE_REMOTE_APPLIED_EVENT = 'shisou:exercise-remote-applied';

type Listener = (section: ExerciseSyncSectionKind) => void;

const listeners = new Set<Listener>();
let applyingRemote = false;
let suppressUntilMs = 0;

export function subscribeExerciseLocalChange(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isApplyingRemoteExerciseSync(): boolean {
  return applyingRemote || Date.now() < suppressUntilMs;
}

/** リモート適用中の保存では通知を出さない（同期適用であることを示すフラグ） */
export function withApplyingRemoteExerciseSync<T>(fn: () => T): T {
  const prev = applyingRemote;
  applyingRemote = true;
  try {
    return fn();
  } finally {
    applyingRemote = prev;
  }
}

/**
 * 一定時間、通知を抑止する。リモート適用後にタブ側が state を再読込して
 * 保存し直す際の「エコー通知」もこの窓の中で抑える。
 */
export function suppressExerciseSyncNotifications(ms = 3000): void {
  suppressUntilMs = Math.max(suppressUntilMs, Date.now() + ms);
}

export function notifyExerciseLocalChange(section: ExerciseSyncSectionKind): void {
  if (isApplyingRemoteExerciseSync()) return;
  listeners.forEach((listener) => {
    try {
      listener(section);
    } catch (err) {
      console.error('exercise sync listener failed:', err);
    }
  });
}
