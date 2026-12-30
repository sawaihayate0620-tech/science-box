import React, { useState, useEffect } from 'react';
import { History, X } from 'lucide-react';
import {
  loadSearchHistory,
  clearSearchHistory,
  SEARCH_HISTORY_CHANGED_EVENT,
} from '../lib/searchHistory';

interface SearchHistoryChipsProps {
  onSelect: (term: string) => void;
  /** 問題一覧タブ側は文字を少し大きくする */
  size?: 'sm' | 'md';
}

/**
 * 最近の検索チップ。履歴が無ければ何も出さない。
 * 履歴の状態はここが持ち、同じ画面に複数あってもイベントで揃う。
 */
export function SearchHistoryChips({ onSelect, size = 'sm' }: SearchHistoryChipsProps) {
  const [history, setHistory] = useState<string[]>(() => loadSearchHistory());

  useEffect(() => {
    const reload = () => setHistory(loadSearchHistory());
    window.addEventListener(SEARCH_HISTORY_CHANGED_EVENT, reload);
    window.addEventListener('storage', reload);
    return () => {
      window.removeEventListener(SEARCH_HISTORY_CHANGED_EVENT, reload);
      window.removeEventListener('storage', reload);
    };
  }, []);

  if (history.length === 0) return null;

  const textSize = size === 'md' ? 'text-xs' : 'text-[10.5px]';
  const chipClass =
    size === 'md' ? 'px-2.5 py-1' : 'px-2 py-0.5';

  return (
    <div className={`flex items-center gap-1.5 flex-wrap ${textSize}`}>
      <span className="font-bold text-slate-500 shrink-0 flex items-center gap-0.5">
        <History className={size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
        最近の検索:
      </span>
      {history.map((term) => (
        <button
          key={term}
          type="button"
          onClick={() => onSelect(term)}
          className={`${chipClass} bg-slate-50 border border-slate-300 rounded-full font-bold text-slate-700 cursor-pointer hover:bg-blue-50 hover:border-blue-300 hover:text-blue-800 max-w-[180px] truncate`}
          title={`「${term}」で再検索`}
        >
          {term}
        </button>
      ))}
      <button
        type="button"
        onClick={() => clearSearchHistory()}
        className="flex items-center gap-0.5 text-slate-500 hover:text-slate-600 font-bold cursor-pointer shrink-0"
        title="最近の検索を全部消す"
      >
        <X className="w-3 h-3" />
        全部消す
      </button>
    </div>
  );
}
