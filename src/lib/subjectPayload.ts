import type { MathProblem, ScienceSubject, SubjectPayload } from '../types';

export const SCIENCE_SUBJECTS: ScienceSubject[] = ['化学', '生物', '物理', '地学'];

export type SubjectPayloadKey = Exclude<keyof SubjectPayload, 'subject'>;

export interface SubjectPayloadFieldDef {
  key: SubjectPayloadKey;
  label: string;
}

/** 科目ごとの任意項目は最小限。入力必須にはしない。生物は実験単位の裏（対照との差・論述キーワード）を含む。 */
export const SUBJECT_PAYLOAD_FIELDS: Record<ScienceSubject, SubjectPayloadFieldDef[]> = {
  '化学': [
    { key: 'reaction', label: '反応' },
    { key: 'condition', label: '条件' },
    { key: 'product', label: '生成物' },
    { key: 'procedure', label: '手順' },
    { key: 'verification', label: '検算' },
  ],
  '生物': [
    { key: 'part', label: '部位' },
    { key: 'term', label: '用語' },
    { key: 'control', label: '対照' },
    { key: 'difference', label: '対照との差' },
    { key: 'discourseKeywords', label: '論述キーワード' },
    { key: 'skeleton', label: '骨組み' },
    { key: 'scoringPoints', label: '採点観点' },
    { key: 'modelAnswer', label: '模範解答' },
    { key: 'charLimit', label: '字数' },
  ],
  '物理': [
    { key: 'law', label: '法則' },
    { key: 'applicability', label: '適用条件' },
    { key: 'breakdownScene', label: '崩れる場面' },
    { key: 'figure', label: '図' },
  ],
  '地学': [
    { key: 'chart', label: '図表' },
    { key: 'axis', label: '軸' },
    { key: 'term', label: '用語' },
  ],
};

const ALL_KEYS: SubjectPayloadKey[] = [
  'reaction', 'condition', 'product', 'procedure', 'verification',
  'part', 'term', 'control', 'difference', 'discourseKeywords', 'skeleton', 'scoringPoints', 'modelAnswer', 'charLimit',
  'law', 'applicability', 'breakdownScene', 'figure',
  'chart', 'axis',
];

const GENERIC_LABELS: Record<SubjectPayloadKey, string> = {
  reaction: '反応', condition: '条件', product: '生成物', procedure: '手順', verification: '検算',
  part: '部位', term: '用語', control: '対照', difference: '対照との差', discourseKeywords: '論述キーワード', skeleton: '骨組み', scoringPoints: '採点観点', modelAnswer: '模範解答', charLimit: '字数',
  law: '法則', applicability: '適用条件', breakdownScene: '崩れる場面', figure: '図',
  chart: '図表', axis: '軸',
};

const MAX_VALUE_LENGTH = 500;
const MAX_LONG_VALUE_LENGTH = 2000; // 模範解答・骨組み

export function isScienceSubject(value: unknown): value is ScienceSubject {
  return typeof value === 'string' && (SCIENCE_SUBJECTS as string[]).includes(value);
}

/** 分野タグ（例: '化学', '化学・反応と計算'）から科目を引く。無ければ undefined。 */
export function subjectFromFields(fields: readonly string[] | undefined): ScienceSubject | undefined {
  for (const field of fields || []) {
    const subject = SCIENCE_SUBJECTS.find((s) => field === s || field.startsWith(`${s}・`) || field.startsWith(`${s}/`));
    if (subject) return subject;
  }
  return undefined;
}

/**
 * 外から入る subjectPayload の検証・正規化。
 * - 無い／オブジェクトでない／値が1つも無い → undefined（旧データはそのまま）
 * - 既知の項目だけを残し、文字列以外は落とす。未知項目で親を落とさない。
 */
export function sanitizeSubjectPayload(raw: unknown): SubjectPayload | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const payload: SubjectPayload = {};
  if (isScienceSubject(source.subject)) payload.subject = source.subject;
  for (const key of ALL_KEYS) {
    const value = source[key];
    if (typeof value === 'string' && value.trim()) {
      payload[key] = value.trim().slice(0, ['modelAnswer','skeleton','procedure','verification','breakdownScene'].includes(key) ? MAX_LONG_VALUE_LENGTH : MAX_VALUE_LENGTH);
    }
  }
  return hasSubjectPayloadValues(payload) ? payload : undefined;
}

export function hasSubjectPayloadValues(payload: SubjectPayload | undefined): boolean {
  if (!payload) return false;
  return ALL_KEYS.some((key) => typeof payload[key] === 'string' && !!payload[key]!.trim());
}

/** 編集画面の入力（項目→文字列）から保存形を作る。全部空なら undefined。 */
export function buildSubjectPayload(
  subject: ScienceSubject | undefined,
  values: Partial<Record<SubjectPayloadKey, string>>,
  previous?: SubjectPayload,
): SubjectPayload | undefined {
  // 他科目で入れた値は消さずに残す（科目を戻せばまた見える）。表示は今の科目分だけ。
  const merged: Record<string, unknown> = { ...(previous || {}), ...values, subject };
  return sanitizeSubjectPayload(merged);
}

export interface SubjectPayloadEntry {
  key: SubjectPayloadKey;
  label: string;
  value: string;
}

/** 表示用: 値がある項目だけ。subject があればその科目の項目に絞る。 */
export function subjectPayloadEntries(payload: SubjectPayload | undefined): SubjectPayloadEntry[] {
  if (!payload) return [];
  const defs = isScienceSubject(payload.subject)
    ? SUBJECT_PAYLOAD_FIELDS[payload.subject]
    : ALL_KEYS.map((key) => ({ key, label: GENERIC_LABELS[key] }));
  return defs
    .filter((def) => typeof payload[def.key] === 'string' && !!payload[def.key]!.trim())
    .map((def) => ({ key: def.key, label: def.label, value: payload[def.key]!.trim() }));
}

export function subjectPayloadEquals(a: SubjectPayload | undefined, b: SubjectPayload | undefined): boolean {
  const left = sanitizeSubjectPayload(a);
  const right = sanitizeSubjectPayload(b);
  if (!left && !right) return true;
  if (!left || !right) return false;
  if (left.subject !== right.subject) return false;
  return ALL_KEYS.every((key) => (left[key] || '') === (right[key] || ''));
}

/**
 * 同期合体（問題側）: subjectPayloadUpdatedAt の新しい方を取る。
 * 全消しは「payload 無し＋新しい時刻」で伝わるので、古い値が復活しない。
 * どちらにも時刻が無い旧データ同士は、値がある方を残す。
 */
export function mergeProblemSubjectPayload(
  local: Pick<MathProblem, 'subjectPayload' | 'subjectPayloadUpdatedAt'>,
  cloud: Pick<MathProblem, 'subjectPayload' | 'subjectPayloadUpdatedAt'>,
): Pick<MathProblem, 'subjectPayload' | 'subjectPayloadUpdatedAt'> {
  const localTime = local.subjectPayloadUpdatedAt || '';
  const cloudTime = cloud.subjectPayloadUpdatedAt || '';
  if (localTime || cloudTime) {
    const winner = cloudTime >= localTime ? cloud : local;
    return {
      subjectPayload: sanitizeSubjectPayload(winner.subjectPayload),
      subjectPayloadUpdatedAt: winner.subjectPayloadUpdatedAt,
    };
  }
  return {
    subjectPayload: sanitizeSubjectPayload(local.subjectPayload) ?? sanitizeSubjectPayload(cloud.subjectPayload),
    subjectPayloadUpdatedAt: undefined,
  };
}
