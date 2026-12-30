import React, { useMemo, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { RenderMarkdown } from '../lib/math';
import { splitAnalysisSections } from '../lib/analysisSections';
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
    </div>
  );
}
