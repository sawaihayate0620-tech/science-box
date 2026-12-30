import { useState, useEffect, useCallback, useRef } from 'react';
import { recordLocalDeletedSubconsciousMemoId } from '../lib/deletedIds';
import { notifySaveFailure } from '../lib/saveNotice';
import { cleanInsightText } from '../lib/insightTextCleaner';

export interface SubconsciousMemo {
  id: string;
  text: string;
  category: string;
  priority?: 'high' | 'normal';
  isMastered: boolean;
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'science_subconscious_memos';

export const INITIAL_SUBCONSCIOUS_MEMOS: SubconsciousMemo[] = [
  {
    id: 'memo_default_1',
    text: '積分区間はヒントのかたまり',
    category: '数学・微積分',
    priority: 'high',
    isMastered: false,
    createdAt: Date.now() - 50000,
    updatedAt: Date.now() - 50000,
  },
  {
    id: 'memo_default_2',
    text: '積分区間はできるだけシンプルに',
    category: '数学・微積分',
    priority: 'high',
    isMastered: false,
    createdAt: Date.now() - 40000,
    updatedAt: Date.now() - 40000,
  },
  {
    id: 'memo_default_3',
    text: '階差数列は $n \\ge 2$ の時から',
    category: '数学・数列',
    priority: 'high',
    isMastered: false,
    createdAt: Date.now() - 30000,
    updatedAt: Date.now() - 30000,
  },
  {
    id: 'memo_default_4',
    text: '対称性はまず $x=0$ や $x=a$ で疑う',
    category: '数学・図形/関数',
    priority: 'normal',
    isMastered: false,
    createdAt: Date.now() - 20000,
    updatedAt: Date.now() - 20000,
  },
  {
    id: 'memo_default_5',
    text: '確率の「少なくとも」は余事件を考える',
    category: '数学・確率',
    priority: 'normal',
    isMastered: false,
    createdAt: Date.now() - 10000,
    updatedAt: Date.now() - 10000,
  },
];

export interface UseSubconsciousMemosOptions {
  onMemosSaved?: (memos: SubconsciousMemo[]) => void;
}

export function useSubconsciousMemos(options?: UseSubconsciousMemosOptions) {
  const isInitialMount = useRef(true);
  const onMemosSavedRef = useRef(options?.onMemosSaved);
  useEffect(() => {
    onMemosSavedRef.current = options?.onMemosSaved;
  }, [options?.onMemosSaved]);

  const [memos, setMemos] = useState<SubconsciousMemo[]>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored !== null) {
          const parsed = JSON.parse(stored);
          // 空配列は全削除済みの正しい状態。初期メモへ戻さない（v290）
          if (Array.isArray(parsed)) {
            // 一回だけの整形: 経験則ノートから移した際に残った足場
            // （### 引用・着眼点 / ### 普遍的な教訓・マイルール等）を落とす
            return parsed.map((m: SubconsciousMemo) =>
              m && typeof m.text === 'string' && /引用・着眼点|普遍的な教訓/.test(m.text)
                ? { ...m, text: cleanInsightText(m.text) }
                : m
            );
          }
        }
      }
    } catch (e) {
      console.error('Failed to load subconscious memos from localStorage:', e);
    }
    return INITIAL_SUBCONSCIOUS_MEMOS;
  });

  // Save to localStorage whenever state changes and notify
  useEffect(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(memos));
      }
    } catch (e) {
      console.error('Failed to save subconscious memos to localStorage:', e);
      notifySaveFailure('気づきメモの保存', async () => {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(memos));
          return true;
        } catch {
          return false;
        }
      });
    }

    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }

    onMemosSavedRef.current?.(memos);
  }, [memos]);

  const addMemo = useCallback((text: string, category: string = '全般', priority: 'high' | 'normal' = 'normal') => {
    const cleanText = text.trim();
    if (!cleanText) return;

    const newMemo: SubconsciousMemo = {
      id: `memo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      text: cleanText,
      category: category.trim() || '全般',
      priority,
      isMastered: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    setMemos((prev) => [newMemo, ...prev]);
  }, []);

  const addBatchMemos = useCallback((rawText: string, category: string = '全般') => {
    if (!rawText.trim()) return;

    const lines = rawText
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const newItems: SubconsciousMemo[] = lines.map((line, idx) => {
      // Clean bullet prefix if present
      let text = line.replace(/^[・\-\*•\d+\.\s]+/, '').trim();
      if (!text) text = line;

      return {
        id: `memo_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        category: category.trim() || '全般',
        priority: 'normal',
        isMastered: false,
        createdAt: Date.now() + idx,
        updatedAt: Date.now() + idx,
      };
    });

    if (newItems.length > 0) {
      setMemos((prev) => [...newItems, ...prev]);
    }
  }, []);

  const updateMemo = useCallback((id: string, updates: Partial<Omit<SubconsciousMemo, 'id' | 'createdAt'>>) => {
    setMemos((prev) =>
      prev.map((memo) =>
        memo.id === id
          ? {
              ...memo,
              ...updates,
              updatedAt: Date.now(),
            }
          : memo
      )
    );
  }, []);

  const toggleMastered = useCallback((id: string) => {
    setMemos((prev) =>
      prev.map((memo) =>
        memo.id === id
          ? {
              ...memo,
              isMastered: !memo.isMastered,
              updatedAt: Date.now(),
            }
          : memo
      )
    );
  }, []);

  const deleteMemo = useCallback((id: string) => {
    recordLocalDeletedSubconsciousMemoId(id);
    setMemos((prev) => prev.filter((memo) => memo.id !== id));
  }, []);

  const resetToInitial = useCallback(() => {
    setMemos(INITIAL_SUBCONSCIOUS_MEMOS);
  }, []);

  const reorderMemos = useCallback((newOrder: SubconsciousMemo[]) => {
    setMemos((prevMemos) => {
      const isSameOrder =
        prevMemos.length === newOrder.length &&
        prevMemos.every((m, idx) => m.id === newOrder[idx]?.id);

      if (isSameOrder) return prevMemos;

      const now = Date.now();
      const updated = newOrder.map((memo, newIdx) => {
        const oldIdx = prevMemos.findIndex((m) => m.id === memo.id);
        if (oldIdx !== newIdx) {
          return { ...memo, updatedAt: now };
        }
        return memo;
      });

      return updated;
    });
  }, []);

  // Import Merge Memos
  const importMergeMemos = useCallback((imported: SubconsciousMemo[]) => {
    if (!imported || imported.length === 0) return;
    setMemos((prev) => {
      const existingIds = new Set(prev.map((m) => m.id));
      const existingTexts = new Set(prev.map((m) => m.text.trim()));
      const newItems: SubconsciousMemo[] = [];

      imported.forEach((item, idx) => {
        if (!item || !item.text) return;
        // Avoid duplicate identical text
        if (existingTexts.has(item.text.trim())) return;

        let safeId = item.id;
        if (!safeId || existingIds.has(safeId)) {
          safeId = `memo_imp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`;
        }
        existingIds.add(safeId);
        existingTexts.add(item.text.trim());

        newItems.push({
          id: safeId,
          text: item.text,
          category: item.category || '全般',
          priority: item.priority === 'high' ? 'high' : 'normal',
          isMastered: Boolean(item.isMastered),
          createdAt: Number(item.createdAt) || Date.now(),
          updatedAt: Number(item.updatedAt) || Date.now(),
        });
      });

      return [...newItems, ...prev];
    });
  }, []);

  // Import Overwrite Memos
  const importOverwriteMemos = useCallback((imported: SubconsciousMemo[]) => {
    if (!imported) return;
    const sanitized: SubconsciousMemo[] = imported
      .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
      .map((item, idx) => ({
        id: item.id || `memo_imp_${Date.now()}_${idx}`,
        text: item.text,
        category: item.category || '全般',
        priority: item.priority === 'high' ? 'high' : 'normal',
        isMastered: Boolean(item.isMastered),
        createdAt: Number(item.createdAt) || Date.now(),
        updatedAt: Number(item.updatedAt) || Date.now(),
      }));
    // 空の上書きは空として適用する（初期メモへ戻さない。v290）
    setMemos(sanitized);
  }, []);

  return {
    memos,
    addMemo,
    addBatchMemos,
    updateMemo,
    toggleMastered,
    deleteMemo,
    resetToInitial,
    reorderMemos,
    importMergeMemos,
    importOverwriteMemos,
  };
}
