import type { SmallUnit, SmallUnitStatus } from '../types';

export function createSmallUnit(parentProblemId: string, prompt: string, answer: string, trap: string): SmallUnit {
  const now = new Date().toISOString();
  return {
    id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    parentProblemId,
    prompt: prompt.trim(),
    answer: answer.trim(),
    trap: trap.trim(),
    status: 'unseen',
    createdAt: now,
    updatedAt: now,
  };
}

export function visibleSmallUnits(units: SmallUnit[] | undefined): SmallUnit[] {
  return (units || []).filter((u) => u && !u.deletedAt);
}

export function setSmallUnitStatus(units: SmallUnit[] | undefined, id: string, status: SmallUnitStatus): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => (u.id === id ? { ...u, status, updatedAt: now } : u));
}

export function deleteSmallUnit(units: SmallUnit[] | undefined, id: string): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => (u.id === id ? { ...u, deletedAt: now, updatedAt: now } : u));
}

/** 同期合体: 子ごとに新しい方を残す。削除の印も通常の更新として伝わる。 */
export function mergeSmallUnits(a: SmallUnit[] | undefined, b: SmallUnit[] | undefined): SmallUnit[] | undefined {
  if (!a?.length && !b?.length) return a || b;
  const map = new Map<string, SmallUnit>();
  for (const u of [...(a || []), ...(b || [])]) {
    if (!u?.id) continue;
    const cur = map.get(u.id);
    if (!cur || (u.updatedAt || '') >= (cur.updatedAt || '')) map.set(u.id, u);
  }
  return Array.from(map.values()).sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || ''));
}

export function sanitizeSmallUnits(raw: unknown, parentProblemId: string): SmallUnit[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const units = raw.filter((u): u is SmallUnit => !!u && typeof u === 'object' && typeof (u as SmallUnit).id === 'string')
    .map((u) => ({
      id: u.id,
      parentProblemId,
      prompt: String(u.prompt || ''),
      answer: String(u.answer || ''),
      trap: String(u.trap || ''),
      status: (['unseen','ok','vague','impossible'].includes(u.status) ? u.status : 'unseen') as SmallUnitStatus,
      createdAt: String(u.createdAt || new Date().toISOString()),
      updatedAt: String(u.updatedAt || u.createdAt || new Date().toISOString()),
      ...(u.deletedAt ? { deletedAt: String(u.deletedAt) } : {}),
    }));
  return units.length ? units : undefined;
}
