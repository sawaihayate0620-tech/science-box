import type { GuidanceStep, MathProblem, SmallUnit } from '../types';
import { visibleSmallUnits } from './smallUnits';

/**
 * 大問の誘導・設問連鎖（v24）。
 * 親素材が (1)→(2)→(3) の順序と条件変化を持ち、小さい単位へ結ぶ。
 * 旧素材（連鎖なし）は単位の guidanceOrder から順序だけ読める。
 */

export function sanitizeGuidanceChain(raw: unknown): GuidanceStep[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: GuidanceStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Partial<GuidanceStep>;
    if (typeof s.id !== 'string' || !s.id || seen.has(s.id)) continue;
    if (typeof s.order !== 'number' || !Number.isFinite(s.order) || s.order < 1) continue;
    const label = typeof s.label === 'string' ? s.label.trim().slice(0, 40) : '';
    if (!label && !s.unitId) continue;
    seen.add(s.id);
    out.push({
      id: s.id,
      order: Math.floor(s.order),
      label: label || `(${Math.floor(s.order)})`,
      ...(typeof s.conditionChange === 'string' && s.conditionChange.trim()
        ? { conditionChange: s.conditionChange.trim().slice(0, 120) } : {}),
      ...(typeof s.unitId === 'string' && s.unitId ? { unitId: s.unitId } : {}),
      ...(typeof s.updatedAt === 'string' && s.updatedAt ? { updatedAt: s.updatedAt } : {}),
      ...(typeof s.deletedAt === 'string' && s.deletedAt ? { deletedAt: s.deletedAt } : {}),
    });
    if (out.length >= 30) break;
  }
  out.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return out.length ? out : undefined;
}

export function visibleGuidanceChain(problem: Pick<MathProblem, 'guidanceChain'>): GuidanceStep[] {
  return (sanitizeGuidanceChain(problem.guidanceChain) || []).filter((s) => !s.deletedAt);
}

/** 連鎖が無い旧素材は、単位の guidanceOrder から順序だけ組み立てる。 */
export function effectiveGuidanceChain(
  problem: Pick<MathProblem, 'guidanceChain' | 'smallUnits'>,
): GuidanceStep[] {
  const chain = visibleGuidanceChain(problem);
  if (chain.length) return chain;
  return visibleSmallUnits(problem.smallUnits)
    .filter((u) => typeof u.guidanceOrder === 'number' && u.guidanceOrder >= 1)
    .sort((a, b) => (a.guidanceOrder || 0) - (b.guidanceOrder || 0))
    .map((u) => ({
      id: `step_${u.id}`,
      order: u.guidanceOrder as number,
      label: `(${u.guidanceOrder})`,
      ...(u.conditionChange ? { conditionChange: u.conditionChange } : {}),
      unitId: u.id,
    }));
}

export function guidanceStepForUnit(
  problem: Pick<MathProblem, 'guidanceChain' | 'smallUnits'>,
  unit: Pick<SmallUnit, 'id' | 'guidanceOrder' | 'conditionChange'>,
): GuidanceStep | undefined {
  const chain = effectiveGuidanceChain(problem);
  return chain.find((s) => s.unitId === unit.id)
    || (unit.guidanceOrder ? chain.find((s) => s.order === unit.guidanceOrder) : undefined)
    || (unit.guidanceOrder
      ? {
          id: `step_${unit.id}`,
          order: unit.guidanceOrder,
          label: `(${unit.guidanceOrder})`,
          ...(unit.conditionChange ? { conditionChange: unit.conditionChange } : {}),
          unitId: unit.id,
        }
      : undefined);
}

/** 直前の設問（無理の時に戻る先）。無ければ undefined（親の図へ戻る）。 */
export function previousGuidanceStep(
  problem: Pick<MathProblem, 'guidanceChain' | 'smallUnits'>,
  unit: Pick<SmallUnit, 'id' | 'guidanceOrder' | 'conditionChange'>,
): { step: GuidanceStep; unit?: SmallUnit } | undefined {
  const chain = effectiveGuidanceChain(problem);
  const current = guidanceStepForUnit(problem, unit);
  if (!current) return undefined;
  const prev = [...chain].filter((s) => s.order < current.order)
    .sort((a, b) => b.order - a.order)[0];
  if (!prev) return undefined;
  const prevUnit = prev.unitId
    ? visibleSmallUnits(problem.smallUnits).find((u) => u.id === prev.unitId)
    : visibleSmallUnits(problem.smallUnits).find((u) => u.guidanceOrder === prev.order);
  return { step: prev, ...(prevUnit ? { unit: prevUnit } : {}) };
}

/**
 * 同期合体: 段ごとに新しい方（削除印含む）を残す。
 * 全消しは guidanceChainUpdatedAt が新しい側で伝わるよう、呼び出し側で時刻を比べる。
 */
export function mergeGuidanceChain(
  a: GuidanceStep[] | undefined,
  b: GuidanceStep[] | undefined,
): GuidanceStep[] | undefined {
  const map = new Map<string, GuidanceStep>();
  for (const step of [...(sanitizeGuidanceChain(a) || []), ...(sanitizeGuidanceChain(b) || [])]) {
    const cur = map.get(step.id);
    if (!cur || (step.updatedAt || step.deletedAt || '') >= (cur.updatedAt || cur.deletedAt || '')) {
      map.set(step.id, step);
    }
  }
  const out = Array.from(map.values()).sort((x, y) => x.order - y.order || x.id.localeCompare(y.id));
  return out.length ? out : undefined;
}
