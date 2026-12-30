import { useState, useEffect, useCallback, useRef } from 'react';
import {
  createSideMemoId,
  loadSideMemos,
  mergeSideMemos,
  sanitizeSideMemos,
  saveSideMemos,
  SIDE_MEMOS_STORAGE_KEY,
  type SideMemo,
  type SideMemoKind,
} from '../lib/sideMemos';
import { useDexieHydration } from './useDexieHydration';
import { getLocalDeletedSideMemoIds, recordLocalDeletedSideMemoId } from '../lib/deletedIds';

export interface UseSideMemosOptions {
  onRecordsSaved?: (records: SideMemo[]) => void;
}

export interface SideMemoDraft {
  problemId: string;
  sectionTitle: string | null;
  sectionIndex: number;
  quoteText: string;
  /** 引用元。'chat' は保存された質疑応答ノート（v212〜） */
  source?: 'chat';
  /** 引用箇所の前後の文脈（v213〜、位置特定用） */
  anchorBefore?: string;
  anchorAfter?: string;
  comment?: string;
  kind?: SideMemoKind;
}

/**
 * 付箋メモの状態管理（v211〜）。
 * 保存・同期・削除の形は選択式ミス記録（useSelectedMistakes）と同じ。
 */
export function useSideMemos(options?: UseSideMemosOptions) {
  const isInitialMount = useRef(true);
  const onRecordsSavedRef = useRef(options?.onRecordsSaved);
  useEffect(() => {
    onRecordsSavedRef.current = options?.onRecordsSaved;
  }, [options?.onRecordsSaved]);

  const [records, setRecords] = useState<SideMemo[]>(() => loadSideMemos());

  useDexieHydration(SIDE_MEMOS_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeSideMemos(JSON.parse(json));
      setRecords((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視 */
    }
  });

  useEffect(() => {
    saveSideMemos(records);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onRecordsSavedRef.current?.(records);
  }, [records]);

  /** 引用カードを1件追加し、作ったメモを返す（引き出しを開いて編集させるため） */
  const addMemo = useCallback((draft: SideMemoDraft): SideMemo | null => {
    const quoteText = (draft.quoteText || '').trim();
    if (!draft.problemId || !quoteText) return null;
    const now = new Date().toISOString();
    const record: SideMemo = {
      id: createSideMemoId(now),
      problemId: draft.problemId,
      sectionTitle: draft.sectionTitle,
      sectionIndex: draft.sectionIndex,
      quoteText,
      ...(draft.source === 'chat' ? { source: 'chat' as const } : {}),
      ...(draft.anchorBefore ? { anchorBefore: draft.anchorBefore.slice(-120) } : {}),
      ...(draft.anchorAfter ? { anchorAfter: draft.anchorAfter.slice(0, 120) } : {}),
      comment: draft.comment || '',
      kind: draft.kind || 'wakaranai',
      helpRequestedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    const deleted = new Set(getLocalDeletedSideMemoIds());
    setRecords((prev) => mergeSideMemos(prev, [record], deleted));
    return record;
  }, []);

  const updateMemo = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          SideMemo,
          | 'comment'
          | 'kind'
          | 'quoteText'
          | 'sectionTitle'
          | 'sectionIndex'
          | 'source'
          | 'anchorBefore'
          | 'anchorAfter'
        >
      >
    ) => {
      if (!id) return;
      const now = new Date().toISOString();
      setRecords((prev) =>
        prev.map((r) => {
          if (r.id !== id) return r;
          const next: SideMemo = { ...r, ...patch, updatedAt: now };
          if ('source' in patch && patch.source !== 'chat') delete next.source;
          return next;
        })
      );
    },
    []
  );

  /** 「助けを呼ぶ」: 依頼時刻を刻む。再依頼も同じ（新しい依頼として扱う） */
  const requestHelp = useCallback((id: string) => {
    if (!id) return;
    const now = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, helpRequestedAt: now, updatedAt: now } : r))
    );
  }, []);

  /** 「助けを取り消す」: 取り消し時刻を刻む（マージで依頼が復活しないため） */
  const cancelHelp = useCallback((id: string) => {
    if (!id) return;
    const now = new Date().toISOString();
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, helpCancelledAt: now, updatedAt: now } : r))
    );
  }, []);

  const removeMemo = useCallback((id: string) => {
    if (!id) return;
    recordLocalDeletedSideMemoId(id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const replaceRecords = useCallback((next: SideMemo[]) => {
    const deleted = new Set(getLocalDeletedSideMemoIds());
    setRecords((prev) => {
      const cleaned = sanitizeSideMemos(next || []).filter((r) => !deleted.has(r.id));
      const sig = (arr: SideMemo[]) =>
        arr
          .map((r) => `${r.id}@${r.updatedAt}#${r.comment.length}:${(r.quoteText || '').length}:${r.helpRequestedAt || ''}:${r.helpCancelledAt || ''}`)
          .join(',');
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { records, addMemo, updateMemo, requestHelp, cancelHelp, removeMemo, replaceRecords };
}
