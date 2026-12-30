/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { RenderMarkdown } from '../lib/math';

/**
 * 講評の本文を「要点」行と残りに分ける（v181）。
 * 1行目が「要点：〜」で始まる場合だけ headline として切り出し、rest は2行目以降
 * （先頭の空行は除去）。要点行が無い本文は headline=null・rest=本文そのまま。
 * 巡回の手順書（第9版）で「講評の1行目は必ず要点を1つだけ」にした表示側の受け。
 */
export const splitCommentHeadline = (
  body: string
): { headline: string | null; rest: string } => {
  const text = body || '';
  const nl = text.indexOf('\n');
  const firstLine = nl === -1 ? text : text.slice(0, nl);
  const m = firstLine.match(/^要点[：:]\s*(.+)$/);
  if (!m) return { headline: null, rest: text };
  let rest = '';
  if (nl !== -1) {
    const restLines = text.slice(nl + 1).split('\n');
    while (restLines.length > 0 && restLines[0].trim() === '') restLines.shift();
    rest = restLines.join('\n');
  }
  return { headline: m[1].trim(), rest };
};

/** 講評の要点行の強調表示（「要点」チップ＋大きく太い本文）。Museタブと保管庫で共用 */
export const CommentHeadlineBlock: React.FC<{ headline: string; testId: string }> = ({
  headline,
  testId,
}) => (
  <div data-testid={testId} className="mb-1.5 flex items-start gap-2">
    <span className="mt-1 inline-block shrink-0 rounded bg-indigo-600 px-1.5 py-0.5 text-[10px] font-black text-white">
      要点
    </span>
    <div className="min-w-0 flex-1 text-[15px] font-black leading-[1.7] text-slate-900">
      <RenderMarkdown text={headline} />
    </div>
  </div>
);

/**
 * 長い本文を最初は少しだけ見せて、タップで開く表示。
 * 短い本文（目安: 160字以内かつ5行以内）はそのまま全文を出す。
 * 巡回の短評・日記など「文字が多すぎて見にくい」を避けるための共通部品。
 */
export const CollapsibleMarkdown: React.FC<{
  text: string;
  className?: string;
  testIdPrefix?: string;
  /** true の時は畳まず全文を出す（講評の回を開いた時用） */
  alwaysOpen?: boolean;
}> = ({ text, className, testIdPrefix, alwaysOpen }) => {
  const [open, setOpen] = useState(false);
  const lineCount = (text || '').split('\n').filter((l) => l.trim() !== '').length;
  const isLong = !alwaysOpen && ((text || '').length > 160 || lineCount > 5);
  if (!isLong) {
    return (
      <div className={className}>
        <RenderMarkdown text={text} />
      </div>
    );
  }
  return (
    <div>
      <div className={open ? undefined : 'relative max-h-[6.5em] overflow-hidden'}>
        <div className={className}>
          <RenderMarkdown text={text} />
        </div>
        {!open && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white/90 to-transparent" />
        )}
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="min-h-[44px] mt-1.5 inline-flex items-center px-3 py-1.5 rounded-lg border border-indigo-200 bg-white text-[11px] font-black text-indigo-600 hover:bg-indigo-50 cursor-pointer active:scale-95"
        data-testid={testIdPrefix ? `${testIdPrefix}-toggle` : undefined}
      >
        {open ? '閉じる' : '続きを開く'}
      </button>
    </div>
  );
};

export default CollapsibleMarkdown;
