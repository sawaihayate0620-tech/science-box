import type { CrossProblemNote } from '../types';

/**
 * 経験則ノート一覧の「分野グループ」（理科版）。
 * 軸は科目（化学／生物／物理／地学）。科目に属さない手順・チェック系は「共通」。
 * 1ノート = 1グループ。明示指定（note.fieldGroup）があればそれを使い、
 * 無ければタイトルの言葉からの自動判定で補う。
 */
export const NOTE_FIELD_GROUPS = [
  '化学',
  '生物',
  '物理',
  '地学',
  '定石',
  '共通',
] as const;

export type NoteFieldGroup = (typeof NOTE_FIELD_GROUPS)[number];

export const DEFAULT_NOTE_FIELD_GROUP: NoteFieldGroup = '共通';

export function isNoteFieldGroup(value: unknown): value is NoteFieldGroup {
  return typeof value === 'string' && (NOTE_FIELD_GROUPS as readonly string[]).includes(value);
}

const TITLE_RULES: Array<{ keywords: string[]; group: NoteFieldGroup }> = [
  { keywords: ['定石一覧'], group: '定石' },
  { keywords: ['化学', '反応式', '物質量', 'モル', '平衡', '酸塩基', '酸化還元', '有機', '無機', '滴定', '濃度', '系統分離', '反応速度', '電池', '電気分解', '結晶', '溶解度', '蒸気圧', '構造決定', '異性体'], group: '化学' },
  { keywords: ['生物', '細胞', '遺伝', 'DNA', 'タンパク質', '酵素', '光合成', '呼吸', '生態', '対照実験', '変数表', '代謝', '発生', '免疫', '神経', 'ホルモン'], group: '生物' },
  { keywords: ['物理', '力学', '電磁気', '波動', '熱力学', '保存量', '運動方程式', '力学的エネルギー', '単振動', '衝突', '円運動', '万有引力', 'コンデンサー', '回路', '磁場', '電場', '干渉', 'ドップラー', '気体'], group: '物理' },
  { keywords: ['地学', '地層', '地震', '火山', '気象', '天文', '岩石', 'プレート', '走時曲線', 'H-R図', '天気図', '地質柱状図', '震源', '断層', '前線', '恒星'], group: '地学' },
];

export function autoNoteFieldGroup(note: Pick<CrossProblemNote, 'title'>): NoteFieldGroup {
  const title = String(note.title || '');
  for (const rule of TITLE_RULES) {
    if (rule.keywords.some((k) => title.includes(k))) return rule.group;
  }
  return DEFAULT_NOTE_FIELD_GROUP;
}

export function resolveNoteFieldGroup(note: Pick<CrossProblemNote, 'title' | 'fieldGroup'>): NoteFieldGroup {
  if (isNoteFieldGroup(note.fieldGroup)) return note.fieldGroup;
  return autoNoteFieldGroup(note);
}

export function groupNotesByFieldGroup<T extends Pick<CrossProblemNote, 'title' | 'fieldGroup'>>(
  notes: T[],
): Array<{ group: NoteFieldGroup; notes: T[] }> {
  const byGroup = new Map<NoteFieldGroup, T[]>();
  for (const note of notes) {
    const group = resolveNoteFieldGroup(note);
    const bucket = byGroup.get(group);
    if (bucket) bucket.push(note);
    else byGroup.set(group, [note]);
  }
  return NOTE_FIELD_GROUPS.filter((g) => byGroup.has(g)).map((group) => ({
    group,
    notes: byGroup.get(group) as T[],
  }));
}

/** 理科版では移行対応表を持たない（中身空で開始）。互換のため関数は残す。 */
export function applyApprovedNoteFieldGroups<T extends Pick<CrossProblemNote, 'title' | 'fieldGroup' | 'isPinned'>>(
  notes: T[],
): { notes: T[]; changed: boolean } {
  return { notes, changed: false };
}
