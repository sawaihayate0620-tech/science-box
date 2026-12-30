import React, { useEffect, useRef, useState } from 'react';
import type { FigureMask, FigurePin, FigureStroke } from '../types';
import {
  clearLegacyFigureMasks, loadLegacyFigureMasks, visibleFigureMasks, visibleFigurePins,
  visibleFigureStrokes,
} from '../lib/figureAnnotations';

export type { FigureMask };

/**
 * 素材そのもの（図/写真）を直接触る場所（理科版 v13）。
 * 隠す場所（矩形・相対座標）とピン（注目点＋読み取り手順）を素材の項目として
 * 保存・同期する。旧・端末内保存があれば初回に読み取って移す。
 * 切り取りはしない（図の関係を壊さないため）。
 *
 * 白図描画（v19、物理用）: ペンモードではペン（とマウス）だけが描き、
 * 指はスクロールのまま。書き込みは素材ごとに保存され再描画で消えない。
 * 1手戻す・全消し（全消しの直後は1手戻すで戻せる）。
 * 手のひら（指・大きな接触）は描画にしない。pointercancel でも
 * 描いた分は捨てずに保存する。正解図重ねは既定で隠し、濃さは固定。
 */
interface Props {
  problemId: string;
  src: string;
  alt: string;
  masks?: FigureMask[];
  pins?: FigurePin[];
  strokes?: FigureStroke[];
  /** 解説側の図（正解図）。素材の図がある所で半透明に重ねる切替を出す。既定は隠す（物理の白図用） */
  overlaySrc?: string;
  overlayAlt?: string;
  onChangeAnnotations?: (problemId: string, masks: FigureMask[], pins: FigurePin[], strokes: FigureStroke[]) => void;
  /** volatile=書き捨てが初期状態（今日の仕分け）。残す時だけ保存ボタンで素材へ入れる */
  strokePersistence?: 'saved' | 'volatile';
  onOpenLightbox?: () => void;
  /**
   * 図の道具を補助として畳む（v29、計画順7）。問題画面では図そのものは
   * 解く時に見えるまま、隠す・ピン・白図・正解図の操作だけ既定で畳む。
   * 畳んでいる間も隠す場所のめくりとピンの表示はそのまま使える。
   */
  foldTools?: boolean;
  /**
   * 答案写真用（v34）: 詰まった所のピンだけを置ける。隠す・白図・正解図は出さず、
   * 旧・端末内保存の移行もしない（問題の図側の移行を横取りしないため）。
   * ピンのIDは answerpin_ 接頭辞で、問題の図のピンと表示を分ける。
   */
  pinOnly?: boolean;
}

type Mode = 'view' | 'mask' | 'pin' | 'pen';

const STROKE_COLORS: { value: NonNullable<FigureStroke['color']>; label: string; hex: string }[] = [
  { value: 'black', label: '黒', hex: '#1e293b' },
  { value: 'red', label: '赤', hex: '#dc2626' },
  { value: 'blue', label: '青', hex: '#2563eb' },
];
const strokeHex = (c?: FigureStroke['color']) =>
  STROKE_COLORS.find((x) => x.value === c)?.hex || '#1e293b';

export default function FigureMaskImage({
  problemId, src, alt, masks: masksProp, pins: pinsProp, strokes: strokesProp,
  overlaySrc, overlayAlt, onChangeAnnotations, onOpenLightbox, strokePersistence = 'saved',
  foldTools = false, pinOnly = false,
}: Props) {
  const masks = visibleFigureMasks(masksProp);
  const pins = visibleFigurePins(pinsProp);
  const strokes = visibleFigureStrokes(strokesProp);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<Mode>('view');
  const [draft, setDraft] = useState<FigureMask | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [showOverlay, setShowOverlay] = useState(false);
  const [pinLabel, setPinLabel] = useState('');
  const [pinNote, setPinNote] = useState('');
  const [penColor, setPenColor] = useState<NonNullable<FigureStroke['color']>>('black');
  const [draftStroke, setDraftStroke] = useState<{ x: number; y: number }[]>([]);
  const [volatileStrokes, setVolatileStrokes] = useState<FigureStroke[]>([]);
  // ペンが図の近くにある間だけ touch-action を止める（指スクロールと両立させるため）
  const [penNear, setPenNear] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(!foldTools);
  const activePenRef = useRef<number | null>(null);
  const draftStrokeRef = useRef<{ x: number; y: number }[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const migratedRef = useRef<string | null>(null);

  // 旧・端末内保存の移行: 素材側が空で旧保存があれば1回だけ移して旧保存を消す
  useEffect(() => {
    if (pinOnly || !onChangeAnnotations || migratedRef.current === problemId) return;
    if ((masksProp?.length || 0) > 0) { migratedRef.current = problemId; return; }
    const legacy = loadLegacyFigureMasks(problemId);
    migratedRef.current = problemId;
    if (legacy.length > 0) {
      const now = new Date().toISOString();
      onChangeAnnotations(problemId,
        legacy.map((m) => ({ ...m, createdAt: m.createdAt || now, updatedAt: now })),
        pinsProp || [], strokesProp || []);
      clearLegacyFigureMasks(problemId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problemId]);

  useEffect(() => {
    setRevealed(new Set()); setMode('view'); setDraft(null); setSelectedPinId(null);
    setShowOverlay(false); setDraftStroke([]); draftStrokeRef.current = []; setVolatileStrokes([]);
    activePenRef.current = null; setPenNear(false); setToolsOpen(!foldTools);
  }, [problemId, src, overlaySrc, foldTools]);

  const emit = (nextMasks: FigureMask[], nextPins: FigurePin[], nextStrokes: FigureStroke[] = strokesProp || []) =>
    onChangeAnnotations?.(problemId, nextMasks, nextPins, nextStrokes);

  const relPos = (e: React.PointerEvent) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const commitDraftStroke = () => {
    const points = draftStrokeRef.current;
    draftStrokeRef.current = [];
    setDraftStroke([]);
    activePenRef.current = null;
    if (!points.length) return;
    const now = new Date().toISOString();
    const stroke: FigureStroke = {
      id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      points, color: penColor, createdAt: now, updatedAt: now,
    };
    if (strokePersistence === 'volatile') {
      // 書き捨て: 次のカード・画面離脱で消える。保存は「残す」ボタンだけ。
      setVolatileStrokes((prev) => [...prev, stroke]);
      return;
    }
    emit(masksProp || [], pinsProp || [], [...(strokesProp || []), stroke]);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (mode === 'pen') {
      // 指と手のひら（大きな接触）は描かない。指はスクロールのまま。
      if (e.pointerType !== 'pen' && e.pointerType !== 'mouse') return;
      if (e.width > 40 || e.height > 40) return;
      if (activePenRef.current !== null) return;
      const p = relPos(e);
      if (!p) return;
      e.preventDefault();
      setPenNear(true);
      try { (e.target as HTMLElement).setPointerCapture?.(e.pointerId); } catch { /* 合成イベント等 */ }
      activePenRef.current = e.pointerId;
      draftStrokeRef.current = [p];
      setDraftStroke([p]);
      return;
    }
    if (mode === 'view') return;
    const p = relPos(e);
    if (!p) return;
    e.preventDefault();
    if (mode === 'pin') {
      const now = new Date().toISOString();
      const pin: FigurePin = {
        id: `${pinOnly ? 'answerpin' : 'pin'}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        x: p.x, y: p.y,
        label: pinLabel.trim() || (pinOnly ? '詰まった所' : '注目点'),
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
    if (mode === 'pen') {
      if (activePenRef.current !== e.pointerId) return;
      e.preventDefault();
      const events = typeof e.nativeEvent.getCoalescedEvents === 'function'
        ? e.nativeEvent.getCoalescedEvents() : [e.nativeEvent];
      const next = [...draftStrokeRef.current];
      for (const ev of events) {
        const rect = boxRef.current?.getBoundingClientRect();
        if (!rect || rect.width === 0 || rect.height === 0) break;
        const p = {
          x: Math.min(1, Math.max(0, (ev.clientX - rect.left) / rect.width)),
          y: Math.min(1, Math.max(0, (ev.clientY - rect.top) / rect.height)),
        };
        const last = next[next.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.002) next.push(p);
      }
      draftStrokeRef.current = next;
      setDraftStroke(next);
      return;
    }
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

  const onPointerUp = (e: React.PointerEvent) => {
    if (mode === 'pen') {
      // pointercancel でもここに来る。描いた分は捨てず保存する。
      if (activePenRef.current === e.pointerId) commitDraftStroke();
      return;
    }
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

  const undoStroke = () => {
    if (volatileStrokes.length > 0) { setVolatileStrokes((prev) => prev.slice(0, -1)); return; }
    const now = new Date().toISOString();
    if (strokes.length > 0) {
      const last = strokes[strokes.length - 1];
      emit(masksProp || [], pinsProp || [],
        (strokesProp || []).map((s) => (s.id === last.id ? { ...s, deletedAt: now, updatedAt: now } : s)));
      return;
    }
    // 全消しの直後: 同じ時刻で消えた画をまとめて戻す
    const deleted = (strokesProp || []).filter((s) => s.deletedAt);
    if (!deleted.length) return;
    const latestDeletedAt = deleted.map((s) => s.deletedAt as string).sort().pop();
    emit(masksProp || [], pinsProp || [],
      (strokesProp || []).map((s) => {
        if (s.deletedAt !== latestDeletedAt) return s;
        const { deletedAt: _d, ...rest } = s;
        return { ...rest, updatedAt: now };
      }));
  };
  const clearStrokes = () => {
    if (volatileStrokes.length > 0) { setVolatileStrokes([]); return; }
    if (!strokes.length) return;
    const now = new Date().toISOString();
    emit(masksProp || [], pinsProp || [],
      (strokesProp || []).map((s) => (s.deletedAt ? s : { ...s, deletedAt: now, updatedAt: now })));
  };

  const selectedPin = pins.find((p) => p.id === selectedPinId) || null;
  const btn = 'min-h-[44px] px-3 py-1 rounded-xl font-bold transition-all cursor-pointer border text-xs active:scale-95';
  const btnIdle = `${btn} bg-white hover:bg-slate-100 text-slate-700 border-slate-200`;
  const btnActive = `${btn} bg-blue-600 text-white border-blue-600`;

  return (
    <div>
      <div
        ref={boxRef}
        className={`relative inline-block max-w-full ${
          mode === 'mask' || mode === 'pin' ? 'touch-none cursor-crosshair'
          : mode === 'pen' ? 'cursor-crosshair' : ''}`}
        style={mode === 'pen' ? { touchAction: penNear ? 'none' : 'pan-x pan-y' } : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerOver={(e) => { if (mode === 'pen' && e.pointerType === 'pen') setPenNear(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'pen' && activePenRef.current === null) setPenNear(false); }}
        data-testid="figure-mask-box"
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="max-h-[75vh] max-w-full rounded-xl object-contain shadow-md block"
          onClick={() => { if (mode === 'view' && masks.length === 0 && pins.length === 0 && strokes.length === 0) onOpenLightbox?.(); }}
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
        {(strokes.length > 0 || volatileStrokes.length > 0 || draftStroke.length > 0) && (
          <svg
            data-testid="figure-strokes"
            className="pointer-events-none absolute inset-0 z-[6] h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[...strokes, ...volatileStrokes].map((stroke) => (
              <polyline
                key={stroke.id}
                points={stroke.points.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                fill="none"
                stroke={strokeHex(stroke.color)}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {draftStroke.length > 0 && (
              <polyline
                points={draftStroke.map((p) => `${p.x * 100},${p.y * 100}`).join(' ')}
                fill="none"
                stroke={strokeHex(penColor)}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            )}
          </svg>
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
              className="min-h-[44px] mt-1 text-xs font-bold text-rose-600 underline cursor-pointer">
              このピンを消す
            </button>
          )}
        </div>
      )}

      {toolsOpen && mode === 'pin' && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={pinLabel} onChange={(e) => setPinLabel(e.target.value)}
            placeholder={pinOnly ? '詰まった所（例: 条件の切り替え）' : '注目点（例: 折れ曲がり点）'}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
          <input value={pinNote} onChange={(e) => setPinNote(e.target.value)}
            placeholder={pinOnly ? '何で詰まったか1行' : '読み取り手順1行'}
            className="min-w-0 flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </div>
      )}

      {foldTools && (
        <div className="mt-3 flex items-center justify-center">
          <button type="button" aria-expanded={toolsOpen} data-testid="figure-tools-toggle"
            onClick={() => { if (toolsOpen) setMode('view'); setToolsOpen(!toolsOpen); }}
            className={btnIdle}>
            {toolsOpen ? '補助：図の道具を畳む' : '補助：図の道具を開く（隠す・ピン・白図・正解図）'}
          </button>
        </div>
      )}
      {toolsOpen && (
      <div className="mt-3 flex items-center justify-center gap-2 flex-wrap" data-testid="figure-tools">
        {!pinOnly && (
        <button type="button" onClick={() => setMode(mode === 'mask' ? 'view' : 'mask')}
          className={mode === 'mask' ? btnActive : btnIdle}>
          {mode === 'mask' ? '図の上をなぞって隠す場所を置く（×で消せる）' : '隠す場所を足す'}
        </button>
        )}
        <button type="button" onClick={() => setMode(mode === 'pin' ? 'view' : 'pin')}
          className={mode === 'pin' ? btnActive : btnIdle}>
          {mode === 'pin'
            ? (pinOnly ? '答案写真をタップして詰まった所にピンを刺す' : '図をタップしてピンを刺す')
            : (pinOnly ? '詰まった所にピンを刺す' : 'ピンを刺す')}
        </button>
        {masks.length > 0 && (
          <>
            <button type="button" onClick={() => setRevealed(new Set(masks.map((m) => m.id)))} className={btnIdle}>全めくり</button>
            <button type="button" onClick={() => setRevealed(new Set())} className={btnIdle}>全戻し</button>
            <span className="text-xs text-slate-500 font-bold">隠す場所 {masks.length}</span>
          </>
        )}
        {pins.length > 0 && <span className="text-xs text-slate-500 font-bold">ピン {pins.length}</span>}
        {!pinOnly && (
        <button type="button" aria-pressed={mode === 'pen'} data-testid="figure-pen-toggle"
          onClick={() => setMode(mode === 'pen' ? 'view' : 'pen')}
          className={mode === 'pen' ? btnActive : btnIdle}>
          {mode === 'pen' ? 'ペンで描く（指はスクロール）' : '白図に描く'}
        </button>
        )}
        {mode === 'pen' && (
          <>
            {STROKE_COLORS.map((c) => (
              <button key={c.value} type="button" aria-label={`ペンの色 ${c.label}`}
                aria-pressed={penColor === c.value}
                onClick={() => setPenColor(c.value)}
                className={`h-6 w-6 rounded-full border-2 cursor-pointer ${penColor === c.value ? 'border-slate-800 scale-110' : 'border-white shadow'}`}
                style={{ backgroundColor: c.hex }} />
            ))}
            <button type="button" onClick={undoStroke} className={btnIdle}>1手戻す</button>
            <button type="button" onClick={clearStrokes} disabled={strokes.length === 0 && volatileStrokes.length === 0}
              className={`${btnIdle} disabled:opacity-40`}>全消し</button>
            {strokePersistence === 'volatile' && volatileStrokes.length > 0 && (
              <button type="button" data-testid="figure-volatile-save" className={btnActive}
                onClick={() => {
                  emit(masksProp || [], pinsProp || [], [...(strokesProp || []), ...volatileStrokes]);
                  setVolatileStrokes([]);
                }}>
                書き込みを残す（{volatileStrokes.length}画）
              </button>
            )}
          </>
        )}
        {strokes.length > 0 && <span className="text-xs text-slate-500 font-bold">書き込み {strokes.length}画</span>}
        {volatileStrokes.length > 0 && <span className="text-xs text-amber-700 font-bold">書き捨て中 {volatileStrokes.length}画（残す時だけ保存）</span>}
        {overlaySrc && (
          <button type="button" aria-pressed={showOverlay} data-testid="figure-overlay-toggle"
            onClick={() => setShowOverlay((prev) => !prev)}
            className={showOverlay ? btnActive : btnIdle}>
            {showOverlay ? '正解図の重ねを消す' : '正解図を重ねる'}
          </button>
        )}
      </div>
      )}
    </div>
  );
}
