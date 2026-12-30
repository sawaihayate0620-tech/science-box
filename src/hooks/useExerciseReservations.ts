import { useState, useEffect, useCallback, useRef } from 'react';
import {
  applyReservationPriorities,
  createEmptyReservationDoc,
  createReservationId,
  loadReservations,
  sanitizeReservationDoc,
  saveReservations,
  type ExerciseReservationDoc,
  type ReservationKind,
} from '../lib/exerciseReservations';

export interface UseExerciseReservationsOptions {
  onSaved?: () => void;
}

/**
 * 演習の予約ボックスの状態管理。
 * localStorage に保存し、変更時は onSaved（= 同期の自動送信の発火）に通知する。
 * 端末間共有は同期ファイル exercise_reservations.json 経由。
 */
export function useExerciseReservations(options?: UseExerciseReservationsOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [doc, setDoc] = useState<ExerciseReservationDoc | null>(() => loadReservations());

  useEffect(() => {
    saveReservations(doc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [doc]);

  /** 変更を加えた新しいドキュメントを作る共通処理（版と更新日時を進める） */
  const mutate = useCallback((fn: (draft: ExerciseReservationDoc, now: string) => ExerciseReservationDoc) => {
    const now = new Date().toISOString();
    setDoc((prev) => {
      const base = prev ?? createEmptyReservationDoc(now);
      const next = fn({ ...base }, now);
      return { ...next, versionId: createReservationId('rsv', now), updatedAt: now };
    });
  }, []);

  /** 予約ボックスに問題を入れる（同じ問題×同じボックスは2回入れない） */
  const addItem = useCallback(
    (problemId: string, kind: ReservationKind) => {
      if (!problemId) return;
      mutate((draft, now) => {
        if (draft.items.some((it) => it.problemId === problemId && it.kind === kind)) return draft;
        return {
          ...draft,
          items: [
            ...draft.items,
            {
              id: createReservationId('rsi', now),
              problemId,
              kind,
              createdAt: now,
              updatedAt: now,
            },
          ],
        };
      });
    },
    [mutate]
  );

  /** ボックスから1件外す（墓標を立てる） */
  const deleteItem = useCallback(
    (itemId: string) => {
      if (!itemId) return;
      mutate((draft) => ({
        ...draft,
        items: draft.items.filter((it) => it.id !== itemId),
        deletedItemIds: Array.from(new Set([...draft.deletedItemIds, itemId])),
      }));
    },
    [mutate]
  );

  /** 問題IDとボックス種別から外す（窓の「外す」・演習で取りに行った時の消化に使う） */
  const deleteByProblem = useCallback(
    (problemId: string, kind: ReservationKind) => {
      if (!problemId) return;
      mutate((draft) => {
        const targets = draft.items.filter((it) => it.problemId === problemId && it.kind === kind);
        if (targets.length === 0) return draft;
        return {
          ...draft,
          items: draft.items.filter((it) => !(it.problemId === problemId && it.kind === kind)),
          deletedItemIds: Array.from(new Set([...draft.deletedItemIds, ...targets.map((t) => t.id)])),
        };
      });
    },
    [mutate]
  );

  /** 押した順番で優先順位を付け直す（v334）。並びに入っていない予約は順位なしに戻る */
  const setPriorities = useCallback(
    (kind: ReservationKind, orderedItemIds: string[]) => {
      mutate((draft, now) => ({
        ...draft,
        items: applyReservationPriorities(draft.items, kind, orderedItemIds, now),
      }));
    },
    [mutate]
  );

  /** 同期マージ結果など、外部から届いたドキュメントで置き換える */
  const replaceDoc = useCallback((next: ExerciseReservationDoc | null) => {
    setDoc((prev) => {
      const cleaned = sanitizeReservationDoc(next ?? null);
      const sig = (d: ExerciseReservationDoc | null) =>
        d
          ? `${d.versionId}@${d.updatedAt}#${d.items.map((it) => `${it.id}:${it.kind}:${it.problemId}:${it.priority ?? ''}@${it.updatedAt}`).join(',')}#${d.deletedItemIds.join(',')}`
          : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { doc, addItem, deleteItem, deleteByProblem, setPriorities, replaceDoc };
}
