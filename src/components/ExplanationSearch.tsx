import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Search, X } from 'lucide-react';
import { findExplanationMatches } from '../lib/explanationSearch';
import { requestExplanationOpenAll } from '../lib/explanationStages';
import { renderBoldAndMathInline } from '../lib/math';
import { locateQuoteInExplanation, scrollRangeIntoView } from './SideMemoAnchors';

interface ExplanationSearchProps {
  problemId: string;
  /** 解説本文（analysisResult） */
  text: string;
}

const HIGHLIGHT_NAME = 'explanation-search';

function clearSearchHighlight() {
  try {
    const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    highlights?.delete(HIGHLIGHT_NAME);
  } catch {
    /* noop */
  }
}

function setSearchHighlight(range: Range) {
  try {
    const highlights = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const HighlightCtor = (
      window as unknown as { Highlight?: new (...ranges: Range[]) => unknown }
    ).Highlight;
    if (highlights && HighlightCtor) {
      highlights.set(HIGHLIGHT_NAME, new HighlightCtor(range));
    }
  } catch {
    /* noop */
  }
}

/**
 * 解説の中の検索（v241〜）。
 * 解説カードの上部に検索欄を置き、言葉を入れるとこの問題の解説の中で
 * 当たった箇所を章名＋抜粋で一覧表示する。一覧タップ／次へ・前へで
 * その文の所までスクロールし、文をハイライトする（移動と位置特定は
 * 付箋メモの「位置へ」と同じ仕組み）。閉じると一覧とハイライトが消え、
 * 元の解説に戻る。解説の本文や章の形は変えない。
 */
export default function ExplanationSearch({ problemId, text }: ExplanationSearchProps) {
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(-1);
  const [notFound, setNotFound] = useState(false);
  const jumpTimerRef = useRef<number | null>(null);

  const trimmed = query.trim();
  const matches = useMemo(
    () => (trimmed ? findExplanationMatches(text, trimmed) : []),
    [text, trimmed]
  );

  const stopJumpRetries = () => {
    if (jumpTimerRef.current !== null) {
      window.clearInterval(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }
  };

  // 検索語が変わったら選択とハイライトを戻す
  useEffect(() => {
    setCurrent(-1);
    setNotFound(false);
    stopJumpRetries();
    clearSearchHighlight();
  }, [trimmed, problemId, text]);

  useEffect(
    () => () => {
      stopJumpRetries();
      clearSearchHighlight();
    },
    []
  );

  const jumpTo = (index: number) => {
    if (matches.length === 0) return;
    const wrapped = ((index % matches.length) + matches.length) % matches.length;
    setCurrent(wrapped);
    setNotFound(false);
    const match = matches[wrapped];
    // 解説の段階表示（v31）で畳んだ章の中の一致へも飛べるよう全部開く
    requestExplanationOpenAll();
    stopJumpRetries();
    // 解説は段階描画されることがあるため、位置が特定できるまで少し試し続ける
    let tries = 0;
    const attempt = () => {
      tries += 1;
      const located = locateQuoteInExplanation(
        problemId,
        match.quoteText,
        match.anchorBefore,
        match.anchorAfter
      );
      if (located) {
        stopJumpRetries();
        setSearchHighlight(located.range);
        scrollRangeIntoView(located.range, located.block);
      } else if (tries >= 20) {
        stopJumpRetries();
        clearSearchHighlight();
        setNotFound(true);
      }
    };
    attempt();
    if (jumpTimerRef.current === null && tries < 20) {
      jumpTimerRef.current = window.setInterval(attempt, 150);
    }
  };

  const close = () => {
    setQuery('');
    setCurrent(-1);
    setNotFound(false);
    stopJumpRetries();
    clearSearchHighlight();
  };

  return (
    <div className="no-print" data-testid="explanation-search">
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                jumpTo(current + 1);
              }
            }}
            placeholder="解説の中で探す"
            aria-label="解説の中で探す"
            data-testid="explanation-search-input"
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50/70 text-sm text-slate-800 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-300 focus:bg-white"
          />
        </div>
        {trimmed && (
          <>
            <span
              className="text-xs font-bold text-slate-500 whitespace-nowrap"
              data-testid="explanation-search-count"
            >
              {matches.length > 0
                ? `${current >= 0 ? `${current + 1} / ` : ''}${matches.length}件`
                : '0件'}
            </span>
            <button
              type="button"
              onClick={() => jumpTo(current - 1)}
              disabled={matches.length === 0}
              aria-label="前の一致箇所へ"
              data-testid="explanation-search-prev"
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer active:scale-95"
            >
              <ChevronUp className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => jumpTo(current + 1)}
              disabled={matches.length === 0}
              aria-label="次の一致箇所へ"
              data-testid="explanation-search-next"
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer active:scale-95"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={close}
              aria-label="解説の中の検索を閉じる"
              data-testid="explanation-search-close"
              className="p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 cursor-pointer active:scale-95"
            >
              <X className="w-4 h-4" />
            </button>
          </>
        )}
      </div>

      {trimmed && matches.length === 0 && (
        <p className="mt-2 text-xs font-bold text-slate-500" data-testid="explanation-search-empty">
          この解説の中に「{trimmed}」は見つかりませんでした。
        </p>
      )}
      {trimmed && notFound && (
        <p className="mt-2 text-xs font-bold text-amber-700" data-testid="explanation-search-not-located">
          一致箇所の位置を特定できませんでした。一覧の抜粋で確認してください。
        </p>
      )}

      {trimmed && matches.length > 0 && (
        <div
          className="mt-2 max-h-72 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white"
          data-testid="explanation-search-results"
        >
          {matches.map((match, i) => (
            <button
              key={i}
              type="button"
              onClick={() => jumpTo(i)}
              data-testid={`explanation-search-result-${i}`}
              data-current={i === current ? 'true' : 'false'}
              className={`w-full text-left px-3 py-2.5 cursor-pointer active:scale-[0.99] ${
                i === current ? 'bg-amber-50' : 'hover:bg-slate-50'
              }`}
            >
              <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full border border-blue-200 bg-blue-50 text-blue-700 mb-1">
                {match.sectionTitle || '冒頭'}
              </span>
              <span className="block text-[13px] leading-relaxed text-slate-700">
                {renderBoldAndMathInline(match.snippetRaw, [trimmed])}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
