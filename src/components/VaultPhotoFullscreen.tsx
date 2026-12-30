import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface VaultFullscreenPhoto {
  src: string;
  alt: string;
  label: string;
}

interface VaultPhotoFullscreenProps {
  photos: VaultFullscreenPhoto[];
  initialIndex: number;
  onClose: () => void;
}

/**
 * 保管庫の写真の全画面表示（v316）。
 * ブラウザの全画面機能に頼らず、画面全体を覆う表示で確実に大きく出す。
 * ピンチで拡大、ドラッグで移動、ダブルタップで拡大／戻す。
 * 複数枚ある記録では前後の写真へ移れる。
 */
export default function VaultPhotoFullscreen({ photos, initialIndex, onClose }: VaultPhotoFullscreenProps) {
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(initialIndex, 0), Math.max(photos.length - 1, 0))
  );
  const [scale, setScaleState] = useState(1);
  const [offset, setOffsetState] = useState({ x: 0, y: 0 });
  // 連続した指の動きでも古い値を掴まないよう、現在値をrefにも持つ
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });
  const setScale = useCallback((next: number | ((s: number) => number)) => {
    const value = typeof next === 'function' ? (next as (s: number) => number)(scaleRef.current) : next;
    scaleRef.current = value;
    setScaleState(value);
  }, []);
  const setOffset = useCallback((next: { x: number; y: number }) => {
    offsetRef.current = next;
    setOffsetState(next);
  }, []);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const gestureRef = useRef<{
    startDistance: number;
    startScale: number;
    startOffset: { x: number; y: number };
    startMid: { x: number; y: number };
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const resetTransform = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, [setScale, setOffset]);

  const goTo = useCallback(
    (next: number) => {
      setIndex((cur) => {
        const clamped = Math.min(Math.max(next, 0), photos.length - 1);
        if (clamped !== cur) resetTransform();
        return clamped;
      });
    },
    [photos.length, resetTransform]
  );

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowLeft') goTo(index - 1);
      if (e.key === 'ArrowRight') goTo(index + 1);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [index, goTo, onClose]);

  const clampScale = (s: number) => Math.min(5, Math.max(1, s));

  const handlePointerDown = (e: React.PointerEvent) => {
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* 合成イベント等では掴めないことがある */ }
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    if (pts.length === 2) {
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      gestureRef.current = {
        startDistance: Math.hypot(dx, dy) || 1,
        startScale: scaleRef.current,
        startOffset: offsetRef.current,
        startMid: { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 },
        moved: true,
      };
    } else if (pts.length === 1) {
      gestureRef.current = {
        startDistance: 0,
        startScale: scaleRef.current,
        startOffset: offsetRef.current,
        startMid: { x: e.clientX, y: e.clientY },
        moved: false,
      };
    }
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gestureRef.current;
    if (!g) return;
    const pts = [...pointersRef.current.values()];
    if (pts.length >= 2 && g.startDistance > 0) {
      const dx = pts[0].x - pts[1].x;
      const dy = pts[0].y - pts[1].y;
      const dist = Math.hypot(dx, dy) || 1;
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      setScale(clampScale(g.startScale * (dist / g.startDistance)));
      setOffset({
        x: g.startOffset.x + (mid.x - g.startMid.x),
        y: g.startOffset.y + (mid.y - g.startMid.y),
      });
      g.moved = true;
    } else if (pts.length === 1 && scaleRef.current > 1) {
      const dx = e.clientX - g.startMid.x;
      const dy = e.clientY - g.startMid.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
      setOffset({ x: g.startOffset.x + dx, y: g.startOffset.y + dy });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const wasSingle = pointersRef.current.size === 1;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      const g = gestureRef.current;
      gestureRef.current = null;
      if (scaleRef.current <= 1.01) resetTransform();
      // ダブルタップで拡大／戻す
      if (wasSingle && g && !g.moved) {
        const now = Date.now();
        const last = lastTapRef.current;
        if (last && now - last.time < 350 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 40) {
          lastTapRef.current = null;
          if (scaleRef.current > 1.01) {
            resetTransform();
          } else {
            setScale(2.5);
            setOffset({ x: 0, y: 0 });
          }
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      }
    } else {
      // ピンチから指が1本離れたら、残りの指でドラッグを続けられるよう基準を取り直す
      const pts = [...pointersRef.current.values()];
      gestureRef.current = {
        startDistance: 0,
        startScale: scaleRef.current,
        startOffset: offsetRef.current,
        startMid: { x: pts[0].x, y: pts[0].y },
        moved: true,
      };
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    setScale((s) => {
      const next = clampScale(s * (e.deltaY < 0 ? 1.1 : 0.9));
      if (next <= 1.01) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const photo = photos[index];
  if (!photo) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-black overflow-hidden touch-none select-none"
      data-testid="vault-photo-fullscreen"
      role="dialog"
      aria-modal="true"
      aria-label="保管庫の写真の全画面表示"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
    >
      <img
        src={photo.src}
        alt={photo.alt}
        draggable={false}
        data-testid="vault-photo-fullscreen-img"
        className="absolute inset-0 m-auto max-w-full max-h-full object-contain"
        style={{
          transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
        }}
      />
      <div
        className="absolute left-3 text-white text-xs font-black bg-black/50 rounded-full px-3 py-1.5 pointer-events-none"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
        data-testid="vault-photo-fullscreen-counter"
      >
        {index + 1} / {photos.length}
      </div>
      <button
        type="button"
        data-testid="vault-photo-fullscreen-close"
        aria-label="全画面表示を閉じる"
        title="閉じる"
        onClick={onClose}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-3 w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer active:scale-95"
        style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
      >
        <X className="w-6 h-6" />
      </button>
      {photos.length > 1 && (
        <>
          <button
            type="button"
            data-testid="vault-photo-fullscreen-prev"
            aria-label="前の写真"
            title="前の写真"
            disabled={index <= 0}
            onClick={() => goTo(index - 1)}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 disabled:opacity-30 text-white flex items-center justify-center cursor-pointer active:scale-95"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
          <button
            type="button"
            data-testid="vault-photo-fullscreen-next"
            aria-label="次の写真"
            title="次の写真"
            disabled={index >= photos.length - 1}
            onClick={() => goTo(index + 1)}
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-black/50 hover:bg-black/70 disabled:opacity-30 text-white flex items-center justify-center cursor-pointer active:scale-95"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        </>
      )}
      <div
        className="absolute left-1/2 -translate-x-1/2 text-white text-xs font-bold bg-black/50 rounded-full px-3 py-1.5 pointer-events-none max-w-[90vw] truncate"
        style={{ bottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
      >
        {photo.label}
      </div>
    </div>
  );
}
