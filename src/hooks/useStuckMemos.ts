import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createEmptyStuckMemoDoc,
  createStuckMemoId,
  loadStuckMemos,
  sanitizeStuckMemoDoc,
  saveStuckMemos,
  type StuckMemoDoc,
  type StuckMemoSource,
} from '../lib/stuckMemos';

export interface UseStuckMemosOptions {
  onSaved?: () => void;
}

/**
 * 詰まりどころメモの状態管理。
 * localStorage に保存し、変更時は onSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の stuck_memos.json 経由（useGistSync / App が受け渡す）。
 */
export function useStuckMemos(options?: UseStuckMemosOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [doc, setDoc] = useState<StuckMemoDoc | null>(() => loadStuckMemos());

  useEffect(() => {
    saveStuckMemos(doc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [doc]);

  /** 変更を加えた新しいドキュメントを作る共通処理（版と更新日時を進める） */
  const mutate = useCallback((fn: (draft: StuckMemoDoc, now: string) => StuckMemoDoc) => {
    const now = new Date().toISOString();
    setDoc((prev) => {
      const base = prev ?? createEmptyStuckMemoDoc(now);
      const next = fn({ ...base }, now);
      return { ...next, versionId: createStuckMemoId('smv', now), updatedAt: now };
    });
  }, []);

  /** 詰まりどころメモを追加する */
  const addMemo = useCallback(
    (problemId: string, text: string, source: StuckMemoSource) => {
      const body = (text || '').trim();
      if (!problemId || !body) return;
      mutate((draft, now) => ({
        ...draft,
        memos: [
          ...draft.memos,
          {
            id: createStuckMemoId('sm', now),
            problemId,
            text: body,
            source,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }));
    },
    [mutate]
  );

  /** メモの本文を編集する */
  const updateMemoText = useCallback(
    (memoId: string, text: string) => {
      const body = (text || '').trim();
      if (!memoId || !body) return;
      mutate((draft, now) => ({
        ...draft,
        memos: draft.memos.map((m) => (m.id === memoId ? { ...m, text: body, updatedAt: now } : m)),
      }));
    },
    [mutate]
  );

  /** メモを1件削除する（墓標を立てる） */
  const deleteMemo = useCallback(
    (memoId: string) => {
      if (!memoId) return;
      mutate((draft) => ({
        ...draft,
        memos: draft.memos.filter((m) => m.id !== memoId),
        deletedMemoIds: Array.from(new Set([...draft.deletedMemoIds, memoId])),
      }));
    },
    [mutate]
  );

  /** Gist マージ結果など、外部から届いたドキュメントで置き換える */
  const replaceDoc = useCallback((next: StuckMemoDoc | null) => {
    setDoc((prev) => {
      const cleaned = sanitizeStuckMemoDoc(next ?? null);
      const sig = (d: StuckMemoDoc | null) =>
        d ? `${d.versionId}@${d.updatedAt}#${d.memos.length}` : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { doc, addMemo, updateMemoText, deleteMemo, replaceDoc };
}
