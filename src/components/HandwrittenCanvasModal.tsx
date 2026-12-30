/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import { 
  X, 
  Check, 
  RotateCcw, 
  RotateCw, 
  Trash2, 
  Pen, 
  LassoSelect, 
  Copy,
  Eraser, 
  Sparkles,
  ZoomIn,
  ZoomOut,
  Hand,
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  GripHorizontal,
  GripVertical,
  ArrowLeftRight,
  ArrowUpDown,
  PenLine,
  Lightbulb,
  Timer,
  Play,
  Pause,
  ExternalLink,
  Share2
} from 'lucide-react';
import { FilePayload } from '../types';
import { MathContainer, RenderMarkdown } from '../lib/math';
import { openAiStudioNewChat } from '../lib/aiStudioLink';
import {
  appendCapturedInkSample,
  buildSmoothPenRibbonSamples,
  filterPredictedPoints,
  findInkContextEndIndex,
  findInkContextStartIndex,
  findInkTailStartIndex,
  getCoalescedSamples,
  getInkPointPressure,
  getInkRenderSegmentWidth,
  getPredictedSamples,
  getSmoothPenWidth,
  isPredictedEventsSupported,
  SMOOTH_PEN_MAX_SHIFT_PX,
} from '../lib/handwritingInk';

export const PROBLEM_FONT_SIZE_OPTIONS = [
  { label: '小', cssFontSize: '0.8rem', labelDesc: '文字小 (80%)' },
  { label: '標準', cssFontSize: '0.95rem', labelDesc: '文字標準 (100%)' },
  { label: '大', cssFontSize: '1.15rem', labelDesc: '文字大 (120%)' },
  { label: '特大', cssFontSize: '1.38rem', labelDesc: '文字特大 (145%)' },
  { label: '最大', cssFontSize: '1.65rem', labelDesc: '文字最大 (175%)' },
] as const;

// 問題文カードの大きさは % ひとつで決まる。v328 で「全体をそのまま縮小」に変更:
// カードは標準の形 (幅480px・文字0.95rem) で組み立てて、% の割合で全体を
// transform で縮小/拡大する。行の折り返しも高さも100%の時と同じ割合で
// 小さくなるので、下の行が切れたり行数が増えたりしない (本人指示
// 「全体的に小さくして 文字のバランスじゃなくて」)。
export const PROBLEM_CARD_BASE_WIDTH_PX = 480;
export const PROBLEM_CARD_MAX_WIDTH_PX = 720;

// 組み立て時の幅。スマホでは画面幅いっぱいが100%になる。
export function problemCardLayoutWidthPx(viewportWidth: number): number {
  return Math.min(PROBLEM_CARD_BASE_WIDTH_PX, Math.max(280, viewportWidth - 32));
}

// 実際に掛ける倍率。画面からはみ出さないよう上限で止める
// (スマホでは100%より大きくならない)。
export function problemCardEffectiveScale(scale: number, viewportWidth: number): number {
  const layout = problemCardLayoutWidthPx(viewportWidth);
  const maxVisual = Math.min(PROBLEM_CARD_MAX_WIDTH_PX, Math.max(280, viewportWidth - 32));
  return Math.min(scale, maxVisual / layout);
}

export function problemCardVisualWidthPx(scale: number, viewportWidth: number): number {
  return Math.round(problemCardLayoutWidthPx(viewportWidth) * problemCardEffectiveScale(scale, viewportWidth));
}

// 本文の高さ上限 (組み立て時の vh)。見た目の高さが画面の78%を超えないようにする。
export function problemCardMaxHeightVh(effectiveScale: number): number {
  return Math.min(58, Math.round(78 / Math.max(0.65, effectiveScale)));
}

export type CanvasTool = 'pen' | 'lasso' | 'eraser' | 'hand';

/** v337: 紙は白紙だけ (方眼・ドットは廃止)。既存データに背景種別が残っていても白紙で描く。 */
export const CANVAS_BACKGROUND = 'blank' as const;

/** v337: 常にApple Pencil専用。指(touch)は描画・消去・選択に使わず、移動と拡大だけ。マウスは従来通り描ける。 */
export function canDrawWithPointer(pointerType: string): boolean {
  return pointerType === 'pen' || pointerType === 'mouse';
}

/** v337: 演習タイマーの表示 (演習画面と同じ文字列をそのまま渡す)
 *  v340: onToggle を渡すと手書き画面から一時停止・再開 (開始) できる。
 *  リセットは誤操作で演習時間が消えるため渡さない (演習画面だけ)。 */
export interface ExerciseTimerDisplay {
  text: string;
  subLabel?: string;
  running: boolean;
  alert?: boolean;
  onToggle?: () => void;
}

/** v337: 演習中は演習タイマーをそのまま表示し、単独の計算用紙では従来の3分タイマーを使う */
export function resolveCanvasTimer(
  exerciseTimer: ExerciseTimerDisplay | null | undefined,
  local: { text: string; running: boolean; completed: boolean },
): { text: string; subLabel?: string; running: boolean; alert: boolean; isExercise: boolean } {
  if (exerciseTimer) {
    return {
      text: exerciseTimer.text,
      subLabel: exerciseTimer.subLabel,
      running: exerciseTimer.running,
      alert: !!exerciseTimer.alert,
      isExercise: true,
    };
  }
  return { text: local.text, running: local.running, alert: local.completed, isExercise: false };
}

/** v341: メモ小窓の幅の下限・上限 (画面からはみ出さない範囲) */
export function clampMemoPreviewWidth(width: number, viewportWidth: number): number {
  const max = Math.max(180, Math.min(640, viewportWidth - 24));
  return Math.round(Math.min(max, Math.max(180, width)));
}

export interface Point {
  x: number;
  y: number;
  pressure: number;
}

export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  size: number;
  points: Point[];
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ProblemDisplayInfo {
  university?: string;
  field?: string;
  text?: string;
  image?: string | null;
  breakthroughPoint?: string | null;
  explanation?: string | null;
}

export interface ExportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

// v339: 囲んだ四角を後から動かす・大きさを変えるための取っ手
export type ExportRectHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const EXPORT_RECT_MIN_SIZE = 12;

export function exportRectHandlePoints(
  r: ExportRect,
): { handle: ExportRectHandle; x: number; y: number }[] {
  const cx = r.x + r.width / 2;
  const cy = r.y + r.height / 2;
  const right = r.x + r.width;
  const bottom = r.y + r.height;
  return [
    { handle: 'nw', x: r.x, y: r.y },
    { handle: 'n', x: cx, y: r.y },
    { handle: 'ne', x: right, y: r.y },
    { handle: 'e', x: right, y: cy },
    { handle: 'se', x: right, y: bottom },
    { handle: 's', x: cx, y: bottom },
    { handle: 'sw', x: r.x, y: bottom },
    { handle: 'w', x: r.x, y: cy },
  ];
}

/**
 * 囲む面で押した場所が、既存の四角の取っ手か内側か、何もない所かを判定する。
 * 取っ手を内側より先に見る。重なっている四角は後から囲んだ方を先に見る。
 */
export function hitTestExportRects(
  rects: ExportRect[],
  point: { x: number; y: number },
  tolerance: number,
): { index: number; handle: ExportRectHandle | null } | null {
  for (let i = rects.length - 1; i >= 0; i--) {
    for (const p of exportRectHandlePoints(rects[i])) {
      if (Math.abs(point.x - p.x) <= tolerance && Math.abs(point.y - p.y) <= tolerance) {
        return { index: i, handle: p.handle };
      }
    }
  }
  for (let i = rects.length - 1; i >= 0; i--) {
    const r = rects[i];
    if (point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height) {
      return { index: i, handle: null };
    }
  }
  return null;
}

export function moveExportRect(orig: ExportRect, dx: number, dy: number): ExportRect {
  return { ...orig, x: orig.x + dx, y: orig.y + dy };
}

/** 取っ手を引っ張った分だけ辺を動かす。反対側の辺は固定し、最小の大きさで止める。 */
export function resizeExportRect(
  orig: ExportRect,
  handle: ExportRectHandle,
  dx: number,
  dy: number,
): ExportRect {
  let left = orig.x;
  let right = orig.x + orig.width;
  let top = orig.y;
  let bottom = orig.y + orig.height;
  if (handle.includes('w')) left = Math.min(orig.x + dx, right - EXPORT_RECT_MIN_SIZE);
  if (handle.includes('e')) right = Math.max(orig.x + orig.width + dx, left + EXPORT_RECT_MIN_SIZE);
  if (handle.includes('n')) top = Math.min(orig.y + dy, bottom - EXPORT_RECT_MIN_SIZE);
  if (handle.includes('s')) bottom = Math.max(orig.y + orig.height + dy, top + EXPORT_RECT_MIN_SIZE);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export interface CanvasViewState {
  zoom: number;
  pan: { x: number; y: number };
  tool: string;
  color: string;
  size: number;
}

export interface ScratchpadDraftData {
  strokesData: string | null;
  imageData: string | null;
  /** v333: 画像にする範囲の四角 (複数可。空なら書いた範囲全部) */
  exportRects?: ExportRect[];
  /** v333: 書いてた位置・倍率・ペンの状態 (演習中は維持する) */
  viewState?: CanvasViewState;
}

export interface HandwrittenCanvasModalProps {
  isOpen: boolean;
  onClose: (scratchpadDraft?: ScratchpadDraftData) => void;
  onSave?: (payload: FilePayload | null) => void;
  initialImage?: string | null;
  initialStrokesData?: string | null;
  initialExportRects?: ExportRect[];
  initialViewState?: CanvasViewState | null;
  /** v333: 四角が複数ある時、縦にくっつけて1枚にするか (メモはくっつける、答案は別々) */
  combineExportRects?: boolean;
  title?: string;
  subtitle?: string;
  problemInfo?: ProblemDisplayInfo | null;
  hideSaveButton?: boolean;
  isScratchpad?: boolean;
  onOpenProblemStudio?: () => void;
  /** v337: 演習タイマー (メモ演習・本番セット)。渡すと手書き画面のタイマーはこれと一致する */
  exerciseTimer?: ExerciseTimerDisplay | null;
  /** v337: 答案画面で見るだけのメモ (null ならボタン自体を出さない) */
  memoPreview?: { strokes: Stroke[] } | null;
}

const COLOR_PALETTE = [
  { label: '墨黒', value: '#1e293b', bgClass: 'bg-slate-800' },
  { label: '青', value: '#2563eb', bgClass: 'bg-blue-600' },
  { label: '赤', value: '#dc2626', bgClass: 'bg-red-600' },
  { label: '緑', value: '#16a34a', bgClass: 'bg-emerald-600' },
  { label: '橙', value: '#ea580c', bgClass: 'bg-orange-600' },
];

const PEN_SIZES = [
  { label: '極細', value: 0.5, dotSize: 'w-1 h-1' },
  { label: '細', value: 0.9, dotSize: 'w-1.5 h-1.5' },
  { label: '中', value: 1.6, dotSize: 'w-2 h-2' },
  { label: '太', value: 2.4, dotSize: 'w-2.5 h-2.5' },
];

// Helper: Distance squared from point P to segment AB
function distSqPointToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) {
    const ddx = px - x1;
    const ddy = py - y1;
    return ddx * ddx + ddy * ddy;
  }
  let t = ((px - x1) * dx + (py - y1) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  const nx = x1 + t * dx;
  const ny = y1 + t * dy;
  const ddx = px - nx;
  const ddy = py - ny;
  return ddx * ddx + ddy * ddy;
}

// Helper: Check if segment AB intersects segment CD
function segmentsIntersect(
  a1x: number, a1y: number, a2x: number, a2y: number,
  b1x: number, b1y: number, b2x: number, b2y: number
): boolean {
  function ccw(ax: number, ay: number, bx: number, by: number, cx: number, cy: number) {
    return (cy - ay) * (bx - ax) > (by - ay) * (cx - ax);
  }
  return (
    ccw(a1x, a1y, b1x, b1y, b2x, b2y) !== ccw(a2x, a2y, b1x, b1y, b2x, b2y) &&
    ccw(a1x, a1y, a2x, a2y, b1x, b1y) !== ccw(a1x, a1y, a2x, a2y, b2x, b2y)
  );
}

// Helper: Check if eraser movement hits a stroke
function isStrokeHitByEraser(
  stroke: Stroke,
  prevPt: Point,
  currPt: Point,
  hitRadius: number
): boolean {
  // Physical contact: eraser tip radius + half of stroke line width
  const maxHitRadius = hitRadius + (stroke.size / 2);
  const maxHitRadiusSq = maxHitRadius * maxHitRadius;

  // AABB Early Return: Check bounding box intersection FIRST before any point checks!
  if (stroke.minX !== undefined && stroke.maxX !== undefined && stroke.minY !== undefined && stroke.maxY !== undefined) {
    const minEraserX = Math.min(prevPt.x, currPt.x) - maxHitRadius;
    const maxEraserX = Math.max(prevPt.x, currPt.x) + maxHitRadius;
    const minEraserY = Math.min(prevPt.y, currPt.y) - maxHitRadius;
    const maxEraserY = Math.max(prevPt.y, currPt.y) + maxHitRadius;

    if (
      maxEraserX < stroke.minX ||
      minEraserX > stroke.maxX ||
      maxEraserY < stroke.minY ||
      minEraserY > stroke.maxY
    ) {
      return false; // Instant early return!
    }
  }

  const points = stroke.points;
  if (!points || points.length === 0) return false;

  if (points.length === 1) {
    return distSqPointToSegment(points[0].x, points[0].y, prevPt.x, prevPt.y, currPt.x, currPt.y) <= maxHitRadiusSq;
  }

  // Segment-to-segment intersection & proximity check
  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];

    if (distSqPointToSegment(currPt.x, currPt.y, p1.x, p1.y, p2.x, p2.y) <= maxHitRadiusSq) {
      return true;
    }

    if (segmentsIntersect(prevPt.x, prevPt.y, currPt.x, currPt.y, p1.x, p1.y, p2.x, p2.y)) {
      return true;
    }
  }

  return false;
}

// 🪢 Helper: Ray-casting algorithm to test if point is inside a polygon
function isPointInPolygon(px: number, py: number, poly: Point[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

// 🪢 Helper: Check if stroke is enclosed by or intersects lasso polygon
function isStrokeSelectedByLasso(stroke: Stroke, lassoPoints: Point[]): boolean {
  if (lassoPoints.length < 3) return false;
  
  // 1. Quick AABB reject
  let lMinX = Infinity, lMinY = Infinity, lMaxX = -Infinity, lMaxY = -Infinity;
  for (const pt of lassoPoints) {
    if (pt.x < lMinX) lMinX = pt.x;
    if (pt.x > lMaxX) lMaxX = pt.x;
    if (pt.y < lMinY) lMinY = pt.y;
    if (pt.y > lMaxY) lMaxY = pt.y;
  }
  if (stroke.maxX < lMinX || stroke.minX > lMaxX || stroke.maxY < lMinY || stroke.minY > lMaxY) {
    return false;
  }

  // 2. Check if stroke center or any points are inside the lasso polygon
  const centerX = (stroke.minX + stroke.maxX) / 2;
  const centerY = (stroke.minY + stroke.maxY) / 2;
  if (isPointInPolygon(centerX, centerY, lassoPoints)) {
    return true;
  }

  // Sample points (up to 12 points along stroke)
  const step = Math.max(1, Math.floor(stroke.points.length / 12));
  for (let i = 0; i < stroke.points.length; i += step) {
    if (isPointInPolygon(stroke.points[i].x, stroke.points[i].y, lassoPoints)) {
      return true;
    }
  }

  // Check first and last point
  if (stroke.points.length > 0) {
    if (isPointInPolygon(stroke.points[0].x, stroke.points[0].y, lassoPoints)) return true;
    if (isPointInPolygon(stroke.points[stroke.points.length - 1].x, stroke.points[stroke.points.length - 1].y, lassoPoints)) return true;
  }

  return false;
}

/**
 * 筆圧の取り出し・取り込み時の間引き・長い一歩の分割は
 * lib/handwritingInk.ts にある (v344: 予測点と尻尾描画の判定と一緒に
 * 単体テストできるようにした。挙動は従来通り)。
 */
const getPointPressure = getInkPointPressure;
const getRenderSegmentWidth = getInkRenderSegmentWidth;

/**
 * v329: 倍率連動の弱い補正 (本人報告「500%で書くとある程度綺麗に書けるけど、
 * 拡大率を下げたらカクカクになったり線が乱れる」)。
 * 低倍率では点の間隔・手ブレ・筆圧の段差が文字に対して相対的に大きくなる。
 * 描画時だけ、画面上で数px分の範囲で点を弱くならす。中心線の位置を
 * ならす強さは倍率で決まり、100%以下で最大、200%以上は下限0.5 (v352)。
 * v351: 補正ONなら輪郭描画 (曲線つなぎ＋太さ連続化) は全倍率で使う。
 * 300%以上で旧区間線に戻ると細い字の継ぎ目・太さの段差がそのまま出て、
 * 小さく書いて拡大した時も描き方が切り替わって崩れたため。
 * v352: 高倍率でも少しならす (100%で小さく書いた字を拡大すると手ブレが
 * 倍率分大きく見えるため)。窓・最大移動量は画面px基準のまま。
 * 鋭い角 (方向転換が大きい点) はならさず残す。保存する点は変えないので、
 * オン/オフを切り替えると同じ線で比べられる。
 */
export interface PenRenderOptions {
  zoom: number;
  smoothing: boolean;
  /** 長い1画の尻尾だけ描く時、全体描画と点の補い方を揃えるための間隔 */
  denseStepWorld?: number;
}

export function penSmoothingStrength(zoom: number): number {
  if (zoom <= 1) return 1;
  // v352: 高倍率でも少しならす (本人決定「500%でも少しならして綺麗にして」)。
  // 100%で小さく書いた字を拡大すると手ブレが倍率分大きく見えるため。
  // 強さに下限0.5を設け、200%以上は0.5で一定。100%以下の挙動は不変で、
  // 倍率を跨いでも強さが跳ばない連続なカーブ。ならしの窓 (画面上約4.5px) と
  // 最大移動量 (画面上約1.5px) は画面px基準のままなので形は曲がらない。
  return Math.max(0.5, (3 - zoom) / 2);
}

interface SmoothedPenPoint extends Point {
  /** 元の点列で何番目の区間に属するか (尻尾だけ描く時の切り分け用) */
  sourceIndex: number;
  /** 鋭い角 (v345 の輪郭描画でも曲線化せず残す) */
  corner?: boolean;
}

function smoothPenPointsWithSource(
  points: Point[],
  zoom: number,
  enabled: boolean,
  denseStepWorld?: number,
): SmoothedPenPoint[] {
  const strength = enabled ? penSmoothingStrength(zoom) : 0;
  if (!enabled || points.length < 3) return points.map((pt, i) => ({ ...pt, sourceIndex: i }));
  // 画面上で約4.5px分の範囲を、ワールド座標の半径に直す (v345で少し広げた)
  const radius = 4.5 / Math.max(0.3, zoom);

  // 鋭い角 (7やLの角) は元の点列で判定して印を付ける。
  // 辺が短いジグザグは手ブレなので角として残さない (画面上で4px超の辺同士だけ)。
  // v352: 100%で小さく書いた字を拡大すると、手ブレの頂点まで画面上4px超の
  // 辺＋65度超の折れになって全部「角」扱いになり、ならしも曲線化も止まって
  // 汚く見えた。折れが緩い (約84度未満) 頂点は、辺がワールド座標で4超の
  // 長い辺同士の時だけ角にする。7やL (約90度以上の折れ) は倍率によらず残る。
  const cornerIdx = new Set<number>();
  for (let i = 1; i < points.length - 1; i++) {
    const ax = points[i].x - points[i - 1].x;
    const ay = points[i].y - points[i - 1].y;
    const bx = points[i + 1].x - points[i].x;
    const by = points[i + 1].y - points[i].y;
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    const cos = (ax * bx + ay * by) / (la * lb);
    if (la * zoom > 4 && lb * zoom > 4 && cos < 0.42 && (cos < 0.1 || (la > 4 && lb > 4))) {
      cornerIdx.add(i);
    }
  }

  // 点が粗いままだと窓に隣の点が入らず効かないので、描画用に点を補う。
  // 低倍率では画面上で約1px間隔、高倍率では輪郭のサンプル間隔と同じ
  // 約2px間隔にして描画量を増やさない (長すぎる線は上限で止める)。
  let totalLen = 0;
  for (let i = 1; i < points.length; i++) {
    totalLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  // v352: 高倍率では点補いを画面上約2px間隔のままにして描画量を増やさない
  const stepPx = zoom >= 3 ? 2 : 1;
  const step = denseStepWorld ?? Math.max(stepPx / Math.max(0.3, zoom), totalLen / 8000);
  const dense: SmoothedPenPoint[] = [{ ...points[0], sourceIndex: 0 }];
  const denseCorner = new Set<number>();
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const parts = Math.max(1, Math.ceil(segLen / step));
    for (let k = 1; k <= parts; k++) {
      const t = k / parts;
      dense.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        pressure: getPointPressure(a) + (getPointPressure(b) - getPointPressure(a)) * t,
        sourceIndex: k === parts ? i : i - 1,
      });
      if (k === parts && cornerIdx.has(i)) denseCorner.add(dense.length - 1);
    }
  }

  if (strength <= 0) {
    return dense.map((pt, i) => ({ ...pt, corner: denseCorner.has(i) }));
  }

  // 経路に沿った距離 (窓の判定に使う)
  const cum = [0];
  for (let i = 1; i < dense.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(dense[i].x - dense[i - 1].x, dense[i].y - dense[i - 1].y));
  }
  const blend = 0.85 * strength;
  const maxShift = SMOOTH_PEN_MAX_SHIFT_PX / Math.max(0.3, zoom);
  return dense.map((pt, i) => {
    if (i === 0 || i === dense.length - 1 || denseCorner.has(i)) {
      return { ...pt, corner: denseCorner.has(i) };
    }
    let wx = 0;
    let wy = 0;
    let wp = 0;
    let wSum = 0;
    for (let j = i; j >= 0 && cum[i] - cum[j] <= radius; j--) {
      const w = 1 - (cum[i] - cum[j]) / (radius + 0.001);
      wx += dense[j].x * w;
      wy += dense[j].y * w;
      wp += getPointPressure(dense[j]) * w;
      wSum += w;
    }
    for (let j = i + 1; j < dense.length && cum[j] - cum[i] <= radius; j++) {
      const w = 1 - (cum[j] - cum[i]) / (radius + 0.001);
      wx += dense[j].x * w;
      wy += dense[j].y * w;
      wp += getPointPressure(dense[j]) * w;
      wSum += w;
    }
    if (wSum <= 0) return pt;
    // 小さい字を曲げないよう、元の点からの移動は画面上約1.5pxまで
    let shiftX = blend * (wx / wSum - pt.x);
    let shiftY = blend * (wy / wSum - pt.y);
    const shiftLen = Math.hypot(shiftX, shiftY);
    if (shiftLen > maxShift) {
      shiftX *= maxShift / shiftLen;
      shiftY *= maxShift / shiftLen;
    }
    return {
      x: pt.x + shiftX,
      y: pt.y + shiftY,
      pressure: getPointPressure(pt) + blend * (wp / wSum - getPointPressure(pt)),
      sourceIndex: pt.sourceIndex,
      corner: false,
    };
  });
}

export function smoothPenPoints(points: Point[], zoom: number, enabled: boolean): Point[] {
  if (!enabled || points.length < 3) return points;
  return smoothPenPointsWithSource(points, zoom, enabled).map(
    ({ sourceIndex: _sourceIndex, corner: _corner, ...pt }) => pt,
  );
}

/**
 * v283: pen renderer — straight segments with round joins/caps.
 * Replaces the perfect-freehand outline fill (v169-v282): with
 * smoothing/streamline at 0 (v174, no shape correction) the outline
 * reproduced every tremor in the silhouette, so lines looked scratchy.
 * The user compared against WHITE PLANET's handwriting note and found
 * its lines looked smoother; that app strokes segment by segment with
 * round joins. v329 adds the zoom-linked weak smoothing above on top:
 * at high zoom the centreline still passes through the raw points
 * exactly; at low zoom points are weakly averaged over a few screen px.
 * Width keeps the existing curve size * (0.5 + pressure), decided per
 * segment from the neighbourhood-averaged pressure (wider window when
 * smoothing). The same function renders the in-progress stroke and
 * committed strokes, so the look does not change when the pen lifts.
 * Stored points and pressures are untouched; highlighter strokes keep
 * their own segment renderer below.
 *
 * v345: with smoothing on the pen instead renders as one filled ribbon:
 * the centreline is joined by a spline (sharp corners stay exact) and
 * the radius is smoothed along the path with a screen-space minimum
 * width, so thin strokes at 100% no longer step between per-segment
 * widths or drop below ~1.15 screen px.
 * v351: the ribbon applies at every zoom; falling back to segment lines
 * at 300% and above made thin writing look broken at 500% and changed
 * the shape when zooming in on small writing.
 * v352: centreline smoothing keeps a floor of 0.5 at high zoom so small
 * writing zoomed to 500% is slightly cleaned up, and the end/corner discs
 * are drawn with the same winding as the ribbon outline (opposite winding
 * cancelled out in the nonzero fill, leaving white perpendicular lines).
 * Smoothing off keeps the v283 segment renderer unchanged so the two
 * shapes can be compared with the existing toggle.
 */
/**
 * v344: ペンの区間だけを描く。
 * 描きかけの長い1画では、確定した古い区間を中層へ移し、先端の尻尾だけを
 * 毎回描き直す。補正の窓に必要な前後の文脈は読み取るが、描く区間は
 * [startSegmentIndex, endSegmentIndex) に限るので、尻尾の描画量は
 * 1画の長さに比例して増えない。extraPoints は予測点 (描画専用) で、
 * stroke.points には入れない。
 */
export function renderPenStrokeRange(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  opts: PenRenderOptions | undefined,
  startSegmentIndex: number,
  endSegmentIndex: number,
  extraPoints: Point[] = [],
) {
  const zoom = opts?.zoom ?? 1;
  const smoothing = opts?.smoothing ?? false;
  const combined = extraPoints.length > 0 ? [...stroke.points, ...extraPoints] : stroke.points;
  if (!combined || combined.length === 0) return;
  const baseSize = stroke.size;
  const extraWindow = Math.round(3 * (smoothing ? penSmoothingStrength(zoom) : 0));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 1.0;
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;

  // v351: 補正ONなら倍率によらず輪郭描画。位置ならしの強さは別に倍率連動。
  const useSmoothShape = smoothing;
  if (combined.length === 1) {
    if (startSegmentIndex <= 0) {
      const p0 = combined[0];
      const radius = useSmoothShape
        ? getSmoothPenWidth(baseSize, getPointPressure(p0), zoom) / 2
        : Math.max(0.3, (baseSize * (0.5 + getPointPressure(p0))) / 2);
      ctx.beginPath();
      ctx.arc(p0.x, p0.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  const contextStart = findInkContextStartIndex(combined, startSegmentIndex, zoom);
  const contextEnd = findInkContextEndIndex(
    combined,
    Math.min(endSegmentIndex, combined.length - 1),
    zoom,
  );
  const slice = combined.slice(contextStart, contextEnd + 1);
  const points = smoothPenPointsWithSource(slice, zoom, smoothing, opts?.denseStepWorld).map(
    (pt) => ({ ...pt, sourceIndex: pt.sourceIndex + contextStart }),
  );

  if (!useSmoothShape) {
    // 補正OFFは従来の区間線描画そのまま (比べられるように残す)
    for (let i = 0; i < points.length - 1; i++) {
      const sourceIndex = points[i].sourceIndex;
      if (sourceIndex < startSegmentIndex || sourceIndex >= endSegmentIndex) continue;
      ctx.lineWidth = getRenderSegmentWidth(points, i, baseSize, extraWindow);
      ctx.beginPath();
      ctx.moveTo(points[i].x, points[i].y);
      ctx.lineTo(points[i + 1].x, points[i + 1].y);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // v345: 補正ON時は、ならした中心線を曲線でつなぎ、半径が連続的に
  // 変わる輪郭を一つの形として塗る。区間ごとの太さ切り替えが無くなるので
  // 縁の刻みが出ない。描く区間は [start, end) に厳密に限るので、
  // 中層へ確定した部分と尻尾の境界でも古い形が残らない。
  const samples = buildSmoothPenRibbonSamples(points, baseSize, zoom);
  // v346: 細かい丸の重なりではなく一つの輪郭として塗る。
  // 丸は輪郭の端と鋭い角だけ。描く区間 [start, end) の連続する
  // サンプルごとに輪郭を作るので、中層と尻尾の境界でも古い形が残らない。
  const inRange = (sample: (typeof samples)[number]) =>
    sample.sourceIndex >= startSegmentIndex && sample.sourceIndex < endSegmentIndex;
  // 描く区間 [start, end) の連続するサンプル列 (鋭い角で分ける)
  const runs: { i: number; j: number; runEnd: number }[] = [];
  let i = 0;
  while (i < samples.length) {
    if (!inRange(samples[i])) { i++; continue; }
    let j = i;
    // 鋭い角で輪郭を分ける (一つの輪郭だと角の内側が斜めに塗られる)
    while (j + 1 < samples.length && inRange(samples[j + 1]) && !samples[j + 1].corner) j++;
    if (j + 1 < samples.length && inRange(samples[j + 1]) && samples[j + 1].corner) j++;
    // 輪郭の終端は次のサンプルまで含める (区間の終わりまで塗る)
    const runEnd = Math.min(j + 1, samples.length - 1);
    runs.push({ i, j, runEnd });
    i = samples[j]?.corner && j > i ? j : j + 1;
  }

  // v353: 輪郭の下に中心線を同じ色で敷く (本人報告「2本出たりする
  // (途中で分かれて途中で戻る)」「離しても2本のまま残る」)。
  // 中心線が細かく折り返す所では輪郭ポリゴンが自己交差し、nonzero
  // 塗りで真ん中が打ち消し合って白く抜け、両縁だけが2本の線に
  // 見える。中心線の下敷きは輪郭の内側 (半径の9割) に収めるので
  // 外形は変わらず、抜けた真ん中だけが埋まる。半径が近い区間は
  // まとめて1本の折れ線で描くので、描画量はサンプル数に比例しない。
  for (const run of runs) {
    let chunkStart = run.i;
    while (chunkStart < run.runEnd) {
      let chunkEnd = chunkStart;
      let minRadius = samples[chunkStart].radius;
      while (chunkEnd + 1 <= run.runEnd) {
        const nextRadius = samples[chunkEnd + 1].radius;
        const nextMin = Math.min(minRadius, nextRadius);
        const nextMax = Math.max(minRadius, nextRadius);
        if (chunkEnd > chunkStart && nextMax > nextMin * 1.35) break;
        chunkEnd++;
        minRadius = nextMin;
        if (chunkEnd - chunkStart >= 48) break;
      }
      if (chunkEnd === chunkStart) chunkEnd = Math.min(chunkStart + 1, run.runEnd);
      ctx.lineWidth = Math.max(0.1, minRadius * 1.8);
      ctx.beginPath();
      ctx.moveTo(samples[chunkStart].x, samples[chunkStart].y);
      for (let k = chunkStart + 1; k <= chunkEnd; k++) {
        ctx.lineTo(samples[k].x, samples[k].y);
      }
      ctx.stroke();
      chunkStart = chunkEnd;
    }
  }

  ctx.beginPath();
  for (const run of runs) {
    const { i, runEnd } = run;
    const left: { x: number; y: number }[] = [];
    const right: { x: number; y: number }[] = [];
    for (let k = i; k <= runEnd; k++) {
      const a = samples[k];
      const b = samples[Math.min(k + 1, samples.length - 1)];
      const prev = samples[Math.max(k - 1, 0)];
      // 鋭い角では入る向きと出る向きの両方で輪郭点を作り、斜めに切らない
      const dirs = a.corner && k > i && k < runEnd
        ? [[a.x - prev.x, a.y - prev.y], [b.x - a.x, b.y - a.y]]
        : [[b.x - prev.x, b.y - prev.y]];
      for (const [rawDx, rawDy] of dirs) {
        const len = Math.hypot(rawDx, rawDy) || 1;
        const dx = rawDx / len;
        const dy = rawDy / len;
        left.push({ x: a.x - dy * a.radius, y: a.y + dx * a.radius });
        right.push({ x: a.x + dy * a.radius, y: a.y - dx * a.radius });
      }
    }
    if (left.length > 0) {
      ctx.moveTo(left[0].x, left[0].y);
      for (let k = 1; k < left.length; k++) ctx.lineTo(left[k].x, left[k].y);
      for (let k = right.length - 1; k >= 0; k--) ctx.lineTo(right[k].x, right[k].y);
      ctx.closePath();
      // 端だけ丸で継ぐ (角は輪郭の両向き点で継ぐ)
      // v352: 丸は輪郭ポリゴンと同じ巻き方向 (anticlockwise) で描く。
      // 逆向きだと同じパスの nonzero 塗りで重なった部分が打ち消し合い、
      // 端・角・尻尾境界に進行方向へ垂直な白い細線が入る (500%で目立つ)。
      for (let k = i; k <= runEnd; k++) {
        const sample = samples[k];
        if (k !== i && k !== runEnd) continue;
        ctx.moveTo(sample.x + sample.radius, sample.y);
        ctx.arc(sample.x, sample.y, sample.radius, 0, Math.PI * 2, true);
      }
    }
  }
  ctx.fill();

  ctx.restore();
}

function renderPenStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, opts?: PenRenderOptions) {
  renderPenStrokeRange(ctx, stroke, opts, 0, Math.max(0, stroke.points.length - 1));
}

// 🖋️ High-Fidelity Smooth Stroke Renderer (iOS Apple Notes Style Spline Engine with per-segment pressure)
function renderSmoothStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, complete: boolean = true, opts?: PenRenderOptions) {
  // v283: pen strokes render as straight segments with round joins/caps.
  if (stroke.tool === 'pen') {
    renderPenStroke(ctx, stroke, opts);
    return;
  }
  const points = stroke.points;
  if (!points || points.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  } else {
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
  }

  const baseSize = stroke.tool === 'highlighter' 
    ? Math.max(8, stroke.size * 10) 
    : stroke.size;

  const len = points.length;

  if (len === 1) {
    const p = points[0];
    const pr = getPointPressure(p);
    const radius = Math.max(0.3, (baseSize * (0.5 + 1.0 * pr)) / 2);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  if (len === 2) {
    const p0 = points[0];
    const p1 = points[1];
    ctx.lineWidth = getRenderSegmentWidth(points, 0, baseSize);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Multi-point smooth spline with quadratic midpoint interpolation and per-segment pressure
  // 1. Initial segment: from p0 to midpoint m0
  const p0 = points[0];
  const p1 = points[1];
  const m0x = (p0.x + p1.x) / 2;
  const m0y = (p0.y + p1.y) / 2;

  ctx.lineWidth = getRenderSegmentWidth(points, 0, baseSize);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);
  ctx.lineTo(m0x, m0y);
  ctx.stroke();

  // 2. Interior quadratic curves: from m_{i-1} to m_i with control point p_i
  let prevMidX = m0x;
  let prevMidY = m0y;

  for (let i = 1; i < len - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const nextMidX = (curr.x + next.x) / 2;
    const nextMidY = (curr.y + next.y) / 2;

    ctx.lineWidth = getRenderSegmentWidth(points, i, baseSize);
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(curr.x, curr.y, nextMidX, nextMidY);
    ctx.stroke();

    prevMidX = nextMidX;
    prevMidY = nextMidY;
  }

  // 3. Final tail segment: from m_{len-2} to p_{len-1}
  const last = points[len - 1];
  const secondLast = points[len - 2];
  ctx.lineWidth = getRenderSegmentWidth(points, len - 2, baseSize);
  ctx.beginPath();
  ctx.moveTo(prevMidX, prevMidY);
  ctx.lineTo(last.x, last.y);
  ctx.stroke();

  ctx.restore();
}

/**
 * v330: 手書きを画像化して AI Studio へ渡すための切り取り範囲と倍率。
 * 書いた線の範囲だけを余白付きで切り取り、白背景・方眼なしで描く。
 * 横1800px・縦2400pxを上限に、最大3倍まで拡大する。
 */
export function handwritingExportRect(strokes: Stroke[]): { x: number; y: number; width: number; height: number } | null {
  if (!strokes || strokes.length === 0) return null;
  const pad = 24;
  const boundsOf = (list: Stroke[]) => ({
    minX: Math.min(...list.map((st) => st.minX)),
    minY: Math.min(...list.map((st) => st.minY)),
    maxX: Math.max(...list.map((st) => st.maxX)),
    maxY: Math.max(...list.map((st) => st.maxY)),
  });
  // v360: 本体から遠く離れた点状の線1つで切り取り範囲が巨大化し、
  // メモ小窓・画像コピーで本体が小さく押し込まれるのを防ぐ。
  // データは消さず、範囲計算からだけ外す。外すのは次の3つ全部を
  // 満たす線だけ (1つでも満たさなければ全部残す):
  //  1. 線自体が小さい: 幅・高さがどちらも本体の3%以下、または8以下
  //  2. 本体から遠い: 本体の外接矩形との距離が本体の幅・高さの大きい方以上
  //  3. 外すと面積が1/4以下に縮む
  // 本体が3本未満では判定しない (点だけ・線が少ない場合は従来通り)。
  // 点が複数ある場合は1つずつ判定して繰り返す (最大20回)。
  let remaining = strokes;
  for (let iter = 0; iter < 20 && remaining.length > 3; iter++) {
    const included = boundsOf(remaining);
    const includedArea = Math.max(1, included.maxX - included.minX)
      * Math.max(1, included.maxY - included.minY);
    let removeIndex = -1;
    let bestRatio = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      const rest = remaining.filter((_, j) => j !== i);
      const body = boundsOf(rest);
      const bodyWidth = Math.max(1, body.maxX - body.minX);
      const bodyHeight = Math.max(1, body.maxY - body.minY);
      const candWidth = Math.max(0, cand.maxX - cand.minX);
      const candHeight = Math.max(0, cand.maxY - cand.minY);
      const isSmall = candWidth <= Math.max(8, bodyWidth * 0.03)
        && candHeight <= Math.max(8, bodyHeight * 0.03);
      if (!isSmall) continue;
      const dx = Math.max(body.minX - cand.maxX, cand.minX - body.maxX, 0);
      const dy = Math.max(body.minY - cand.maxY, cand.minY - body.maxY, 0);
      if (Math.hypot(dx, dy) < Math.max(bodyWidth, bodyHeight)) continue;
      const restArea = bodyWidth * bodyHeight;
      const ratio = restArea / includedArea;
      if (ratio > 0.25) continue;
      if (ratio < bestRatio) {
        bestRatio = ratio;
        removeIndex = i;
      }
    }
    if (removeIndex < 0) break;
    remaining = remaining.filter((_, j) => j !== removeIndex);
  }
  const bounds = boundsOf(remaining);
  const minX = bounds.minX - pad;
  const minY = bounds.minY - pad;
  const maxX = bounds.maxX + pad;
  const maxY = bounds.maxY + pad;
  return { x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) };
}

export function handwritingExportScale(width: number, height: number): number {
  return Math.min(3, 1800 / Math.max(1, width), 2400 / Math.max(1, height));
}

/**
 * v330/v331: 手書きの線を白背景・方眼なしPNGにする (AI Studioへ渡す用)。
 * 書いた範囲だけを余白付きで切り取る。
 */
export function renderHandwritingPngCanvas(
  strokes: Stroke[],
  smoothing: boolean,
  clipRect?: ExportRect | null
): HTMLCanvasElement | null {
  const rect = clipRect
    ? { x: clipRect.x, y: clipRect.y, width: clipRect.width, height: clipRect.height }
    : handwritingExportRect(strokes);
  if (!rect) return null;
  const scale = handwritingExportScale(rect.width, rect.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(rect.width * scale);
  canvas.height = Math.round(rect.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.translate(-rect.x, -rect.y);
  for (const stroke of strokes) {
    renderSmoothStroke(ctx, stroke, true, { zoom: 1, smoothing });
  }
  return canvas;
}

export function renderHandwritingCombinedCanvas(
  strokes: Stroke[],
  smoothing: boolean,
  rects: ExportRect[]
): HTMLCanvasElement | null {
  const parts = rects
    .map((r) => renderHandwritingPngCanvas(strokes, smoothing, r))
    .filter((c): c is HTMLCanvasElement => !!c);
  if (parts.length === 0) return null;
  if (parts.length === 1) return parts[0];
  const gap = 24;
  const width = Math.max(...parts.map((c) => c.width));
  const height = parts.reduce((sum, c) => sum + c.height, 0) + gap * (parts.length - 1);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  let y = 0;
  for (const part of parts) {
    ctx.drawImage(part, 0, y);
    y += part.height + gap;
  }
  return canvas;
}

export function renderHandwritingPngBlobFromStrokes(
  strokes: Stroke[],
  smoothing: boolean,
  clipRect?: ExportRect | null
): Promise<Blob | null> {
  const canvas = renderHandwritingPngCanvas(strokes, smoothing, clipRect);
  if (!canvas) return Promise.resolve(null);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

export function renderHandwritingPngDataUrl(
  strokes: Stroke[],
  smoothing: boolean,
  clipRect?: ExportRect | null
): string | null {
  const canvas = renderHandwritingPngCanvas(strokes, smoothing, clipRect);
  return canvas ? canvas.toDataURL('image/png') : null;
}

/**
 * ⚡ Incremental Stroke Segment Renderer (O(1) active drawing without redrawing or clearing past points)
 * Appends only newly added segments from fromIdx to the active canvas.
 */
function renderIncrementalSegments(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  fromIdx: number
): number {
  const points = stroke.points;
  const len = points.length;
  if (len < 2) return fromIdx;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.tool === 'highlighter') {
    ctx.globalAlpha = 0.35;
    ctx.strokeStyle = stroke.color;
  } else {
    ctx.globalAlpha = 1.0;
    ctx.strokeStyle = stroke.color;
  }

  const baseSize = stroke.tool === 'highlighter' 
    ? Math.max(8, stroke.size * 10) 
    : stroke.size;

  let currentIdx = fromIdx;

  // Segment 0: from points[0] to midpoint(points[0], points[1])
  if (currentIdx === 0 && len >= 2) {
    const p0 = points[0];
    const p1 = points[1];
    const m0x = (p0.x + p1.x) / 2;
    const m0y = (p0.y + p1.y) / 2;

    ctx.lineWidth = getRenderSegmentWidth(points, 0, baseSize);
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(m0x, m0y);
    ctx.stroke();

    currentIdx = 1;
  }

  // Intermediate quadratic curve segments between midpoints
  for (let i = currentIdx; i < len - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const prevMidX = (prev.x + curr.x) / 2;
    const prevMidY = (prev.y + curr.y) / 2;
    const nextMidX = (curr.x + next.x) / 2;
    const nextMidY = (curr.y + next.y) / 2;

    ctx.lineWidth = getRenderSegmentWidth(points, i, baseSize);
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(curr.x, curr.y, nextMidX, nextMidY);
    ctx.stroke();

    currentIdx = i + 1;
  }

  ctx.restore();
  return currentIdx;
}

interface MemoizedProblemCardProps {
  topOffsetPx: number;
  problemInfo: ProblemDisplayInfo | null;
  problemCardSmoothScale: number;
  isProblemCardOpen: boolean;
  isProblemCardMinimized: boolean;
  isBreakthroughOpen: boolean;
  isExplanationOpen: boolean;
  showScaleIndicator: boolean;
  onUpdateProblemCardScale: (scale: number) => void;
  onToggleMinimized: () => void;
  onToggleOpen: (open: boolean) => void;
  onToggleBreakthrough: () => void;
  onToggleExplanation: () => void;
  onCardTouchStart: (e: React.TouchEvent<HTMLDivElement>) => void;
  onCardTouchMove: (e: React.TouchEvent<HTMLDivElement>) => void;
  onCardTouchEnd: (e: React.TouchEvent<HTMLDivElement>) => void;
  onCardWheel: (e: React.WheelEvent<HTMLDivElement>) => void;
  onOpenProblemStudio?: () => void;
}

const MemoizedProblemCard = React.memo(function MemoizedProblemCard({
  topOffsetPx,
  problemInfo,
  problemCardSmoothScale,
  isProblemCardOpen,
  isProblemCardMinimized,
  isBreakthroughOpen,
  isExplanationOpen,
  showScaleIndicator,
  onUpdateProblemCardScale,
  onToggleMinimized,
  onToggleOpen,
  onToggleBreakthrough,
  onToggleExplanation,
  onCardTouchStart,
  onCardTouchMove,
  onCardTouchEnd,
  onCardWheel,
  onOpenProblemStudio,
}: MemoizedProblemCardProps) {
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1180,
  );
  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!problemInfo || (!problemInfo.text && !problemInfo.breakthroughPoint) || !isProblemCardOpen) {
    return null;
  }

  const layoutWidthPx = problemCardLayoutWidthPx(viewportWidth);
  const effectiveScale = problemCardEffectiveScale(problemCardSmoothScale, viewportWidth);

  // チラ見ボタンはヘッダーにあるので、畳んだ状態で押したら本文を開いて中身を見せる
  const handlePeekBreakthrough = () => {
    if (isProblemCardMinimized) {
      onToggleMinimized();
      if (!isBreakthroughOpen) onToggleBreakthrough();
    } else {
      onToggleBreakthrough();
    }
  };
  const handlePeekExplanation = () => {
    if (isProblemCardMinimized) {
      onToggleMinimized();
      if (!isExplanationOpen) onToggleExplanation();
    } else {
      onToggleExplanation();
    }
  };
  // 狭い時は大学・分野の札を隠してチラ見ボタンを優先する
  const showInfoTags = problemCardSmoothScale >= 1.3;

  return (
    <div 
      onTouchStart={onCardTouchStart}
      onTouchMove={onCardTouchMove}
      onTouchEnd={onCardTouchEnd}
      onWheel={onCardWheel}
      className="absolute left-4 z-30 animate-fadeIn select-none no-touch-callout transition-transform duration-200 touch-pan-y"
      style={{
        top: topOffsetPx,
        width: `${layoutWidthPx}px`,
        transform: `scale(${effectiveScale})`,
        transformOrigin: 'top left',
      }}
    >
      <div className="relative bg-white/95 backdrop-blur-md text-slate-900 rounded-2xl border border-slate-300/90 shadow-2xl overflow-hidden transition-all">
        {/* Floating Real-time Scale Pill Indicator */}
        {showScaleIndicator && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-50 bg-slate-900/90 text-white font-extrabold text-sm whitespace-nowrap px-3.5 py-2 rounded-full shadow-2xl backdrop-blur-md border border-slate-700 pointer-events-none animate-fadeIn flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>問題文の大きさ: {Math.round(problemCardSmoothScale * 100)}%</span>
          </div>
        )}

        {/* Card Header (Double-click/tap to reset to 100%) */}
        <div 
          onDoubleClick={() => onUpdateProblemCardScale(1.0)}
          className="px-3 py-2 bg-slate-100/90 border-b border-slate-200/90 flex items-center justify-between gap-1 select-none"
          title="ヘッダーをダブルクリックで大きさを標準(100%)にリセット"
        >
          <div className="flex items-center gap-1 min-w-0">
            <BookOpen className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="font-black text-sm text-slate-800 shrink-0">
              問題文
            </span>
            {problemInfo.breakthroughPoint && (
              <button
                type="button"
                onClick={handlePeekBreakthrough}
                aria-expanded={isBreakthroughOpen && !isProblemCardMinimized}
                aria-label={isBreakthroughOpen ? '読み始め・ヒントを隠す' : '読み始め・ヒントをチラ見する'}
                title={isBreakthroughOpen ? '読み始め・ヒントを隠す' : '読み始め・ヒントをチラ見する'}
                className={`shrink-0 flex items-center gap-1 px-2 py-2 rounded-full border text-[11px] font-extrabold leading-none cursor-pointer transition-colors ${
                  isBreakthroughOpen && !isProblemCardMinimized
                    ? 'bg-amber-300 border-amber-400 text-amber-950'
                    : 'bg-amber-50 hover:bg-amber-100 border-amber-200 text-amber-900'
                }`}
              >
                <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
                読み始め
              </button>
            )}
            {problemInfo.explanation && (
              <button
                type="button"
                onClick={handlePeekExplanation}
                aria-expanded={isExplanationOpen && !isProblemCardMinimized}
                aria-label={isExplanationOpen ? '本問の解説マニュアルを隠す' : '本問の解説マニュアルを展開する'}
                title={isExplanationOpen ? '本問の解説マニュアルを隠す' : '本問の解説マニュアルを展開する'}
                className={`shrink-0 flex items-center gap-1 px-2 py-2 rounded-full border text-[11px] font-extrabold leading-none cursor-pointer transition-colors ${
                  isExplanationOpen && !isProblemCardMinimized
                    ? 'bg-blue-300 border-blue-400 text-blue-950'
                    : 'bg-blue-50 hover:bg-blue-100 border-blue-200 text-blue-900'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 text-blue-600" />
                解説
              </button>
            )}
            {showInfoTags && problemInfo.university && (
              <span className="text-[10px] bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded-full truncate max-w-[130px]">
                {problemInfo.university}
              </span>
            )}
            {showInfoTags && problemInfo.field && (
              <span className="text-[10px] bg-slate-200 text-slate-700 font-bold px-2 py-0.5 rounded-full truncate max-w-[110px]">
                {problemInfo.field}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {/* Size Adjuster (A- / [100%] / A+): 文字と枠の幅が一緒に変わる */}
            <div className="flex items-center bg-white rounded-lg border border-slate-300/80 px-1 py-1 shadow-2xs gap-0.5">
              <button
                type="button"
                onClick={() => onUpdateProblemCardScale(problemCardSmoothScale - 0.15)}
                disabled={problemCardSmoothScale <= 0.65}
                className="px-1.5 py-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-600 rounded text-xs font-extrabold cursor-pointer leading-tight transition-colors"
                title="問題文を小さくする (A-)"
              >
                A-
              </button>
              <button
                type="button"
                onClick={() => onUpdateProblemCardScale(1.0)}
                className="text-[11px] font-extrabold text-blue-800 min-w-[36px] text-center select-none hover:underline cursor-pointer"
                title="タップで標準の大きさ(100%)にリセット（2本指ピンチでも滑らかに拡大縮小できます）"
              >
                {Math.round(problemCardSmoothScale * 100)}%
              </button>
              <button
                type="button"
                onClick={() => onUpdateProblemCardScale(problemCardSmoothScale + 0.15)}
                disabled={problemCardSmoothScale >= 2.8}
                className="px-1.5 py-0.5 text-slate-600 hover:text-slate-900 disabled:opacity-30 disabled:hover:text-slate-600 rounded text-xs font-extrabold cursor-pointer leading-tight transition-colors"
                title="問題文を大きくする (A+)"
              >
                A+
              </button>
            </div>

            <button
              type="button"
              onClick={onToggleMinimized}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              title={isProblemCardMinimized ? '問題文を展開' : '問題文を折りたたむ'}
            >
              {isProblemCardMinimized ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => onToggleOpen(false)}
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
              title="問題文カードを閉じる" aria-label="問題文カードを閉じる"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Card Body */}
        {!isProblemCardMinimized && (
          <div 
            className="p-3.5 overflow-y-auto overscroll-contain font-serif text-slate-900 leading-relaxed space-y-3 bg-white selection:bg-blue-100 transition-all"
            style={{
              fontSize: '0.95rem',
              maxHeight: `${problemCardMaxHeightVh(effectiveScale)}vh`,
              touchAction: 'pan-y'
            }}
          >
            {problemInfo.text ? (
              <MathContainer className="font-serif">
                <RenderMarkdown text={problemInfo.text} />
              </MathContainer>
            ) : (
              <p className="text-slate-500 text-xs italic">（問題文テキストがありません）</p>
            )}

            {/* 💡 突破口の中身 (開閉ボタンはヘッダーの「突破口」) */}
            {problemInfo.breakthroughPoint && isBreakthroughOpen && (
              <div className="pt-2.5 border-t border-slate-200 font-sans">
                <div className="p-2.5 bg-gradient-to-br from-amber-50/90 to-orange-50/90 rounded-xl border border-amber-200 text-amber-950 font-serif leading-relaxed animate-fadeIn selection:bg-amber-200 shadow-2xs">
                  <MathContainer className="font-serif">
                    <RenderMarkdown text={problemInfo.breakthroughPoint} />
                  </MathContainer>
                </div>
              </div>
            )}

            {/* 📖 解説の中身 (開閉ボタンはヘッダーの「解説」) */}
            {problemInfo.explanation && isExplanationOpen && (
              <div className="pt-2 border-t border-slate-200 font-sans">
                <div className="p-3 bg-slate-50/95 rounded-xl border border-blue-200 text-slate-800 font-sans text-xs leading-relaxed max-h-72 overflow-y-auto overscroll-contain animate-fadeIn shadow-2xs selection:bg-blue-100">
                  <MathContainer className="font-serif">
                    <RenderMarkdown text={problemInfo.explanation} />
                  </MathContainer>
                </div>
              </div>
            )}

            {/* Jump directly to studio while keeping scratchpad intact */}
            {onOpenProblemStudio && (
              <div className="pt-2.5 border-t border-slate-200 font-sans">
                <button
                  type="button"
                  onClick={onOpenProblemStudio}
                  className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 border border-blue-500/40"
                  title="手書き計算用紙の内容を保持して解説スタジオへ移動"
                >
                  <BookOpen className="w-3.5 h-3.5 text-blue-200" />
                  <span>この問題の解説スタジオを開く →</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

export default function HandwrittenCanvasModal({
  isOpen,
  onClose,
  onSave,
  initialImage = null,
  initialStrokesData = null,
  initialExportRects,
  initialViewState,
  combineExportRects = false,
  title = '✍️ 手書き計算・思考キャンバス',
  subtitle = 'Apple Pencil／スタイラスペンで途中式やグラフを自由に殴り書き',
  problemInfo = null,
  hideSaveButton = false,
  isScratchpad = false,
  onOpenProblemStudio,
  exerciseTimer = null,
  memoPreview = null,
}: HandwrittenCanvasModalProps) {
  // Clear active DOM selections and suppress native iOS selection menus while modal is active
  useEffect(() => {
    if (isOpen) {
      window.getSelection()?.removeAllRanges();
      const handleContextMenu = (e: Event) => {
        e.preventDefault();
      };
      document.addEventListener('contextmenu', handleContextMenu, { capture: true });
      return () => {
        document.removeEventListener('contextmenu', handleContextMenu, { capture: true });
      };
    }
  }, [isOpen]);

  // Tools & Styling state
  const [currentTool, setCurrentTool] = useState<CanvasTool>('pen');
  const [currentColor, setCurrentColor] = useState<string>('#1e293b');
  const [currentSize, setCurrentSize] = useState<number>(0.9);

  // Active Tool & Size refs for zero-latency frame rendering & accurate eraser hit sizing
  const currentToolRef = useRef<CanvasTool>(currentTool);
  currentToolRef.current = currentTool;
  const currentSizeRef = useRef<number>(currentSize);
  currentSizeRef.current = currentSize;

  // Eraser precision pointer dot position on screen
  const eraserCursorRef = useRef<{ screenX: number; screenY: number } | null>(null);

  // v337: 常にApple Pencil専用 (切り替えは廃止)。指は移動・拡大だけ。

  // v329: 倍率連動の弱い補正 (端末ごとに覚える。最初はオン)
  const [penSmoothing, setPenSmoothing] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pen_weak_smoothing') !== 'off';
    } catch {
      return true;
    }
  });
  const penSmoothingRef = useRef<boolean>(penSmoothing);
  penSmoothingRef.current = penSmoothing;

  // v344: 予測点で先端を仮描きする (端末ごとに覚える。最初はオン)。
  // 非対応環境ではペンケースのボタン自体を出さない。
  const [penPredictionSupported] = useState<boolean>(() => isPredictedEventsSupported());
  const [penPrediction, setPenPrediction] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pen_prediction') !== 'off';
    } catch {
      return true;
    }
  });
  const penPredictionRef = useRef<boolean>(penPrediction);
  penPredictionRef.current = penPrediction;

  // v330: 画像コピーしてAI Studioへ (失敗時は保存・共有の逃げ道を出す)
  const [aiStudioCopyState, setAiStudioCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [aiStudioFallback, setAiStudioFallback] = useState<{ url: string; file: File } | null>(null);

  // v333: 画像にする範囲の四角 (複数可)。範囲を選ぶ間はドラッグで囲む
  const [exportRects, setExportRects] = useState<ExportRect[]>([]);
  const exportRectsRef = useRef<ExportRect[]>([]);
  exportRectsRef.current = exportRects;
  const [isSelectingRect, setIsSelectingRect] = useState<boolean>(false);
  const [rectDraft, setRectDraft] = useState<ExportRect | null>(null);
  // v339: 囲む面のドラッグ (新規 / 移動 / 大きさ変更)。最初のポインタだけを追い、
  // 手のひらなど別の接触で始点が移らないようにする
  const rectDragRef = useRef<{
    pointerId: number;
    kind: 'new' | 'move' | 'resize';
    index: number;
    handle: ExportRectHandle | null;
    startX: number;
    startY: number;
    orig: ExportRect | null;
    draft: ExportRect | null;
  } | null>(null);

  // v337: 答案画面のメモ小窓 (見るだけ。ドラッグで動かせる)
  // v341: 右下の角をドラッグで大きさを変えられる (端末に覚える)
  const [isMemoPreviewOpen, setIsMemoPreviewOpen] = useState<boolean>(false);
  const [memoPreviewPos, setMemoPreviewPos] = useState<{ x: number; y: number } | null>(null);
  const memoPreviewDragRef = useRef<{ dx: number; dy: number } | null>(null);
  const [memoPreviewWidth, setMemoPreviewWidth] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem('memo_preview_width'));
      return saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const memoPreviewResizeRef = useRef<{ pointerId: number; startX: number; startWidth: number; startLeft: number; startTop: number } | null>(null);
  useEffect(() => {
    if (!isOpen) {
      setIsMemoPreviewOpen(false);
      setMemoPreviewPos(null);
    }
  }, [isOpen]);
  // v341: 開いている間は後ろの画面を固定する (手書き以外の所を触っても
  // 後ろがスクロールしないように。他の全画面表示と同じ止め方)
  useEffect(() => {
    if (!isOpen) return;
    const prevBody = document.body.style.overflow;
    const prevHtml = document.documentElement.style.overflow;
    document.body.style.overflow = 'hidden';
    document.documentElement.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevBody;
      document.documentElement.style.overflow = prevHtml;
    };
  }, [isOpen]);
  const memoPreviewImage = useMemo(
    () => (memoPreview && memoPreview.strokes.length > 0
      ? renderHandwritingPngDataUrl(memoPreview.strokes, penSmoothing)
      : null),
    [memoPreview, penSmoothing],
  );

  // Problem statement floating card state
  const [isProblemCardOpen, setIsProblemCardOpen] = useState<boolean>(true);
  const [isProblemCardMinimized, setIsProblemCardMinimized] = useState<boolean>(false);
  const [isBreakthroughOpen, setIsBreakthroughOpen] = useState<boolean>(false);
  const [isExplanationOpen, setIsExplanationOpen] = useState<boolean>(false);
  const [hasLegacyStaticImage, setHasLegacyStaticImage] = useState<boolean>(false);

  // Problem statement card size state (persisted in localStorage)
  const [problemCardSmoothScale, setProblemCardSmoothScale] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('problem_card_smooth_scale');
      if (saved) {
        const parsed = parseFloat(saved);
        if (!isNaN(parsed) && parsed >= 0.65 && parsed <= 2.8) return parsed;
      }
      const savedIdx = localStorage.getItem('problem_card_font_size_idx');
      if (savedIdx !== null) {
        const idx = parseInt(savedIdx, 10);
        if (idx === 0) return 0.8;
        if (idx === 1) return 1.0;
        if (idx === 2) return 1.2;
        if (idx === 3) return 1.45;
        if (idx === 4) return 1.75;
      }
    } catch {}
    return 1.0;
  });

  const problemCardPinchStartDistRef = useRef<number | null>(null);
  const problemCardPinchStartScaleRef = useRef<number>(1.0);
  const [showScaleIndicator, setShowScaleIndicator] = useState<boolean>(false);
  const scaleIndicatorTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const handleUpdateProblemCardScale = useCallback((newScale: number) => {
    const clamped = Math.min(2.8, Math.max(0.65, Math.round(newScale * 100) / 100));
    setProblemCardSmoothScale(clamped);
    setShowScaleIndicator(true);
    if (scaleIndicatorTimeoutRef.current) clearTimeout(scaleIndicatorTimeoutRef.current);
    scaleIndicatorTimeoutRef.current = setTimeout(() => {
      setShowScaleIndicator(false);
    }, 1200);
    try {
      localStorage.setItem('problem_card_smooth_scale', String(clamped));
    } catch {}
  }, []);

  const handleToggleCardMinimized = useCallback(() => {
    setIsProblemCardMinimized((prev) => !prev);
  }, []);

  const handleToggleBreakthrough = useCallback(() => {
    setIsBreakthroughOpen((prev) => !prev);
  }, []);

  const handleToggleExplanation = useCallback(() => {
    setIsExplanationOpen((prev) => !prev);
  }, []);

  // 3-Minute Exam Practice Timer (180 seconds)
  const TIMER_INITIAL_SECONDS = 180;
  const [timerSecondsLeft, setTimerSecondsLeft] = useState<number>(TIMER_INITIAL_SECONDS);
  const [isTimerRunning, setIsTimerRunning] = useState<boolean>(false);
  const [isTimerCompleted, setIsTimerCompleted] = useState<boolean>(false);

  // Play audio chime when 3-minute timer finishes
  const playTimerChime = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      // Joyful two-tone alert chime (D5 -> A5)
      osc.frequency.setValueAtTime(587.33, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);
      gain.gain.setValueAtTime(0.15, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
      osc.start();
      osc.stop(ctx.currentTime + 0.55);
    } catch (_) {}
  }, []);

  // Timer countdown interval effect
  useEffect(() => {
    if (!isOpen || !isTimerRunning) return;

    const interval = setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsTimerRunning(false);
          setIsTimerCompleted(true);
          playTimerChime();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isOpen, isTimerRunning, playTimerChime]);

  // Restart 3-minute timer
  const handleRestartTimer = useCallback(() => {
    setTimerSecondsLeft(TIMER_INITIAL_SECONDS);
    setIsTimerRunning(true);
    setIsTimerCompleted(false);
  }, []);

  // Toggle play/pause 3-minute timer
  const handleToggleTimerRunning = useCallback(() => {
    if (timerSecondsLeft === 0) {
      setTimerSecondsLeft(TIMER_INITIAL_SECONDS);
      setIsTimerRunning(true);
      setIsTimerCompleted(false);
      return;
    }
    setIsTimerRunning((prev) => !prev);
  }, [timerSecondsLeft]);

  // Format seconds into M:SS
  const formatTimerDisplay = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // Touch pinch event handlers on the problem card for smooth continuous finger zoom
  const handleCardTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      problemCardPinchStartDistRef.current = dist;
      problemCardPinchStartScaleRef.current = problemCardSmoothScale;
      setShowScaleIndicator(true);
      if (scaleIndicatorTimeoutRef.current) clearTimeout(scaleIndicatorTimeoutRef.current);
    }
  };

  const handleCardTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && problemCardPinchStartDistRef.current !== null) {
      if (e.cancelable) e.preventDefault();
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY
      );
      const ratio = dist / problemCardPinchStartDistRef.current;
      const newScale = Math.min(2.8, Math.max(0.65, problemCardPinchStartScaleRef.current * ratio));
      setProblemCardSmoothScale(Math.round(newScale * 100) / 100);
      setShowScaleIndicator(true);
    }
  };

  const handleCardTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length < 2) {
      problemCardPinchStartDistRef.current = null;
      if (scaleIndicatorTimeoutRef.current) clearTimeout(scaleIndicatorTimeoutRef.current);
      scaleIndicatorTimeoutRef.current = setTimeout(() => {
        setShowScaleIndicator(false);
      }, 1200);
      try {
        localStorage.setItem('problem_card_smooth_scale', String(problemCardSmoothScale));
      } catch {}
    }
  };

  const handleCardWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      handleUpdateProblemCardScale(problemCardSmoothScale * factor);
    }
  };

  // Non-passive touch listener to bypass WebKit native gesture recognizer delays
  useEffect(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas || !isOpen) return;

    const handleNativeTouch = (e: TouchEvent) => {
      if (e.cancelable && currentTool !== 'hand') {
        e.preventDefault();
      }
    };

    canvas.addEventListener('touchstart', handleNativeTouch, { passive: false });
    canvas.addEventListener('touchmove', handleNativeTouch, { passive: false });
    canvas.addEventListener('touchend', handleNativeTouch, { passive: false });

    return () => {
      canvas.removeEventListener('touchstart', handleNativeTouch);
      canvas.removeEventListener('touchmove', handleNativeTouch);
      canvas.removeEventListener('touchend', handleNativeTouch);
    };
  }, [isOpen, currentTool]);

  const canvasRafIdRef = useRef<number | null>(null);
  const isPinchingRef = useRef<boolean>(false);

  // Dedicated pointer tracking for zero-latency stylus inking and robust palm rejection
  const activeDrawingPointerIdRef = useRef<number | null>(null);
  const activeDrawingPointerTypeRef = useRef<string | null>(null);
  const lastPenTimestampRef = useRef<number>(0);

  // Confirmation modal state for Clear All
  const [showClearConfirm, setShowClearConfirm] = useState<boolean>(false);

  // v168: toolbar fold state (A+B) — one hidden state with two triggers:
  // auto-hide when a pen/eraser stroke starts, and a manual fold button.
  // It never reopens on its own; the floating handle reopens it.
  const [isToolbarHidden, setIsToolbarHidden] = useState<boolean>(false);
  useEffect(() => {
    if (isOpen) setIsToolbarHidden(false);
  }, [isOpen]);

  // v170: pen-case position. null = default (right edge, vertically centred);
  // set by dragging the grip. Reset whenever the modal opens.
  const [penCasePos, setPenCasePos] = useState<{ x: number; y: number } | null>(null);
  // v174: pen-case orientation. false = vertical (right edge, default);
  // true = horizontal (bottom centre by default). Reset with the position
  // whenever the modal opens, as approved in the plan.
  const [penCaseHorizontal, setPenCaseHorizontal] = useState<boolean>(false);
  const penCaseRef = useRef<HTMLDivElement | null>(null);
  const penCaseDragRef = useRef<{ startClientX: number; startClientY: number; origX: number; origY: number } | null>(null);
  useEffect(() => {
    if (isOpen) {
      setPenCasePos(null);
      setPenCaseHorizontal(false);
    }
  }, [isOpen]);
  // After an orientation flip the case changes size; clamp a dragged
  // position back inside the canvas so it cannot stick out of the screen.
  useEffect(() => {
    if (!penCasePos) return;
    const caseEl = penCaseRef.current;
    const parent = caseEl?.offsetParent as HTMLElement | null;
    if (!caseEl || !parent) return;
    const maxX = Math.max(0, parent.clientWidth - caseEl.offsetWidth);
    const maxY = Math.max(0, parent.clientHeight - caseEl.offsetHeight);
    const clamped = {
      x: Math.min(maxX, Math.max(0, penCasePos.x)),
      y: Math.min(maxY, Math.max(0, penCasePos.y)),
    };
    if (clamped.x !== penCasePos.x || clamped.y !== penCasePos.y) setPenCasePos(clamped);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [penCaseHorizontal]);

  // v171-overlap fix: measured height of the floating header+toolbar overlay.
  // The problem card (and the re-open button) start below it while it is shown;
  // when folded the height is 0 and they return to the top.
  const toolbarOverlayRef = useRef<HTMLDivElement | null>(null);
  const [toolbarOverlayHeight, setToolbarOverlayHeight] = useState<number>(0);
  useEffect(() => {
    if (isToolbarHidden) {
      setToolbarOverlayHeight(0);
      return;
    }
    const el = toolbarOverlayRef.current;
    if (!el) return;
    setToolbarOverlayHeight(el.offsetHeight);
    const ro = new ResizeObserver(() => setToolbarOverlayHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [isToolbarHidden]);

  const handlePenCaseGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const caseEl = penCaseRef.current;
    if (!caseEl) return;
    const parent = caseEl.offsetParent as HTMLElement | null;
    if (!parent) return;
    const caseRect = caseEl.getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    penCaseDragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: caseRect.left - parentRect.left,
      origY: caseRect.top - parentRect.top,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
    e.preventDefault();
  };
  const handlePenCaseGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = penCaseDragRef.current;
    const caseEl = penCaseRef.current;
    if (!drag || !caseEl) return;
    const parent = caseEl.offsetParent as HTMLElement | null;
    if (!parent) return;
    const parentRect = parent.getBoundingClientRect();
    const maxX = Math.max(0, parentRect.width - caseEl.offsetWidth);
    const maxY = Math.max(0, parentRect.height - caseEl.offsetHeight);
    const nextX = Math.min(maxX, Math.max(0, drag.origX + (e.clientX - drag.startClientX)));
    const nextY = Math.min(maxY, Math.max(0, drag.origY + (e.clientY - drag.startClientY)));
    setPenCasePos({ x: nextX, y: nextY });
  };
  const handlePenCaseGripPointerUp = () => {
    penCaseDragRef.current = null;
  };

  // Zoom & Pan state
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomRef = useRef<number>(1.0);
  const panRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  // v353: ここで zoomRef/panRef を state へ戻さない。移動・ピンチの
  // 最中は ref だけが先に進んでいて、タイマー等の再描画が挟まると
  // 位置が移動前に戻り、離した瞬間に元の位置へ跳ね返っていた。
  // state を変える所は全て ref も一緒に更新している。

  // Spacebar panning state
  const isSpacePressedRef = useRef<boolean>(false);
  const [isSpacePanning, setIsSpacePanning] = useState<boolean>(false);

  // Stroke History for Undo/Redo (Snapshot-based for 100% reliable Object Erasing & Drawing history)
  const strokesRef = useRef<Stroke[]>([]);
  const historyRef = useRef<Stroke[][]>([]);
  const redoStackRef = useRef<Stroke[][]>([]);
  const [strokesCount, setStrokesCount] = useState<number>(0);
  const [historyCount, setHistoryCount] = useState<number>(0);
  const [redoCount, setRedoCount] = useState<number>(0);

  // Object Eraser gesture tracking
  const eraserInitialSnapshotRef = useRef<Stroke[] | null>(null);
  const didEraseInCurrentGestureRef = useRef<boolean>(false);
  const prevEraserPointRef = useRef<Point | null>(null);

  // 🪢 Lasso (Selection) Tool States & Refs
  const lassoPointsRef = useRef<Point[]>([]);
  const isLassoActiveRef = useRef<boolean>(false);
  const selectedStrokeIdsRef = useRef<Set<string>>(new Set());
  const [selectedCount, setSelectedCount] = useState<number>(0);
  const [selectionBox, setSelectionBox] = useState<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>(null);
  const selectionBoxRef = useRef<{
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  } | null>(null);
  selectionBoxRef.current = selectionBox;

  const isMovingSelectionRef = useRef<boolean>(false);
  const moveStartWorldRef = useRef<{ x: number; y: number } | null>(null);
  const moveCurrentDeltaRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });

  // v344: 3層構成。完成した線 (下) / 確定した描きかけ (中) /
  // 線の尻尾+予測点 (上)。長い1画でも毎回描き直すのは尻尾だけ。
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  // pointermove のたびに測り直さないための控え (描き始めと大きさ変更時だけ更新)
  const baseCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const frozenCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const activeCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const canvasRectRef = useRef<{ left: number; top: number; width: number; height: number } | null>(null);
  const canvasDprRef = useRef<number>(1);
  // 予測点は描画専用。保存・書き出し・undo には入れない
  const predictedPointsRef = useRef<Point[]>([]);
  // v346: 移動・拡大の最中は描き終わった画面をずらして見せ、手が止まったら描き直す
  const viewBitmapRef = useRef<{
    canvas: HTMLCanvasElement;
    pan: { x: number; y: number };
    zoom: number;
    width: number;
    height: number;
  } | null>(null);
  const viewSettleTimerRef = useRef<number | null>(null);
  const frozenSegmentIndexRef = useRef<number>(0);
  const tailDirtyRectRef = useRef<{ x: number; y: number; width: number; height: number } | null>(null);
  const frozenViewKeyRef = useRef<string | null>(null);
  const currentStrokeLengthRef = useRef<number>(0);

  const isDrawingRef = useRef<boolean>(false);
  const isPanningRef = useRef<boolean>(false);
  const panStartRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const currentStrokeRef = useRef<Stroke | null>(null);
  const lastDrawnIndexRef = useRef<number>(0);
  const bgImageRef = useRef<HTMLImageElement | null>(null);
  const hasInitializedRef = useRef<boolean>(false);

  // Multi-touch tracking for pinch-zoom & two-finger pan
  const activePointersRef = useRef<Map<number, { x: number; y: number; pointerType: string }>>(new Map());
  const pinchStartDistanceRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1.0);
  const pinchStartPanRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const pinchStartMidpointRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // v344: 描画先と画面位置は控えておき、pointermove のたびに取り直さない
  const getCachedCanvasContext = useCallback(
    (
      canvas: HTMLCanvasElement | null,
      cacheRef: React.MutableRefObject<CanvasRenderingContext2D | null>,
    ): CanvasRenderingContext2D | null => {
      if (!canvas) return null;
      if (!cacheRef.current) {
        cacheRef.current = canvas.getContext('2d', { desynchronized: true });
      }
      return cacheRef.current;
    },
    [],
  );

  const refreshCanvasRect = useCallback(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas) return canvasRectRef.current;
    const rect = canvas.getBoundingClientRect();
    canvasRectRef.current = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
    canvasDprRef.current = window.devicePixelRatio || 1;
    return canvasRectRef.current;
  }, []);

  const clearWholeCanvas = useCallback(
    (canvas: HTMLCanvasElement | null, ctx: CanvasRenderingContext2D | null) => {
      if (!canvas || !ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    },
    [],
  );

  const resetInkLayerState = useCallback(() => {
    predictedPointsRef.current = [];
    frozenSegmentIndexRef.current = 0;
    tailDirtyRectRef.current = null;
    frozenViewKeyRef.current = null;
    currentStrokeLengthRef.current = 0;
  }, []);

  const clearInkLayers = useCallback(() => {
    clearWholeCanvas(
      frozenCanvasRef.current,
      getCachedCanvasContext(frozenCanvasRef.current, frozenCtxRef),
    );
    clearWholeCanvas(
      activeCanvasRef.current,
      getCachedCanvasContext(activeCanvasRef.current, activeCtxRef),
    );
    tailDirtyRectRef.current = null;
  }, [clearWholeCanvas, getCachedCanvasContext]);

  const inkRenderOptions = useCallback((): PenRenderOptions => {
    const zoom = zoomRef.current;
    return {
      zoom,
      smoothing: penSmoothingRef.current,
      // v351: 位置ならし無しの高倍率では約2px間隔 (全体描画と揃えて重くしない)
      denseStepWorld: Math.max(
        (penSmoothingRef.current && penSmoothingStrength(zoom) <= 0 ? 2 : 1) /
          Math.max(0.3, zoom),
        currentStrokeLengthRef.current / 8000,
      ),
    };
  }, []);

  const frozenViewKey = useCallback(() => {
    const canvas = frozenCanvasRef.current;
    return [
      zoomRef.current,
      panRef.current.x,
      panRef.current.y,
      penSmoothingRef.current ? 1 : 0,
      canvas?.width ?? 0,
      canvas?.height ?? 0,
    ].join('|');
  }, []);

  // 確定した描きかけ (中層) を全部描き直す。倍率・位置・大きさが
  // 変わった時だけ使う。通常の描画中は新しい区間だけを足す。
  const redrawFrozenCanvas = useCallback(() => {
    const canvas = frozenCanvasRef.current;
    const ctx = getCachedCanvasContext(canvas, frozenCtxRef);
    if (!canvas || !ctx) return;
    clearWholeCanvas(canvas, ctx);
    frozenViewKeyRef.current = frozenViewKey();
    const stroke = currentStrokeRef.current;
    if (!stroke || stroke.tool !== 'pen' || frozenSegmentIndexRef.current <= 0) return;
    const dpr = canvasDprRef.current || window.devicePixelRatio || 1;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.translate(panRef.current.x, panRef.current.y);
    ctx.scale(zoomRef.current, zoomRef.current);
    renderPenStrokeRange(ctx, stroke, inkRenderOptions(), 0, frozenSegmentIndexRef.current);
    ctx.restore();
  }, [clearWholeCanvas, frozenViewKey, getCachedCanvasContext, inkRenderOptions]);

  // Redraw base canvas (white paper, background image, all committed strokes)
  // clipRect (画面座標) を渡すと、その範囲だけ消して描き直す (v353:
  // ペンを離した瞬間の確定で使う。古い描画の消し残しが確定画面に
  // 残らないよう、その線の範囲は保存済みの線から組み立て直す)。
  const redrawBaseCanvas = useCallback((clipRect?: { x: number; y: number; width: number; height: number }) => {
    const canvas = baseCanvasRef.current;
    if (!canvas) return;
    const ctx = getCachedCanvasContext(canvas, baseCtxRef);
    if (!ctx) return;

    const dpr = canvasDprRef.current || window.devicePixelRatio || 1;
    const displayWidth =
      canvasRectRef.current?.width || canvas.clientWidth || (containerRef.current?.clientWidth ?? 800);
    const displayHeight =
      canvasRectRef.current?.height || canvas.clientHeight || (containerRef.current?.clientHeight ?? 600);

    if (displayWidth === 0 || displayHeight === 0) return;

    const currentZoom = zoomRef.current;
    const currentPan = panRef.current;

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (clipRect) {
      ctx.clearRect(
        Math.floor(clipRect.x * dpr),
        Math.floor(clipRect.y * dpr),
        Math.ceil(clipRect.width * dpr),
        Math.ceil(clipRect.height * dpr),
      );
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    ctx.restore();

    ctx.save();
    ctx.scale(dpr, dpr);
    if (clipRect) {
      ctx.beginPath();
      ctx.rect(clipRect.x, clipRect.y, clipRect.width, clipRect.height);
      ctx.clip();
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, displayWidth, displayHeight);

    ctx.save();
    ctx.translate(currentPan.x, currentPan.y);
    ctx.scale(currentZoom, currentZoom);

    const worldLeft = -currentPan.x / currentZoom;
    const worldTop = -currentPan.y / currentZoom;
    const worldRight = (displayWidth - currentPan.x) / currentZoom;
    const worldBottom = (displayHeight - currentPan.y) / currentZoom;

    if (bgImageRef.current) {
      try {
        const img = bgImageRef.current;
        const hRatio = displayWidth / img.width;
        const vRatio = displayHeight / img.height;
        const ratio = Math.min(hRatio, vRatio, 1);
        const centerShiftX = (displayWidth - img.width * ratio) / 2;
        const centerShiftY = (displayHeight - img.height * ratio) / 2;
        ctx.drawImage(img, 0, 0, img.width, img.height, centerShiftX, centerShiftY, img.width * ratio, img.height * ratio);
      } catch (err) {
        console.error('Failed to draw background image:', err);
      }
    }

    // 紙は白紙だけ (v337: 方眼・ドットは廃止)
    for (const stroke of strokesRef.current) {
      if (isMovingSelectionRef.current && selectedStrokeIdsRef.current.has(stroke.id)) {
        continue;
      }
      if (
        stroke.maxX < worldLeft - 20 ||
        stroke.minX > worldRight + 20 ||
        stroke.maxY < worldTop - 20 ||
        stroke.minY > worldBottom + 20
      ) {
        continue;
      }
      if (clipRect) {
        const clipLeft = (clipRect.x - currentPan.x) / currentZoom;
        const clipTop = (clipRect.y - currentPan.y) / currentZoom;
        const clipRight = (clipRect.x + clipRect.width - currentPan.x) / currentZoom;
        const clipBottom = (clipRect.y + clipRect.height - currentPan.y) / currentZoom;
        if (
          stroke.maxX < clipLeft - 20 ||
          stroke.minX > clipRight + 20 ||
          stroke.maxY < clipTop - 20 ||
          stroke.minY > clipBottom + 20
        ) {
          continue;
        }
      }
      renderSmoothStroke(ctx, stroke, true, { zoom: zoomRef.current, smoothing: penSmoothingRef.current });
    }

    ctx.restore();
    ctx.restore();
  }, [getCachedCanvasContext]);

  // v353: 完成した線は、その範囲だけ土台を消して保存済みの線から
  // 描き直して確定する (以前は完成線を上から足すだけだったので、
  // 途中の描画の消し残しがあっても確定画面に残り続けた)。
  // 範囲は線の外接矩形＋予測点の飛び出し分 (最大24px) より広く取る。
  const commitStrokeToBaseCanvas = useCallback((stroke: Stroke) => {
    const zoom = zoomRef.current;
    const pan = panRef.current;
    const pad = 40;
    redrawBaseCanvas({
      x: Math.floor(pan.x + stroke.minX * zoom - pad),
      y: Math.floor(pan.y + stroke.minY * zoom - pad),
      width: Math.ceil((stroke.maxX - stroke.minX) * zoom + pad * 2),
      height: Math.ceil((stroke.maxY - stroke.minY) * zoom + pad * 2),
    });
  }, [redrawBaseCanvas]);

  // 尻尾+予測点があった範囲 (画面座標)。次回はここだけ消す。
  const computeTailDirtyRect = useCallback((stroke: Stroke) => {
    const zoom = zoomRef.current;
    const pan = panRef.current;
    const start = Math.min(frozenSegmentIndexRef.current, Math.max(0, stroke.points.length - 1));
    const pts = [...stroke.points.slice(start), ...predictedPointsRef.current];
    if (pts.length === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of pts) {
      const sx = pan.x + pt.x * zoom;
      const sy = pan.y + pt.y * zoom;
      if (sx < minX) minX = sx;
      if (sy < minY) minY = sy;
      if (sx > maxX) maxX = sx;
      if (sy > maxY) maxY = sy;
    }
    // 線の太さと補正のずれ分を余分に取る (v353: 予測点の仮描きが
    // 消し残って本物の線と並んで2本に見えないよう、余白を広げた)
    const pad = (stroke.size * 1.5 * zoom) / 2 + 30;
    return {
      x: Math.floor(minX - pad),
      y: Math.floor(minY - pad),
      width: Math.ceil(maxX - minX + pad * 2),
      height: Math.ceil(maxY - minY + pad * 2),
    };
  }, []);

  // 上層 (尻尾+予測点 / 消しゴム先端 / 投げ縄 / 移動中の選択) を描く。
  // ペン描画中は前回の尻尾の範囲だけ消して、尻尾だけ描き直す。
  const redrawActiveCanvas = useCallback(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const ctx = getCachedCanvasContext(canvas, activeCtxRef);
    if (!ctx) return;
    const dpr = canvasDprRef.current || window.devicePixelRatio || 1;
    const stroke = currentStrokeRef.current;

    if (stroke && stroke.tool === 'pen') {
      if (frozenViewKeyRef.current !== frozenViewKey()) {
        redrawFrozenCanvas();
        clearWholeCanvas(canvas, ctx);
        tailDirtyRectRef.current = null;
      } else if (tailDirtyRectRef.current) {
        const dirty = tailDirtyRectRef.current;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(
          Math.floor(dirty.x * dpr),
          Math.floor(dirty.y * dpr),
          Math.ceil(dirty.width * dpr),
          Math.ceil(dirty.height * dpr),
        );
        ctx.restore();
      } else {
        clearWholeCanvas(canvas, ctx);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(panRef.current.x, panRef.current.y);
      ctx.scale(zoomRef.current, zoomRef.current);
      renderPenStrokeRange(
        ctx,
        stroke,
        inkRenderOptions(),
        frozenSegmentIndexRef.current,
        stroke.points.length - 1 + predictedPointsRef.current.length,
        predictedPointsRef.current,
      );
      ctx.restore();

      tailDirtyRectRef.current = computeTailDirtyRect(stroke);
      lastDrawnIndexRef.current = Math.max(0, stroke.points.length - 1);
      return;
    }

    // 描きかけが無い時は中層も空にする (取り消し・全消去・中止の後始末)
    clearWholeCanvas(
      frozenCanvasRef.current,
      getCachedCanvasContext(frozenCanvasRef.current, frozenCtxRef),
    );
    frozenViewKeyRef.current = frozenViewKey();
    clearWholeCanvas(canvas, ctx);
    tailDirtyRectRef.current = null;

    if (stroke) {
      // 蛍光ペンは半透明の重なりで濃くならないよう、従来通り上層だけで描く
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(panRef.current.x, panRef.current.y);
      ctx.scale(zoomRef.current, zoomRef.current);
      renderSmoothStroke(ctx, stroke, false, { zoom: zoomRef.current, smoothing: penSmoothingRef.current });
      ctx.restore();
      lastDrawnIndexRef.current = Math.max(0, stroke.points.length - 1);
    }

    if (currentToolRef.current === 'eraser' && eraserCursorRef.current) {
      const { screenX, screenY } = eraserCursorRef.current;
      const effectivePenSize = currentSizeRef.current || 0.9;
      const hitRadius = Math.max(effectivePenSize, 1.5 / zoomRef.current);
      const screenRadius = Math.max(2.5, hitRadius * zoomRef.current);

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.beginPath();
      ctx.arc(screenX, screenY, screenRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.22)';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(225, 29, 72, 0.85)';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(screenX, screenY, 1, 0, Math.PI * 2);
      ctx.fillStyle = '#be123c';
      ctx.fill();
      ctx.restore();
    }

    if (currentToolRef.current === 'lasso' && isLassoActiveRef.current && lassoPointsRef.current.length > 1) {
      const pts = lassoPointsRef.current;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(panRef.current.x, panRef.current.y);
      ctx.scale(zoomRef.current, zoomRef.current);
      ctx.beginPath();
      ctx.setLineDash([5 / zoomRef.current, 4 / zoomRef.current]);
      ctx.strokeStyle = '#2563eb';
      ctx.lineWidth = 1.5 / zoomRef.current;
      ctx.fillStyle = 'rgba(37, 99, 235, 0.08)';
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (isMovingSelectionRef.current && selectedStrokeIdsRef.current.size > 0) {
      const { dx, dy } = moveCurrentDeltaRef.current;
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.translate(panRef.current.x, panRef.current.y);
      ctx.scale(zoomRef.current, zoomRef.current);
      for (const selectedStroke of strokesRef.current) {
        if (selectedStrokeIdsRef.current.has(selectedStroke.id)) {
          ctx.save();
          ctx.translate(dx, dy);
          renderSmoothStroke(ctx, selectedStroke, true, { zoom: zoomRef.current, smoothing: penSmoothingRef.current });
          ctx.restore();
        }
      }
      ctx.restore();
    }
  }, [
    clearWholeCanvas,
    computeTailDirtyRect,
    frozenViewKey,
    getCachedCanvasContext,
    inkRenderOptions,
    redrawFrozenCanvas,
  ]);

  // 古くなった区間を中層へ移してから尻尾を描き直す。
  // 中層へは新しい区間だけを足すので、長い1画でも描画量は増え続けない。
  const updateInkLayers = useCallback(() => {
    const stroke = currentStrokeRef.current;
    if (!stroke || stroke.tool !== 'pen') {
      redrawActiveCanvas();
      return;
    }
    const candidate = findInkTailStartIndex(stroke.points, zoomRef.current);
    if (candidate > frozenSegmentIndexRef.current) {
      const canvas = frozenCanvasRef.current;
      const ctx = getCachedCanvasContext(canvas, frozenCtxRef);
      if (canvas && ctx) {
        if (frozenViewKeyRef.current !== frozenViewKey()) {
          frozenSegmentIndexRef.current = candidate;
          redrawFrozenCanvas();
        } else {
          const dpr = canvasDprRef.current || window.devicePixelRatio || 1;
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.translate(panRef.current.x, panRef.current.y);
          ctx.scale(zoomRef.current, zoomRef.current);
          renderPenStrokeRange(
            ctx,
            stroke,
            inkRenderOptions(),
            frozenSegmentIndexRef.current,
            candidate,
          );
          ctx.restore();
          frozenSegmentIndexRef.current = candidate;
        }
      } else {
        frozenSegmentIndexRef.current = candidate;
      }
    }
    redrawActiveCanvas();
  }, [
    frozenViewKey,
    getCachedCanvasContext,
    inkRenderOptions,
    redrawActiveCanvas,
    redrawFrozenCanvas,
  ]);

  const activeRafIdRef = useRef<number | null>(null);

  // 120 FPS requestAnimationFrame canvas scheduler for active stroke rendering
  const scheduleActiveRedraw = useCallback(() => {
    if (activeRafIdRef.current !== null) return;
    activeRafIdRef.current = requestAnimationFrame(() => {
      activeRafIdRef.current = null;
      redrawActiveCanvas();
    });
  }, [redrawActiveCanvas]);

  const beginViewGesture = useCallback(() => {
    if (viewBitmapRef.current) return;
    const base = baseCanvasRef.current;
    if (!base || base.width === 0) return;
    const copy = document.createElement('canvas');
    copy.width = base.width;
    copy.height = base.height;
    const copyCtx = copy.getContext('2d');
    if (!copyCtx) return;
    copyCtx.drawImage(base, 0, 0);
    viewBitmapRef.current = {
      canvas: copy,
      pan: { ...panRef.current },
      zoom: zoomRef.current,
      width: canvasRectRef.current?.width || base.clientWidth,
      height: canvasRectRef.current?.height || base.clientHeight,
    };
  }, []);

  const drawViewBitmap = useCallback(() => {
    const bitmap = viewBitmapRef.current;
    const base = baseCanvasRef.current;
    if (!bitmap || !base) return false;
    const ctx = getCachedCanvasContext(base, baseCtxRef);
    if (!ctx) return false;
    const dpr = canvasDprRef.current || window.devicePixelRatio || 1;
    const displayWidth = canvasRectRef.current?.width || base.clientWidth;
    const displayHeight = canvasRectRef.current?.height || base.clientHeight;
    const k = zoomRef.current / bitmap.zoom;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, base.width, base.height);
    ctx.restore();
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, displayWidth, displayHeight);
    ctx.translate(panRef.current.x - k * bitmap.pan.x, panRef.current.y - k * bitmap.pan.y);
    ctx.scale(k, k);
    ctx.drawImage(bitmap.canvas, 0, 0, bitmap.width, bitmap.height);
    ctx.restore();
    return true;
  }, [getCachedCanvasContext]);

  const endViewGesture = useCallback(() => {
    if (viewSettleTimerRef.current !== null) {
      window.clearTimeout(viewSettleTimerRef.current);
      viewSettleTimerRef.current = null;
    }
    if (!viewBitmapRef.current) return;
    viewBitmapRef.current = null;
    redrawBaseCanvas();
    redrawActiveCanvas();
  }, [redrawBaseCanvas, redrawActiveCanvas]);

  // ホイール等、手離れが分からない移動・拡大は止まってから描き直す
  const scheduleViewSettle = useCallback(() => {
    if (viewSettleTimerRef.current !== null) window.clearTimeout(viewSettleTimerRef.current);
    viewSettleTimerRef.current = window.setTimeout(() => {
      viewSettleTimerRef.current = null;
      endViewGesture();
    }, 140);
  }, [endViewGesture]);

  // 120 FPS requestAnimationFrame canvas scheduler for fluid pinch-zoom & panning
  const scheduleCanvasRedraw = useCallback(() => {
    if (canvasRafIdRef.current !== null) return;
    canvasRafIdRef.current = requestAnimationFrame(() => {
      canvasRafIdRef.current = null;
      if (!drawViewBitmap()) redrawBaseCanvas();
      redrawActiveCanvas();
    });
  }, [redrawBaseCanvas, redrawActiveCanvas, drawViewBitmap]);

  // v329: 補正のオン/オフで既存の線も描き直して比べられるようにする
  const penSmoothingFirstRef = useRef(true);
  useEffect(() => {
    if (penSmoothingFirstRef.current) {
      penSmoothingFirstRef.current = false;
      return;
    }
    redrawBaseCanvas();
    redrawActiveCanvas();
  }, [penSmoothing, redrawBaseCanvas, redrawActiveCanvas]);

  // Clean up timers & RAF on unmount
  useEffect(() => {
    return () => {
      if (canvasRafIdRef.current !== null) {
        cancelAnimationFrame(canvasRafIdRef.current);
      }
      if (activeRafIdRef.current !== null) {
        cancelAnimationFrame(activeRafIdRef.current);
      }
      if (scaleIndicatorTimeoutRef.current) {
        clearTimeout(scaleIndicatorTimeoutRef.current);
      }
      if (viewSettleTimerRef.current !== null) {
        clearTimeout(viewSettleTimerRef.current);
      }
      viewBitmapRef.current = null;
    };
  }, []);

  // Sync tool and size changes to active overlay redraw
  useEffect(() => {
    currentToolRef.current = currentTool;
    currentSizeRef.current = currentSize;
    if (currentTool !== 'eraser') {
      eraserCursorRef.current = null;
    }
    if (currentTool !== 'lasso') {
      selectedStrokeIdsRef.current.clear();
      selectionBoxRef.current = null;
      setSelectionBox(null);
      setSelectedCount(0);
      lassoPointsRef.current = [];
      isLassoActiveRef.current = false;
      isMovingSelectionRef.current = false;
    }
    redrawActiveCanvas();
  }, [currentTool, currentSize, redrawActiveCanvas]);

  // Set up the three canvas layers' internal pixel dimensions based on DPI
  const setupCanvasDimensions = useCallback(() => {
    viewBitmapRef.current = null;
    const baseCanvas = baseCanvasRef.current;
    const frozenCanvas = frozenCanvasRef.current;
    const activeCanvas = activeCanvasRef.current;
    const container = containerRef.current;
    if (!baseCanvas || !frozenCanvas || !activeCanvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    canvasDprRef.current = dpr;
    const rect = container.getBoundingClientRect();
    const width = Math.floor(rect.width);
    const height = Math.floor(rect.height);

    if (width === 0 || height === 0) return;

    const targetWidth = width * dpr;
    const targetHeight = height * dpr;

    for (const canvas of [baseCanvas, frozenCanvas, activeCanvas]) {
      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    baseCtxRef.current = baseCanvas.getContext('2d', { desynchronized: true });
    frozenCtxRef.current = frozenCanvas.getContext('2d', { desynchronized: true });
    activeCtxRef.current = activeCanvas.getContext('2d', { desynchronized: true });
    refreshCanvasRect();

    redrawBaseCanvas();
    redrawActiveCanvas();
  }, [redrawBaseCanvas, redrawActiveCanvas, refreshCanvasRect]);

  // Zoom towards a specific screen anchor point
  const applyZoomAtPoint = useCallback((factor: number, screenX: number, screenY: number) => {
    const oldZoom = zoomRef.current;
    const newZoom = Math.min(5.0, Math.max(0.3, oldZoom * factor));
    if (newZoom === oldZoom) return;

    const worldX = (screenX - panRef.current.x) / oldZoom;
    const worldY = (screenY - panRef.current.y) / oldZoom;

    const newPanX = screenX - worldX * newZoom;
    const newPanY = screenY - worldY * newZoom;

    panRef.current = { x: newPanX, y: newPanY };
    zoomRef.current = newZoom;

    setZoom(newZoom);
    setPan({ x: newPanX, y: newPanY });
    scheduleCanvasRedraw();
  }, [scheduleCanvasRedraw]);

  // Zoom In button handler
  const handleZoomIn = () => {
    const canvas = baseCanvasRef.current;
    const displayWidth = canvas?.clientWidth || 800;
    const displayHeight = canvas?.clientHeight || 600;
    applyZoomAtPoint(1.25, displayWidth / 2, displayHeight / 2);
  };

  // Zoom Out button handler
  const handleZoomOut = () => {
    const canvas = baseCanvasRef.current;
    const displayWidth = canvas?.clientWidth || 800;
    const displayHeight = canvas?.clientHeight || 600;
    applyZoomAtPoint(0.8, displayWidth / 2, displayHeight / 2);
  };

  // Reset Zoom & Pan to 100% Fit
  const handleResetZoom = () => {
    zoomRef.current = 1.0;
    panRef.current = { x: 0, y: 0 };
    setZoom(1.0);
    setPan({ x: 0, y: 0 });
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  // Reset or initialize on open (Restore strokes if provided so memo remains 100% re-editable!)
  useEffect(() => {
    if (isOpen) {
      if (hasInitializedRef.current) return;
      hasInitializedRef.current = true;

      let loadedStrokes: Stroke[] = [];

      if (initialStrokesData) {
        try {
          if (Array.isArray(initialStrokesData)) {
            loadedStrokes = initialStrokesData;
          } else if (typeof initialStrokesData === 'string') {
            const parsed = JSON.parse(initialStrokesData);
            if (Array.isArray(parsed)) {
              loadedStrokes = parsed;
            }
          }
        } catch (e) {
          console.error('Failed to parse initial strokes data:', e);
        }
      }

      // Ensure all strokes have valid bounding boxes
      for (const st of loadedStrokes) {
        if (!st.points || st.points.length === 0) continue;
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const pt of st.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
        st.minX = minX;
        st.minY = minY;
        st.maxX = maxX;
        st.maxY = maxY;
      }

      strokesRef.current = loadedStrokes;
      historyRef.current = [];
      redoStackRef.current = [];
      currentStrokeRef.current = null;
      resetInkLayerState();
      isDrawingRef.current = false;
      isPanningRef.current = false;
      setShowClearConfirm(false);
      activePointersRef.current.clear();
      setStrokesCount(loadedStrokes.length);
      setHistoryCount(0);
      setRedoCount(0);
      const restoredZoom = initialViewState?.zoom ?? 1.0;
      const restoredPan = initialViewState?.pan ?? { x: 0, y: 0 };
      setZoom(restoredZoom);
      setPan(restoredPan);
      zoomRef.current = restoredZoom;
      panRef.current = restoredPan;
      if (initialViewState) {
        setCurrentTool(initialViewState.tool as CanvasTool);
        setCurrentColor(initialViewState.color);
        setCurrentSize(initialViewState.size);
      }
      setIsProblemCardOpen(true);
      setIsProblemCardMinimized(false);
      setIsBreakthroughOpen(false);

      // Only load initialImage as static background if NO vector strokesData was provided
      if (initialImage && loadedStrokes.length === 0) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          bgImageRef.current = img;
          setHasLegacyStaticImage(true);
          redrawBaseCanvas();
        };
        img.src = initialImage;
      } else {
        bgImageRef.current = null;
        setHasLegacyStaticImage(false);
      }

      setExportRects(initialExportRects ? [...initialExportRects] : []);
      setIsSelectingRect(false);
      setRectDraft(null);

      const raf = requestAnimationFrame(() => {
        setupCanvasDimensions();
        redrawBaseCanvas();
      });
      const timer = setTimeout(() => {
        setupCanvasDimensions();
        redrawBaseCanvas();
      }, 100);

      return () => {
        cancelAnimationFrame(raf);
        clearTimeout(timer);
      };
    } else {
      hasInitializedRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialImage, initialStrokesData, setupCanvasDimensions, redrawBaseCanvas]);

  // Window resize observer with stable callback
  useEffect(() => {
    if (!isOpen) return;
    const container = containerRef.current;
    if (!container) return;

    const resizeObserver = new ResizeObserver(() => {
      setupCanvasDimensions();
    });
    resizeObserver.observe(container);

    return () => {
      resizeObserver.disconnect();
    };
  }, [isOpen, setupCanvasDimensions]);

  // Spacebar toggle for quick panning & Wheel zooming
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        isSpacePressedRef.current = true;
        setIsSpacePanning(true);
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        handleZoomIn();
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        handleZoomOut();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '0') {
        e.preventDefault();
        handleResetZoom();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selectedStrokeIdsRef.current.size > 0) {
          e.preventDefault();
          handleDeleteSelection();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedStrokeIdsRef.current.size > 0) {
          e.preventDefault();
          handleDuplicateSelection();
        }
      }
      if (e.key === 'Escape') {
        if (selectedStrokeIdsRef.current.size > 0) {
          e.preventDefault();
          handleClearSelection();
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        isSpacePressedRef.current = false;
        setIsSpacePanning(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [isOpen, applyZoomAtPoint]);

  // Mouse wheel zoom & pan on canvas container
  useEffect(() => {
    if (!isOpen) return;
    const container = containerRef.current;
    if (!container) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      beginViewGesture();
      if (e.ctrlKey || e.metaKey) {
        const zoomFactor = Math.exp(-e.deltaY * 0.005);
        applyZoomAtPoint(zoomFactor, mouseX, mouseY);
      } else {
        const deltaX = e.shiftKey ? -e.deltaY : -e.deltaX;
        const deltaY = e.shiftKey ? 0 : -e.deltaY;
        const newPanX = panRef.current.x + deltaX;
        const newPanY = panRef.current.y + deltaY;
        panRef.current = { x: newPanX, y: newPanY };
        setPan({ x: newPanX, y: newPanY });
        scheduleCanvasRedraw();
      }
      scheduleViewSettle();
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
    };
  }, [isOpen, applyZoomAtPoint, beginViewGesture, scheduleCanvasRedraw, scheduleViewSettle]);

  // Convert Screen Coordinates (px) to World Coordinates
  const getCanvasWorldCoordinates = (screenX: number, screenY: number, pressure = 0.5): Point => {
    const worldX = (screenX - panRef.current.x) / zoomRef.current;
    const worldY = (screenY - panRef.current.y) / zoomRef.current;
    return { x: worldX, y: worldY, pressure };
  };

  // 実点を描きかけの線へ追加し、範囲と長さも一緒に進める。
  // pointermove の細かい点と pointerup の最終点で共通に使う。
  const appendSampleToCurrentStroke = (stroke: Stroke, worldPt: Point): boolean => {
    const beforeLength = stroke.points.length;
    const previousLast = stroke.points[beforeLength - 1];
    const added = appendCapturedInkSample(stroke.points, worldPt, zoomRef.current);
    if (added.length === 0) return false;
    let from = previousLast;
    for (const pt of added) {
      if (from) currentStrokeLengthRef.current += Math.hypot(pt.x - from.x, pt.y - from.y);
      from = pt;
      if (pt.x < stroke.minX) stroke.minX = pt.x;
      if (pt.x > stroke.maxX) stroke.maxX = pt.x;
      if (pt.y < stroke.minY) stroke.minY = pt.y;
      if (pt.y > stroke.maxY) stroke.maxY = pt.y;
    }
    return true;
  };

  // Helper: Object Eraser along segment (prevPt -> currPt)
  const eraseStrokesAlongSegment = (prevPt: Point, currPt: Point) => {
    if (strokesRef.current.length === 0) return;

    // Normal pen size matching (0.5px to 1.6px), with slight sub-pixel tap tolerance (1.5px / zoom)
    const effectivePenSize = currentSizeRef.current || 0.9;
    const hitRadius = Math.max(effectivePenSize, 1.5 / zoomRef.current);
    const remainingStrokes: Stroke[] = [];
    let hitCount = 0;

    for (const stroke of strokesRef.current) {
      if (isStrokeHitByEraser(stroke, prevPt, currPt, hitRadius)) {
        hitCount++;
      } else {
        remainingStrokes.push(stroke);
      }
    }

    if (hitCount > 0) {
      strokesRef.current = remainingStrokes;
      didEraseInCurrentGestureRef.current = true;
      scheduleCanvasRedraw();
    }
  };

  // 🪢 Lasso: Duplicate Selected Strokes
  const handleDuplicateSelection = useCallback(() => {
    if (selectedStrokeIdsRef.current.size === 0) return;

    // Snapshot for Undo
    historyRef.current.push(JSON.parse(JSON.stringify(strokesRef.current)));
    if (historyRef.current.length > 30) historyRef.current.shift();
    redoStackRef.current = [];

    const offset = 25 / zoomRef.current;
    const newSelectedIds = new Set<string>();
    const clonedStrokes: Stroke[] = [];

    for (const stroke of strokesRef.current) {
      if (selectedStrokeIdsRef.current.has(stroke.id)) {
        const newId = `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        newSelectedIds.add(newId);
        const cloned: Stroke = {
          ...stroke,
          id: newId,
          points: stroke.points.map((pt) => ({
            x: pt.x + offset,
            y: pt.y + offset,
            pressure: pt.pressure,
          })),
          minX: stroke.minX + offset,
          maxX: stroke.maxX + offset,
          minY: stroke.minY + offset,
          maxY: stroke.maxY + offset,
        };
        clonedStrokes.push(cloned);
      }
    }

    strokesRef.current = [...strokesRef.current, ...clonedStrokes];
    selectedStrokeIdsRef.current = newSelectedIds;
    setSelectedCount(newSelectedIds.size);

    if (selectionBoxRef.current) {
      const newBox = {
        minX: selectionBoxRef.current.minX + offset,
        maxX: selectionBoxRef.current.maxX + offset,
        minY: selectionBoxRef.current.minY + offset,
        maxY: selectionBoxRef.current.maxY + offset,
      };
      selectionBoxRef.current = newBox;
      setSelectionBox(newBox);
    }

    redrawBaseCanvas();
    redrawActiveCanvas();
    setStrokesCount(strokesRef.current.length);
    setHistoryCount(historyRef.current.length);
    setRedoCount(0);
  }, [redrawBaseCanvas, redrawActiveCanvas]);

  // 🪢 Lasso: Delete Selected Strokes
  const handleDeleteSelection = useCallback(() => {
    if (selectedStrokeIdsRef.current.size === 0) return;

    // Snapshot for Undo
    historyRef.current.push(JSON.parse(JSON.stringify(strokesRef.current)));
    if (historyRef.current.length > 30) historyRef.current.shift();
    redoStackRef.current = [];

    strokesRef.current = strokesRef.current.filter((st) => !selectedStrokeIdsRef.current.has(st.id));
    selectedStrokeIdsRef.current.clear();
    selectionBoxRef.current = null;
    setSelectionBox(null);
    setSelectedCount(0);

    redrawBaseCanvas();
    redrawActiveCanvas();
    setStrokesCount(strokesRef.current.length);
    setHistoryCount(historyRef.current.length);
    setRedoCount(0);
  }, [redrawBaseCanvas, redrawActiveCanvas]);

  // 🪢 Lasso: Clear Selection
  const handleClearSelection = useCallback(() => {
    selectedStrokeIdsRef.current.clear();
    selectionBoxRef.current = null;
    setSelectionBox(null);
    setSelectedCount(0);
    redrawBaseCanvas();
    redrawActiveCanvas();
  }, [redrawBaseCanvas, redrawActiveCanvas]);

  // 🪢 Lasso: Pointer handlers on selection overlay box (for fluid dragging)
  const handleSelectionBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch (_) {}
    isMovingSelectionRef.current = true;
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const rect = refreshCanvasRect();
    if (!rect) return;
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    moveStartWorldRef.current = getCanvasWorldCoordinates(screenX, screenY);
    moveCurrentDeltaRef.current = { dx: 0, dy: 0 };
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  const handleSelectionBoxPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMovingSelectionRef.current || !moveStartWorldRef.current) return;
    e.stopPropagation();
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const rect = canvasRectRef.current ?? refreshCanvasRect();
    if (!rect) return;
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;
    const currWorld = getCanvasWorldCoordinates(screenX, screenY);
    const dx = currWorld.x - moveStartWorldRef.current.x;
    const dy = currWorld.y - moveStartWorldRef.current.y;
    moveCurrentDeltaRef.current = { dx, dy };
    redrawActiveCanvas();
  };

  const handleSelectionBoxPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isMovingSelectionRef.current) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch (_) {}
    isMovingSelectionRef.current = false;
    const { dx, dy } = moveCurrentDeltaRef.current;
    if (dx !== 0 || dy !== 0) {
      historyRef.current.push(JSON.parse(JSON.stringify(strokesRef.current)));
      if (historyRef.current.length > 30) historyRef.current.shift();
      redoStackRef.current = [];

      for (const stroke of strokesRef.current) {
        if (selectedStrokeIdsRef.current.has(stroke.id)) {
          for (const pt of stroke.points) {
            pt.x += dx;
            pt.y += dy;
          }
          stroke.minX += dx;
          stroke.maxX += dx;
          stroke.minY += dy;
          stroke.maxY += dy;
        }
      }

      if (selectionBoxRef.current) {
        const newBox = {
          minX: selectionBoxRef.current.minX + dx,
          maxX: selectionBoxRef.current.maxX + dx,
          minY: selectionBoxRef.current.minY + dy,
          maxY: selectionBoxRef.current.maxY + dy,
        };
        selectionBoxRef.current = newBox;
        setSelectionBox(newBox);
      }
      setHistoryCount(historyRef.current.length);
      setRedoCount(0);
    }
    moveCurrentDeltaRef.current = { dx: 0, dy: 0 };
    moveStartWorldRef.current = null;
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  // Pointer Events Handlers with pointer capture, palm rejection, and O(1) incremental rendering
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // Clear any text selection immediately to prevent WebKit selection lock/callout
    try {
      window.getSelection()?.removeAllRanges();
    } catch (_) {}

    const canvas = activeCanvasRef.current;
    if (!canvas) return;

    // 1. Acquire pointer capture to prevent line breaks when cursor crosses borders or cards
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (_) {}

    const isPen = e.pointerType === 'pen';
    const isMouse = e.pointerType === 'mouse';
    const isTouch = e.pointerType === 'touch';

    if (isPen) {
      lastPenTimestampRef.current = Date.now();
    }

    // 2. 🛡️ Palm Rejection Guard:
    // If Apple Pencil is currently in contact and drawing, immediately reject any simultaneous touch events (resting palm/pinky)
    if (isDrawingRef.current && activeDrawingPointerTypeRef.current === 'pen' && isTouch) {
      e.preventDefault();
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
      return;
    }

    // If Apple Pencil was used very recently (e.g. within 800ms between letters/strokes), reject single touch to prevent palm marks AND unintended panning!
    const isRecentPen = Date.now() - lastPenTimestampRef.current < 800;
    if (isTouch && isRecentPen && currentTool !== 'hand') {
      e.preventDefault();
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
      return;
    }

    // Apple Pencil takes absolute precedence over any accidental resting touch
    if (isPen) {
      activePointersRef.current.clear();
      isPinchingRef.current = false;
      isPanningRef.current = false;
    }

    const rect = refreshCanvasRect();
    if (!rect) return;
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    activePointersRef.current.set(e.pointerId, { x: screenX, y: screenY, pointerType: e.pointerType });

    // 3. Multi-touch Pinch-Zoom / Pan (Only for pure finger gestures, never when pen is writing)
    if (!isPen && activePointersRef.current.size >= 2) {
      isPinchingRef.current = true;
      isDrawingRef.current = false;
      currentStrokeRef.current = null;
      resetInkLayerState();
      clearInkLayers();
      isPanningRef.current = false;
      eraserInitialSnapshotRef.current = null;

      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartDistanceRef.current = dist;
      pinchStartZoomRef.current = zoomRef.current;
      pinchStartPanRef.current = { ...panRef.current };
      pinchStartMidpointRef.current = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2
      };
      beginViewGesture();
      scheduleCanvasRedraw();
      return;
    }

    // 4. Stylus-only mode: deliberate single-finger pan when not recent pen
    if (isTouch && !isRecentPen && currentTool !== 'hand') {
      isPanningRef.current = true;
      panStartRef.current = { x: screenX - panRef.current.x, y: screenY - panRef.current.y };
      beginViewGesture();
      return;
    }

    // 5. Hand tool or Spacebar pan
    const isHandMode = currentTool === 'hand' || isSpacePressedRef.current || e.button === 1 || e.buttons === 4;
    if (isHandMode) {
      isPanningRef.current = true;
      panStartRef.current = { x: screenX - panRef.current.x, y: screenY - panRef.current.y };
      beginViewGesture();
      return;
    }

    // 6. Drawing / Erasing Mode: Pen or Mouse (v337: 指では描けない)
    if (!canDrawWithPointer(e.pointerType)) {
      return;
    }

    if (isMouse && (e.button !== 0 && e.buttons !== 1 && e.buttons !== 32)) return;
    e.preventDefault();

    let pressure = e.pressure;
    if (isPen) {
      if (pressure === 0 || pressure === undefined || isNaN(pressure)) pressure = 0.5;
    } else {
      if (pressure === 0 || pressure === undefined || isNaN(pressure) || pressure < 0.05) pressure = 0.5;
    }

    const worldPt = getCanvasWorldCoordinates(screenX, screenY, pressure);

    // ─── OBJECT ERASER MODE ───
    if (currentTool === 'eraser') {
      setIsToolbarHidden(true); // v168 (A): writing/erasing auto-hides the toolbar
      isDrawingRef.current = true;
      activeDrawingPointerIdRef.current = e.pointerId;
      activeDrawingPointerTypeRef.current = e.pointerType;
      eraserInitialSnapshotRef.current = [...strokesRef.current];
      didEraseInCurrentGestureRef.current = false;
      prevEraserPointRef.current = worldPt;
      eraserCursorRef.current = { screenX, screenY };
      redrawActiveCanvas();

      eraseStrokesAlongSegment(worldPt, worldPt);
      return;
    }

    // ─── 🪢 LASSO (SELECTION) MODE ───
    if (currentTool === 'lasso') {
      activeDrawingPointerIdRef.current = e.pointerId;
      activeDrawingPointerTypeRef.current = e.pointerType;

      // If clicked inside existing selection box, initiate drag
      if (
        selectionBoxRef.current &&
        worldPt.x >= selectionBoxRef.current.minX - 12 / zoomRef.current &&
        worldPt.x <= selectionBoxRef.current.maxX + 12 / zoomRef.current &&
        worldPt.y >= selectionBoxRef.current.minY - 12 / zoomRef.current &&
        worldPt.y <= selectionBoxRef.current.maxY + 12 / zoomRef.current
      ) {
        isMovingSelectionRef.current = true;
        moveStartWorldRef.current = worldPt;
        moveCurrentDeltaRef.current = { dx: 0, dy: 0 };
        redrawBaseCanvas();
        redrawActiveCanvas();
        return;
      }

      // Otherwise, start a new lasso selection loop
      selectedStrokeIdsRef.current.clear();
      selectionBoxRef.current = null;
      setSelectionBox(null);
      setSelectedCount(0);
      isLassoActiveRef.current = true;
      lassoPointsRef.current = [worldPt];
      redrawBaseCanvas();
      redrawActiveCanvas();
      return;
    }

    // ─── 🖋️ PEN DRAWING MODE ───
    setIsToolbarHidden(true); // v168 (A): writing auto-hides the toolbar
    isDrawingRef.current = true;
    activeDrawingPointerIdRef.current = e.pointerId;
    activeDrawingPointerTypeRef.current = e.pointerType;

    const newStroke: Stroke = {
      id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tool: 'pen',
      color: currentColor,
      size: currentSize,
      points: [worldPt],
      minX: worldPt.x,
      minY: worldPt.y,
      maxX: worldPt.x,
      maxY: worldPt.y
    };

    currentStrokeRef.current = newStroke;
    lastDrawnIndexRef.current = 0;
    resetInkLayerState();
    clearInkLayers();
    redrawActiveCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = activeCanvasRef.current;
    if (!canvas) return;

    if (e.pointerType === 'pen') {
      lastPenTimestampRef.current = Date.now();
    }

    // 🛡️ Palm rejection: If pen is actively drawing or was used within 800ms, ignore touch move events completely
    if (isDrawingRef.current && activeDrawingPointerTypeRef.current === 'pen') {
      if (e.pointerType === 'touch' || (activeDrawingPointerIdRef.current !== null && e.pointerId !== activeDrawingPointerIdRef.current)) {
        return;
      }
    }
    if (e.pointerType === 'touch' && Date.now() - lastPenTimestampRef.current < 800 && currentTool !== 'hand' && !isPanningRef.current) {
      return;
    }

    const rect = canvasRectRef.current ?? refreshCanvasRect();
    if (!rect) return;
    const screenX = e.clientX - rect.left;
    const screenY = e.clientY - rect.top;

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: screenX, y: screenY, pointerType: e.pointerType });
    }

    // 1. Pinch-Zoom / Pan (pure multi-touch only, never during pen drawing)
    if (activePointersRef.current.size >= 2 && pinchStartDistanceRef.current !== null && !isDrawingRef.current) {
      e.preventDefault();
      const pts = Array.from(activePointersRef.current.values());
      const currentDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const currentMid = {
        x: (pts[0].x + pts[1].x) / 2,
        y: (pts[0].y + pts[1].y) / 2
      };

      const scale = currentDist / pinchStartDistanceRef.current;
      const newZoom = Math.min(5.0, Math.max(0.3, pinchStartZoomRef.current * scale));

      const startMid = pinchStartMidpointRef.current;
      const startPan = pinchStartPanRef.current;
      const startZoom = pinchStartZoomRef.current;

      const worldMidX = (startMid.x - startPan.x) / startZoom;
      const worldMidY = (startMid.y - startPan.y) / startZoom;

      const newPanX = currentMid.x - worldMidX * newZoom;
      const newPanY = currentMid.y - worldMidY * newZoom;

      zoomRef.current = newZoom;
      panRef.current = { x: newPanX, y: newPanY };
      scheduleCanvasRedraw();
      return;
    }

    // 2. Panning
    if (isPanningRef.current) {
      e.preventDefault();
      const newPanX = screenX - panStartRef.current.x;
      const newPanY = screenY - panStartRef.current.y;
      panRef.current = { x: newPanX, y: newPanY };
      scheduleCanvasRedraw();
      return;
    }

    // 3. Object Eraser drag motion & pointer preview
    if (currentTool === 'eraser') {
      eraserCursorRef.current = { screenX, screenY };
      if (isDrawingRef.current) {
        if (e.pointerType === 'touch') return;
        e.preventDefault();

        const worldPt = getCanvasWorldCoordinates(screenX, screenY, e.pressure || 0.5);
        const prevPt = prevEraserPointRef.current || worldPt;
        eraseStrokesAlongSegment(prevPt, worldPt);
        prevEraserPointRef.current = worldPt;
      }
      scheduleActiveRedraw();
      return;
    }

    // 3.5 🪢 Lasso Tool drag / move
    if (currentTool === 'lasso') {
      if (e.pointerType === 'touch') return;
      e.preventDefault();

      const worldPt = getCanvasWorldCoordinates(screenX, screenY);

      if (isMovingSelectionRef.current && moveStartWorldRef.current) {
        const dx = worldPt.x - moveStartWorldRef.current.x;
        const dy = worldPt.y - moveStartWorldRef.current.y;
        moveCurrentDeltaRef.current = { dx, dy };
        redrawActiveCanvas();
        return;
      }

      if (isLassoActiveRef.current) {
        const lastLassoPt = lassoPointsRef.current[lassoPointsRef.current.length - 1];
        if (lastLassoPt) {
          const dx = worldPt.x - lastLassoPt.x;
          const dy = worldPt.y - lastLassoPt.y;
          if (dx * dx + dy * dy < 4 / (zoomRef.current * zoomRef.current)) {
            return;
          }
        }
        lassoPointsRef.current.push(worldPt);
        redrawActiveCanvas();
        return;
      }
      return;
    }

    // 4. 🖋️ Smooth Pen Drawing (O(1) incremental rendering with coalesced events and per-segment pressure)
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    if (e.pointerType === 'touch') return;
    e.preventDefault();

    const stroke = currentStrokeRef.current;

    // 細かい実点を全部取り込む。空配列が返る環境では主イベントへ戻す。
    const rawEvents = getCoalescedSamples(e.nativeEvent as any, e);
    let pointsAdded = false;

    for (const ev of rawEvents) {
      const sx = ev.clientX - rect.left;
      const sy = ev.clientY - rect.top;

      let pressure = ev.pressure;
      if (e.pointerType === 'pen') {
        if (pressure === 0 || pressure === undefined || isNaN(pressure)) pressure = 0.5;
      } else {
        if (pressure === 0 || pressure === undefined || isNaN(pressure) || pressure < 0.05) pressure = 0.5;
      }

      const worldPt = getCanvasWorldCoordinates(sx, sy, pressure);
      if (appendSampleToCurrentStroke(stroke, worldPt)) pointsAdded = true;
    }

    // v344: 予測点は Apple Pencil のペン描画だけ。保存する点列には入れず、
    // 次の実点で置き換える仮描きとして尻尾の先にだけ足す。
    const previousPredictedCount = predictedPointsRef.current.length;
    predictedPointsRef.current =
      e.pointerType === 'pen' && stroke.tool === 'pen' && penPredictionRef.current
        ? filterPredictedPoints({
            realPoints: stroke.points,
            predictedSamples: getPredictedSamples(e.nativeEvent as any),
            rectLeft: rect.left,
            rectTop: rect.top,
            pan: panRef.current,
            zoom: zoomRef.current,
            eventTimeStamp: e.timeStamp,
          })
        : [];

    if (pointsAdded || predictedPointsRef.current.length > 0 || previousPredictedCount > 0) {
      updateInkLayers();
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = activeCanvasRef.current;
    if (canvas) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
    }

    if (e.pointerType === 'pen') {
      lastPenTimestampRef.current = Date.now();
    }

    // 🛡️ Palm rejection: If pen is actively drawing, ignore palm/touch pointer-up events
    if (isDrawingRef.current && activeDrawingPointerTypeRef.current === 'pen') {
      if (e.pointerType === 'touch' || (activeDrawingPointerIdRef.current !== null && e.pointerId !== activeDrawingPointerIdRef.current)) {
        activePointersRef.current.delete(e.pointerId);
        return;
      }
    }

    activePointersRef.current.delete(e.pointerId);

    if (activePointersRef.current.size < 2) {
      pinchStartDistanceRef.current = null;
    }

    if (isPanningRef.current && activePointersRef.current.size === 0) {
      isPanningRef.current = false;
      setPan({ ...panRef.current });
      endViewGesture();
    }

    // Cleanly finalize multi-touch pinch-zoom without accidental strokes
    if (isPinchingRef.current) {
      currentStrokeRef.current = null;
      resetInkLayerState();
      clearInkLayers();
      isDrawingRef.current = false;
      activeDrawingPointerIdRef.current = null;
      activeDrawingPointerTypeRef.current = null;
      if (activePointersRef.current.size === 0) {
        isPinchingRef.current = false;
        setZoom(zoomRef.current);
        setPan({ ...panRef.current });
        endViewGesture();
      } else {
        scheduleCanvasRedraw();
      }
      return;
    }

    // Finalize Object Eraser gesture
    if (currentTool === 'eraser') {
      if (isDrawingRef.current) {
        isDrawingRef.current = false;
        activeDrawingPointerIdRef.current = null;
        activeDrawingPointerTypeRef.current = null;
        prevEraserPointRef.current = null;

        if (didEraseInCurrentGestureRef.current && eraserInitialSnapshotRef.current) {
          historyRef.current.push(eraserInitialSnapshotRef.current);
          if (historyRef.current.length > 30) historyRef.current.shift();
          redoStackRef.current = [];
          setTimeout(() => {
            setStrokesCount(strokesRef.current.length);
            setHistoryCount(historyRef.current.length);
            setRedoCount(0);
          }, 0);
        }
        eraserInitialSnapshotRef.current = null;
        didEraseInCurrentGestureRef.current = false;
      }
      if (e.pointerType === 'touch') {
        eraserCursorRef.current = null;
      }
      redrawActiveCanvas();
      return;
    }

    // ─── 🪢 Finalize Lasso Gesture ───
    if (currentTool === 'lasso') {
      activeDrawingPointerIdRef.current = null;
      activeDrawingPointerTypeRef.current = null;

      if (isMovingSelectionRef.current) {
        isMovingSelectionRef.current = false;
        const { dx, dy } = moveCurrentDeltaRef.current;
        if (dx !== 0 || dy !== 0) {
          historyRef.current.push(JSON.parse(JSON.stringify(strokesRef.current)));
          if (historyRef.current.length > 30) historyRef.current.shift();
          redoStackRef.current = [];

          for (const stroke of strokesRef.current) {
            if (selectedStrokeIdsRef.current.has(stroke.id)) {
              for (const pt of stroke.points) {
                pt.x += dx;
                pt.y += dy;
              }
              stroke.minX += dx;
              stroke.maxX += dx;
              stroke.minY += dy;
              stroke.maxY += dy;
            }
          }

          if (selectionBoxRef.current) {
            const newBox = {
              minX: selectionBoxRef.current.minX + dx,
              maxX: selectionBoxRef.current.maxX + dx,
              minY: selectionBoxRef.current.minY + dy,
              maxY: selectionBoxRef.current.maxY + dy,
            };
            selectionBoxRef.current = newBox;
            setSelectionBox(newBox);
          }
          setHistoryCount(historyRef.current.length);
          setRedoCount(0);
        }
        moveCurrentDeltaRef.current = { dx: 0, dy: 0 };
        moveStartWorldRef.current = null;
        redrawBaseCanvas();
        redrawActiveCanvas();
        return;
      }

      if (isLassoActiveRef.current) {
        isLassoActiveRef.current = false;
        const lassoPts = lassoPointsRef.current;
        if (lassoPts.length >= 3) {
          const selected = strokesRef.current.filter((st) => isStrokeSelectedByLasso(st, lassoPts));
          if (selected.length > 0) {
            const ids = new Set(selected.map((s) => s.id));
            selectedStrokeIdsRef.current = ids;
            setSelectedCount(ids.size);

            let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
            for (const st of selected) {
              if (st.minX < minX) minX = st.minX;
              if (st.minY < minY) minY = st.minY;
              if (st.maxX > maxX) maxX = st.maxX;
              if (st.maxY > maxY) maxY = st.maxY;
            }
            const box = { minX, minY, maxX, maxY };
            selectionBoxRef.current = box;
            setSelectionBox(box);
          } else {
            selectedStrokeIdsRef.current.clear();
            selectionBoxRef.current = null;
            setSelectionBox(null);
            setSelectedCount(0);
          }
        } else {
          selectedStrokeIdsRef.current.clear();
          selectionBoxRef.current = null;
          setSelectionBox(null);
          setSelectedCount(0);
        }
        lassoPointsRef.current = [];
        redrawBaseCanvas();
        redrawActiveCanvas();
        return;
      }
    }

    // ─── 🖋️ Finalize Pen Stroke ───
    if (isDrawingRef.current) {
      isDrawingRef.current = false;
      activeDrawingPointerIdRef.current = null;
      activeDrawingPointerTypeRef.current = null;

      if (currentStrokeRef.current && currentStrokeRef.current.points.length > 0) {
        // v344: ペンを離した瞬間の最終実点も拾う。予測点はここで消し、
        // 保存する線には実点だけを残す。
        if (canDrawWithPointer(e.pointerType)) {
          const rect = refreshCanvasRect();
          if (rect) {
            let pressure = e.pressure;
            if (e.pointerType === 'pen') {
              if (pressure === 0 || pressure === undefined || isNaN(pressure)) pressure = 0.5;
            } else if (pressure === 0 || pressure === undefined || isNaN(pressure) || pressure < 0.05) {
              pressure = 0.5;
            }
            appendSampleToCurrentStroke(
              currentStrokeRef.current,
              getCanvasWorldCoordinates(e.clientX - rect.left, e.clientY - rect.top, pressure),
            );
          }
        }
        predictedPointsRef.current = [];

        historyRef.current.push([...strokesRef.current]);
        if (historyRef.current.length > 25) historyRef.current.shift();
        redoStackRef.current = [];

        const completedStroke = currentStrokeRef.current;
        strokesRef.current.push(completedStroke);
        currentStrokeRef.current = null;
        resetInkLayerState();
        clearInkLayers();
        commitStrokeToBaseCanvas(completedStroke);

        setTimeout(() => {
          setStrokesCount(strokesRef.current.length);
          setHistoryCount(historyRef.current.length);
          setRedoCount(0);
        }, 0);
      } else {
        resetInkLayerState();
        redrawActiveCanvas();
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = activeCanvasRef.current;
    if (canvas) {
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {}
    }
    activePointersRef.current.delete(e.pointerId);
    if (activeDrawingPointerIdRef.current === e.pointerId || activePointersRef.current.size === 0) {
      predictedPointsRef.current = [];
    }
    if (activePointersRef.current.size === 0) {
      isPinchingRef.current = false;
      isPanningRef.current = false;
      isDrawingRef.current = false;
      currentStrokeRef.current = null;
      resetInkLayerState();
      clearInkLayers();
      activeDrawingPointerIdRef.current = null;
      activeDrawingPointerTypeRef.current = null;
      setZoom(zoomRef.current);
      setPan({ ...panRef.current });
      endViewGesture();
    }
    handlePointerUp(e);
  };

  const handlePointerLeave = () => {
    if (eraserCursorRef.current) {
      eraserCursorRef.current = null;
      redrawActiveCanvas();
    }
  };

  // Undo / Redo / Clear
  const handleUndo = () => {
    if (historyRef.current.length === 0) return;
    const previousSnapshot = historyRef.current.pop()!;
    redoStackRef.current.push([...strokesRef.current]);

    strokesRef.current = previousSnapshot;
    selectedStrokeIdsRef.current.clear();
    selectionBoxRef.current = null;
    setSelectionBox(null);
    setSelectedCount(0);
    setStrokesCount(strokesRef.current.length);
    setHistoryCount(historyRef.current.length);
    setRedoCount(redoStackRef.current.length);
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  const handleRedo = () => {
    if (redoStackRef.current.length === 0) return;
    const nextSnapshot = redoStackRef.current.pop()!;
    historyRef.current.push([...strokesRef.current]);

    strokesRef.current = nextSnapshot;
    selectedStrokeIdsRef.current.clear();
    selectionBoxRef.current = null;
    setSelectionBox(null);
    setSelectedCount(0);
    setStrokesCount(strokesRef.current.length);
    setHistoryCount(historyRef.current.length);
    setRedoCount(redoStackRef.current.length);
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  // Clear All
  const handleClearAllClick = () => {
    if (strokesRef.current.length === 0 && !bgImageRef.current) return;
    setShowClearConfirm(true);
  };

  const executeClearAll = () => {
    if (strokesRef.current.length > 0) {
      historyRef.current.push([...strokesRef.current]);
      redoStackRef.current = [];
    }
    strokesRef.current = [];
    currentStrokeRef.current = null;
    resetInkLayerState();
    bgImageRef.current = null;
    setHasLegacyStaticImage(false);
    selectedStrokeIdsRef.current.clear();
    selectionBoxRef.current = null;
    setSelectionBox(null);
    setSelectedCount(0);
    setStrokesCount(0);
    setHistoryCount(historyRef.current.length);
    setRedoCount(0);
    setShowClearConfirm(false);
    redrawBaseCanvas();
    redrawActiveCanvas();
  };

  // Completely discard this handwritten memo (remove memo payload from problem)
  const handleDiscardEntireMemo = async () => {
    if (await confirmDialog({ message: 'この手書きメモを完全に破棄（削除）して元の画面に戻りますか？', confirmText: '削除する', danger: true })) {
      onSave(null);
      onClose();
    }
  };


  // v330: 手書きを画像化してコピーし、AI Studio を開く。
  // AI Studio 側では入力欄を長押し→「ペースト」で画像が付く想定。
  // コピーできない端末では保存・共有の逃げ道を出す。
  const renderHandwritingPngBlob = (): Promise<Blob | null> => {
    const rects = exportRectsRef.current;
    if (combineExportRects && rects.length > 1) {
      const canvas = renderHandwritingCombinedCanvas(strokesRef.current, penSmoothingRef.current, rects);
      if (!canvas) return Promise.resolve(null);
      return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
    }
    return renderHandwritingPngBlobFromStrokes(
      strokesRef.current,
      penSmoothingRef.current,
      rects[0] ?? null
    );
  };

  const handleCopyImageToAiStudio = async () => {
    if (strokesRef.current.length === 0) return;
    setAiStudioFallback(null);
    const rects = exportRectsRef.current;
    if (rects.length > 1 && !combineExportRects) {
      try {
        const clipboardItem = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
        if (!navigator.clipboard?.write || !clipboardItem) throw new Error('clipboard unsupported');
        const imgs = rects
          .map((r, i) => {
            const url = renderHandwritingPngDataUrl(strokesRef.current, penSmoothingRef.current, r);
            return url ? `<div>手書き（${i + 1}）</div><img src="${url}">` : '';
          })
          .join('');
        await navigator.clipboard.write([
          new clipboardItem({
            'text/html': new Blob([imgs], { type: 'text/html' }),
            'text/plain': new Blob([`手書き画像${rects.length}枚`], { type: 'text/plain' }),
          }),
        ]);
        setAiStudioCopyState('copied');
        openAiStudioNewChat();
        window.setTimeout(() => setAiStudioCopyState('idle'), 3000);
      } catch {
        setAiStudioCopyState('failed');
      }
      return;
    }
    const blobPromise = renderHandwritingPngBlob();
    try {
      const clipboardItem = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
      if (!navigator.clipboard?.write || !clipboardItem) throw new Error('clipboard image unsupported');
      await navigator.clipboard.write([
        new clipboardItem({
          'image/png': blobPromise.then((blob) => {
            if (!blob) throw new Error('png render failed');
            return blob;
          }),
        }),
      ]);
      setAiStudioCopyState('copied');
      openAiStudioNewChat();
      window.setTimeout(() => setAiStudioCopyState('idle'), 3000);
    } catch {
      const blob = await blobPromise;
      if (blob) {
        const file = new File([blob], `handwriting_${Date.now()}.png`, { type: 'image/png' });
        setAiStudioFallback({ url: URL.createObjectURL(blob), file });
      }
      setAiStudioCopyState('failed');
    }
  };

  // Export to JPEG preview AND lossless vector strokesData
  const handleSaveAndExport = () => {
    // If no strokes and no background image, treat as cleared/discarded (null)
    if (strokesRef.current.length === 0 && !bgImageRef.current) {
      onSave(null);
      onClose();
      return;
    }

    const canvas = baseCanvasRef.current;
    if (!canvas) return;

    const exportCanvas = document.createElement('canvas');
    const width = canvas.width;
    const height = canvas.height;
    exportCanvas.width = width;
    exportCanvas.height = height;

    const ctx = exportCanvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const displayWidth = width / dpr;
    const displayHeight = height / dpr;

    // 1. Fill solid white
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.scale(dpr, dpr);

    // 2. Draw initial background image if exists
    if (bgImageRef.current) {
      try {
        const img = bgImageRef.current;
        const hRatio = displayWidth / img.width;
        const vRatio = displayHeight / img.height;
        const ratio = Math.min(hRatio, vRatio, 1);
        const centerShiftX = (displayWidth - img.width * ratio) / 2;
        const centerShiftY = (displayHeight - img.height * ratio) / 2;
        ctx.drawImage(img, 0, 0, img.width, img.height, centerShiftX, centerShiftY, img.width * ratio, img.height * ratio);
      } catch (err) {
        console.error('Failed to export background image:', err);
      }
    }

    // 3. 紙は白紙だけ (v337)

    // 4. Render all strokes in unscaled coordinate space
    for (const stroke of strokesRef.current) {
      renderSmoothStroke(ctx, stroke, true, { zoom: 1, smoothing: penSmoothingRef.current });
    }
    ctx.restore();

    // Export as JPEG preview
    const dataUrl = exportCanvas.toDataURL('image/jpeg', 0.88);

    // Also include lossless vector strokes for continuous re-editing!
    const strokesJson = strokesRef.current.length > 0 
      ? JSON.stringify(strokesRef.current) 
      : undefined;

    const payload: FilePayload = {
      name: `handwritten_calc_${Date.now()}.jpg`,
      mimeType: 'image/jpeg',
      data: dataUrl,
      strokesData: strokesJson
    };

    onSave(payload);
    onClose();
  };

  // Close modal handler: In scratchpad mode, returns latest strokes & image preview for seamless resume
  const handleCloseModal = () => {
    if (isScratchpad) {
      if (strokesRef.current.length === 0 && !bgImageRef.current) {
        onClose({
          strokesData: null,
          imageData: null,
          exportRects: [],
          viewState: { zoom: zoomRef.current, pan: panRef.current, tool: currentTool, color: currentColor, size: currentSize },
        });
        return;
      }

      const strokesJson = strokesRef.current.length > 0 
        ? JSON.stringify(strokesRef.current) 
        : null;

      let dataUrl: string | null = null;
      const canvas = baseCanvasRef.current;
      if (canvas) {
        try {
          const exportCanvas = document.createElement('canvas');
          exportCanvas.width = canvas.width;
          exportCanvas.height = canvas.height;
          const ctx = exportCanvas.getContext('2d');
          if (ctx) {
            const dpr = window.devicePixelRatio || 1;
            const displayWidth = canvas.width / dpr;
            const displayHeight = canvas.height / dpr;

            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.save();
            ctx.scale(dpr, dpr);

            if (bgImageRef.current) {
              const img = bgImageRef.current;
              const hRatio = displayWidth / img.width;
              const vRatio = displayHeight / img.height;
              const ratio = Math.min(hRatio, vRatio, 1);
              const centerShiftX = (displayWidth - img.width * ratio) / 2;
              const centerShiftY = (displayHeight - img.height * ratio) / 2;
              ctx.drawImage(img, 0, 0, img.width, img.height, centerShiftX, centerShiftY, img.width * ratio, img.height * ratio);
            }

            for (const stroke of strokesRef.current) {
              renderSmoothStroke(ctx, stroke, true, { zoom: 1, smoothing: penSmoothingRef.current });
            }
            ctx.restore();
            dataUrl = exportCanvas.toDataURL('image/jpeg', 0.88);
          }
        } catch (err) {
          console.error('Failed to generate scratchpad draft image:', err);
        }
      }

      onClose({
        strokesData: strokesJson,
        imageData: dataUrl,
        exportRects: exportRectsRef.current,
        viewState: { zoom: zoomRef.current, pan: panRef.current, tool: currentTool, color: currentColor, size: currentSize },
      });
    } else {
      onClose();
    }
  };

  if (!isOpen) return null;

  const isHandActive = currentTool === 'hand' || isSpacePanning;
  const canvasTimer = resolveCanvasTimer(exerciseTimer, {
    text: formatTimerDisplay(timerSecondsLeft),
    running: isTimerRunning,
    completed: isTimerCompleted,
  });

  return (
    <div 
      className="fixed inset-0 z-50 h-[100dvh] flex flex-col bg-slate-950 select-none overscroll-contain handwritten-canvas-modal no-touch-callout"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* 1+2. Header & toolbar (v168: foldable, A+B / v170: overlay, so folding
          never resizes the canvas — a mid-stroke resize shifted the pen's
          coordinates by the toolbar height and drew a spurious vertical line) */}
      {/* v339: 上のバーは囲む面 (z-30) より前の z-40。でないと「囲み終わり」が押せない */}
      {!isToolbarHidden && (
        <div ref={toolbarOverlayRef} id="canvas-toolbar-overlay" className="absolute top-0 left-0 right-0 z-40 flex flex-col">
      <header className="bg-slate-900 border-b border-slate-800 px-3 py-2 flex items-center gap-2 shrink-0 text-white shadow-lg overflow-x-auto overscroll-contain no-scrollbar whitespace-nowrap [&>*]:shrink-0 [&_button]:shrink-0 [&_span]:whitespace-nowrap">
        {/* Left: Pen Icon & 3-Minute Timer (Enlarged to fill space) */}
        <div className="flex items-center space-x-3 shrink-0">
          <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-sm shrink-0">
            <PenLine className="w-5 h-5 stroke-[2.5]" />
          </div>
          {/* ⏱️ タイマー: 演習中は演習タイマーそのまま、単独では3分タイマー (v337) */}
          {exerciseTimer ? (
            <div
              data-testid="canvas-exercise-timer"
              className={`inline-flex items-center gap-2 px-4 py-1.5 sm:px-5 sm:py-2 rounded-2xl font-mono font-black border shrink-0 ${
                exerciseTimer.alert
                  ? 'bg-rose-500/30 text-rose-300 border-rose-500'
                  : exerciseTimer.running
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400 shadow-md ring-2 ring-amber-400/40'
                  : 'bg-slate-800/95 text-slate-200 border-slate-700'
              }`}
              title="演習のタイマー（演習画面と同じ時間）"
            >
              <Timer className={`w-5 h-5 sm:w-6 sm:h-6 ${exerciseTimer.running ? 'text-amber-400 animate-pulse' : 'text-slate-400'}`} />
              <span className="text-xl sm:text-2xl font-black tracking-widest tabular-nums">{exerciseTimer.text}</span>
              {exerciseTimer.subLabel && (
                <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{exerciseTimer.subLabel}</span>
              )}
              {exerciseTimer.onToggle && (
                <button
                  type="button"
                  data-testid="canvas-exercise-timer-toggle"
                  onClick={exerciseTimer.onToggle}
                  className="w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer active:scale-95 shrink-0"
                  title={exerciseTimer.running ? '演習タイマーを一時停止' : '演習タイマーを開始・再開'}
                  aria-label={exerciseTimer.running ? '演習タイマーを一時停止' : '演習タイマーを開始・再開'}
                >
                  {exerciseTimer.running
                    ? <Pause className="w-4 h-4 fill-current" />
                    : <Play className="w-4 h-4 fill-current" />}
                </button>
              )}
            </div>
          ) : (
          <div 
            className={`inline-flex items-center gap-3 px-4 py-1.5 sm:px-5 sm:py-2 rounded-2xl font-mono font-black border transition-all shrink-0 ${
              isTimerCompleted
                ? 'bg-rose-500/30 text-rose-300 border-rose-500 animate-bounce'
                : isTimerRunning
                ? 'bg-amber-500/20 text-amber-300 border-amber-400 shadow-md ring-2 ring-amber-400/40'
                : timerSecondsLeft < TIMER_INITIAL_SECONDS
                ? 'bg-slate-800 text-amber-200 border-amber-500/50'
                : 'bg-slate-800/95 text-slate-200 border-slate-700 hover:border-slate-500'
            }`}
            title="3分思考タイマー（大学入試・読み始め立案トレーニング）"
          >
            <button
              type="button"
              onClick={handleToggleTimerRunning}
              className="flex items-center gap-2.5 cursor-pointer hover:opacity-90 active:scale-95 transition-transform"
              title={isTimerRunning ? 'タイマーを一時停止' : '3分タイマーを開始'}
            >
              <Timer className={`w-5 h-5 sm:w-6 sm:h-6 ${isTimerRunning ? 'text-amber-400 animate-pulse' : isTimerCompleted ? 'text-rose-400' : 'text-slate-400'}`} />
              <span className="text-xl sm:text-2xl font-black tracking-widest">{formatTimerDisplay(timerSecondsLeft)}</span>
              {isTimerRunning ? (
                <Pause className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 fill-amber-300" />
              ) : (
                <Play className="w-4 h-4 sm:w-5 sm:h-5 text-slate-300 fill-slate-300" />
              )}
            </button>
            <div className="w-[1px] h-5 bg-slate-700/80 my-auto" />
            <button
              type="button"
              onClick={handleRestartTimer}
              className="text-slate-400 hover:text-white p-1 sm:p-1.5 hover:bg-white/10 rounded-xl transition-colors cursor-pointer"
              title="3分にリセットして再スタート" aria-label="3分にリセットして再スタート"
            >
              <RotateCcw className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </button>
          </div>
          )}
          {strokesCount > 0 && (
            <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30 font-bold hidden sm:inline shrink-0">
              {strokesCount} 画
            </span>
          )}
        </div>

        {/* Center: Undo / Redo (v337: 専用モード切り替えと方眼・ドット・白紙の切り替えは廃止) */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* Undo / Redo */}
          <div className="flex items-center bg-slate-800/90 p-0.5 rounded-xl border border-slate-700/80">
            <button
              type="button"
              onClick={handleUndo}
              disabled={historyCount === 0}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-700/80 rounded-lg transition-colors disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
              title="元に戻す (Undo: Ctrl+Z)" aria-label="元に戻す (Undo: Ctrl+Z)"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoCount === 0}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-700/80 rounded-lg transition-colors disabled:opacity-30 disabled:hover:bg-transparent cursor-pointer"
              title="やり直す (Redo: Ctrl+Y)" aria-label="やり直す (Redo: Ctrl+Y)"
            >
              <RotateCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Right: Discard, Cancel & Save Buttons */}
        <div className="flex items-center gap-2 shrink-0 ml-auto">
          {hideSaveButton || isScratchpad ? (
            <>
              {/* Direct jump to problem explanation studio */}
              {onOpenProblemStudio && (
                <button
                  type="button"
                  onClick={() => {
                    handleCloseModal();
                    onOpenProblemStudio();
                  }}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold border border-blue-400/60 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-md"
                  title="本問の解説スタジオを開く"
                >
                  <BookOpen className="w-3.5 h-3.5 text-blue-200" />
                  <span className="hidden sm:inline">解説スタジオへ</span>
                </button>
              )}

              {/* Clear button for scratchpad */}
              <button
                type="button"
                onClick={() => setShowClearConfirm(true)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-bold border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer active:scale-95"
                title="計算用紙を全消去して白紙に戻す"
              >
                <Trash2 className="w-3.5 h-3.5 text-slate-400" />
                <span className="hidden sm:inline">白紙にする</span>
              </button>

              {/* Close scratchpad button */}
              <button
                type="button"
                onClick={handleCloseModal}
                className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black shadow-md transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border border-blue-500/40"
                title="手書き計算用紙を閉じる（現在の計算内容は保持されます）"
              >
                <X className="w-4 h-4" />
                <span>下書きを閉じる</span>
              </button>
            </>
          ) : (
            <>
              {/* Discard entire memo (remove memo file completely from problem) */}
              <button
                type="button"
                onClick={handleDiscardEntireMemo}
                className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-rose-100 text-xs font-bold border border-rose-500/30 transition-all flex items-center gap-1 cursor-pointer active:scale-95"
                title="この手書きメモを完全に破棄（削除）して白紙に戻す"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                <span className="hidden sm:inline">メモを破棄</span>
              </button>

              {/* Close/Cancel without saving current session changes */}
              <button
                type="button"
                onClick={() => onClose()}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-bold border border-slate-700 transition-colors flex items-center gap-1 cursor-pointer active:scale-95"
                title="今回の編集を破棄して閉じる（保存せずに元の画面に戻ります）"
              >
                <X className="w-3.5 h-3.5 text-slate-400" />
                <span>閉じる</span>
              </button>

              {/* Temporary save & return */}
              <button
                type="button"
                onClick={handleSaveAndExport}
                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black shadow-md transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 border border-emerald-400/40"
                title="手書きメモを一時保存して元の画面に戻る（消しゴムで消せるベクターメモとして保持されます）"
              >
                <Check className="w-4 h-4" />
                <span>一時保存して戻る</span>
              </button>
            </>
          )}
          {/* v337: 答案を書きながらメモを見る (見るだけの小窓) */}
          {memoPreview && (
            <button
              type="button"
              id="canvas-memo-preview-btn"
              onClick={() => setIsMemoPreviewOpen((v) => !v)}
              aria-pressed={isMemoPreviewOpen}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
                isMemoPreviewOpen
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
              }`}
              title="この問題の手書きメモを小さな窓で見る（書き換えはできません）"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>メモを見る</span>
            </button>
          )}
          {/* v333: 画像にする範囲を四角で囲む (複数可) */}
          <button
            type="button"
            id="canvas-export-rect-btn"
            onClick={() => setIsSelectingRect((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 ${
              isSelectingRect
                ? 'bg-amber-500 text-slate-950 border-amber-300'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
            }`}
            title="画像にする範囲を四角で囲みます（複数囲めます。四角ごとに別々の画像になります）"
          >
            <span>{isSelectingRect ? '囲み終わり' : exportRects.length > 0 ? `範囲 ${exportRects.length}か所` : '範囲を選ぶ'}</span>
          </button>
          {exportRects.length > 0 && (
            <button
              type="button"
              id="canvas-export-rect-clear-btn"
              onClick={() => setExportRects([])}
              className="px-2 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700 transition-all cursor-pointer active:scale-95"
              title="囲んだ範囲を全部消して、書いた範囲全部を画像に戻します"
            >
              範囲を消す
            </button>
          )}
          {/* v330: 手書きを画像化してコピーしAI Studioへ */}
          <button
            type="button"
            id="canvas-aistudio-copy-btn"
            onClick={handleCopyImageToAiStudio}
            disabled={strokesCount === 0}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:hover:bg-indigo-600 text-white text-xs font-bold border border-indigo-400/60 transition-all flex items-center gap-1.5 cursor-pointer active:scale-95 shadow-md"
            title="書いたものを画像にしてコピーし、Google AI Studioを開きます（向こうで入力欄を長押し→ペースト）"
          >
            {aiStudioCopyState === 'copied' ? <Check className="w-3.5 h-3.5" /> : <ExternalLink className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{aiStudioCopyState === 'copied' ? 'コピー完了' : '画像コピー'}</span>
          </button>
          {/* v168 (B): manual fold button */}
          <button
            type="button"
            id="canvas-toolbar-fold-btn"
            onClick={() => setIsToolbarHidden(true)}
            className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition-colors flex items-center justify-center cursor-pointer active:scale-95 shrink-0"
            title="ツールバーを畳んで書く場所を広げる（上の取っ手で戻せます）" aria-label="ツールバーを畳んで書く場所を広げる（上の取っ手で戻せます）"
          >
            <ChevronUp className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* 2. Math Toolbar */}
      <div className="bg-slate-900/95 backdrop-blur-md border-b border-slate-800 px-3 sm:px-6 py-2 flex items-center justify-between gap-3 overflow-x-auto overscroll-contain no-scrollbar shrink-0 shadow-sm text-white">
        {/* Tool Selectors */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setCurrentTool('pen')}
            className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              currentTool === 'pen'
                ? 'bg-blue-600 text-white shadow-md ring-2 ring-blue-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
          >
            <Pen className="w-3.5 h-3.5" />
            <span>通常ペン</span>
          </button>

          {/* 🪢 Lasso Tool Button */}
          <button
            type="button"
            onClick={() => setCurrentTool('lasso')}
            className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              currentTool === 'lasso'
                ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-300/50 font-extrabold'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="投げ縄ツール: 囲んで選択・ドラッグ移動・複製・一括削除"
          >
            <LassoSelect className="w-3.5 h-3.5" />
            <span>投げ縄 (選択)</span>
          </button>

          {/* 🧹 Object Eraser Button */}
          <button
            type="button"
            onClick={() => setCurrentTool('eraser')}
            className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              currentTool === 'eraser'
                ? 'bg-rose-600 text-white shadow-md ring-2 ring-rose-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="オブジェクト消しゴム: タップやなぞるだけで1画丸ごと消去"
          >
            <Eraser className="w-3.5 h-3.5" />
            <span>オブジェクト消しゴム</span>
          </button>

          <button
            type="button"
            onClick={() => setCurrentTool('hand')}
            className={`px-3 py-1.5 rounded-xl font-black text-xs flex items-center gap-1.5 transition-all cursor-pointer ${
              isHandActive
                ? 'bg-indigo-600 text-white shadow-md ring-2 ring-indigo-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="キャンバスの移動・スクロール（またはスペースキー長押し / 指でスワイプ）"
          >
            <Hand className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">移動・パン</span>
          </button>
        </div>

        {/* Colors Palette (Hidden if eraser or hand) */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-slate-400 hidden lg:inline">色:</span>
          <div className="flex items-center gap-1.5 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
            {COLOR_PALETTE.map((c) => {
              const isSelected = currentColor === c.value && currentTool !== 'eraser' && currentTool !== 'hand';
              return (
                <button
                  key={c.value}
                  type="button"
                  onClick={() => {
                    setCurrentColor(c.value);
                    if (currentTool === 'eraser' || currentTool === 'hand') setCurrentTool('pen');
                  }}
                  className={`w-6 h-6 rounded-full transition-all flex items-center justify-center cursor-pointer ${c.bgClass} ${
                    isSelected
                      ? 'ring-2 ring-white scale-110 shadow-md'
                      : 'opacity-75 hover:opacity-100 hover:scale-105'
                  }`}
                  title={`${c.label} (${c.value})`} aria-label={`${c.label} (${c.value})`}
                >
                  {isSelected && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Stroke Width Picker (極細 / 細 / 中 / 太) */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-bold text-slate-400 hidden lg:inline">太さ:</span>
          <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
            {PEN_SIZES.map((s) => {
              const isSelected = currentSize === s.value && currentTool !== 'hand';
              return (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => {
                    setCurrentSize(s.value);
                    if (currentTool === 'hand') setCurrentTool('pen');
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-slate-700 text-white shadow-2xs font-extrabold ring-1 ring-slate-500'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                  title={`${s.label} (${s.value}px)`}
                >
                  <div className={`rounded-full bg-current ${s.dotSize}`} />
                  <span>{s.label}</span>
                </button>
              );
            })}
          </div>
        </div>


        {/* v329: 弱い補正オン/オフ */}
        <div className="shrink-0">
          <button
            type="button"
            id="pen-smoothing-toggle"
            aria-pressed={penSmoothing}
            onClick={() => {
              const next = !penSmoothing;
              setPenSmoothing(next);
              try { localStorage.setItem('pen_weak_smoothing', next ? 'on' : 'off'); } catch {}
            }}
            className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors cursor-pointer active:scale-95 ${
              penSmoothing
                ? 'bg-blue-600/20 text-blue-300 border-blue-500/50'
                : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-slate-200'
            }`}
            title="低倍率で書く時のカクカクを弱く整える（300%以上では効かない）"
          >
            弱い補正 {penSmoothing ? 'ON' : 'OFF'}
          </button>
        </div>

        {/* Clear All Button */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={handleClearAllClick}
            disabled={strokesCount === 0 && !bgImageRef.current}
            className="px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-red-500/20 text-slate-400 hover:text-red-300 border border-slate-700 hover:border-red-500/40 text-xs font-bold transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400 disabled:hover:border-slate-700"
            title="キャンバスを全消去"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">全消去</span>
          </button>
        </div>
      </div>

        </div>
      )}

      {/* v168: floating handle to bring the toolbar back (timer stays readable) */}
      {isToolbarHidden && (
        <button
          type="button"
          id="canvas-toolbar-handle"
          onClick={() => setIsToolbarHidden(false)}
          className="absolute top-2 left-1/2 -translate-x-1/2 z-40 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/85 hover:bg-slate-800 text-slate-200 text-xs font-bold border border-slate-600 shadow-lg backdrop-blur-sm cursor-pointer active:scale-95"
          title="ツールバーを出す"
        >
          <ChevronDown className="w-4 h-4" />
          <span>ツールバー</span>
          {(canvasTimer.isExercise || canvasTimer.running || canvasTimer.alert) && (
            <span data-testid="canvas-exercise-timer-handle" className={`font-mono font-black tabular-nums ${canvasTimer.alert ? 'text-rose-300' : 'text-amber-300'}`}>
              {canvasTimer.text}
            </span>
          )}
        </button>
      )}

      {/* v337: メモ小窓 (見るだけ。見出しをドラッグで移動、×で閉じる) */}
      {isMemoPreviewOpen && memoPreview && (
        <div
          data-testid="memo-preview-window"
          className="absolute z-40 w-[min(340px,72vw)] rounded-2xl bg-slate-900/95 border border-slate-600 shadow-2xl backdrop-blur-sm overflow-hidden"
          style={{
            ...(memoPreviewPos
              ? { left: memoPreviewPos.x, top: memoPreviewPos.y }
              : { right: 12, top: toolbarOverlayHeight + 12 }),
            ...(memoPreviewWidth
              ? { width: `min(${memoPreviewWidth}px, calc(100vw - 24px))` }
              : {}),
          }}
        >
          <div
            className="flex items-center gap-2 px-3 py-2 cursor-grab active:cursor-grabbing touch-none select-none"
            onPointerDown={(e) => {
              const box = e.currentTarget.parentElement?.getBoundingClientRect();
              if (!box) return;
              memoPreviewDragRef.current = { dx: e.clientX - box.left, dy: e.clientY - box.top };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const drag = memoPreviewDragRef.current;
              if (!drag) return;
              setMemoPreviewPos({
                x: Math.max(0, Math.min(window.innerWidth - 120, e.clientX - drag.dx)),
                y: Math.max(0, Math.min(window.innerHeight - 80, e.clientY - drag.dy)),
              });
            }}
            onPointerUp={() => { memoPreviewDragRef.current = null; }}
            onPointerCancel={() => { memoPreviewDragRef.current = null; }}
          >
            <BookOpen className="w-4 h-4 text-amber-300 shrink-0" />
            <span className="text-xs font-black text-slate-100">この問題のメモ</span>
            <span className="text-[10px] font-bold text-slate-400">見るだけ</span>
            <button
              type="button"
              data-testid="memo-preview-close"
              aria-label="メモの窓を閉じる"
              onClick={() => setIsMemoPreviewOpen(false)}
              onPointerDown={(e) => e.stopPropagation()}
              className="ml-auto p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-700 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="bg-white max-h-[65vh] overflow-auto overscroll-contain">
            {memoPreviewImage ? (
              <img src={memoPreviewImage} alt="この問題の手書きメモ" className="w-full h-auto block" draggable={false} />
            ) : (
              <p className="px-4 py-6 text-center text-xs font-bold text-slate-500">メモはまだない</p>
            )}
          </div>
          {/* v341: 右下の角をドラッグで大きさ変更 */}
          <div
            data-testid="memo-preview-resize"
            aria-label="メモの窓の大きさを変える"
            title="ドラッグで大きさを変える"
            className="absolute bottom-0 right-0 w-9 h-9 cursor-nwse-resize touch-none select-none flex items-end justify-end p-1"
            onPointerDown={(e) => {
              const box = e.currentTarget.parentElement?.getBoundingClientRect();
              if (!box) return;
              e.stopPropagation();
              // 左端を固定して右下の角が指についてくるように、位置を左上基準にする
              setMemoPreviewPos({ x: box.left, y: box.top });
              memoPreviewResizeRef.current = {
                pointerId: e.pointerId,
                startX: e.clientX,
                startWidth: box.width,
                startLeft: box.left,
                startTop: box.top,
              };
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
            }}
            onPointerMove={(e) => {
              const drag = memoPreviewResizeRef.current;
              if (!drag || e.pointerId !== drag.pointerId) return;
              const width = clampMemoPreviewWidth(
                drag.startWidth + (e.clientX - drag.startX),
                window.innerWidth,
              );
              setMemoPreviewWidth(width);
              // 右端が画面からはみ出さないよう、必要なら窓ごと左へ寄せる
              setMemoPreviewPos({
                x: Math.max(12, Math.min(drag.startLeft, window.innerWidth - width - 12)),
                y: drag.startTop,
              });
            }}
            onPointerUp={(e) => {
              const drag = memoPreviewResizeRef.current;
              if (!drag || e.pointerId !== drag.pointerId) return;
              memoPreviewResizeRef.current = null;
              const width = clampMemoPreviewWidth(
                drag.startWidth + (e.clientX - drag.startX),
                window.innerWidth,
              );
              setMemoPreviewWidth(width);
              try { localStorage.setItem('memo_preview_width', String(width)); } catch {}
            }}
            onPointerCancel={() => { memoPreviewResizeRef.current = null; }}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M14 6 L6 14 M14 11 L11 14" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" fill="none" />
            </svg>
          </div>
        </div>
      )}

      {/* v169: pen case — stays on the right edge while the toolbar is folded.
          Pen / eraser / colours / sizes only; everything else lives behind the handle. */}
      {isToolbarHidden && (
        <div
          id="canvas-pen-case"
          ref={penCaseRef}
          data-orientation={penCaseHorizontal ? 'horizontal' : 'vertical'}
          className={`absolute z-40 flex ${
            penCaseHorizontal
              ? 'flex-row flex-wrap justify-center max-w-[calc(100%-1rem)]'
              : 'flex-col'
          } items-center gap-1.5 px-1.5 py-2 rounded-2xl bg-slate-900/85 border border-slate-600 shadow-lg backdrop-blur-sm ${
            penCasePos
              ? ''
              : penCaseHorizontal
                ? 'left-1/2 -translate-x-1/2 bottom-2'
                : 'right-2 top-1/2 -translate-y-1/2'
          }`}
          style={penCasePos ? { left: penCasePos.x, top: penCasePos.y } : undefined}
        >
          {/* v170: drag grip — drag to move the pen case.
              v174: orientation toggle sits with the grip. */}
          <div className={penCaseHorizontal ? 'flex flex-col items-center gap-0.5' : 'flex flex-row items-center w-full'}>
            <div
              id="pen-case-grip"
              className="flex-1 flex items-center justify-center py-0.5 px-1 cursor-grab active:cursor-grabbing touch-none text-slate-500 hover:text-slate-300"
              onPointerDown={handlePenCaseGripPointerDown}
              onPointerMove={handlePenCaseGripPointerMove}
              onPointerUp={handlePenCaseGripPointerUp}
              onPointerCancel={handlePenCaseGripPointerUp}
              title="ドラッグでペンケースを移動"
            >
              {penCaseHorizontal ? <GripVertical className="w-4 h-4" /> : <GripHorizontal className="w-4 h-4" />}
            </div>
            <button
              type="button"
              id="pen-case-orient"
              onClick={() => setPenCaseHorizontal((v) => !v)}
              className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700 transition-all cursor-pointer active:scale-95"
              title={penCaseHorizontal ? '縦向きにする' : '横向きにする'}
            >
              {penCaseHorizontal ? <ArrowUpDown className="w-3.5 h-3.5" /> : <ArrowLeftRight className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button
            type="button"
            id="pen-case-pen"
            onClick={() => setCurrentTool('pen')}
            className={`p-2 rounded-xl transition-all cursor-pointer active:scale-95 ${
              currentTool === 'pen'
                ? 'bg-blue-600 text-white shadow-md ring-2 ring-blue-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="通常ペン" aria-label="通常ペン"
          >
            <Pen className="w-4 h-4" />
          </button>
          <button
            type="button"
            id="pen-case-eraser"
            onClick={() => setCurrentTool('eraser')}
            className={`p-2 rounded-xl transition-all cursor-pointer active:scale-95 ${
              currentTool === 'eraser'
                ? 'bg-rose-600 text-white shadow-md ring-2 ring-rose-400/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="オブジェクト消しゴム" aria-label="オブジェクト消しゴム"
          >
            <Eraser className="w-4 h-4" />
          </button>
          {/* v170: lasso + undo/redo also live in the pen case */}
          <button
            type="button"
            id="pen-case-lasso"
            onClick={() => setCurrentTool('lasso')}
            className={`p-2 rounded-xl transition-all cursor-pointer active:scale-95 ${
              currentTool === 'lasso'
                ? 'bg-amber-500 text-slate-950 shadow-md ring-2 ring-amber-300/50'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
            }`}
            title="投げ縄 (選択)" aria-label="投げ縄 (選択)"
          >
            <LassoSelect className="w-4 h-4" />
          </button>
          <button
            type="button"
            id="pen-case-undo"
            onClick={handleUndo}
            disabled={historyCount === 0}
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-all cursor-pointer active:scale-95 disabled:opacity-30 disabled:hover:bg-slate-800 disabled:hover:text-slate-300"
            title="元に戻す" aria-label="元に戻す"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            id="pen-case-redo"
            onClick={handleRedo}
            disabled={redoCount === 0}
            className="p-2 rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-all cursor-pointer active:scale-95 disabled:opacity-30 disabled:hover:bg-slate-800 disabled:hover:text-slate-300"
            title="やり直す" aria-label="やり直す"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <div className={penCaseHorizontal ? 'h-5 w-[1px] bg-slate-600/70 mx-0.5' : 'w-5 h-[1px] bg-slate-600/70 my-0.5'} />
          {COLOR_PALETTE.map((c) => {
            const isSelected = currentColor === c.value && currentTool !== 'eraser' && currentTool !== 'hand';
            return (
              <button
                key={c.value}
                type="button"
                data-pen-case-color={c.value}
                onClick={() => {
                  setCurrentColor(c.value);
                  if (currentTool === 'eraser' || currentTool === 'hand') setCurrentTool('pen');
                }}
                className={`w-6 h-6 rounded-full transition-all flex items-center justify-center cursor-pointer ${c.bgClass} ${
                  isSelected
                    ? 'ring-2 ring-white scale-110 shadow-md'
                    : 'opacity-75 hover:opacity-100 hover:scale-105'
                }`}
                title={`${c.label} (${c.value})`} aria-label={`${c.label} (${c.value})`}
              >
                {isSelected && <div className="w-1.5 h-1.5 bg-white rounded-full" />}
              </button>
            );
          })}
          <div className={penCaseHorizontal ? 'h-5 w-[1px] bg-slate-600/70 mx-0.5' : 'w-5 h-[1px] bg-slate-600/70 my-0.5'} />
          {PEN_SIZES.map((sz) => {
            const isSelected = currentSize === sz.value && currentTool !== 'hand';
            return (
              <button
                key={sz.value}
                type="button"
                data-pen-case-size={sz.value}
                onClick={() => {
                  setCurrentSize(sz.value);
                  if (currentTool === 'hand') setCurrentTool('pen');
                }}
                className={`w-8 h-7 rounded-lg transition-all flex items-center justify-center cursor-pointer ${
                  isSelected
                    ? 'bg-slate-700 text-white shadow-2xs ring-1 ring-slate-500'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
                title={`${sz.label} (${sz.value}px)`} aria-label={`${sz.label} (${sz.value}px)`}
              >
                <div className={`rounded-full bg-current ${sz.dotSize}`} />
              </button>
            );
          })}
          <div className={penCaseHorizontal ? 'h-5 w-[1px] bg-slate-600/70 mx-0.5' : 'w-5 h-[1px] bg-slate-600/70 my-0.5'} />
          <button
            type="button"
            id="pen-case-smoothing"
            aria-pressed={penSmoothing}
            onClick={() => {
              const next = !penSmoothing;
              setPenSmoothing(next);
              try { localStorage.setItem('pen_weak_smoothing', next ? 'on' : 'off'); } catch {}
            }}
            className={`px-1.5 py-1.5 rounded-lg text-[10px] font-extrabold leading-none transition-all cursor-pointer active:scale-95 ${
              penSmoothing
                ? 'bg-blue-600 text-white shadow-md ring-2 ring-blue-400/50'
                : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white'
            }`}
            title="弱い補正: 低倍率で書く時のカクカクを弱く整える（300%以上では効かない）"
            aria-label={`弱い補正 ${penSmoothing ? 'ON' : 'OFF'}`}
          >
            補正
          </button>
          {penPredictionSupported && (
            <button
              type="button"
              id="pen-case-prediction"
              aria-pressed={penPrediction}
              onClick={() => {
                const next = !penPrediction;
                setPenPrediction(next);
                penPredictionRef.current = next;
                if (!next) {
                  predictedPointsRef.current = [];
                  redrawActiveCanvas();
                }
                try { localStorage.setItem('pen_prediction', next ? 'on' : 'off'); } catch {}
              }}
              className={`px-1.5 py-1 rounded-lg text-[10px] font-extrabold leading-tight transition-all cursor-pointer active:scale-95 ${
                penPrediction
                  ? 'bg-blue-600 text-white shadow-md ring-2 ring-blue-400/50'
                  : 'bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white'
              }`}
              title="予測: ペン先の少し先まで仮に描いて追従を良くする（保存される線には入らない）"
              aria-label={`予測 ${penPrediction ? 'ON' : 'OFF'}`}
            >
              <span className="block">予測</span>
              <span className="block">{penPrediction ? 'ON' : 'OFF'}</span>
            </button>
          )}
          <button
            type="button"
            id="pen-case-aistudio"
            onClick={handleCopyImageToAiStudio}
            disabled={strokesCount === 0}
            className="px-1.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[10px] font-extrabold leading-none transition-all cursor-pointer active:scale-95 flex items-center gap-1"
            title="書いたものを画像にしてコピーし、Google AI Studioを開きます（向こうで入力欄を長押し→ペースト）"
            aria-label="画像をコピーしてAI Studioへ"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>AIへ</span>
          </button>
        </div>
      )}

      {/* v330: コピーできない時の逃げ道 */}
      {aiStudioCopyState === 'failed' && aiStudioFallback && (
        <div
          id="canvas-aistudio-fallback"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-slate-900/95 border border-slate-600 shadow-xl text-white text-xs font-bold"
        >
          <span>画像のコピーができなかった</span>
          <a
            href={aiStudioFallback.url}
            download={aiStudioFallback.file.name}
            className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 cursor-pointer"
          >
            画像を保存
          </a>
          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button
              type="button"
              onClick={() => {
                navigator.share({ files: [aiStudioFallback.file] }).catch(() => {});
              }}
              className="px-2.5 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 cursor-pointer flex items-center gap-1"
            >
              <Share2 className="w-3.5 h-3.5" /> 共有
            </button>
          )}
          <button
            type="button"
            onClick={openAiStudioNewChat}
            className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 cursor-pointer"
          >
            AI Studioを開く
          </button>
          <button
            type="button"
            aria-label="閉じる"
            onClick={() => { setAiStudioCopyState('idle'); setAiStudioFallback(null); }}
            className="p-1 rounded-lg text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 3. Main Fullscreen Canvas Area with Three Canvas Layers (v344) */}
      <main 
        ref={containerRef}
        className={`flex-1 w-full h-full relative overflow-hidden bg-white touch-none select-none flex items-center justify-center ${
          isHandActive 
            ? 'cursor-grab active:cursor-grabbing' 
            : currentTool === 'eraser'
              ? 'cursor-crosshair'
              : 'cursor-crosshair'
        }`}
      >
        {/* Layer 1: 完成した線と白紙 */}
        <canvas
          ref={baseCanvasRef}
          className="w-full h-full touch-none block absolute inset-0 pointer-events-none"
          style={{ touchAction: 'none' }}
        />

        {/* Layer 2: 確定した描きかけ (v344: 長い1画の古い区間。触らない) */}
        <canvas
          ref={frozenCanvasRef}
          data-testid="handwriting-frozen-canvas"
          className="w-full h-full touch-none block absolute inset-0 pointer-events-none"
          style={{ touchAction: 'none' }}
        />

        {/* Layer 3: 線の尻尾+予測点 (入力もここで受ける) */}
        <canvas
          ref={activeCanvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onPointerLeave={handlePointerLeave}
          className="w-full h-full touch-none block absolute inset-0 pointer-events-auto"
          style={{ touchAction: 'none' }}
        />

        {/* v333: 画像にする範囲の四角 (複数)。外側を暗くして番号を付ける */}
        {(exportRects.length > 0 || rectDraft) && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none z-10">
            <path
              fillRule="evenodd"
              fill="rgba(2,6,23,0.35)"
              d={`M0 0 H10000 V10000 H0 Z ${[...exportRects, ...(rectDraft ? [rectDraft] : [])]
                .map((r) => {
                  const x = pan.x + r.x * zoom;
                  const y = pan.y + r.y * zoom;
                  return `M${x} ${y} h${r.width * zoom} v${r.height * zoom} h${-r.width * zoom} Z`;
                })
                .join(' ')}`}
            />
            {[...exportRects, ...(rectDraft ? [rectDraft] : [])].map((r, i) => (
              <g key={i}>
                <rect
                  x={pan.x + r.x * zoom}
                  y={pan.y + r.y * zoom}
                  width={r.width * zoom}
                  height={r.height * zoom}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray={rectDraft && i === exportRects.length ? '6 4' : undefined}
                />
                {/* 番号は左上の内側 (四隅の取っ手と重ならないように) */}
                <circle cx={pan.x + r.x * zoom + 13} cy={pan.y + r.y * zoom + 13} r={11} fill="#f59e0b" />
                <text
                  x={pan.x + r.x * zoom + 13}
                  y={pan.y + r.y * zoom + 17}
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={800}
                  fill="#020617"
                >
                  {i + 1}
                </text>
                {/* v339: 範囲を選ぶ間だけ、四隅と辺の真ん中に取っ手 */}
                {isSelectingRect && i < exportRects.length && exportRectHandlePoints(r).map((p) => (
                  <rect
                    key={p.handle}
                    data-testid="export-rect-handle"
                    x={pan.x + p.x * zoom - 7}
                    y={pan.y + p.y * zoom - 7}
                    width={14}
                    height={14}
                    rx={3}
                    fill="#ffffff"
                    stroke="#f59e0b"
                    strokeWidth={2.5}
                  />
                ))}
              </g>
            ))}
          </svg>
        )}
        {exportRects.map((r, i) => (
          <button
            key={i}
            type="button"
            data-testid="export-rect-delete"
            aria-label={`範囲${i + 1}を消す`}
            onClick={() => setExportRects((prev) => prev.filter((_, j) => j !== i))}
            onPointerDown={(e) => e.stopPropagation()}
            // v339: 囲む面 (z-30) より前に出し、右上の取っ手と重ならないよう少し上に置く
            className="absolute z-40 w-7 h-7 rounded-full bg-amber-500 text-slate-950 text-sm font-black flex items-center justify-center shadow cursor-pointer active:scale-95"
            style={{
              left: `${pan.x + (r.x + r.width) * zoom - 14}px`,
              top: `${Math.max(4, pan.y + r.y * zoom - 38)}px`,
            }}
          >
            ×
          </button>
        ))}
        {/* v333/v339: 範囲を選ぶ間だけの面。何もない所は新規の囲み、
            四角の内側は移動、取っ手は大きさ変更 */}
        {isSelectingRect && (
          <div
            data-testid="export-rect-surface"
            className="absolute inset-0 z-30 cursor-crosshair"
            style={{ touchAction: 'none' }}
            onPointerDown={(e) => {
              if (rectDragRef.current) return;
              const box = e.currentTarget.getBoundingClientRect();
              const wx = (e.clientX - box.left - pan.x) / zoom;
              const wy = (e.clientY - box.top - pan.y) / zoom;
              const hit = hitTestExportRects(exportRectsRef.current, { x: wx, y: wy }, 20 / zoom);
              if (hit) {
                rectDragRef.current = {
                  pointerId: e.pointerId,
                  kind: hit.handle ? 'resize' : 'move',
                  index: hit.index,
                  handle: hit.handle,
                  startX: wx,
                  startY: wy,
                  orig: { ...exportRectsRef.current[hit.index] },
                  draft: null,
                };
              } else {
                const draft = { x: wx, y: wy, width: 0, height: 0 };
                rectDragRef.current = {
                  pointerId: e.pointerId,
                  kind: 'new',
                  index: -1,
                  handle: null,
                  startX: wx,
                  startY: wy,
                  orig: null,
                  draft,
                };
                setRectDraft(draft);
              }
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
            }}
            onPointerMove={(e) => {
              const box = e.currentTarget.getBoundingClientRect();
              const wx = (e.clientX - box.left - pan.x) / zoom;
              const wy = (e.clientY - box.top - pan.y) / zoom;
              const drag = rectDragRef.current;
              if (!drag) {
                // 押してない時は、場所に合わせたカーソルにする (マウス用)
                const hit = hitTestExportRects(exportRectsRef.current, { x: wx, y: wy }, 20 / zoom);
                const cursors: Record<string, string> = {
                  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize',
                  n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize',
                };
                e.currentTarget.style.cursor = hit
                  ? (hit.handle ? cursors[hit.handle] : 'move')
                  : 'crosshair';
                return;
              }
              if (e.pointerId !== drag.pointerId) return;
              const dx = wx - drag.startX;
              const dy = wy - drag.startY;
              if (drag.kind === 'new') {
                const draft = {
                  x: Math.min(drag.startX, wx),
                  y: Math.min(drag.startY, wy),
                  width: Math.abs(dx),
                  height: Math.abs(dy),
                };
                drag.draft = draft;
                setRectDraft(draft);
              } else if (drag.orig) {
                const next = drag.kind === 'move'
                  ? moveExportRect(drag.orig, dx, dy)
                  : resizeExportRect(drag.orig, drag.handle!, dx, dy);
                setExportRects((prev) => prev.map((r, j) => (j === drag.index ? next : r)));
              }
            }}
            onPointerUp={(e) => {
              const drag = rectDragRef.current;
              if (!drag || e.pointerId !== drag.pointerId) return;
              rectDragRef.current = null;
              setRectDraft(null);
              const draft = drag.draft;
              if (drag.kind === 'new' && draft
                && draft.width > EXPORT_RECT_MIN_SIZE && draft.height > EXPORT_RECT_MIN_SIZE) {
                setExportRects((prev) => [...prev, draft]);
              }
            }}
            onPointerCancel={(e) => {
              const drag = rectDragRef.current;
              if (!drag || e.pointerId !== drag.pointerId) return;
              // 移動・大きさ変更の途中で途切れたら、元の位置に戻す
              if (drag.kind !== 'new' && drag.orig) {
                const orig = drag.orig;
                setExportRects((prev) => prev.map((r, j) => (j === drag.index ? orig : r)));
              }
              rectDragRef.current = null;
              setRectDraft(null);
            }}
          />
        )}

        {/* 🪢 Lasso Selection Box & Floating Mini-Toolbar */}
        {selectionBox && selectedCount > 0 && (
          <div
            style={{
              position: 'absolute',
              left: `${pan.x + selectionBox.minX * zoom - 8}px`,
              top: `${pan.y + selectionBox.minY * zoom - 8}px`,
              width: `${Math.max(40, (selectionBox.maxX - selectionBox.minX) * zoom + 16)}px`,
              height: `${Math.max(40, (selectionBox.maxY - selectionBox.minY) * zoom + 16)}px`,
              pointerEvents: 'auto',
            }}
            className="border-2 border-dashed border-blue-500 bg-blue-500/10 rounded-2xl cursor-grab active:cursor-grabbing z-20 transition-shadow hover:shadow-lg flex flex-col justify-between p-1.5 select-none"
            onPointerDown={handleSelectionBoxPointerDown}
            onPointerMove={handleSelectionBoxPointerMove}
            onPointerUp={handleSelectionBoxPointerUp}
          >
            {/* Top Floating Action Bar */}
            <div 
              className="absolute -top-11 left-1/2 -translate-x-1/2 bg-slate-900/95 backdrop-blur-md text-white border border-slate-700 rounded-xl px-2.5 py-1 shadow-2xl flex items-center gap-2 z-30 shrink-0 whitespace-nowrap"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <span className="text-[10px] font-extrabold text-blue-300 px-1.5 py-0.5 rounded bg-blue-950/80 border border-blue-800">
                {selectedCount}画 選択中
              </span>

              <div className="h-3 w-px bg-slate-700" />

              <button
                type="button"
                onClick={handleDuplicateSelection}
                className="px-2 py-1 rounded-lg text-xs font-bold text-slate-200 hover:text-white hover:bg-slate-800 transition-colors flex items-center gap-1 cursor-pointer"
                title="複製 (Ctrl+D)"
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" />
                <span>複製</span>
              </button>

              <button
                type="button"
                onClick={handleDeleteSelection}
                className="px-2 py-1 rounded-lg text-xs font-bold text-rose-400 hover:text-rose-300 hover:bg-rose-950/50 transition-colors flex items-center gap-1 cursor-pointer"
                title="削除 (Delete)"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>削除</span>
              </button>

              <button
                type="button"
                onClick={handleClearSelection}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                title="選択解除 (Esc)" aria-label="選択解除 (Esc)"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Bottom drag hint */}
            <div className="self-center bg-slate-900/85 backdrop-blur-xs text-white text-[9px] font-extrabold px-2 py-0.5 rounded-full pointer-events-none opacity-85 mt-auto shadow-xs">
              ドラッグで移動
            </div>
          </div>
        )}

        {/* ⚠️ Legacy Raster Image Notice & Reset */}
        {hasLegacyStaticImage && (
          <div style={{ top: 12 + toolbarOverlayHeight }} className="absolute left-1/2 -translate-x-1/2 z-30 max-w-lg bg-amber-500/95 text-slate-950 font-bold px-3 py-1.5 rounded-xl shadow-lg border border-amber-300 backdrop-blur-xs text-xs flex items-center gap-2.5 animate-fadeIn">
            <span>⚠️ 旧形式（画像固定）のメモです。消しゴムを使うには白紙に切り替えてください。</span>
            <button
              type="button"
              onClick={() => {
                bgImageRef.current = null;
                setHasLegacyStaticImage(false);
                redrawBaseCanvas();
              }}
              className="px-2.5 py-0.5 bg-slate-950 text-white rounded-lg font-extrabold hover:bg-slate-800 text-[11px] shrink-0 cursor-pointer shadow-xs"
            >
              白紙にして新しく書く
            </button>
          </div>
        )}

        {/* 📝 Clean, High-Contrast White Paper Problem Statement Card (Memoized Component) */}
        <MemoizedProblemCard
          topOffsetPx={16 + toolbarOverlayHeight}
          problemInfo={problemInfo}
          problemCardSmoothScale={problemCardSmoothScale}
          isProblemCardOpen={isProblemCardOpen}
          isProblemCardMinimized={isProblemCardMinimized}
          isBreakthroughOpen={isBreakthroughOpen}
          isExplanationOpen={isExplanationOpen}
          showScaleIndicator={showScaleIndicator}
          onUpdateProblemCardScale={handleUpdateProblemCardScale}
          onToggleMinimized={handleToggleCardMinimized}
          onToggleOpen={setIsProblemCardOpen}
          onToggleBreakthrough={handleToggleBreakthrough}
          onToggleExplanation={handleToggleExplanation}
          onCardTouchStart={handleCardTouchStart}
          onCardTouchMove={handleCardTouchMove}
          onCardTouchEnd={handleCardTouchEnd}
          onCardWheel={handleCardWheel}
          onOpenProblemStudio={onOpenProblemStudio ? () => {
            handleCloseModal();
            onOpenProblemStudio();
          } : undefined}
        />

        {/* Floating Re-Open Problem Statement Button */}
        {(problemInfo?.text || problemInfo?.breakthroughPoint || problemInfo?.explanation) && !isProblemCardOpen && (
          <button
            type="button"
            onClick={() => {
              setIsProblemCardOpen(true);
              setIsProblemCardMinimized(false);
            }}
            className="absolute right-4 z-30 px-3 py-1.5 rounded-xl bg-white/95 text-slate-800 hover:bg-blue-50 hover:text-blue-700 font-extrabold text-xs shadow-lg border border-slate-200 flex items-center gap-1.5 transition-all cursor-pointer animate-fadeIn"
            style={{ top: 16 + toolbarOverlayHeight }}
            title="問題文カードを再表示"
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-600" />
            <span>📖 問題文を表示</span>
          </button>
        )}

        {/* Floating Zoom & Fit Controls (Bottom Left) */}
        <div className="absolute bottom-4 left-4 z-20 flex items-center gap-1 bg-slate-900/90 backdrop-blur-md p-1 rounded-xl border border-slate-800 text-white shadow-xl">
          <button
            type="button"
            onClick={handleZoomOut}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="縮小 (-)" aria-label="縮小 (-)"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleResetZoom}
            className="px-2 py-1 text-xs font-mono font-bold text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="100%表示にリセット (0)"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
            title="拡大 (+)" aria-label="拡大 (+)"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>

        {/* Clear All Confirmation Modal */}
        {showClearConfirm && (
          <div className="absolute inset-0 z-40 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 max-w-sm w-full shadow-2xl text-center space-y-4">
              <div className="w-12 h-12 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center mx-auto border border-red-500/30">
                <Trash2 className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black text-white">手書きキャンバスを全消去しますか？</h4>
                <p className="text-xs text-slate-400 font-sans">
                  現在の手書き内容がすべて白紙に戻ります。（※元に戻す Undo で復元可能です）
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClearConfirm(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors cursor-pointer"
                >
                  キャンセル
                </button>
                <button
                  type="button"
                  onClick={executeClearAll}
                  className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-black transition-colors cursor-pointer shadow-md"
                >
                  全消去する
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
