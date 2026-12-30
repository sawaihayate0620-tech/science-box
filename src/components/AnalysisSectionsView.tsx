import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { RenderMarkdown } from '../lib/math';
import { splitAnalysisSections } from '../lib/analysisSections';
import { EXPLANATION_OPEN_ALL_EVENT, initialVisibleSectionCount, usesStagedExplanation } from '../lib/explanationStages';
import { copyToClipboard } from '../lib/selectionQuoteUtils';

interface AnalysisSectionsViewProps {
  text: string;
  progressive?: boolean;
}

/**
 * 解説本文を「### 」セクション単位で描画し、各セクションの直下に
 * そのセクションだけをコピーするボタンを置く。
 * セクションが2つ未満しか取れない形式では、従来どおり一括描画にフォールバックする。
 *
 * 各セクションのラッパーには data-mistake-section-* 属性を付け、
 * 引用ツールバー（SelectionQuoteToolbar）が「解説内のどの章の選択か」を
 * 特定できるようにしている。ミス記録は専用モードではなく、気づきメモと
 * 同じく「テキスト選択→ツールバーの『ミス記録にする』」から作る。
 */
export default function AnalysisSectionsView({ text, progressive = false }: AnalysisSectionsViewProps) {
  const sections = useMemo(() => splitAnalysisSections(text), [text]);
  const staged = usesStagedExplanation(sections);
  // 段階表示（v31）: まず最初の一手・方針の章だけ。続きは章ごとに開く。
  // 隠れた章もDOMには残し、ジャンプ・検索の前に全部開くイベントを受ける。
  const [visibleCount, setVisibleCount] = useState(() => initialVisibleSectionCount(sections));
  useEffect(() => { setVisibleCount(initialVisibleSectionCount(sections)); }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const openAll = () => setVisibleCount(sections.length);
    window.addEventListener(EXPLANATION_OPEN_ALL_EVENT, openAll);
    return () => window.removeEventListener(EXPLANATION_OPEN_ALL_EVENT, openAll);
  }, [sections.length]);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const titledCount = sections.filter((s) => s.title !== null).length;
  if (titledCount < 2) {
    return (
      <div data-mistake-section-index={0} data-mistake-section-title="">
        <RenderMarkdown text={text} progressive={progressive} />
      </div>
    );
  }

  const handleCopy = async (index: number, sectionText: string) => {
    const success = await copyToClipboard(sectionText.trim());
    if (success) {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      setCopiedIndex(index);
      timeoutRef.current = setTimeout(() => setCopiedIndex(null), 2000);
    }
  };

  return (
    <div>
      {sections.map((section, i) => (
        <div
          key={i}
          data-mistake-section-index={i}
          data-mistake-section-title={section.title ?? ''}
          // v270: 2章目以降は画面外の描画（レイアウト・ペイント）をブラウザに
          // 省かせる。DOM自体は残るので付箋メモの位置特定・解説内検索・
          // 章ジャンプは従来どおり働く。高さは本文量からの推定で、
          // 一度描画されれば実高さが覚えられる（containIntrinsicSize の auto）。
          hidden={staged && i >= visibleCount}
          style={progressive && i >= 1 ? {
            contentVisibility: 'auto',
            containIntrinsicSize: `auto ${Math.min(9000, Math.max(320, Math.round(section.text.length / 22) * 32))}px`,
          } as React.CSSProperties : undefined}
        >
          <RenderMarkdown text={section.text} progressive={progressive} />
          {section.title !== null && (
            <div className="flex justify-end -mt-1 mb-1">
              <button
                type="button"
                onClick={() => handleCopy(i, section.text)}
                className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border flex items-center gap-1 transition-all cursor-pointer active:scale-95 ${
                  copiedIndex === i
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-white/70 hover:bg-slate-100 text-slate-500 hover:text-slate-700 border-slate-200'
                }`}
                title={`このセクションだけをコピー: ${section.title}`}
              >
                {copiedIndex === i ? (
                  <>
                    <Check className="w-3 h-3 stroke-[2.5]" />
                    <span>コピーしました</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>このセクションをコピー</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      ))}
      {staged && visibleCount < sections.length && (
        <div className="no-print mt-3 flex flex-wrap gap-2" data-testid="explanation-stage-controls">
          <p className="w-full text-[11px] font-bold text-slate-500" data-testid="explanation-stage-progress">
            解説は{visibleCount}章まで開いています（全{sections.length}章）。自分の考えと分かれた所で止めて、ミスを残せます。
          </p>
          <button
            type="button"
            data-testid="explanation-stage-next"
            onClick={() => setVisibleCount((c) => Math.min(sections.length, c + 1))}
            className="flex-1 min-w-0 min-h-[44px] px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all"
          >
            次の章を開く{sections[visibleCount]?.title ? `：${sections[visibleCount].title}` : ''}（残り{sections.length - visibleCount}章）
          </button>
          {visibleCount > initialVisibleSectionCount(sections) && (
            <button
              type="button"
              data-testid="explanation-stage-prev"
              onClick={() => setVisibleCount((c) => Math.max(initialVisibleSectionCount(sections), c - 1))}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all"
            >
              前の章を閉じる
            </button>
          )}
          <button
            type="button"
            data-testid="explanation-stage-all"
            onClick={() => setVisibleCount(sections.length)}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-blue-300 text-blue-700 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all"
          >
            全部開く
          </button>
        </div>
      )}
      {staged && visibleCount >= sections.length && sections.length > initialVisibleSectionCount(sections) && (
        <div className="no-print mt-3 flex flex-wrap gap-2" data-testid="explanation-stage-controls">
          <button
            type="button"
            data-testid="explanation-stage-prev"
            onClick={() => setVisibleCount((c) => Math.max(initialVisibleSectionCount(sections), c - 1))}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all"
          >
            前の章を閉じる
          </button>
          <button
            type="button"
            data-testid="explanation-stage-collapse"
            onClick={() => setVisibleCount(initialVisibleSectionCount(sections))}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-600 text-sm font-extrabold cursor-pointer active:scale-[0.98] transition-all"
          >
            最初の一手だけに戻す
          </button>
        </div>
      )}
    </div>
  );
}
