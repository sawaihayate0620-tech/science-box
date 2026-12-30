import { useState, useEffect, useCallback, useRef } from 'react';
import {
  loadMistakeRecords,
  mergeMistakeRecords,
  sanitizeMistakeRecords,
  saveMistakeRecords,
  type MistakeRecord,
} from '../lib/mistakeRecords';
import { useDexieHydration } from './useDexieHydration';
import { MISTAKE_RECORDS_STORAGE_KEY } from '../lib/mistakeRecords';
import { getLocalDeletedMistakeRecordIds, recordLocalDeletedMistakeRecordId } from '../lib/deletedIds';

export interface UseMistakeRecordsOptions {
  onRecordsSaved?: (records: MistakeRecord[]) => void;
}

/**
 * 実戦ミス記録の状態管理。
 * localStorage に保存し、変更時は onRecordsSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の mistake_records.json 経由（useGistSync / App が受け渡す）。
 * 削除は墓標（deleted_ids.json）に記録して他端末へ伝播させる。
 */
export function useMistakeRecords(options?: UseMistakeRecordsOptions) {
  const isInitialMount = useRef(true);
  const onRecordsSavedRef = useRef(options?.onRecordsSaved);
  useEffect(() => {
    onRecordsSavedRef.current = options?.onRecordsSaved;
  }, [options?.onRecordsSaved]);

  const [records, setRecords] = useState<MistakeRecord[]>(() => loadMistakeRecords());

  // Dexie 移行が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(MISTAKE_RECORDS_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeMistakeRecords(JSON.parse(json));
      setRecords((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視して現在の状態を保つ */
    }
  });

  useEffect(() => {
    saveMistakeRecords(records);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onRecordsSavedRef.current?.(records);
  }, [records]);

  /** 取り込んだ記録を追加する（既存と和集合マージし、墓標済みは入れない） */
  const addRecords = useCallback((newRecords: MistakeRecord[]) => {
    if (!newRecords || newRecords.length === 0) return;
    const deleted = new Set(getLocalDeletedMistakeRecordIds());
    setRecords((prev) => mergeMistakeRecords(prev, newRecords, deleted));
  }, []);

  /** 記録を削除する（墓標を残すので、他端末のマージでも復活しない） */
  const removeRecord = useCallback((id: string) => {
    if (!id) return;
    recordLocalDeletedMistakeRecordId(id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  /** Gist マージ結果など、外部から届いた記録で置き換える */
  const replaceRecords = useCallback((next: MistakeRecord[]) => {
    const deleted = new Set(getLocalDeletedMistakeRecordIds());
    setRecords((prev) => {
      const cleaned = sanitizeMistakeRecords(next || []).filter((r) => !deleted.has(r.id));
      const same =
        prev.length === cleaned.length &&
        prev.every((r, i) => r.id === cleaned[i].id && r.problemId === cleaned[i].problemId);
      return same ? prev : cleaned;
    });
  }, []);

  return { records, addRecords, removeRecord, replaceRecords };
}
