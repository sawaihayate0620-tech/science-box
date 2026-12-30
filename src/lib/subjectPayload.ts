import type { MathProblem, ScienceSubject, SubjectPayload } from '../types';

export const SCIENCE_SUBJECTS: ScienceSubject[] = ['化学', '生物', '物理', '地学'];

/** 生物分野9分類（旧生物アプリ由来）。棚の絞り込みだけに使い、今日の分の順序・上限には使わない。 */
export const BIO_FIELDS = [
  '分子生物学・遺伝情報', '細胞・生体膜', '代謝・エネルギー', '生殖・発生',
  '動物の反応と調節', '植物の反応と調節', '生態系と環境', '進化と系統', 'その他・融合',
] as const;
export type BioField = typeof BIO_FIELDS[number];
export function isBioField(value: unknown): value is BioField {
  return typeof value === 'string' && (BIO_FIELDS as readonly string[]).includes(value);
}

export type SubjectPayloadKey = Exclude<keyof SubjectPayload, 'subject'>;

/** 物理の白図の型。波・回路・力学で描くものが違うため分ける（v22）。 */
export const WHITE_DIAGRAM_TYPES = ['波', '回路', '力学', 'グラフ', '熱'] as const;

/** 化学の構造式・異性体の種類（v23）。 */
export const STRUCTURE_KINDS = ['官能基', '骨格', '立体', '反応部位'] as const;
export const ISOMER_KINDS = ['構造異性体', '幾何異性体', '光学異性体', '官能基の位置'] as const;
/** 生物の代謝経路の矢印の種類（v23）。1矢印で隠すのは1つだけ。 */
export const PATHWAY_ARROWS = ['酵素', '場所', '生成物', '調節', 'エネルギー'] as const;
/** 地学の図表の型（v23）。型で読み始めと軸の罠が違う。 */
export const EARTH_CHART_TYPES = ['走時曲線', 'H-R図', '天気図', '地質柱状図'] as const;

export const SUBJECT_PAYLOAD_CHOICES: Partial<Record<SubjectPayloadKey, readonly string[]>> = {
  bioField: BIO_FIELDS,
  whiteDiagramType: WHITE_DIAGRAM_TYPES,
  structureKind: STRUCTURE_KINDS,
  isomerKind: ISOMER_KINDS,
  pathwayArrow: PATHWAY_ARROWS,
  earthChartType: EARTH_CHART_TYPES,
};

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
    { key: 'reagent', label: '試薬' },
    { key: 'precipitate', label: '沈殿' },
    { key: 'colorChange', label: '色変化' },
    { key: 'apparatusPart', label: '装置の部位' },
    { key: 'graphPoint', label: '読み取り点' },
    { key: 'structureKind', label: '構造式の種類' },
    { key: 'isomerKind', label: '異性体の種類' },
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
    { key: 'bioField', label: '分野' },
    { key: 'bioChapter', label: '章' },
    { key: 'bioTheme', label: 'テーマ' },
    { key: 'pathwayArrow', label: '代謝経路の矢印' },
  ],
  '物理': [
    { key: 'law', label: '法則' },
    { key: 'applicability', label: '適用条件' },
    { key: 'breakdownScene', label: '崩れる場面' },
    { key: 'whiteDiagramType', label: '白図の型' },
    { key: 'procedure', label: '手順' },
    { key: 'dimensionCheck', label: '単位・次元の検算' },
    { key: 'figure', label: '図' },
  ],
  '地学': [
    { key: 'chart', label: '図表' },
    { key: 'axis', label: '軸' },
    { key: 'axisTrap', label: '軸・凡例の罠' },
    { key: 'term', label: '用語' },
    { key: 'earthChartType', label: '図表の型' },
  ],
};

const ALL_KEYS: SubjectPayloadKey[] = [
  'reaction', 'condition', 'product', 'procedure', 'verification',
  'reagent', 'precipitate', 'colorChange', 'apparatusPart', 'graphPoint', 'structureKind', 'isomerKind',
  'part', 'term', 'control', 'difference', 'discourseKeywords', 'skeleton', 'scoringPoints', 'modelAnswer', 'charLimit', 'bioField', 'bioChapter', 'bioTheme', 'pathwayArrow',
  'law', 'applicability', 'breakdownScene', 'whiteDiagramType', 'dimensionCheck', 'figure',
  'chart', 'axis', 'axisTrap', 'earthChartType',
];

const GENERIC_LABELS: Record<SubjectPayloadKey, string> = {
  reaction: '反応', condition: '条件', product: '生成物', procedure: '手順', verification: '検算',
  reagent: '試薬', precipitate: '沈殿', colorChange: '色変化', apparatusPart: '装置の部位', graphPoint: '読み取り点', structureKind: '構造式の種類', isomerKind: '異性体の種類',
  part: '部位', term: '用語', control: '対照', difference: '対照との差', discourseKeywords: '論述キーワード', skeleton: '骨組み', scoringPoints: '採点観点', modelAnswer: '模範解答', charLimit: '字数',
  law: '法則', applicability: '適用条件', breakdownScene: '崩れる場面', whiteDiagramType: '白図の型', dimensionCheck: '単位・次元の検算', figure: '図',
  chart: '図表', axis: '軸', axisTrap: '軸・凡例の罠', earthChartType: '図表の型', pathwayArrow: '代謝経路の矢印',
  bioField: '分野', bioChapter: '章', bioTheme: 'テーマ',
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
    const choices = SUBJECT_PAYLOAD_CHOICES[key];
    if (choices && !choices.includes(source[key] as string)) continue;
    const value = source[key];
    if (typeof value === 'string' && value.trim()) {
      payload[key] = value.trim().slice(0, ['modelAnswer','skeleton','procedure','verification','breakdownScene','axisTrap','dimensionCheck'].includes(key) ? MAX_LONG_VALUE_LENGTH : MAX_VALUE_LENGTH);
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

export interface BioClassificationFilter {
  bioField?: string;
  bioChapter?: string;
  bioTheme?: string;
}

/** 生物分類（分野・章・テーマ）は棚の絞り込み専用。素材本体か小さい単位のどれかが合えば残す。 */
export function problemMatchesBioClassification(
  problem: Pick<MathProblem, 'subjectPayload' | 'smallUnits'>,
  filter: BioClassificationFilter,
): boolean {
  const wanted = (Object.entries(filter) as [keyof BioClassificationFilter, string | undefined][])
    .filter(([, value]) => !!value?.trim());
  if (!wanted.length) return true;
  const payloads = [
    problem.subjectPayload,
    ...(problem.smallUnits || []).filter((u) => !u.deletedAt).map((u) => u.subjectPayload),
  ];
  return wanted.every(([key, value]) =>
    payloads.some((payload) => payload?.[key]?.trim() === value!.trim()));
}

export function bioClassificationValues(
  problems: readonly Pick<MathProblem, 'subjectPayload' | 'smallUnits'>[],
  key: 'bioChapter' | 'bioTheme',
): string[] {
  const values = new Set<string>();
  for (const problem of problems) {
    const payloads = [problem.subjectPayload, ...(problem.smallUnits || []).map((u) => u.subjectPayload)];
    for (const payload of payloads) {
      const value = payload?.[key]?.trim();
      if (value) values.add(value);
    }
  }
  return Array.from(values).sort((a, b) => a.localeCompare(b, 'ja'));
}
