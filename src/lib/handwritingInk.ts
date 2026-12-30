/**
 * v344: Apple Pencil の追従改善で使う純粋関数。
 *
 * 予測点は「描きかけの先端を仮に描く」ためだけに使い、保存する点列には
 * 絶対に入れない。ここでは予測点の上限・方向転換時の切り詰めと、
 * 長い1画でも描き直す尻尾が増え続けないための境界計算だけを行う。
 * 線の形・補正の強さ・筆圧の扱いは従来通り。
 */

export interface InkPoint {
  x: number;
  y: number;
  pressure: number;
}

export interface RawPointerSample {
  clientX: number;
  clientY: number;
  pressure?: number;
  timeStamp?: number;
}

export const PREDICTED_MAX_POINTS = 3;
export const PREDICTED_MAX_DISTANCE_PX = 24;
export const PREDICTED_MAX_TIME_MS = 16;
export const INK_TAIL_LENGTH_PX = 16;
// v345: 中心線と半径の両方をならす窓 (各約4.5px) と曲線の接線に必要な文脈
export const INK_CONTEXT_LENGTH_PX = 14;
export const SMOOTH_PEN_MIN_WIDTH_PX = 1.15;
export const SMOOTH_PEN_MAX_SHIFT_PX = 1.5;

/** 筆圧が取れない入力では 0.5 に寄せ、範囲外は 0.05〜1.0 に収める。 */
export function getInkPointPressure(p: InkPoint | undefined): number {
  if (!p) return 0.5;
  const pr = p.pressure;
  if (pr === undefined || pr === null || Number.isNaN(pr) || pr <= 0) return 0.5;
  return Math.min(1.0, Math.max(0.05, pr));
}

/**
 * 取り込み時の点の扱い (v174 の決まりを維持)。
 * 位置は生のまま保存し、筆圧だけ固定係数でならす。
 * 近すぎる点は、筆圧が大きく変わっていない限り間引く。
 */
export function smoothCapturedInkPoint(
  lastPt: InkPoint,
  rawPt: InkPoint,
  zoom: number,
): InkPoint | null {
  const dx = rawPt.x - lastPt.x;
  const dy = rawPt.y - lastPt.y;
  const dist = Math.hypot(dx, dy);
  const minDistanceSq = 0.36 / (zoom * zoom);
  const rawPressure = getInkPointPressure(rawPt);
  if (dist * dist < minDistanceSq && Math.abs(rawPressure - getInkPointPressure(lastPt)) < 0.05) {
    return null;
  }
  const smoothedPressure =
    getInkPointPressure(lastPt) + 0.5 * (rawPressure - getInkPointPressure(lastPt));
  return {
    x: rawPt.x,
    y: rawPt.y,
    pressure: smoothedPressure,
  };
}

/** 長い一歩を直線で割って、描画と太さの変化を滑らかにする。 */
export function densifyInkStep(lastPt: InkPoint, pt: InkPoint): InkPoint[] {
  const dist = Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y);
  const MAX_STEP = 7;
  if (dist <= MAX_STEP) return [pt];
  const steps = Math.min(6, Math.ceil(dist / MAX_STEP));
  const out: InkPoint[] = [];
  const lastPressure = getInkPointPressure(lastPt);
  const ptPressure = getInkPointPressure(pt);
  for (let s = 1; s <= steps; s++) {
    const t = s / steps;
    out.push({
      x: lastPt.x + (pt.x - lastPt.x) * t,
      y: lastPt.y + (pt.y - lastPt.y) * t,
      pressure: lastPressure + (ptPressure - lastPressure) * t,
    });
  }
  return out;
}

/**
 * 実点を点列へ追加する。pointermove の細かい点も pointerup の最終点も
 * 同じ経路を通すことで、速く払った線の先端を取りこぼさない。
 * 追加された点だけを返す (何も追加されなければ空配列)。
 */
export function appendCapturedInkSample(
  points: InkPoint[],
  rawPt: InkPoint,
  zoom: number,
): InkPoint[] {
  if (points.length === 0) {
    const first = { ...rawPt, pressure: getInkPointPressure(rawPt) };
    points.push(first);
    return [first];
  }
  const lastPt = points[points.length - 1];
  const smoothedPt = smoothCapturedInkPoint(lastPt, rawPt, zoom);
  if (!smoothedPt) return [];
  const added = densifyInkStep(lastPt, smoothedPt);
  points.push(...added);
  return added;
}

/** この環境で PointerEvent.getPredictedEvents() が使えるか。 */
export function isPredictedEventsSupported(
  prototype?: { getPredictedEvents?: unknown } | null,
): boolean {
  try {
    const proto =
      prototype ??
      (typeof PointerEvent !== 'undefined'
        ? (PointerEvent.prototype as { getPredictedEvents?: unknown })
        : null);
    return !!proto && typeof proto.getPredictedEvents === 'function';
  } catch {
    return false;
  }
}

type PointerEventLike = {
  getCoalescedEvents?: () => unknown;
  getPredictedEvents?: () => unknown;
};

/**
 * 細かい実点を取り出す。空配列が返る環境では主イベントへ戻す
 * (空のまま扱うと、その move の点が丸ごと消えてしまう)。
 */
export function getCoalescedSamples<T extends RawPointerSample>(
  event: PointerEventLike | null | undefined,
  fallback: T,
): RawPointerSample[] {
  try {
    if (event && typeof event.getCoalescedEvents === 'function') {
      const samples = event.getCoalescedEvents();
      if (Array.isArray(samples) && samples.length > 0) {
        return samples as RawPointerSample[];
      }
    }
  } catch {
    // 非対応・例外時は主イベントだけを使う
  }
  return [fallback];
}

/** 予測点を取り出す。非対応・例外時は空配列 (従来通りの描画になる)。 */
export function getPredictedSamples(
  event: PointerEventLike | null | undefined,
): RawPointerSample[] {
  try {
    if (event && typeof event.getPredictedEvents === 'function') {
      const samples = event.getPredictedEvents();
      if (Array.isArray(samples)) return samples as RawPointerSample[];
    }
  } catch {
    // 予測が取れなくても実点の描画は止めない
  }
  return [];
}

export interface FilterPredictedPointsOptions {
  /** 保存済みの実点 (ワールド座標)。ここは書き換えない */
  realPoints: InkPoint[];
  predictedSamples: RawPointerSample[];
  rectLeft: number;
  rectTop: number;
  pan: { x: number; y: number };
  zoom: number;
  eventTimeStamp?: number;
}

/**
 * 予測点を仮描き用に絞る。
 * - 最大3点、実点から画面上24px、約16ms先まで
 * - 急な方向転換では短く切り、逆向きの予測は出さない
 *   (7やLの角で線が先に飛び出すのを防ぐ)
 * 返す点は描画専用で、保存・書き出し・undo には入らない。
 */
export function filterPredictedPoints(options: FilterPredictedPointsOptions): InkPoint[] {
  const { realPoints, predictedSamples, rectLeft, rectTop, pan, zoom, eventTimeStamp } = options;
  if (realPoints.length === 0 || predictedSamples.length === 0 || zoom <= 0) return [];

  const lastReal = realPoints[realPoints.length - 1];
  const lastScreen = {
    x: pan.x + lastReal.x * zoom,
    y: pan.y + lastReal.y * zoom,
  };

  // 直近の実点の向き (画面上で2px以上進んだ区間だけを見る)
  let recentDir: { x: number; y: number } | null = null;
  for (let i = realPoints.length - 1; i > 0; i--) {
    const dx = (realPoints[i].x - realPoints[i - 1].x) * zoom;
    const dy = (realPoints[i].y - realPoints[i - 1].y) * zoom;
    const len = Math.hypot(dx, dy);
    if (len >= 2) {
      recentDir = { x: dx / len, y: dy / len };
      break;
    }
  }

  const first = predictedSamples[0];
  const firstDx = first.clientX - rectLeft - lastScreen.x;
  const firstDy = first.clientY - rectTop - lastScreen.y;
  const firstLen = Math.hypot(firstDx, firstDy);
  if (firstLen < 0.5) return [];

  let maxDistance = PREDICTED_MAX_DISTANCE_PX;
  if (!recentDir) {
    // 書き始めで向きがまだ決まっていない時は短くする
    maxDistance = 8;
  } else {
    const cos = (recentDir.x * firstDx + recentDir.y * firstDy) / firstLen;
    if (cos < 0) return [];
    if (cos < 0.5) maxDistance = 8;
    else if (cos < 0.866) maxDistance = 16;
  }

  const out: InkPoint[] = [];
  let prevScreen = lastScreen;
  let prevPressure = getInkPointPressure(lastReal);
  let travelled = 0;

  for (const sample of predictedSamples) {
    if (out.length >= PREDICTED_MAX_POINTS) break;
    if (
      typeof sample.timeStamp === 'number' &&
      typeof eventTimeStamp === 'number' &&
      Number.isFinite(sample.timeStamp) &&
      Number.isFinite(eventTimeStamp)
    ) {
      const dt = sample.timeStamp - eventTimeStamp;
      if (dt <= 0) continue;
      if (dt > PREDICTED_MAX_TIME_MS) break;
    }

    const screen = { x: sample.clientX - rectLeft, y: sample.clientY - rectTop };
    const segLen = Math.hypot(screen.x - prevScreen.x, screen.y - prevScreen.y);
    if (segLen < 0.01) continue;

    const pressure =
      sample.pressure === undefined ||
      sample.pressure === null ||
      Number.isNaN(sample.pressure) ||
      sample.pressure <= 0
        ? prevPressure
        : Math.min(1.0, Math.max(0.05, sample.pressure));

    if (travelled + segLen > maxDistance) {
      const t = (maxDistance - travelled) / segLen;
      if (t > 0) {
        const clippedScreen = {
          x: prevScreen.x + (screen.x - prevScreen.x) * t,
          y: prevScreen.y + (screen.y - prevScreen.y) * t,
        };
        out.push({
          x: (clippedScreen.x - pan.x) / zoom,
          y: (clippedScreen.y - pan.y) / zoom,
          pressure: prevPressure + (pressure - prevPressure) * t,
        });
      }
      break;
    }

    out.push({
      x: (screen.x - pan.x) / zoom,
      y: (screen.y - pan.y) / zoom,
      pressure,
    });
    travelled += segLen;
    prevScreen = screen;
    prevPressure = pressure;
  }

  return out;
}

/**
 * 描き直す尻尾の開始点。先端から画面上で約16px分だけを尻尾にし、
 * それより古い区間は確定層へ移して触らない。長い1画でも尻尾の
 * 区間数が増え続けないための境界。
 */
export function findInkTailStartIndex(
  points: InkPoint[],
  zoom: number,
  tailLengthPx: number = INK_TAIL_LENGTH_PX,
): number {
  if (points.length < 2 || zoom <= 0) return 0;
  let travelled = 0;
  for (let i = points.length - 2; i >= 0; i--) {
    travelled += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y) * zoom;
    if (travelled >= tailLengthPx) return i;
  }
  return 0;
}

/** 補正の窓に必要な手前の文脈を含めた描画開始点。 */
export function findInkContextStartIndex(
  points: InkPoint[],
  drawStartIndex: number,
  zoom: number,
  contextLengthPx: number = INK_CONTEXT_LENGTH_PX,
): number {
  if (drawStartIndex <= 0 || zoom <= 0) return 0;
  let travelled = 0;
  for (let i = drawStartIndex - 1; i >= 0; i--) {
    travelled += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y) * zoom;
    if (travelled >= contextLengthPx) return i;
  }
  return 0;
}

/** 補正の窓に必要な先の文脈を含めた描画終了点。 */
export function findInkContextEndIndex(
  points: InkPoint[],
  drawEndIndex: number,
  zoom: number,
  contextLengthPx: number = INK_CONTEXT_LENGTH_PX,
): number {
  const lastIndex = points.length - 1;
  if (drawEndIndex >= lastIndex || zoom <= 0) return lastIndex;
  let travelled = 0;
  for (let i = drawEndIndex; i < lastIndex; i++) {
    travelled += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y) * zoom;
    if (travelled >= contextLengthPx) return i + 1;
  }
  return lastIndex;
}

export interface SmoothPenCenterPoint extends InkPoint {
  /** 元の点列で何番目の区間に属するか (尻尾だけ描く時の切り分け用) */
  sourceIndex: number;
  /** 鋭い角。曲線化せず中心線がそのまま通る */
  corner?: boolean;
}

export interface SmoothPenRibbonSample {
  x: number;
  y: number;
  radius: number;
  /** このサンプルから次へ進む区間が属する元の区間番号 */
  sourceIndex: number;
  /** 鋭い角の点 (輪郭の継ぎ目を丸で埋める) */
  corner?: boolean;
}

/**
 * v345: 補正ON時の線の太さ (ワールド座標)。
 * 従来の筆圧式を保ちつつ、細いペンが低倍率で画面上1px未満に
 * ならないよう下限を付ける。下限は画面上のpxで決まるので、
 * 倍率が上がるほどワールド座標では小さくなり、太いペンや
 * 高倍率では従来の太さがそのまま勝つ。極細は細より細いまま残す。
 */
export function getSmoothPenWidth(baseSize: number, pressure: number, zoom: number): number {
  const legacy = Math.max(0.35, baseSize * (0.5 + Math.min(1, Math.max(0.05, pressure))));
  if (zoom <= 0) return legacy;
  const floorPx = Math.min(SMOOTH_PEN_MIN_WIDTH_PX, Math.max(0.85, baseSize * 1.25));
  return Math.max(legacy, floorPx / zoom);
}

/**
 * v345: ならし済み中心線から、半径が連続的に変わる輪郭用の
 * サンプル列を作る。中心線は Catmull-Rom 系の三次ベジェでつなぎ
 * (鋭い角と端点では直線にして角を残す)、半径は経路に沿って
 * 約4.5pxの窓でならしてから太さ下限を掛け直す。
 * 過去に無補正の輪郭で震えが縁に出たため、中心線・半径の
 * 両方をならした点列だけをここへ渡すこと。
 */
export function buildSmoothPenRibbonSamples(
  points: SmoothPenCenterPoint[],
  baseSize: number,
  zoom: number,
): SmoothPenRibbonSample[] {
  if (points.length === 0) return [];
  const safeZoom = Math.max(0.3, zoom);

  // 半径: 筆圧由来の太さを経路距離の窓でならす
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  }
  const radiusWindow = 4.5 / safeZoom;
  const widths = points.map((pt, i) => {
    let wSum = 0;
    let widthSum = 0;
    for (let j = i; j >= 0 && cum[i] - cum[j] <= radiusWindow; j--) {
      const w = 1 - (cum[i] - cum[j]) / (radiusWindow + 0.001);
      widthSum += getSmoothPenWidth(baseSize, getInkPointPressure(points[j]), zoom) * w;
      wSum += w;
    }
    for (let j = i + 1; j < points.length && cum[j] - cum[i] <= radiusWindow; j++) {
      const w = 1 - (cum[j] - cum[i]) / (radiusWindow + 0.001);
      widthSum += getSmoothPenWidth(baseSize, getInkPointPressure(points[j]), zoom) * w;
      wSum += w;
    }
    const averaged = wSum > 0 ? widthSum / wSum : getSmoothPenWidth(baseSize, getInkPointPressure(pt), zoom);
    const own = getSmoothPenWidth(baseSize, getInkPointPressure(pt), zoom);
    const floorPx = Math.min(SMOOTH_PEN_MIN_WIDTH_PX, Math.max(0.85, baseSize * 1.25));
    // ならしで太さ下限を割らないよう、最後に下限で止める
    return Math.max(floorPx / safeZoom, own + 0.85 * (averaged - own));
  });
  const radii = widths.map((w) => w / 2);

  if (points.length === 1) {
    return [{ x: points[0].x, y: points[0].y, radius: radii[0], sourceIndex: points[0].sourceIndex, corner: points[0].corner }];
  }

  const samples: SmoothPenRibbonSample[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p3 = points[i + 1];
    const segLen = Math.hypot(p3.x - p0.x, p3.y - p0.y);
    // v346: 画面上約2px間隔まで割る。輪郭を一つの形として塗るので
    // 0.5px間隔は不要で、開く・移動・拡大の描き直しが重くなるだけだった
    const parts = Math.min(8, Math.max(1, Math.ceil((segLen * safeZoom) / 2)));
    const straight = p0.corner || p3.corner || points.length === 2;
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 2)];
    const c1 = straight
      ? { x: p0.x + (p3.x - p0.x) / 3, y: p0.y + (p3.y - p0.y) / 3 }
      : { x: p0.x + (p3.x - prev.x) / 6, y: p0.y + (p3.y - prev.y) / 6 };
    const c2 = straight
      ? { x: p3.x - (p3.x - p0.x) / 3, y: p3.y - (p3.y - p0.y) / 3 }
      : { x: p3.x - (next.x - p0.x) / 6, y: p3.y - (next.y - p0.y) / 6 };
    for (let k = 0; k < parts; k++) {
      const t = k / parts;
      const mt = 1 - t;
      samples.push({
        x: mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x,
        y: mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y,
        radius: radii[i] + (radii[i + 1] - radii[i]) * t,
        sourceIndex: p0.sourceIndex,
        corner: k === 0 ? p0.corner : false,
      });
    }
  }
  const last = points[points.length - 1];
  samples.push({
    x: last.x,
    y: last.y,
    radius: radii[radii.length - 1],
    sourceIndex: last.sourceIndex,
    corner: last.corner,
  });
  return samples;
}

/**
 * 区間の太さ。両端だけでなく近くの筆圧も平均して、筆圧の段差が
 * 線の縁の刻みにならないようにする (従来の計算をそのまま移した)。
 */
export function getInkRenderSegmentWidth(
  points: InkPoint[],
  segIndex: number,
  baseSize: number,
  extraWindow: number = 0,
): number {
  let sum = 0;
  let count = 0;
  for (let j = segIndex - 1 - extraWindow; j <= segIndex + 2 + extraWindow; j++) {
    if (j >= 0 && j < points.length) {
      sum += getInkPointPressure(points[j]);
      count++;
    }
  }
  const avgP = count > 0 ? sum / count : 0.5;
  return Math.max(0.35, baseSize * (0.5 + 1.0 * avgP));
}
