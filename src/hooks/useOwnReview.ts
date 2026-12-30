import { useState, useEffect, useCallback, useRef } from 'react';
import {
  applyReviewProposals as applyReviewProposalsToDoc,
  createEmptyOwnReviewDoc,
  createOwnReviewId,
  loadOwnReview,
  sanitizeOwnReviewDoc,
  saveOwnReview,
  type OwnReviewDoc,
} from '../lib/ownReview';
import type { MuseReviewProposal } from '../lib/musePatrol';

export interface UseOwnReviewOptions {
  onSaved?: () => void;
}

/**
 * 自分の復習リストの状態管理。
 * localStorage に保存し、変更時は onSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の own_review.json 経由（useGistSync / App が受け渡す）。
 */
export function useOwnReview(options?: UseOwnReviewOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [doc, setDoc] = useState<OwnReviewDoc | null>(() => loadOwnReview());

  useEffect(() => {
    saveOwnReview(doc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [doc]);

  /** 変更を加えた新しいドキュメントを作る共通処理（版と更新日時を進める） */
  const mutate = useCallback((fn: (draft: OwnReviewDoc, now: string) => OwnReviewDoc) => {
    const now = new Date().toISOString();
    setDoc((prev) => {
      const base = prev ?? createEmptyOwnReviewDoc(now);
      const next = fn({ ...base }, now);
      return { ...next, versionId: createOwnReviewId('orv', now), updatedAt: now };
    });
  }, []);

  /** 復習リストに問題を入れる（理由がタイトルになる。理由は空でもよい v140〜） */
  const addItem = useCallback(
    (problemId: string, reason: string) => {
      const text = (reason || '').trim();
      if (!problemId) return;
      mutate((draft, now) => ({
        ...draft,
        items: [
          ...draft.items,
          {
            id: createOwnReviewId('ori', now),
            problemId,
            reason: text,
            createdAt: now,
            updatedAt: now,
          },
        ],
      }));
    },
    [mutate]
  );

  /** 理由（タイトル）を編集する（空にして理由なしに戻すこともできる v140〜） */
  const updateReason = useCallback(
    (itemId: string, reason: string) => {
      const text = (reason || '').trim();
      if (!itemId) return;
      mutate((draft, now) => ({
        ...draft,
        items: draft.items.map((it) => (it.id === itemId ? { ...it, reason: text, updatedAt: now } : it)),
      }));
    },
    [mutate]
  );

  /** 完了した項目を未完了に戻す（v224〜。reopenedAt を記録し、理由・記録は消さない） */
  const reopenItem = useCallback(
    (itemId: string) => {
      if (!itemId) return;
      mutate((draft, now) => ({
        ...draft,
        items: draft.items.map((it) =>
          it.id === itemId ? { ...it, reopenedAt: now, updatedAt: now } : it
        ),
      }));
    },
    [mutate]
  );

  /** リストから1件外す（墓標を立てる） */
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

  /**
   * 復習リスト提案（巡回ファイルの reviewProposals）を自動追加する（v222〜）。
   * 変更が無い時は何もしない（版を進めず同期も発火させない）。
   */
  const applyReviewProposals = useCallback(
    (proposals: MuseReviewProposal[], validProblemIds: Set<string>) => {
      if (proposals.length === 0) return;
      const now = new Date().toISOString();
      setDoc((prev) => {
        const base = prev ?? createEmptyOwnReviewDoc(now);
        const result = applyReviewProposalsToDoc(base, proposals, validProblemIds, now);
        if (!result.changed) return prev;
        return { ...result.doc, versionId: createOwnReviewId('orv', now), updatedAt: now };
      });
    },
    []
  );

  /** Gist マージ結果など、外部から届いたドキュメントで置き換える */
  const replaceDoc = useCallback((next: OwnReviewDoc | null) => {
    setDoc((prev) => {
      const cleaned = sanitizeOwnReviewDoc(next ?? null);
      const sig = (d: OwnReviewDoc | null) =>
        d ? `${d.versionId}@${d.updatedAt}#${d.items.length}` : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { doc, addItem, updateReason, reopenItem, deleteItem, applyReviewProposals, replaceDoc };
}
