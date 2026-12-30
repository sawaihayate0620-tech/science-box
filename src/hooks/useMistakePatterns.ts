import { useState, useEffect, useCallback, useRef } from 'react';
import {
  loadMistakePatterns,
  makeMistakePatternDoc,
  parseMistakeFeedback,
  sanitizeMistakePatternDoc,
  saveMistakePatterns,
  createPatternVersionId,
  type MistakePatternDoc,
} from '../lib/mistakePatterns';
import { useDexieHydration } from './useDexieHydration';
import { MISTAKE_PATTERNS_STORAGE_KEY } from '../lib/mistakePatterns';

export interface UseMistakePatternsOptions {
  onSaved?: () => void;
}

export type ImportFeedbackResult =
  | { ok: true; doc: MistakePatternDoc }
  | { ok: false; analysisText: string };

/**
 * 外部AIフィードバック（判定用パターン）の状態管理。
 * localStorage に保存し、変更時は onSaved（= Gist 自動同期の発火）に通知する。
 * 端末間共有は Gist の mistake_patterns.json 経由（useGistSync / App が受け渡す）。
 * 取り込み・パターン削除のたびに版（versionId）が進み、旧版で判定した
 * 「ミスりそう」キャッシュは自動的に無効になる（判定側が版を照合する）。
 */
export function useMistakePatterns(options?: UseMistakePatternsOptions) {
  const isInitialMount = useRef(true);
  const onSavedRef = useRef(options?.onSaved);
  useEffect(() => {
    onSavedRef.current = options?.onSaved;
  }, [options?.onSaved]);

  const [doc, setDoc] = useState<MistakePatternDoc | null>(() => loadMistakePatterns());

  // Dexie 移行が完了したら新側の内容へ追随する（失敗時は通知が来ず旧のまま動く）
  useDexieHydration(MISTAKE_PATTERNS_STORAGE_KEY, (json) => {
    try {
      const next = sanitizeMistakePatternDoc(JSON.parse(json));
      setDoc((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
    } catch {
      /* 壊れた通知内容は無視して現在の状態を保つ */
    }
  });

  useEffect(() => {
    saveMistakePatterns(doc);
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    onSavedRef.current?.();
  }, [doc]);

  /**
   * フィードバック全文を取り込む。パターンブロックが1つも取れない場合は
   * 保存せず { ok: false } を返す（既存のパターンを空で上書きしない）。
   */
  const importFeedback = useCallback((text: string): ImportFeedbackResult => {
    const parsed = parseMistakeFeedback(text || '');
    if (parsed.patterns.length === 0) {
      return { ok: false, analysisText: parsed.analysisText };
    }
    const next = makeMistakePatternDoc(parsed.analysisText, parsed.patterns);
    setDoc(next);
    return { ok: true, doc: next };
  }, []);

  /** 分析テキストだけを保存する（パターンなしの新しい版になる。判定は無効化される） */
  const importAnalysisOnly = useCallback((text: string): MistakePatternDoc => {
    const parsed = parseMistakeFeedback(text || '');
    const next = makeMistakePatternDoc(parsed.analysisText || (text || '').trim(), []);
    setDoc(next);
    return next;
  }, []);

  /** パターンを1件削除する（版を進めるので、そのパターン絡みの判定も無効になる） */
  const deletePattern = useCallback((patternId: string) => {
    if (!patternId) return;
    const now = new Date().toISOString();
    setDoc((prev) => {
      if (!prev) return prev;
      const patterns = prev.patterns.filter((p) => p.id !== patternId);
      if (patterns.length === prev.patterns.length) return prev;
      return { ...prev, versionId: createPatternVersionId(now), importedAt: now, patterns };
    });
  }, []);

  /** Gist マージ結果など、外部から届いたドキュメントで置き換える */
  const replaceDoc = useCallback((next: MistakePatternDoc | null) => {
    setDoc((prev) => {
      const cleaned = sanitizeMistakePatternDoc(next ?? null);
      const sig = (d: MistakePatternDoc | null) =>
        d ? `${d.versionId}@${d.importedAt}#${d.patterns.length}:${d.analysisText.length}` : '';
      return sig(prev) === sig(cleaned) ? prev : cleaned;
    });
  }, []);

  return { doc, importFeedback, importAnalysisOnly, deletePattern, replaceDoc };
}
