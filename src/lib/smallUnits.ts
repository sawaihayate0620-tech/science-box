import type { MathProblem, SmallUnit, SmallUnitDirection, SmallUnitStatus, SubjectPayload } from '../types';
import { sanitizeSubjectPayload } from './subjectPayload';

export function createSmallUnit(parentProblemId: string, prompt: string, answer: string, trap: string, subjectPayload?: SubjectPayload, direction?: SmallUnitDirection): SmallUnit {
  const now = new Date().toISOString();
  return {
    id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    parentProblemId,
    prompt: prompt.trim(),
    answer: answer.trim(),
    trap: trap.trim(),
    status: 'unseen',
    ...(direction ? { direction } : {}),
    ...(sanitizeSubjectPayload(subjectPayload) ? { subjectPayload: sanitizeSubjectPayload(subjectPayload) } : {}),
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

export function setSmallUnitSubjectPayload(units: SmallUnit[] | undefined, id: string, subjectPayload: SubjectPayload | undefined): SmallUnit[] {
  const now = new Date().toISOString();
  const clean = sanitizeSubjectPayload(subjectPayload);
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const { subjectPayload: _old, ...rest } = u;
    return { ...rest, ...(clean ? { subjectPayload: clean } : {}), updatedAt: now };
  });
}

export function setSmallUnitDirection(units: SmallUnit[] | undefined, id: string, direction: SmallUnitDirection | undefined): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const { direction: _old, ...rest } = u;
    return { ...rest, ...(direction ? { direction } : {}), updatedAt: now };
  });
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
      ...(['forward','reverse','both'].includes(u.direction as string) ? { direction: u.direction } : {}),
      ...(sanitizeSubjectPayload(u.subjectPayload) ? { subjectPayload: sanitizeSubjectPayload(u.subjectPayload) } : {}),
      createdAt: String(u.createdAt || new Date().toISOString()),
      updatedAt: String(u.updatedAt || u.createdAt || new Date().toISOString()),
      ...(u.deletedAt ? { deletedAt: String(u.deletedAt) } : {}),
    }));
  return units.length ? units : undefined;
}

export interface SmallUnitReviewEntry {
  problemId: string;
  unit: SmallUnit;
  /** 化学の双方向めくり。both の単位は forward / reverse の2件として出る。方向なし旧単位は undefined */
  direction?: 'forward' | 'reverse';
}

const REVIEW_STATUS_ORDER: Partial<Record<SmallUnitStatus, number>> = {
  impossible: 0,
  vague: 1,
  unseen: 2,
};

/**
 * 「今日の復習」先頭に出す小さい単位の選出（純関数）。
 * 期限・間隔・自己評価は持たない。status だけで並べる:
 * impossible → vague → unseen（ok は出さない）、同 status 内は
 * updatedAt の古い順。既定の上限は10件。
 */
export function selectSmallUnitsForReview(
  problems: readonly Pick<MathProblem, 'id' | 'smallUnits'>[],
  limit = 10
): SmallUnitReviewEntry[] {
  const entries: SmallUnitReviewEntry[] = [];
  for (const problem of problems) {
    for (const unit of visibleSmallUnits(problem.smallUnits)) {
      if (REVIEW_STATUS_ORDER[unit.status] === undefined) continue;
      if (unit.direction === 'both') {
        entries.push({ problemId: problem.id, unit, direction: 'forward' });
        entries.push({ problemId: problem.id, unit, direction: 'reverse' });
      } else if (unit.direction === 'forward' || unit.direction === 'reverse') {
        entries.push({ problemId: problem.id, unit, direction: unit.direction });
      } else {
        entries.push({ problemId: problem.id, unit });
      }
    }
  }
  entries.sort((a, b) => {
    const byStatus = REVIEW_STATUS_ORDER[a.unit.status]! - REVIEW_STATUS_ORDER[b.unit.status]!;
    if (byStatus !== 0) return byStatus;
    const byUpdated = (a.unit.updatedAt || '').localeCompare(b.unit.updatedAt || '');
    if (byUpdated !== 0) return byUpdated;
    const byCreated = (a.unit.createdAt || '').localeCompare(b.unit.createdAt || '');
    if (byCreated !== 0) return byCreated;
    const byId = a.unit.id.localeCompare(b.unit.id);
    if (byId !== 0) return byId;
    return (a.direction || '').localeCompare(b.direction || '');
  });
  return entries.slice(0, Math.max(0, limit));
}
