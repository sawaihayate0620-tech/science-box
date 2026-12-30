import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ALargeSmall } from 'lucide-react';
import {
  READING_FONT_SIZES,
  READING_LINE_HEIGHTS,
  ReadingTextSettings as Settings,
  applyReadingTextSettings,
  defaultReadingTextSettings,
  loadReadingTextSettings,
  saveReadingTextSettings,
} from '../lib/readingTextSettings';

const LINE_HEIGHT_LABELS: Record<number, string> = {
  1.6: '狭い',
  1.9: '標準',
  2.2: '広い',
};

/**
 * 解説画面の「文字」ボタンと調整パネル。
 * 文字サイズ5段階・行間3段階を押した瞬間に本文へ反映し、端末ごとに覚える。
 * 未設定の間は CSS 変数を置かず従来の既定表示のまま。
 */
export default function ReadingTextSettings() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>(() =>
    typeof window === 'undefined'
      ? { fontSize: 16, lineHeight: 1.9 }
      : loadReadingTextSettings() ?? defaultReadingTextSettings(window.innerWidth),
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // パネルを画面内に収めるための横ずらし（px）。ボタンが画面左寄りだと
  // right-0 のパネルが左へはみ出して押せなくなる（v259 本人スクショ）
  const [panelShift, setPanelShift] = useState(0);

  useLayoutEffect(() => {
    if (!open) {
      setPanelShift(0);
      return;
    }
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    // 現在のずらしを引いた素の位置で、左右8pxの余白に収まるずらしを決める
    const rawLeft = rect.left - panelShift;
    const rawRight = rect.right - panelShift;
    const margin = 8;
    let shift = 0;
    if (rawLeft < margin) shift = margin - rawLeft;
    else if (rawRight > window.innerWidth - margin)
      shift = window.innerWidth - margin - rawRight;
    if (shift !== panelShift) setPanelShift(shift);
    // panelShift は素の位置の計算にだけ使う（依存に入れると往復する）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 保存済み設定を起動時に反映する
  useEffect(() => {
    const saved = loadReadingTextSettings();
    if (saved) {
      setSettings(saved);
      applyReadingTextSettings(saved);
    }
  }, []);

  // パネル外タップで閉じる
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const update = (next: Settings) => {
    setSettings(next);
    saveReadingTextSettings(next);
    applyReadingTextSettings(next);
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        data-testid="reading-text-settings-btn"
        onClick={() => setOpen((v) => !v)}
        className={`min-h-[44px] px-2.5 py-1 border rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer shadow-2xs ${
          open
            ? 'bg-blue-600 text-white border-blue-600'
            : 'text-slate-600 hover:text-blue-700 bg-slate-50 hover:bg-blue-50 border-slate-200 hover:border-blue-200'
        }`}
        title="解説と問題文の文字の大きさ・行間を変える"
        aria-expanded={open}
      >
        <ALargeSmall className="w-3.5 h-3.5" />
        <span>文字</span>
      </button>
      {open && (
        <div
          ref={panelRef}
          data-testid="reading-text-settings-panel"
          className="absolute right-0 top-full mt-1.5 z-50 w-56 max-w-[calc(100vw-16px)] rounded-2xl border border-slate-200 bg-white shadow-xl p-3 space-y-3"
          style={panelShift ? { transform: `translateX(${panelShift}px)` } : undefined}
        >
          <div>
            <div className="text-[11px] font-extrabold text-slate-500 mb-1.5">文字の大きさ</div>
            <div className="flex gap-1">
              {READING_FONT_SIZES.map((size) => (
                <button
                  key={size}
                  type="button"
                  data-testid={`reading-size-${size}`}
                  onClick={() => update({ ...settings, fontSize: size })}
                  className={`flex-1 min-h-[44px] py-1.5 rounded-lg border font-bold cursor-pointer active:scale-95 transition-all ${
                    settings.fontSize === size
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                  }`}
                  style={{ fontSize: `${Math.min(size, 17)}px` }}
                  aria-pressed={settings.fontSize === size}
                >
                  {size}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[11px] font-extrabold text-slate-500 mb-1.5">行間</div>
            <div className="flex gap-1">
              {READING_LINE_HEIGHTS.map((lh) => (
                <button
                  key={lh}
                  type="button"
                  data-testid={`reading-line-${lh}`}
                  onClick={() => update({ ...settings, lineHeight: lh })}
                  className={`flex-1 min-h-[44px] py-1.5 rounded-lg border text-xs font-bold cursor-pointer active:scale-95 transition-all ${
                    settings.lineHeight === lh
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white text-slate-600 border-slate-200 hover:border-blue-300'
                  }`}
                  aria-pressed={settings.lineHeight === lh}
                >
                  {LINE_HEIGHT_LABELS[lh] ?? lh}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-slate-500 leading-relaxed">
            解説と問題文だけに効きます。この端末に覚えます。
          </p>
        </div>
      )}
    </div>
  );
}
