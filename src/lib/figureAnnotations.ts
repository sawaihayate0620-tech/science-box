import type { FilePayload, FigureMask, FigurePin, FigureStroke, MathProblem } from '../types';

/**
 * 図の隠す場所・ピン（理科版 v13）。
 * 相対座標（0-1）で素材（問題）の項目として保存し、既存の保存・同期に乗る。
 * 削除は時刻付きの印で伝わる。旧・端末内保存（localStorage）は読み取って移す。
 */

const LEGACY_PREFIX = 'science_figure_masks_';

const in01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

export function sanitizeFigureMasks(raw: unknown): FigureMask[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const masks = raw
    .filter((m): m is FigureMask => !!m && typeof m === 'object' && typeof (m as FigureMask).id === 'string'
      && in01((m as FigureMask).x) && in01((m as FigureMask).y) && in01((m as FigureMask).w) && in01((m as FigureMask).h))
    .map((m) => ({
      id: m.id, x: m.x, y: m.y, w: m.w, h: m.h,
      ...(m.createdAt ? { createdAt: String(m.createdAt) } : {}),
      ...(m.updatedAt ? { updatedAt: String(m.updatedAt) } : {}),
      ...(m.deletedAt ? { deletedAt: String(m.deletedAt) } : {}),
    }));
  return masks.length ? masks : undefined;
}

export function sanitizeFigurePins(raw: unknown): FigurePin[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const pins = raw
    .filter((m): m is FigurePin => !!m && typeof m === 'object' && typeof (m as FigurePin).id === 'string'
      && in01((m as FigurePin).x) && in01((m as FigurePin).y))
    .map((m) => ({
      id: m.id, x: m.x, y: m.y,
      label: String(m.label || ''), note: String(m.note || ''),
      ...(m.createdAt ? { createdAt: String(m.createdAt) } : {}),
      ...(m.updatedAt ? { updatedAt: String(m.updatedAt) } : {}),
      ...(m.deletedAt ? { deletedAt: String(m.deletedAt) } : {}),
    }));
  return pins.length ? pins : undefined;
}

export const visibleFigureMasks = (masks: FigureMask[] | undefined): FigureMask[] =>
  (masks || []).filter((m) => m && !m.deletedAt);
export const visibleFigurePins = (pins: FigurePin[] | undefined): FigurePin[] =>
  (pins || []).filter((m) => m && !m.deletedAt);

/**
 * 白図への書き込み（v19）。点列は相対座標0-1。
 * 壊れた点はその点だけ落とし、点が残らない画だけ落とす（親素材は残す）。
 * 点数は上限で切り、同期データが際限なく膨らまないようにする。
 */
const MAX_STROKE_POINTS = 2000;
const STROKE_COLORS: readonly string[] = ['black', 'red', 'blue'];

export function sanitizeFigureStrokes(raw: unknown): FigureStroke[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const strokes: FigureStroke[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as FigureStroke;
    if (typeof s.id !== 'string' || !s.id || !Array.isArray(s.points)) continue;
    const points = s.points
      .filter((p) => !!p && typeof p === 'object' && in01(p.x) && in01(p.y))
      .slice(0, MAX_STROKE_POINTS)
      .map((p) => ({ x: p.x, y: p.y }));
    if (!points.length) continue;
    strokes.push({
      id: s.id,
      points,
      ...(STROKE_COLORS.includes(s.color as string) ? { color: s.color } : {}),
      ...(s.createdAt ? { createdAt: String(s.createdAt) } : {}),
      ...(s.updatedAt ? { updatedAt: String(s.updatedAt) } : {}),
      ...(s.deletedAt ? { deletedAt: String(s.deletedAt) } : {}),
    });
  }
  return strokes.length ? strokes : undefined;
}

export const visibleFigureStrokes = (strokes: FigureStroke[] | undefined): FigureStroke[] =>
  (strokes || []).filter((s) => s && !s.deletedAt && Array.isArray(s.points) && s.points.length > 0);

/** 同期合体: 項目ごとに新しい方を残す。削除の印も通常の更新として伝わる。 */
function mergeById<T extends { id: string; updatedAt?: string; createdAt?: string }>(
  a: T[] | undefined, b: T[] | undefined
): T[] | undefined {
  if (!a?.length && !b?.length) return a || b;
  const map = new Map<string, T>();
  for (const item of [...(a || []), ...(b || [])]) {
    if (!item?.id) continue;
    const cur = map.get(item.id);
    if (!cur || (item.updatedAt || item.createdAt || '') >= (cur.updatedAt || cur.createdAt || '')) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
}
export const mergeFigureMasks = (a: FigureMask[] | undefined, b: FigureMask[] | undefined) => mergeById(a, b);
export const mergeFigurePins = (a: FigurePin[] | undefined, b: FigurePin[] | undefined) => mergeById(a, b);
export const mergeFigureStrokes = (a: FigureStroke[] | undefined, b: FigureStroke[] | undefined) => mergeById(a, b);

/**
 * 解説側の図（正解図）の検証。画像データが無い／壊れているものは落として
 * 親問題は残す。null は「消した」としてそのまま通す。
 */
export function sanitizeAnswerFigureFile(raw: unknown): FilePayload | null | undefined {
  if (raw === null) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const f = raw as Record<string, unknown>;
  if (typeof f.data !== 'string' || !f.data.startsWith('data:image/')) return undefined;
  return {
    name: typeof f.name === 'string' && f.name ? f.name : '正解図.jpg',
    mimeType: typeof f.mimeType === 'string' && f.mimeType ? f.mimeType : 'image/jpeg',
    data: f.data,
  };
}

/**
 * 同期合体（正解図）: answerFigureUpdatedAt の新しい方を取る。
 * 消去は「null＋新しい時刻」で伝わり、古い図が復活しない。
 * どちらにも時刻が無い旧データ同士は、図がある方を残す。
 */
export function mergeProblemAnswerFigure(
  local: Pick<MathProblem, 'answerFigureFile' | 'answerFigureUpdatedAt'>,
  cloud: Pick<MathProblem, 'answerFigureFile' | 'answerFigureUpdatedAt'>,
): Pick<MathProblem, 'answerFigureFile' | 'answerFigureUpdatedAt'> {
  const localTime = local.answerFigureUpdatedAt || '';
  const cloudTime = cloud.answerFigureUpdatedAt || '';
  if (localTime || cloudTime) {
    const winner = cloudTime >= localTime ? cloud : local;
    return {
      answerFigureFile: sanitizeAnswerFigureFile(winner.answerFigureFile) ?? null,
      answerFigureUpdatedAt: winner.answerFigureUpdatedAt,
    };
  }
  return {
    answerFigureFile: sanitizeAnswerFigureFile(local.answerFigureFile)
      ?? sanitizeAnswerFigureFile(cloud.answerFigureFile)
      ?? undefined,
    answerFigureUpdatedAt: undefined,
  };
}

/** 白紙出力から戻した写真の検証（v25）。正解図と同じ形。壊れたものは項目だけ落とす。 */
export const sanitizeWhiteOutputPhotoFile = sanitizeAnswerFigureFile;

/** 同期合体（白紙出力の写真）: whiteOutputPhotoUpdatedAt の新しい方。消去も伝わる。 */
export function mergeProblemWhiteOutputPhoto(
  local: Pick<MathProblem, 'whiteOutputPhotoFile' | 'whiteOutputPhotoUpdatedAt'>,
  cloud: Pick<MathProblem, 'whiteOutputPhotoFile' | 'whiteOutputPhotoUpdatedAt'>,
): Pick<MathProblem, 'whiteOutputPhotoFile' | 'whiteOutputPhotoUpdatedAt'> {
  const localTime = local.whiteOutputPhotoUpdatedAt || '';
  const cloudTime = cloud.whiteOutputPhotoUpdatedAt || '';
  if (localTime || cloudTime) {
    const winner = cloudTime >= localTime ? cloud : local;
    return {
      whiteOutputPhotoFile: sanitizeWhiteOutputPhotoFile(winner.whiteOutputPhotoFile) ?? null,
      whiteOutputPhotoUpdatedAt: winner.whiteOutputPhotoUpdatedAt,
    };
  }
  return {
    whiteOutputPhotoFile: sanitizeWhiteOutputPhotoFile(local.whiteOutputPhotoFile)
      ?? sanitizeWhiteOutputPhotoFile(cloud.whiteOutputPhotoFile)
      ?? undefined,
    whiteOutputPhotoUpdatedAt: undefined,
  };
}

/** 旧・端末内保存の隠す場所を読む（移行用。無ければ空）。 */
export function loadLegacyFigureMasks(problemId: string): FigureMask[] {
  try {
    const raw = localStorage.getItem(LEGACY_PREFIX + problemId);
    if (!raw) return [];
    return sanitizeFigureMasks(JSON.parse(raw)) || [];
  } catch {
    return [];
  }
}

export function clearLegacyFigureMasks(problemId: string) {
  try { localStorage.removeItem(LEGACY_PREFIX + problemId); } catch { /* 移行済み扱い */ }
}
