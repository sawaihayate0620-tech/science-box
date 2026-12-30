/** 演習の途中状態（メモ演習／本番セット）の同期ドキュメントの状態を1か所に集めたフック
 * （v151で App.tsx から切り出し。Issue #26 第3段-2）。
 * 状態と読み直し用の控え（ref）だけを持ち、同期マージの適用は App 側に残す。
 * 初期の組み立て方は App.tsx 時代と完全に同一。 */
import { useRef, useState } from 'react';
import {
  loadOrBuildExerciseSyncDoc,
  type ExerciseSyncDoc,
} from '../lib/exerciseSessions';

export function useExerciseSessions() {
  // 演習の途中状態（メモ演習／本番セット）の同期ドキュメント。
  // ローカルの演習保存は exerciseSyncSignal 経由で通知され、App 側で doc を組み直す。
  const [exerciseSessions, setExerciseSessions] = useState<ExerciseSyncDoc>(() => loadOrBuildExerciseSyncDoc());
  const exerciseDocRef = useRef<ExerciseSyncDoc>(exerciseSessions);
  exerciseDocRef.current = exerciseSessions;

  return { exerciseSessions, setExerciseSessions, exerciseDocRef };
}
