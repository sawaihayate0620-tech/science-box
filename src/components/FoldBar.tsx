import { ChevronDown, ChevronUp } from 'lucide-react';

interface FoldBarProps {
  /** 小さいラベル（例：選定の設定） */
  label: string;
  /** 畳んだ中身の要約（1行） */
  summary?: string;
  open: boolean;
  onToggle: () => void;
  testid: string;
  /** 開く時の文言（既定「開く」） */
  openLabel?: string;
}

/**
 * UI整理 段階2（v281）: フェーズが進んだら用済みの箱を1行に畳むバー。
 * 機能は消さず、タップでいつでも開ける。見出しは小さいラベル、
 * 主ボタンではないので薄い見た目にする（文字色はコントラスト4.5:1以上）。
 */
export default function FoldBar({ label, summary, open, onToggle, testid, openLabel = '開く' }: FoldBarProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      data-testid={testid}
      className="w-full min-h-[44px] flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-left shadow-2xs cursor-pointer active:scale-[0.99] transition-transform"
    >
      <span className="text-[11px] font-black text-slate-600 shrink-0">{label}</span>
      {summary && (
        <span className="flex-1 min-w-0 truncate text-[11px] font-bold text-slate-500">{summary}</span>
      )}
      <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-black text-slate-600 shrink-0">
        {open ? '畳む' : openLabel}
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </span>
    </button>
  );
}
