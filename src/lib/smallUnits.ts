import type {
  MathProblem, ScienceSubject, SmallUnit, SmallUnitDirection, SmallUnitKind, SmallUnitStatus, SubjectPayload,
} from '../types';
import { isScienceSubject, sanitizeSubjectPayload, subjectFromFields } from './subjectPayload';
import { parseProblemFields } from './tagUtils';

/** 科目ごとの小さい単位の種類と、今日の分で出す問い文（v14）。 */
export interface SmallUnitKindDef {
  value: SmallUnitKind;
  label: string;
  question: string;
}

export const SMALL_UNIT_KINDS: Record<ScienceSubject, SmallUnitKindDef[]> = {
  '化学': [
    { value: 'reaction', label: '反応', question: 'この条件で何ができる？' },
    { value: 'calculation', label: '計算', question: '量・単位・限界はどこで決まる？' },
  ],
  '生物': [
    { value: 'part', label: '部位', question: 'この部位はどこで、働きは？' },
    { value: 'experiment', label: '実験差', question: '対照と比べて何が違い、なぜ？' },
    { value: 'discourse', label: '論述', question: '論述に入れるキーワードは？' },
  ],
  '物理': [
    { value: 'modeling', label: 'モデル化', question: '最初に何を置き、どの向きに取る？' },
    { value: 'law-condition', label: '法則条件', question: 'この法則が使える条件は？崩れるのはいつ？' },
  ],
  '地学': [
    { value: 'reading-start', label: '読み始め', question: 'どこから読む？' },
    { value: 'axis-trap', label: '軸の罠', question: '軸・凡例の罠はどこ？' },
  ],
};

const ALL_KINDS = Object.values(SMALL_UNIT_KINDS).flat();

export function isSmallUnitKind(value: unknown): value is SmallUnitKind {
  return typeof value === 'string' && ALL_KINDS.some((k) => k.value === value);
}

export function smallUnitKindDef(kind: SmallUnitKind | undefined): SmallUnitKindDef | undefined {
  return ALL_KINDS.find((k) => k.value === kind);
}

/** 科目に合う種類だけ通す。科目不明なら既知の種類はそのまま、科目と食い違う種類は落とす。 */
export function sanitizeSmallUnitKind(
  kind: unknown,
  subject: ScienceSubject | undefined,
): SmallUnitKind | undefined {
  if (!isSmallUnitKind(kind)) return undefined;
  if (subject && !SMALL_UNIT_KINDS[subject].some((k) => k.value === kind)) return undefined;
  return kind;
}

/**
 * 単位の科目。明示の subject → subjectPayload.subject → 親の科目（引数）の順。
 * 旧単位（subject 無し）でも親から読める。どれも無ければ undefined。
 */
export function effectiveSmallUnitSubject(
  unit: Pick<SmallUnit, 'subject' | 'subjectPayload'>,
  parentSubject?: ScienceSubject,
): ScienceSubject | undefined {
  if (isScienceSubject(unit.subject)) return unit.subject;
  if (isScienceSubject(unit.subjectPayload?.subject)) return unit.subjectPayload.subject;
  return parentSubject;
}

/** 親問題から科目を引く（subjectPayload.subject → 分野タグ）。 */
export function problemSubject(
  problem: Pick<MathProblem, 'field' | 'subjectPayload'> | undefined,
): ScienceSubject | undefined {
  if (!problem) return undefined;
  if (isScienceSubject(problem.subjectPayload?.subject)) return problem.subjectPayload.subject;
  return subjectFromFields(parseProblemFields(problem.field));
}

/**
 * 今日の分で出す科目ごとの問い文。
 * 化学はめくる方向で問いが変わる。種類が無い旧単位は科目だけの問い。
 * 科目も分からなければ空（従来表示のまま）。
 */
export function smallUnitQuestion(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload'>,
  direction?: 'forward' | 'reverse',
  parentSubject?: ScienceSubject,
): string {
  const subject = effectiveSmallUnitSubject(unit, parentSubject);
  if (!subject) return '';
  if (subject === '化学' && direction === 'reverse') return 'これを作るには何を加える？';
  const kind = sanitizeSmallUnitKind(unit.kind, subject);
  if (kind) return smallUnitKindDef(kind)?.question || '';
  switch (subject) {
    case '化学': return direction === 'forward' ? 'この条件で何ができる？' : '条件と生成物はどうつながる？';
    case '生物': return '部位か、対照との差か？';
    case '物理': return '手順と適用条件は？';
    case '地学': return '読み始めと軸の罠は？';
  }
}

export function createSmallUnit(
  parentProblemId: string,
  prompt: string,
  answer: string,
  trap: string,
  subjectPayload?: SubjectPayload,
  direction?: SmallUnitDirection,
  meta?: { subject?: ScienceSubject; kind?: SmallUnitKind },
): SmallUnit {
  const now = new Date().toISOString();
  const subject = isScienceSubject(meta?.subject)
    ? meta.subject
    : (isScienceSubject(subjectPayload?.subject) ? subjectPayload.subject : undefined);
  const kind = sanitizeSmallUnitKind(meta?.kind, subject);
  return {
    id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    parentProblemId,
    prompt: prompt.trim(),
    answer: answer.trim(),
    trap: trap.trim(),
    status: 'unseen',
    ...(subject ? { subject } : {}),
    ...(kind ? { kind } : {}),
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

export function setSmallUnitKind(
  units: SmallUnit[] | undefined,
  id: string,
  kind: SmallUnitKind | undefined,
  subject?: ScienceSubject,
): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const nextSubject = isScienceSubject(subject) ? subject : effectiveSmallUnitSubject(u);
    const nextKind = sanitizeSmallUnitKind(kind, nextSubject);
    const { kind: _old, subject: _oldSubject, ...rest } = u;
    return {
      ...rest,
      ...(nextSubject ? { subject: nextSubject } : {}),
      ...(nextKind ? { kind: nextKind } : {}),
      updatedAt: now,
    };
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
    .map((u) => {
      const payload = sanitizeSubjectPayload(u.subjectPayload);
      const subject = isScienceSubject(u.subject)
        ? u.subject
        : (isScienceSubject(payload?.subject) ? payload.subject : undefined);
      const kind = sanitizeSmallUnitKind(u.kind, subject);
      return {
      id: u.id,
      parentProblemId,
      prompt: String(u.prompt || ''),
      answer: String(u.answer || ''),
      trap: String(u.trap || ''),
      status: (['unseen','ok','vague','impossible'].includes(u.status) ? u.status : 'unseen') as SmallUnitStatus,
      ...(subject ? { subject } : {}),
      ...(kind ? { kind } : {}),
      ...(['forward','reverse','both'].includes(u.direction as string) ? { direction: u.direction } : {}),
      ...(payload ? { subjectPayload: payload } : {}),
      createdAt: String(u.createdAt || new Date().toISOString()),
      updatedAt: String(u.updatedAt || u.createdAt || new Date().toISOString()),
      ...(u.deletedAt ? { deletedAt: String(u.deletedAt) } : {}),
      };
    });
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
      // 論述単位は提出記録とセットの論述棚で回す（仕分け上限を圧迫しない。v15）
      if (unit.kind === 'discourse') continue;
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
