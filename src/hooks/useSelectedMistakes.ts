import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createSelectedMistakeId,
  loadSelectedMistakes,
  mergeSelectedMistakes,
  sanitizeSelectedMistakes,
  saveSelectedMistakes,
  type SelectedMistake,
} from '../lib/selectedMistakes';
import { useDexieHydration } from './useDexieHydration';
import { SELECTED_MISTAKES_STORAGE_KEY } from '../lib/selectedMistakes';
import { getLocalDeletedSelectedMistakeIds, recordLocalDeletedSelectedMistakeId } from '../lib/deletedIds';

export interface UseSelectedMistakesOptions {
  onRecordsSaved?: (records: SelectedMistake[]) => void;
}

export interface SelectedMistakeDraft {
  problemId: string;
  sectionTitle: string | null;
  sectionIndex: number;
  quoteText: string;
  comment: string;
}

/**
 * 選択式ミス記録の状態管理。
 * localStorage に保存し、変更時は onRecordsSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の selected_mistakes.json 経由（useGistSync / App が受け渡す）。
 * 削除は墓標（deleted_ids.json）に記録して他端末へ伝播させる。
 */
export function useSelectedMistakes(options?: UseSelectedMistakesOptions) {
  const isInitialMount = useRef(true);
  const onRecordsSavedRef = useRef(options?.onRecordsSaved);
  useEffect(() => {
    onRecordsSavedRef.current = options?.onRecordsSaved;
  }, [options?.onRecordsSaved]);

  const [records, setRecords] = useState<SelectedMistake[]>(() => loadSelectedMistakes());

  // Dexie 移行が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(SELECTED_MISTAKES_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeSelectedMistakes(JSON.parse(json));
      setRecords((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視して現在の状態を保つ */
    }
  });

  useEffect(() => {
    saveSelectedMistakes(records);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onRecordsSavedRef.current?.(records);
  }, [records]);

  /** 段落＋コメントの記録を1件追加する */
  const addRecord = useCallback((draft: SelectedMistakeDraft) => {
    const quoteText = (draft.quoteText || '').trim();
    if (!draft.problemId || !quoteText) return;
    const now = new Date().toISOString();
    const record: SelectedMistake = {
      id: createSelectedMistakeId(now),
      problemId: draft.problemId,
      sectionTitle: draft.sectionTitle,
      sectionIndex: draft.sectionIndex,
      quoteText,
      comment: draft.comment || '',
      createdAt: now,
      updatedAt: now,
    };
    const deleted = new Set(getLocalDeletedSelectedMistakeIds());
    setRecords((prev) => mergeSelectedMistakes(prev, [record], deleted));
  }, []);

  /** コメントを後から編集する（updatedAt を進めるのでマージで伝播する） */
  const updateComment = useCallback((id: string, comment: string) => {
    if (!id) return;
    const now = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, comment: comment || '', updatedAt: now } : r))
    );
  }, []);

  /** 引用文を後から修正する（v365。空にはできない。updatedAt を進めるのでマージで伝播する） */
  const updateQuote = useCallback((id: string, quoteText: string) => {
    if (!id || !quoteText || !quoteText.trim()) return;
    const now = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, quoteText, updatedAt: now } : r))
    );
  }, []);

  /** 記録を削除する（墓標を残すので、他端末のマージでも復活しない） */
  const removeRecord = useCallback((id: string) => {
    if (!id) return;
    recordLocalDeletedSelectedMistakeId(id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  /** Gist マージ結果など、外部から届いた記録で置き換える */
  const replaceRecords = useCallback((next: SelectedMistake[]) => {
    const deleted = new Set(getLocalDeletedSelectedMistakeIds());
    setRecords((prev) => {
      const cleaned = sanitizeSelectedMistakes(next || []).filter((r) => !deleted.has(r.id));
      const sig = (arr: SelectedMistake[]) =>
        arr.map((r) => `${r.id}@${r.updatedAt}#${r.comment.length}:${(r.quoteText || '').length}`).join(',');
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { records, addRecord, updateComment, updateQuote, removeRecord, replaceRecords };
}
