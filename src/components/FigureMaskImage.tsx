import React, { useEffect, useRef, useState } from 'react';
import type { FigureMask, FigurePin } from '../types';
import {
  clearLegacyFigureMasks, loadLegacyFigureMasks, visibleFigureMasks, visibleFigurePins,
} from '../lib/figureAnnotations';

export type { FigureMask };

/**
 * 素材そのもの（図/写真）を直接触る場所（理科版 v13）。
 * 隠す場所（矩形・相対座標）とピン（注目点＋読み取り手順）を素材の項目として
 * 保存・同期する。旧・端末内保存があれば初回に読み取って移す。
 * 切り取りはしない（図の関係を壊さないため）。
 */
interface Props {
  problemId: string;
  src: string;
  alt: string;
  masks?: FigureMask[];
  pins?: FigurePin[];
  /** 解説側の図（正解図）。素材の図がある所で半透明に重ねる切替を出す。既定は隠す（物理の白図用） */
  overlaySrc?: string;
  overlayAlt?: string;
  onChangeAnnotations?: (problemId: string, masks: FigureMask[], pins: FigurePin[]) => void;
  onOpenLightbox?: () => void;
}

type Mode = 'view' | 'mask' | 'pin';

export default function FigureMaskImage({
  problemId, src, alt, masks: masksProp, pins: pinsProp, overlaySrc, overlayAlt,
  onChangeAnnotations, onOpenLightbox,
}: Props) {
  const masks = visibleFigureMasks(masksProp);
  const pins = visibleFigurePins(pinsProp);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState<FigureMask | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinNote, setPinNote] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const migratedRef = useRef<string | null>(null);

  // 旧・端末内保存の移行: 素材側が空で旧保存があれば1回だけ移して旧保存を消す
  useEffect(() => {
    if (!onChangeAnnotations || migratedRef.current === problemId) return;
    if ((masksProp?.length || 0) > 0) { migratedRef.current = problemId; return; }
    const legacy = loadLegacyFigureMasks(problemId);
    migratedRef.current = problemId;
    if (legacy.length > 0) {
      const now = new Date().toISOString();
      onChangeAnnotations(problemId,
        legacy.map((m) => ({ ...m, createdAt: m.createdAt || now, updatedAt: now })),
        pinsProp || []);
      clearLegacyFigureMasks(problemId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problemId]);

  useEffect(() => {
    setRevealed(new Set()); setMode('view'); setDraft(null); setSelectedPinId(null);
    setShowOverlay(false);
  }, [problemId, src, overlaySrc]);

  const emit = (nextMasks: FigureMask[], nextPins: FigurePin[]) =>
    onChangeAnnotations?.(problemId, nextMasks, nextPins);

  const relPos = (e: React.PointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (mode === 'view') return;
    const p = relPos(e);
    if (!p) return;
    e.preventDefault();
    if (mode === 'pin') {
      const now = new Date().toISOString();
      const pin: FigurePin = {
        id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        x: p.x, y: p.y,
        label: pinLabel.trim() || '注目点',
        note: pinNote.trim(),
        createdAt: now, updatedAt: now,
      };
      emit(masksProp || [], [...(pinsProp || []), pin]);
      setSelectedPinId(pin.id);
      setPinLabel(''); setPinNote('');
      return;
    }
    try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* 合成イベント等 */ }
    startRef.current = p;
    setDraft({ id: 'draft', x: p.x, y: p.y, w: 0, h: 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (mode !== 'mask' || !startRef.current) return;
    const p = relPos(e);
    if (!p) return;
    const s = startRef.current;
    setDraft({
      id: 'draft',
      x: Math.min(s.x, p.x), y: Math.min(s.y, p.y),
      w: Math.abs(p.x - s.x), h: Math.abs(p.y - s.y),
    });
  };

  const onPointerUp = () => {
    if (mode !== 'mask') return;
    startRef.current = null;
    if (draft && draft.w > 0.02 && draft.h > 0.02) {
      const now = new Date().toISOString();
      emit([...(masksProp || []), { ...draft, id: `m${Date.now()}`, createdAt: now, updatedAt: now }], pinsProp || []);
    }
    setDraft(null);
  };

  const toggleMask = (id: string) => {
    if (mode !== 'view') return;
    setRevealed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const removeMask = (id: string) => {
    const now = new Date().toISOString();
    emit((masksProp || []).map((m) => (m.id === id ? { ...m, deletedAt: now, updatedAt: now } : m)), pinsProp || []);
  };
  const removePin = (id: string) => {
    const now = new Date().toISOString();
    emit(masksProp || [], (pinsProp || []).map((m) => (m.id === id ? { ...m, deletedAt: now, updatedAt: now } : m)));
    if (selectedPinId === id) setSelectedPinId(null);
  };

  const selectedPin = pins.find((p) => p.id === selectedPinId) || null;
  const btn = 'px-3 py-1 rounded-xl font-bold transition-all cursor-pointer border text-xs active:scale-95';
  const btnIdle = `${btn} bg-white hover:bg-slate-100 text-slate-700 border-slate-200`;
  const btnActive = `${btn} bg-blue-600 text-white border-blue-600`;

  return (
    <div>
      <div
        ref={boxRef}
        className={`relative inline-block max-w-full ${mode !== 'view' ? 'touch-none cursor-crosshair' : ''}`}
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
          onClick={() => { if (mode === 'view' && masks.length === 0 && pins.length === 0) onOpenLightbox?.(); }}
        />
        {overlaySrc && showOverlay && (
          <img
            src={overlaySrc}
            alt={overlayAlt || '正解図'}
            draggable={false}
            data-testid="figure-overlay"
            className="pointer-events-none absolute inset-0 z-[5] h-full w-full rounded-xl object-contain opacity-50"
          />
        )}
        {masks.map((m) => {
          const open = revealed.has(m.id);
          return (
            <div
              key={m.id}
              data-testid="figure-mask"
              onClick={(e) => { e.stopPropagation(); toggleMask(m.id); }}
              className={`absolute rounded-md cursor-pointer flex items-start justify-end ${
                open ? 'border-2 border-dashed border-blue-500/70 bg-transparent'
                     : 'bg-slate-800 border-2 border-slate-800'}`}
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }}
              title={open ? 'タップで隠し直す' : 'タップでめくる'}
            >
              {mode === 'mask' && (
                <button type="button" aria-label="この隠す場所を消す"
                  onClick={(e) => { e.stopPropagation(); removeMask(m.id); }}
                  onPointerDown={(e) => e.stopPropagation()}
                  className="m-0.5 w-6 h-6 rounded-full bg-red-600 text-white text-xs font-black flex items-center justify-center cursor-pointer">
                  ×
                </button>
              )}
            </div>
          );
        })}
        {pins.map((pin, i) => (
          <button
            key={pin.id}
            type="button"
            data-testid="figure-pin"
            aria-label={`ピン: ${pin.label}`}
            onClick={(e) => { e.stopPropagation(); if (mode === 'view') setSelectedPinId(selectedPinId === pin.id ? null : pin.id); }}
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 text-xs font-black shadow cursor-pointer ${
              selectedPinId === pin.id ? 'border-rose-700 bg-rose-600 text-white' : 'border-white bg-rose-500 text-white'}`}
            style={{ left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }}
          >
            {i + 1}
          </button>
        ))}
        {draft && (
          <div className="absolute rounded-md bg-slate-800/70 border-2 border-blue-500 pointer-events-none"
            style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%`, width: `${draft.w * 100}%`, height: `${draft.h * 100}%` }} />
        )}
      </div>

      {selectedPin && (
        <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-left" data-testid="figure-pin-detail">
          <p className="text-sm font-bold text-rose-800">{selectedPin.label}</p>
          {selectedPin.note && <p className="mt-0.5 text-sm text-slate-700">{selectedPin.note}</p>}
          {mode === 'pin' && (
            <button type="button" onClick={() => removePin(selectedPin.id)}
              className="mt-1 text-xs font-bold text-rose-600 underline cursor-pointer">
              このピンを消す
            </button>
          )}
        </div>
      )}

      {mode === 'pin' && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={pinLabel} onChange={(e) => setPinLabel(e.target.value)}
            placeholder="注目点（例: 折れ曲がり点）"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          <input value={pinNote} onChange={(e) => setPinNote(e.target.value)}
            placeholder="読み取り手順1行"
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </div>
      )}

      <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
        <button type="button" onClick={() => setMode(mode === 'mask' ? 'view' : 'mask')}
          className={mode === 'mask' ? btnActive : btnIdle}>
          {mode === 'mask' ? '図の上をなぞって隠す場所を置く（×で消せる）' : '隠す場所を足す'}
        </button>
        <button type="button" onClick={() => setMode(mode === 'pin' ? 'view' : 'pin')}
          className={mode === 'pin' ? btnActive : btnIdle}>
          {mode === 'pin' ? '図をタップしてピンを刺す' : 'ピンを刺す'}
        </button>
        {masks.length > 0 && (
          <>
            <button type="button" onClick={() => setRevealed(new Set(masks.map((m) => m.id)))} className={btnIdle}>全めくり</button>
            <button type="button" onClick={() => setRevealed(new Set())} className={btnIdle}>全戻し</button>
            <span className="text-xs text-slate-500 font-bold">隠す場所 {masks.length}</span>
          </>
        )}
        {pins.length > 0 && <span className="text-xs text-slate-500 font-bold">ピン {pins.length}</span>}
        {overlaySrc && (
          <button type="button" aria-pressed={showOverlay} data-testid="figure-overlay-toggle"
            onClick={() => setShowOverlay((prev) => !prev)}
            className={showOverlay ? btnActive : btnIdle}>
            {showOverlay ? '正解図の重ねを消す' : '正解図を重ねる'}
          </button>
        )}
      </div>
    </div>
  );
}
