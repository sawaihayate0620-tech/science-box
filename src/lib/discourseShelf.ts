import type { DiscourseSubmission, MathProblem, SmallUnit } from '../types';
import { effectiveSmallUnitSubject, localDateKey, problemSubject, visibleSmallUnits } from './smallUnits';
import { addDaysToKey, capDueAt, storedExamDate } from './examSchedule';

/**
 * 生物の棚分け（理科版 v15）。
 * 知識カード（部位・用語の単位）は今日の仕分けで回し、
 * 論述問題（対照との差＋骨組み＋キーワード）は提出記録とセットで別に回す。
 * 混ぜると論述が仕分けの上限を圧迫するため、論述単位は今日の分に出さない。
 */

export interface BioShelves {
  /** 知識カード棚: 部位・用語など論述でない単位 */
  knowledge: SmallUnit[];
  /** 論述棚: 実験差・論述の単位 */
  discourse: SmallUnit[];
}

/** 論述棚の単位（論述・実験差）。知識カード棚と完全に分け、今日の仕分け上限に入れない（v25）。 */
export function isDiscourseUnit(unit: Pick<SmallUnit, 'kind'>): boolean {
  return unit.kind === 'discourse' || unit.kind === 'experiment';
}

export function splitBioShelves(problem: Pick<MathProblem, 'smallUnits' | 'field' | 'subjectPayload'>): BioShelves {
  const parent = problemSubject(problem);
  const knowledge: SmallUnit[] = [];
  const discourse: SmallUnit[] = [];
  for (const unit of visibleSmallUnits(problem.smallUnits)) {
    if (effectiveSmallUnitSubject(unit, parent) !== '生物' && parent !== '生物') continue;
    if (unit.kind === 'discourse' || unit.kind === 'experiment') discourse.push(unit);
    else knowledge.push(unit);
  }
  return { knowledge, discourse };
}

/** 論述棚を出すか（生物の素材、または提出記録が既にある時） */
export function shouldShowDiscourseShelf(
  problem: Pick<MathProblem, 'smallUnits' | 'field' | 'subjectPayload' | 'discourseSubmissions'>,
): boolean {
  if ((problem.discourseSubmissions || []).some((s) => s && !s.deletedAt)) return true;
  return problemSubject(problem) === '生物';
}

export function visibleDiscourseSubmissions(
  list: DiscourseSubmission[] | undefined,
): DiscourseSubmission[] {
  return (list || [])
    .filter((s) => s && !s.deletedAt)
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
}

export function createDiscourseSubmission(
  answerText: string,
  missedKeywords: string[],
  now: string = new Date().toISOString(),
  options?: { resubmissionOf?: string; maskedKeywords?: string[] },
): DiscourseSubmission {
  const missed = missedKeywords.map((k) => k.trim()).filter(Boolean).slice(0, 12);
  const masked = (options?.maskedKeywords || []).map((k) => k.trim()).filter(Boolean).slice(0, 12);
  return {
    id: `disc_${Date.parse(now).toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    answerText: answerText.trim(),
    submittedAt: now,
    ...(missed.length ? { missedKeywords: missed } : {}),
    // 再提出は前の答案を消さず、新しい提出として積む（v22）
    ...(options?.resubmissionOf ? { resubmissionOf: options.resubmissionOf } : {}),
    ...(masked.length ? { maskedKeywords: masked } : {}),
    updatedAt: now,
  };
}

/** AIフィードバックを提出へ付ける（候補箱とは別。本人の答案へのコメント） */
export function attachDiscourseFeedback(
  list: DiscourseSubmission[] | undefined,
  submissionId: string,
  feedback: string,
  now: string = new Date().toISOString(),
): DiscourseSubmission[] {
  return (list || []).map((s) =>
    s.id === submissionId && !s.deletedAt
      ? { ...s, aiFeedback: feedback.trim(), feedbackAt: now, updatedAt: now }
      : s,
  );
}

export function deleteDiscourseSubmission(
  list: DiscourseSubmission[] | undefined,
  submissionId: string,
  now: string = new Date().toISOString(),
): DiscourseSubmission[] {
  return (list || []).map((s) =>
    s.id === submissionId ? { ...s, deletedAt: now, updatedAt: now } : s,
  );
}

function normalizeKeyword(keyword: string): string {
  return keyword.replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 直近の提出で落とした語（次回その語だけ伏せて出す対象）。 */
export function latestMissedKeywords(
  list: DiscourseSubmission[] | undefined,
): string[] {
  return visibleDiscourseSubmissions(list)[0]?.missedKeywords || [];
}

/** 同じ語を2回以上落としたキーワード（知識カード候補の対象）。提出1件内の重複は1回と数える。 */
export function repeatedMissedKeywords(
  list: DiscourseSubmission[] | undefined,
): { keyword: string; count: number }[] {
  const counts = new Map<string, { keyword: string; count: number }>();
  for (const submission of visibleDiscourseSubmissions(list)) {
    const seen = new Set<string>();
    for (const raw of submission.missedKeywords || []) {
      const keyword = raw.replace(/\s+/g, ' ').trim();
      const key = normalizeKeyword(keyword);
      if (!keyword || seen.has(key)) continue;
      seen.add(key);
      const cur = counts.get(key);
      counts.set(key, { keyword: cur?.keyword || keyword, count: (cur?.count || 0) + 1 });
    }
  }
  return Array.from(counts.values())
    .filter((entry) => entry.count >= 2)
    .sort((a, b) => b.count - a.count || a.keyword.localeCompare(b.keyword, 'ja'));
}

/** キーワードを伏せ字にする（次回確認用。長さだけ残す）。 */
/**
 * 論述の必須ピースは事前に用意せず、落としたキーワードから作る（v25）。
 * よく落とす順に最大4個。1個だけなら対照・因果で補って2個にする。
 * 落としが無ければ undefined（既定ピースのまま）。
 */
export function requiredPiecesFromMissedKeywords(
  list: DiscourseSubmission[] | undefined,
): string[] | undefined {
  const counts = new Map<string, { keyword: string; count: number; latest: string }>();
  for (const submission of visibleDiscourseSubmissions(list)) {
    for (const raw of new Set(submission.missedKeywords || [])) {
      const keyword = raw.replace(/\s+/g, ' ').trim();
      if (!keyword) continue;
      const key = normalizeKeyword(keyword);
      const cur = counts.get(key);
      counts.set(key, {
        keyword: cur?.keyword || keyword,
        count: (cur?.count || 0) + 1,
        latest: cur && cur.latest > submission.submittedAt ? cur.latest : submission.submittedAt,
      });
    }
  }
  const pieces = Array.from(counts.values())
    .sort((a, b) => b.count - a.count || b.latest.localeCompare(a.latest) || a.keyword.localeCompare(b.keyword, 'ja'))
    .map((e) => e.keyword)
    .slice(0, 4);
  if (!pieces.length) return undefined;
  if (pieces.length === 1) pieces.push('対照との差');
  return pieces;
}

export function maskDiscourseKeyword(keyword: string): string {
  return Array.from(keyword.trim()).map((ch) => (/\s/.test(ch) ? ch : '□')).join('');
}

export function sanitizeDiscourseSubmissions(raw: unknown): DiscourseSubmission[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: DiscourseSubmission[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id : '';
    const answerText = typeof r.answerText === 'string' ? r.answerText : '';
    if (!id || seen.has(id) || (!answerText.trim() && !r.deletedAt)) continue;
    seen.add(id);
    const submittedAt =
      typeof r.submittedAt === 'string' && !Number.isNaN(Date.parse(r.submittedAt))
        ? r.submittedAt
        : new Date(0).toISOString();
    const missed = Array.isArray(r.missedKeywords)
      ? r.missedKeywords.filter((k): k is string => typeof k === 'string' && !!k.trim()).map((k) => k.trim()).slice(0, 12)
      : [];
    const masked = Array.isArray(r.maskedKeywords)
      ? r.maskedKeywords.filter((k): k is string => typeof k === 'string' && !!k.trim()).map((k) => k.trim()).slice(0, 12)
      : [];
    out.push({
      id,
      answerText,
      submittedAt,
      ...(missed.length ? { missedKeywords: missed } : {}),
      ...(typeof r.resubmissionOf === 'string' && r.resubmissionOf ? { resubmissionOf: r.resubmissionOf } : {}),
      ...(masked.length ? { maskedKeywords: masked } : {}),
      ...(typeof r.aiFeedback === 'string' && r.aiFeedback.trim() ? { aiFeedback: r.aiFeedback } : {}),
      ...(typeof r.feedbackAt === 'string' ? { feedbackAt: r.feedbackAt } : {}),
      ...(typeof r.updatedAt === 'string' ? { updatedAt: r.updatedAt } : {}),
      ...(typeof r.deletedAt === 'string' ? { deletedAt: r.deletedAt } : {}),
    });
  }
  return out.length ? out : undefined;
}

/** 同期合体: 提出ごとに新しい方。削除の印も伝わり復活しない。 */
export function mergeDiscourseSubmissions(
  a: DiscourseSubmission[] | undefined,
  b: DiscourseSubmission[] | undefined,
): DiscourseSubmission[] | undefined {
  if (!a?.length && !b?.length) return a || b;
  const map = new Map<string, DiscourseSubmission>();
  for (const s of [...(a || []), ...(b || [])]) {
    if (!s?.id) continue;
    const cur = map.get(s.id);
    const stamp = s.updatedAt || s.submittedAt || '';
    const curStamp = cur ? cur.updatedAt || cur.submittedAt || '' : '';
    if (!cur || stamp >= curStamp) map.set(s.id, s);
  }
  return Array.from(map.values()).sort((x, y) => (x.submittedAt || '').localeCompare(y.submittedAt || ''));
}

/**
 * 論述の期限（v23）。知識カードの仕分けとは別に、提出記録から引く。
 * 未提出=作った日が期限。落とした語がある=2日後。落としなし=7日後
 * （連続で落としなしなら14日後）。直前期は試験日までの残りで上限を切る。
 * 旧データ（提出なし・期限なし）はそのまま今日の論述に出る。
 */
export function discourseDueAt(
  unit: Pick<SmallUnit, 'createdAt' | 'updatedAt'>,
  submissions: DiscourseSubmission[] | undefined,
  now: Date = new Date(),
  examDate: string | undefined = storedExamDate(),
): string {
  const visible = visibleDiscourseSubmissions(submissions);
  const today = localDateKey(now);
  if (!visible.length) {
    const base = unit.createdAt && !Number.isNaN(Date.parse(unit.createdAt))
      ? localDateKey(new Date(unit.createdAt)) : today;
    return capDueAt(base, examDate, today);
  }
  const latest = visible[0];
  const base = localDateKey(new Date(latest.submittedAt));
  const missed = (latest.missedKeywords || []).length > 0;
  let interval = missed ? 2 : 7;
  if (!missed && visible.length > 1 && !(visible[1].missedKeywords || []).length) interval = 14;
  return capDueAt(addDaysToKey(base, interval), examDate, today);
}

export interface TodayDiscourseEntry {
  problemId: string;
  problemTitle: string;
  unit: SmallUnit;
  dueAt: string;
  /** 直近の提出で落とした語（次回その語だけ伏せる） */
  missedKeywords: string[];
  submissionCount: number;
  /** 落としたキーワードから作った必須ピース（v25）。無ければ undefined */
  requiredPieces?: string[];
}

/** 「今日やる論述」の並び。期限の古い順→落とした語の多い順。最大5件。 */
export function selectTodayDiscourse(
  problems: readonly Pick<MathProblem, 'id' | 'title' | 'smallUnits' | 'field' | 'subjectPayload' | 'discourseSubmissions'>[],
  limit = 5,
  now: Date = new Date(),
  examDate: string | undefined = storedExamDate(),
  options?: { allowedProblemIds?: ReadonlySet<string> },
): TodayDiscourseEntry[] {
  const today = localDateKey(now);
  const entries: TodayDiscourseEntry[] = [];
  for (const problem of problems) {
    if (options?.allowedProblemIds && !options.allowedProblemIds.has(problem.id)) continue;
    const { discourse } = splitBioShelves(problem);
    for (const unit of discourse) {
      const dueAt = discourseDueAt(unit, problem.discourseSubmissions, now, examDate);
      if (dueAt > today) continue;
      entries.push({
        problemId: problem.id,
        problemTitle: problem.title || '',
        unit,
        dueAt,
        missedKeywords: latestMissedKeywords(problem.discourseSubmissions),
        submissionCount: visibleDiscourseSubmissions(problem.discourseSubmissions).length,
        ...(requiredPiecesFromMissedKeywords(problem.discourseSubmissions)
          ? { requiredPieces: requiredPiecesFromMissedKeywords(problem.discourseSubmissions) } : {}),
      });
    }
  }
  entries.sort((a, b) =>
    a.dueAt.localeCompare(b.dueAt)
    || b.missedKeywords.length - a.missedKeywords.length
    || (a.unit.createdAt || '').localeCompare(b.unit.createdAt || '')
    || a.unit.id.localeCompare(b.unit.id));
  return entries.slice(0, Math.max(0, limit));
}
