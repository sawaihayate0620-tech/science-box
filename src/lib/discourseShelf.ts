import type { DiscourseSubmission, MathProblem, SmallUnit } from '../types';
import { effectiveSmallUnitSubject, problemSubject, visibleSmallUnits } from './smallUnits';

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

export function isDiscourseUnit(unit: Pick<SmallUnit, 'kind'>): boolean {
  return unit.kind === 'discourse';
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
