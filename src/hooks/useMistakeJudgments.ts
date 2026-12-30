import { useState, useEffect, useCallback, useRef } from 'react';
import {
  loadMistakeJudgments,
  mergeMistakeJudgments,
  sanitizeMistakeJudgments,
  saveMistakeJudgments,
  type MistakeJudgment,
} from '../lib/mistakeJudgments';
import { useDexieHydration } from './useDexieHydration';
import { MISTAKE_JUDGMENTS_STORAGE_KEY } from '../lib/mistakeJudgments';

export interface UseMistakeJudgmentsOptions {
  onSaved?: () => void;
}

/**
 * 内部AI「ミスりそう」判定キャッシュの状態管理。
 * localStorage に保存し、変更時は onSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の mistake_judgments.json 経由（useGistSync / App が受け渡す）。
 */
export function useMistakeJudgments(options?: UseMistakeJudgmentsOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [judgments, setJudgments] = useState<MistakeJudgment[]>(() => loadMistakeJudgments());

  // Dexie 移行が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(MISTAKE_JUDGMENTS_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeMistakeJudgments(JSON.parse(json));
      setJudgments((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視して現在の状態を保つ */
    }
  });

  useEffect(() => {
    saveMistakeJudgments(judgments);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [judgments]);

  /** 判定結果を1件保存する（同じ問題の古い判定は新しい方で置き換わる） */
  const upsertJudgment = useCallback((judgment: MistakeJudgment) => {
    if (!judgment || !judgment.problemId) return;
    setJudgments((prev) => mergeMistakeJudgments(prev, [judgment]));
  }, []);

  /** Gist マージ結果など、外部から届いた判定一覧で置き換える */
  const replaceJudgments = useCallback((next: MistakeJudgment[]) => {
    setJudgments((prev) => {
      const cleaned = sanitizeMistakeJudgments(next || []);
      const sig = (arr: MistakeJudgment[]) =>
        arr
          .map((j) => `${j.problemId}@${j.patternVersionId}#${j.judgedAt}`)
          .sort()
          .join(',');
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { judgments, upsertJudgment, replaceJudgments };
}
