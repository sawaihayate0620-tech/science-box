import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createStuckEvent,
  loadStuckEvents,
  pruneStuckEvents,
  sanitizeStuckEvents,
  saveStuckEvents,
  type QuizRecallResult,
  type StuckEvent,
} from '../lib/stuckEvents';
import { useDexieHydration } from './useDexieHydration';
import { STUCK_EVENTS_STORAGE_KEY } from '../lib/stuckEvents';
import type { ReviewRating } from '../lib/review';

export interface UseStuckEventsOptions {
  onEventsSaved?: (events: StuckEvent[]) => void;
}

/**
 * 「詰まり」イベント履歴の状態管理。
 * localStorage に保存し、変更時は onEventsSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の stuck_events.json 経由（useGistSync / App が受け渡す）。
 */
export function useStuckEvents(options?: UseStuckEventsOptions) {
  const isInitialMount = useRef(true);
  const onEventsSavedRef = useRef(options?.onEventsSaved);
  useEffect(() => {
    onEventsSavedRef.current = options?.onEventsSaved;
  }, [options?.onEventsSaved]);

  const [events, setEvents] = useState<StuckEvent[]>(() => loadStuckEvents());

  // Dexie 移行が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(STUCK_EVENTS_STORAGE_KEY, (json) => {
    try {
      const next = pruneStuckEvents(sanitizeStuckEvents(JSON.parse(json)));
      setEvents((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視して現在の状態を保つ */
    }
  });

  useEffect(() => {
    saveStuckEvents(events);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onEventsSavedRef.current?.(events);
  }, [events]);

  /** 初手クイズの自己判定を記録する */
  const recordQuizResult = useCallback((problemId: string, result: QuizRecallResult) => {
    if (!problemId) return;
    setEvents((prev) => pruneStuckEvents([...prev, createStuckEvent('quiz', problemId, result)]));
  }, []);

  /** 「今日の復習」の評価を記録する */
  const recordReviewRating = useCallback((problemId: string, rating: ReviewRating) => {
    if (!problemId) return;
    setEvents((prev) => pruneStuckEvents([...prev, createStuckEvent('review', problemId, rating)]));
  }, []);

  /** Gist マージ結果など、外部から届いた履歴で置き換える */
  const replaceEvents = useCallback((next: StuckEvent[]) => {
    setEvents((prev) => {
      const pruned = pruneStuckEvents(next || []);
      const same =
        prev.length === pruned.length &&
        prev.every((e, i) => e.id === pruned[i].id && e.at === pruned[i].at);
      return same ? prev : pruned;
    });
  }, []);

  return { events, recordQuizResult, recordReviewRating, replaceEvents };
}
