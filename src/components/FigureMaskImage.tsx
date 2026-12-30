import React, { useEffect, useRef, useState } from 'react';

/**
 * 図の「隠す場所」（理科版 v8）。
 * 素材画像の一部に矩形を置いて隠し、タップでめくって確認する。
 * 矩形は画像に対する相対座標（0-1）で保存するので、画面幅が変わってもずれない。
 * 切り取り・小単位化はしない（図の関係を壊さないため）。分類・題名も要らない。
 * 保存は問題IDごとに端末内（localStorage）。同期には乗せていない。
 */
export interface FigureMask {
  id: string;
  x: number; // 左端 0-1
  y: number; // 上端 0-1
  w: number; // 幅 0-1
  h: number; // 高さ 0-1
}

const STORAGE_PREFIX = 'science_figure_masks_';

export function loadFigureMasks(problemId: string): FigureMask[] {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + problemId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (m): m is FigureMask =>
        m && typeof m.id === 'string' &&
        [m.x, m.y, m.w, m.h].every((v) => typeof v === 'number' && v >= 0 && v <= 1)
    );
  } catch {
    return [];
  }
}

function saveFigureMasks(problemId: string, masks: FigureMask[]) {
  try {
    if (masks.length === 0) localStorage.removeItem(STORAGE_PREFIX + problemId);
    else localStorage.setItem(STORAGE_PREFIX + problemId, JSON.stringify(masks));
  } catch {
    // 保存できなくても画面上の隠す場所は残る
  }
}

interface Props {
  problemId: string;
  src: string;
  alt: string;
  onOpenLightbox?: () => void;
}

export default function FigureMaskImage({ problemId, src, alt, onOpenLightbox }: Props) {
  const [masks, setMasks] = useState<FigureMask[]>(() => loadFigureMasks(problemId));
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<FigureMask | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setMasks(loadFigureMasks(problemId));
    setRevealed(new Set());
    setAdding(false);
    setDraft(null);
  }, [problemId]);

  const update = (next: FigureMask[]) => {
    setMasks(next);
    saveFigureMasks(problemId, next);
  };

  const relPos = (e: React.PointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!adding) return;
    const p = relPos(e);
    if (!p) return;
    e.preventDefault();
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* 合成イベント等 */ }
    startRef.current = p;
    setDraft({ id: 'draft', x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!adding || !startRef.current) return;
    const p = relPos(e);
    if (!p) return;
    const s = startRef.current;
    setDraft({
      id: 'draft',
      x: Math.min(s.x, p.x),
      y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x),
      h: Math.abs(p.y - s.y),
    });
  };

  const onPointerUp = () => {
    if (!adding) return;
    startRef.current = null;
    if (draft && draft.w > 0.02 && draft.h > 0.02) {
      update([...masks, { ...draft, id: `m${Date.now()}` }]);
    }
    setDraft(null);
    setAdding(false);
  };

  const toggle = (id: string) => {
    if (adding) return;
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const remove = (id: string) => {
    update(masks.filter((m) => m.id !== id));
    setRevealed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  };

  const btn =
    'px-3 py-1 rounded-xl font-bold transition-all cursor-pointer border text-xs active:scale-95';

  return (
    <div>
      <div
        ref={boxRef}
        className={`relative inline-block max-w-full ${adding ? 'touch-none cursor-crosshair' : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        data-testid="figure-mask-box"
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-md block"
          onClick={() => { if (!adding && masks.length === 0) onOpenLightbox?.(); }}
        />
        {masks.map((m) => {
          const open = revealed.has(m.id);
          return (
            <div
              key={m.id}
              data-testid="figure-mask"
              onClick={(e) => { e.stopPropagation(); toggle(m.id); }}
              className={`absolute rounded-md cursor-pointer flex items-start justify-end ${
                open
                  ? 'border-2 border-dashed border-blue-500/70 bg-transparent'
                  : 'bg-slate-800 border-2 border-slate-800'
              }`}
              style={{
                left: `${m.x * 100}%`,
                top: `${m.y * 100}%`,
                width: `${m.w * 100}%`,
                height: `${m.h * 100}%`,
              }}
              title={open ? 'タップで隠し直す' : 'タップでめくる'}
            >
              {adding && (
                <button
                  type="button"
                  aria-label="この隠す場所を消す"
                  onClick={(e) => { e.stopPropagation(); remove(m.id); }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="m-0.5 w-6 h-6 rounded-full bg-red-600 text-white text-xs font-black flex items-center justify-center cursor-pointer"
                >
                  ×
                </button>
              )}
            </div>
          );
        })}
        {draft && (
          <div
            className="absolute rounded-md bg-slate-800/70 border-2 border-blue-500 pointer-events-none"
            style={{
              left: `${draft.x * 100}%`,
              top: `${draft.y * 100}%`,
              width: `${draft.w * 100}%`,
              height: `${draft.h * 100}%`,
            }}
          />
        )}
      </div>

      <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className={`${btn} ${adding ? 'bg-blue-600 text-white border-blue-600' : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'}`}
        >
          {adding ? '図の上をなぞって隠す場所を置く（×で消せる）' : '隠す場所を足す'}
        </button>
        {masks.length > 0 && (
          <>
            <button
              type="button"
              onClick={() => setRevealed(new Set(masks.map((m) => m.id)))}
              className={`${btn} bg-white hover:bg-slate-100 text-slate-700 border-slate-200`}
            >
              全めくり
            </button>
            <button
              type="button"
              onClick={() => setRevealed(new Set())}
              className={`${btn} bg-white hover:bg-slate-100 text-slate-700 border-slate-200`}
            >
              全戻し
            </button>
            <span className="text-xs text-slate-500 font-bold">隠す場所 {masks.length}</span>
          </>
        )}
      </div>
    </div>
  );
}
