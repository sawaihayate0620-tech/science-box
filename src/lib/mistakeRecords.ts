import type { MathProblem, ScienceSubject } from '../types';
import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';

/**
 * 実戦ミス記録（模試・過去問で実際に間違えた問題の振り返り記録）
 *
 * 振り返りは別アカウントの AI との会話で行い、その AI が会話の最後に
 * 決まった形式（MISTAKE_RECORD_INSTRUCTION）で記録を出力する。
 * ユーザーはそれをコピーして「ミス記録」画面に貼り付けるだけで取り込める。
 * アプリ内 AI は使わず、取り込みは形式のパースのみ。
 *
 * 形式（1問 = 1ブロック、1回の貼り付けで複数ブロック可）:
 *
 * 【ミス記録】
 * 問題：北大2023 第3問
 * 出典：過去問演習（北大2023）
 * ミスの種類：合図の見落とし
 * 間違えたこと：限界試薬を見ずに生成物の物質量を計算した
 * 本当は：反応前後の物質量表を書いて過不足を確かめてから計算すべきだった
 * 合図：過不足、物質量表
 * 分野：化学・計算
 *
 * 保存は localStorage、端末間共有は Gist の mistake_records.json。
 * マージは記録IDによる和集合。削除は deleted_ids.json の墓標で伝播する。
 */

export type MistakeKind = 'signal' | 'strategy' | 'calculation' | 'misread' | 'time' | 'other';
export type MistakeSourceKind = 'mock' | 'past' | 'other';

/** 科目ごとのミス分類（v16）。任意項目で、無い旧記録は分類なしで読める。 */
export type SubjectMistakeCategory =
  | 'chem-excess-deficiency' | 'chem-coefficient' | 'chem-amount-table'
  | 'bio-part-confusion' | 'bio-causal-direction' | 'bio-control-separation' | 'bio-keyword-drop'
  | 'phys-force-omission' | 'phys-direction-reversal' | 'phys-law-choice' | 'phys-unit'
  | 'earth-axis-direction' | 'earth-key-bed-unconformity' | 'earth-inflection-confusion';

export interface SubjectMistakeCategoryDef {
  value: SubjectMistakeCategory;
  label: string;
  aliases: string[];
}

export const SUBJECT_MISTAKE_CATEGORIES: Record<ScienceSubject, SubjectMistakeCategoryDef[]> = {
  '化学': [
    { value: 'chem-excess-deficiency', label: '過不足', aliases: ['過不足', '限界試薬', '不足', '過剰'] },
    { value: 'chem-coefficient', label: '係数', aliases: ['係数', '反応式の係数', 'モル比'] },
    { value: 'chem-amount-table', label: '物質量表', aliases: ['物質量表', '物質量の表', '量の表', '表の崩れ'] },
  ],
  '生物': [
    { value: 'bio-part-confusion', label: '部位混同', aliases: ['部位混同', '部位の混同', '部位取り違え'] },
    { value: 'bio-causal-direction', label: '因果の向き', aliases: ['因果の向き', '因果逆転', '原因と結果'] },
    { value: 'bio-control-separation', label: '対照分離', aliases: ['対照分離', '対照の分離', '対照実験'] },
    { value: 'bio-keyword-drop', label: 'キーワード落とし', aliases: ['キーワード落とし', 'キーワードの落とし', '必須語句落とし', '語句落とし'] },
  ],
  '物理': [
    { value: 'phys-force-omission', label: '力の落とし', aliases: ['力の落とし', '力の見落とし', '力不足'] },
    { value: 'phys-direction-reversal', label: '向き逆', aliases: ['向き逆', '向きの逆転', '符号逆'] },
    { value: 'phys-law-choice', label: '保存則と運動方程式の選び', aliases: ['保存則と運動方程式の選び', '保存則か運動方程式か', '法則の選び', '保存則の選び'] },
    { value: 'phys-unit', label: '単位', aliases: ['単位', '次元', '単位換算'] },
  ],
  '地学': [
    { value: 'earth-axis-direction', label: '軸の向き', aliases: ['軸の向き', '軸逆転', '軸の読み違い'] },
    { value: 'earth-key-bed-unconformity', label: '鍵層・不整合の見落とし', aliases: ['鍵層・不整合の見落とし', '鍵層の見落とし', '不整合の見落とし', '鍵層不整合'] },
    { value: 'earth-inflection-confusion', label: '折れ点混同', aliases: ['折れ点混同', '折れ点の混同', '切片混同'] },
  ],
};

const ALL_SUBJECT_MISTAKE_CATEGORIES = Object.entries(SUBJECT_MISTAKE_CATEGORIES)
  .flatMap(([subject, defs]) => defs.map((def) => ({ subject: subject as ScienceSubject, ...def })));

export function subjectMistakeCategoryDef(
  category: SubjectMistakeCategory | undefined,
): (SubjectMistakeCategoryDef & { subject: ScienceSubject }) | undefined {
  return ALL_SUBJECT_MISTAKE_CATEGORIES.find((d) => d.value === category);
}

export function normalizeScienceSubject(raw: string): ScienceSubject | undefined {
  const t = (raw || '').trim();
  return (['化学', '生物', '物理', '地学'] as ScienceSubject[]).find((subject) => t === subject || t.startsWith(`${subject}・`) || t.startsWith(`${subject}/`));
}

/**
 * 分類の表記ゆれを enum に寄せる。科目が分かっていて食い違う分類は落とす。
 * 分類だけ分かれば科目も引ける（呼び出し側で使う）。
 */
export function normalizeSubjectMistakeCategory(
  raw: string,
  subject?: ScienceSubject,
): SubjectMistakeCategory | undefined {
  const t = (raw || '').trim();
  if (!t) return undefined;
  const exact = ALL_SUBJECT_MISTAKE_CATEGORIES.find((d) => d.value === t);
  const found = exact || ALL_SUBJECT_MISTAKE_CATEGORIES
    .filter((d) => !subject || d.subject === subject)
    .sort((a, b) => Math.max(...b.aliases.map((x) => x.length)) - Math.max(...a.aliases.map((x) => x.length)))
    .find((d) => d.aliases.some((alias) => t === alias || t.includes(alias)));
  if (!found) return undefined;
  if (subject && found.subject !== subject) return undefined;
  return found.value;
}

/** 落ちた層（v24）。任意項目で、無い旧記録は層なしで読める。 */
export type MistakeDroppedLayer =
  | 'modeling' | 'condition-switch' | 'equation-calculation' | 'discourse-elements';

export const MISTAKE_DROPPED_LAYER_LABELS: Record<MistakeDroppedLayer, string> = {
  modeling: 'モデル化・図示',
  'condition-switch': '誘導・条件切替',
  'equation-calculation': '立式・計算・近似',
  'discourse-elements': '論述の要素・因果抜け',
};

export function normalizeMistakeDroppedLayer(raw: string): MistakeDroppedLayer | undefined {
  const t = (raw || '').trim();
  if (!t) return undefined;
  if (t in MISTAKE_DROPPED_LAYER_LABELS) return t as MistakeDroppedLayer;
  if (/モデル化|図示|図に落と|白図/.test(t)) return 'modeling';
  if (/誘導|条件切替|条件の切替|条件変化/.test(t)) return 'condition-switch';
  if (/立式|計算|近似|単位|次元/.test(t)) return 'equation-calculation';
  if (/論述|要素|因果|キーワード/.test(t)) return 'discourse-elements';
  return undefined;
}

export interface MistakeRecord {
  id: string;
  /** 取り込み日時 ISO */
  createdAt: string;
  /** 問題の手がかり（タイトル文字列。紐づかなくてもこの文字列のまま保持する） */
  problemTitle: string;
  /** 紐づいた問題のID（未紐づけは undefined） */
  problemId?: string;
  sourceKind: MistakeSourceKind;
  /** 出典の名前（例: 第3回駿台全国模試 / 過去問演習（北大2023）） */
  sourceName: string;
  kind: MistakeKind;
  /** 科目（任意。旧記録には無い） */
  subject?: ScienceSubject;
  /** 科目ごとのミス分類（任意。旧記録には無い） */
  subjectCategory?: SubjectMistakeCategory;
  /** 落ちた層（任意。旧記録には無い） */
  droppedLayer?: MistakeDroppedLayer;
  /** 小問の表示（例: (2)・問3。v28。小問単位で1記録） */
  subquestionLabel?: string;
  /** 場面（どの実験・図表・条件で落ちたか。v28） */
  scene?: string;
  /** 落とし方（どう落としたか。v28） */
  droppingWay?: string;
  /** 設問連鎖の切れた場所（前小問の何を使えなかったか。v28） */
  chainBreak?: string;
  /** 生物: 対照との差（v28） */
  bioControlDifference?: string;
  /** 生物: 変数表（変えた条件／そろえた条件／測ったもの。v28） */
  bioVariableChanged?: string;
  bioVariableMatched?: string;
  bioVariableMeasured?: string;
  /** 地学: 読み始め（どこから読むか。v28） */
  earthReadingStart?: string;
  /** 地学: 軸・凡例の罠（v28） */
  earthAxisTrap?: string;
  /** 何を間違えたか（短文） */
  whatWrong: string;
  /** 本当はどうすべきだったか（短文） */
  shouldHave: string;
  /** 関係する合図・ルール（詰まり集計のルール別ランキングに合流させる） */
  relatedSignals: string[];
  /** 分野（未紐づけ記録の分野別集計用。紐づいた場合は問題側の分野が優先される） */
  field: string;
  /** 実際に間違えた日（分かれば。YYYY-MM-DD） */
  occurredAt?: string;
}

export const MISTAKE_KIND_LABELS: Record<MistakeKind, string> = {
  signal: '合図の見落とし',
  strategy: '方針ミス',
  calculation: '計算ミス',
  misread: '条件の読み落とし',
  time: '時間切れ',
  other: 'その他',
};

export const MISTAKE_SOURCE_KIND_LABELS: Record<MistakeSourceKind, string> = {
  mock: '模試',
  past: '過去問演習',
  other: 'その他',
};

export const MISTAKE_RECORDS_STORAGE_KEY = 'science_mistake_records';

const MISTAKE_KINDS: readonly string[] = ['signal', 'strategy', 'calculation', 'misread', 'time', 'other'];
const MISTAKE_SOURCE_KINDS: readonly string[] = ['mock', 'past', 'other'];

let recordSeq = 0;

/** 記録IDを作る（端末・時刻・乱数・連番で一意化） */
export function createMistakeRecordId(at: string = new Date().toISOString()): string {
  recordSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `mis_${Date.parse(at).toString(36)}_${rand}_${recordSeq.toString(36)}`;
}

/** ミスの種類の表記ゆれを enum に寄せる（保存済み enum はそのまま通す） */
export function normalizeMistakeKind(raw: string): MistakeKind {
  if (MISTAKE_KINDS.includes(raw)) return raw as MistakeKind;
  const t = raw || '';
  if (/合図|見落とし|気づけ|気付け/.test(t)) return 'signal';
  if (/読み|条件/.test(t)) return 'misread';
  if (/計算|符号|ケアレス/.test(t)) return 'calculation';
  if (/方針|アプローチ|解法/.test(t)) return 'strategy';
  if (/時間|タイム|配分/.test(t)) return 'time';
  return 'other';
}

/** 出典種別の表記ゆれを enum に寄せる（保存済み enum はそのまま通す） */
export function normalizeMistakeSourceKind(raw: string): MistakeSourceKind {
  if (MISTAKE_SOURCE_KINDS.includes(raw)) return raw as MistakeSourceKind;
  const t = raw || '';
  if (/模試|模擬/.test(t)) return 'mock';
  if (/過去問|本試験|本番|入試/.test(t)) return 'past';
  return 'other';
}

/** 新しい順（createdAt 降順、同刻はID順）に並べる */
export function sortMistakeRecords(records: MistakeRecord[]): MistakeRecord[] {
  return [...records].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

const MISTAKE_DETAIL_KEYS = [
  'subquestionLabel','scene','droppingWay','chainBreak','bioControlDifference',
  'bioVariableChanged','bioVariableMatched','bioVariableMeasured','earthReadingStart','earthAxisTrap',
] as const;
export type MistakeDetailKey = typeof MISTAKE_DETAIL_KEYS[number];
/** v28の任意項目だけを取り出す（旧記録は空で読める） */
export function mistakeDetailFields(r: Partial<MistakeRecord>): Partial<Pick<MistakeRecord, MistakeDetailKey>> {
  const out: Record<string,string> = {};
  for (const k of MISTAKE_DETAIL_KEYS) {
    const v = r[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.trim().slice(0, 300);
  }
  return out as Partial<Pick<MistakeRecord, MistakeDetailKey>>;
}
/** 親問題→小問の順に並べる（小問なしは最後） */
export function sortMistakeRecordsBySubquestion(records: MistakeRecord[]): MistakeRecord[] {
  return [...records].sort((a,b)=>
    (a.problemId||a.problemTitle).localeCompare(b.problemId||b.problemTitle)
    || (a.subquestionLabel?0:1)-(b.subquestionLabel?0:1)
    || (a.subquestionLabel||'').localeCompare(b.subquestionLabel||'', 'ja', {numeric:true})
    || b.createdAt.localeCompare(a.createdAt));
}

/** 壊れた・型の合わないエントリを落として MistakeRecord[] に整える */
export function sanitizeMistakeRecords(raw: unknown): MistakeRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: MistakeRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<MistakeRecord>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const problemTitle = typeof r.problemTitle === 'string' ? r.problemTitle.trim() : '';
    const whatWrong = typeof r.whatWrong === 'string' ? r.whatWrong.trim() : '';
    // 手がかりも内容も無い記録は意味を持たないので捨てる
    if (!problemTitle && !whatWrong) continue;
    seen.add(r.id);
    const signals = Array.isArray(r.relatedSignals)
      ? Array.from(
          new Set(
            r.relatedSignals
              .filter((s): s is string => typeof s === 'string')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        ).slice(0, 8)
      : [];
    const subjectCategory = normalizeSubjectMistakeCategory(
      typeof r.subjectCategory === 'string' ? r.subjectCategory : '',
      normalizeScienceSubject(typeof r.subject === 'string' ? r.subject : '')
        || normalizeScienceSubject(typeof r.field === 'string' ? r.field : ''),
    );
    const subject = normalizeScienceSubject(typeof r.subject === 'string' ? r.subject : '')
      || subjectMistakeCategoryDef(subjectCategory)?.subject
      || normalizeScienceSubject(typeof r.field === 'string' ? r.field : '');
    out.push({
      id: r.id,
      createdAt:
        typeof r.createdAt === 'string' && !isNaN(Date.parse(r.createdAt))
          ? r.createdAt
          : new Date(0).toISOString(),
      problemTitle,
      problemId: typeof r.problemId === 'string' && r.problemId ? r.problemId : undefined,
      sourceKind: normalizeMistakeSourceKind(typeof r.sourceKind === 'string' ? r.sourceKind : ''),
      sourceName: typeof r.sourceName === 'string' ? r.sourceName.trim() : '',
      kind: normalizeMistakeKind(typeof r.kind === 'string' ? r.kind : ''),
      ...(subject ? { subject } : {}),
      ...(subjectCategory ? { subjectCategory } : {}),
      ...(normalizeMistakeDroppedLayer(typeof r.droppedLayer === 'string' ? r.droppedLayer : '')
        ? { droppedLayer: normalizeMistakeDroppedLayer(r.droppedLayer as string) } : {}),
      ...mistakeDetailFields(r),
      whatWrong,
      shouldHave: typeof r.shouldHave === 'string' ? r.shouldHave.trim() : '',
      relatedSignals: signals,
      field: typeof r.field === 'string' ? r.field.trim() : '',
      occurredAt: typeof r.occurredAt === 'string' && r.occurredAt ? r.occurredAt : undefined,
    });
  }
  return sortMistakeRecords(out);
}

/**
 * 端末間マージ: 記録IDによる和集合（記録は不変なので衝突しない）。
 * 墓標（削除済みID）に入っている記録は除外する。結果は新しい順。
 */
export function mergeMistakeRecords(
  local: MistakeRecord[],
  cloud: MistakeRecord[],
  deletedIds?: Set<string>
): MistakeRecord[] {
  const byId = new Map<string, MistakeRecord>();
  for (const r of [...(cloud || []), ...(local || [])]) {
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    const cur = byId.get(r.id);
    // 後勝ち（local優先）。ただし片側だけの科目分類は合体で落とさない
    byId.set(r.id, {
      ...r,
      ...(cur?.subjectCategory && !r.subjectCategory
        ? { subject: cur.subject, subjectCategory: cur.subjectCategory } : {}),
      ...(cur?.droppedLayer && !r.droppedLayer ? { droppedLayer: cur.droppedLayer } : {}),
      ...(cur ? mistakeDetailFields(cur) : {}),
      ...mistakeDetailFields(r),
    });
  }
  const deleted = deletedIds || new Set<string>();
  return sortMistakeRecords(Array.from(byId.values()).filter((r) => !deleted.has(r.id)));
}

export function loadMistakeRecords(): MistakeRecord[] {
  // v94〜: Dexie（IndexedDB）への段階移行。読みは「新（キャッシュ）→ 旧」の順で、
  // 移行・検証の詳細は dexieCollection.ts の約束に従う（旧データは消さない）。
  void ensureDexieCollectionMigration(MISTAKE_RECORDS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(MISTAKE_RECORDS_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeMistakeRecords(JSON.parse(cached));
    } catch {
      /* キャッシュが壊れていたら旧へフォールバック */
    }
  }
  try {
    const raw = localStorage.getItem(MISTAKE_RECORDS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeMistakeRecords(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveMistakeRecords(records: MistakeRecord[]): void {
  persistDexieCollection(MISTAKE_RECORDS_STORAGE_KEY, JSON.stringify(records), countArrayJson);
}

// ----------------------------------------------------------------------------
// パーサ（貼り付けテキスト → 記録の下書き）
// ----------------------------------------------------------------------------

/** パース直後の下書き（ID・取り込み日時・紐づけはまだ無い） */
export interface MistakeRecordDraft {
  problemTitle: string;
  sourceName: string;
  sourceKind: MistakeSourceKind;
  kind: MistakeKind;
  subject?: ScienceSubject;
  subjectCategory?: SubjectMistakeCategory;
  droppedLayer?: MistakeDroppedLayer;
  subquestionLabel?: string; scene?: string; droppingWay?: string; chainBreak?: string;
  bioControlDifference?: string; bioVariableChanged?: string; bioVariableMatched?: string; bioVariableMeasured?: string;
  earthReadingStart?: string; earthAxisTrap?: string;
  whatWrong: string;
  shouldHave: string;
  relatedSignals: string[];
  field: string;
  occurredAt?: string;
}

type DraftFieldKey = 'problemTitle' | 'source' | 'kind' | 'subject' | 'subjectCategory' | 'droppedLayer' | MistakeDetailKey | 'whatWrong' | 'shouldHave' | 'signals' | 'field' | 'occurredAt';

/** 項目ラベルの表記ゆれ。長いものから照合する（「関係する合図・ルール」を「合図」より先に） */
const FIELD_LABELS: { key: DraftFieldKey; label: string }[] = [
  { key: 'problemTitle', label: '問題' },
  { key: 'problemTitle', label: 'タイトル' },
  { key: 'problemTitle', label: '問題名' },
  { key: 'source', label: '出典' },
  { key: 'source', label: '種別' },
  { key: 'kind', label: 'ミスの種類' },
  { key: 'kind', label: 'ミス種別' },
  { key: 'kind', label: '種類' },
  { key: 'subject', label: '科目' },
  { key: 'subjectCategory', label: '科目別分類' },
  { key: 'subjectCategory', label: '科目ごとの分類' },
  { key: 'subjectCategory', label: '分類' },
  { key: 'droppedLayer', label: '落ちた層' },
  { key: 'droppedLayer', label: 'どこで落ちたか' },
  { key: 'droppedLayer', label: '層' },
  { key: 'subquestionLabel', label: '小問' },
  { key: 'scene', label: '場面' },
  { key: 'droppingWay', label: '落とし方' },
  { key: 'chainBreak', label: '連鎖の切れた場所' },
  { key: 'chainBreak', label: '設問連鎖の切れた場所' },
  { key: 'bioControlDifference', label: '対照との差' },
  { key: 'bioVariableChanged', label: '変えた条件' },
  { key: 'bioVariableMatched', label: 'そろえた条件' },
  { key: 'bioVariableMeasured', label: '測ったもの' },
  { key: 'earthReadingStart', label: '読み始め' },
  { key: 'earthAxisTrap', label: '軸の罠' },
  { key: 'earthAxisTrap', label: '軸・凡例の罠' },
  { key: 'whatWrong', label: '間違えたこと' },
  { key: 'whatWrong', label: '何を間違えたか' },
  { key: 'whatWrong', label: 'ミスの内容' },
  { key: 'whatWrong', label: 'ミス内容' },
  { key: 'shouldHave', label: '本当は' },
  { key: 'shouldHave', label: 'どうすべきだったか' },
  { key: 'shouldHave', label: '正しくは' },
  { key: 'signals', label: '関係する合図・ルール' },
  { key: 'signals', label: '関係する合図' },
  { key: 'signals', label: '合図' },
  { key: 'signals', label: 'ルール' },
  { key: 'field', label: '分野' },
  { key: 'field', label: '単元' },
  { key: 'occurredAt', label: '日付' },
];
FIELD_LABELS.sort((a, b) => b.label.length - a.label.length);

/** 「項目名：内容」の行を判定する。行頭の箇条書き記号・番号・**・【】は吸収する */
function matchFieldLine(line: string): { key: DraftFieldKey; value: string } | null {
  const s = line
    .trim()
    .replace(/^[-・*＊#＞>\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '');
  const colonIdx = s.search(/[:：]/);
  if (colonIdx < 0) return null;
  const labelPart = s
    .slice(0, colonIdx)
    .replace(/\*\*/g, '')
    .replace(/^【/, '')
    .replace(/】$/, '')
    .trim();
  for (const def of FIELD_LABELS) {
    if (labelPart === def.label) {
      return { key: def.key, value: s.slice(colonIdx + 1).trim() };
    }
  }
  return null;
}

const BLOCK_START_RE = /^[-・*＊#＞>\s]*【ミス(?:記録)?】\s*/;

/** テキストを【ミス記録】ブロック（または --- 区切り）に分割する */
function splitMistakeBlocks(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[][] = [];
  let cur: string[] = [];
  let sawStarter = false;
  const flush = () => {
    if (cur.some((l) => l.trim())) blocks.push(cur);
    cur = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const starter = trimmed.match(BLOCK_START_RE);
    if (starter) {
      sawStarter = true;
      flush();
      const rest = trimmed.slice(starter[0].length).trim();
      cur = rest ? [rest] : [];
      continue;
    }
    if (/^(-{3,}|={3,})$/.test(trimmed) && cur.some((l) => l.trim())) {
      flush();
      continue;
    }
    cur.push(line);
  }
  flush();
  if (!sawStarter) {
    // マーカーが無い場合は、項目行を含む全体を1ブロックとして扱う
    const hasField = lines.some((l) => matchFieldLine(l));
    return hasField ? [lines] : [];
  }
  return blocks;
}

/** 「2026年11月15日」「2026/11/15」「2026-11-15」などを YYYY-MM-DD に寄せる */
function parseOccurredDate(raw: string): string | undefined {
  const m = (raw || '').match(/(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})/);
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isNaN(Date.parse(iso)) ? undefined : iso;
}

function splitSignals(raw: string): string[] {
  return Array.from(
    new Set(
      (raw || '')
        .split(/[、,，・/／\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 8);
}

function parseMistakeBlock(lines: string[]): { draft: MistakeRecordDraft | null; recognized: boolean } {
  const values: Partial<Record<DraftFieldKey, string>> = {};
  let current: DraftFieldKey | null = null;
  let recognized = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = matchFieldLine(line);
    // 合図は1行1合図で列挙されることもあるので、続き行は「、」でつなぐ
    const joiner = (key: DraftFieldKey) => (key === 'signals' ? '、' : ' ');
    if (m) {
      recognized = true;
      values[m.key] = values[m.key] ? `${values[m.key]}${joiner(m.key)}${m.value}` : m.value;
      current = m.key;
    } else if (current) {
      // 項目行でない行は、直前の項目の続きとして足す（複数行の値・合図の列挙を拾う）
      values[current] = values[current] ? `${values[current]}${joiner(current)}${line}` : line;
    }
  }
  if (!recognized) return { draft: null, recognized: false };
  const problemTitle = (values.problemTitle || '').trim();
  const whatWrong = (values.whatWrong || '').trim();
  // 手がかりも内容も無いブロックは記録にしない
  if (!problemTitle && !whatWrong) return { draft: null, recognized: true };
  const sourceRaw = (values.source || '').trim();
  const subjectFromText = normalizeScienceSubject(values.subject || '')
    || normalizeScienceSubject(values.field || '');
  const subjectCategory = normalizeSubjectMistakeCategory(
    values.subjectCategory || values.kind || '', subjectFromText,
  );
  const subject = subjectFromText || subjectMistakeCategoryDef(subjectCategory)?.subject;
  return {
    recognized: true,
    draft: {
      problemTitle,
      sourceName: sourceRaw,
      sourceKind: normalizeMistakeSourceKind(sourceRaw),
      kind: normalizeMistakeKind(values.kind || ''),
      ...(subject ? { subject } : {}),
      ...(subjectCategory ? { subjectCategory } : {}),
      ...(normalizeMistakeDroppedLayer(values.droppedLayer || '')
        ? { droppedLayer: normalizeMistakeDroppedLayer(values.droppedLayer || '') } : {}),
      ...mistakeDetailFields(values as Partial<MistakeRecord>),
      whatWrong,
      shouldHave: (values.shouldHave || '').trim(),
      relatedSignals: splitSignals(values.signals || ''),
      field: (values.field || '').trim(),
      occurredAt: values.occurredAt ? parseOccurredDate(values.occurredAt) : undefined,
    },
  };
}

/**
 * 貼り付けテキストをパースする。多少の表記ゆれ・項目欠けでは落ちない。
 * skipped は「項目行はあるのに記録として成立しなかったブロック」の数。
 */
export function parseMistakeRecordsText(text: string): { drafts: MistakeRecordDraft[]; skipped: number } {
  if (!text || !text.trim()) return { drafts: [], skipped: 0 };
  const blocks = splitMistakeBlocks(text);
  const drafts: MistakeRecordDraft[] = [];
  let skipped = 0;
  for (const block of blocks) {
    const { draft, recognized } = parseMistakeBlock(block);
    if (draft) drafts.push(draft);
    else if (recognized) skipped++;
  }
  return { drafts, skipped };
}

// ----------------------------------------------------------------------------
// 問題との紐づけ
// ----------------------------------------------------------------------------

/** タイトル照合用に正規化する（空白・記号・英字大小を吸収） */
export function normalizeForTitleMatch(s: string): string {
  return (s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　]+/g, '')
    .replace(/[【】「」『』（）()[\]［］:：・,、。.…\-―ー~〜]/g, '');
}

/**
 * 記録のタイトル文字列から、アプリ内の問題を推定する。
 * 完全一致 → 部分一致（どちらかが他方を含む。最長一致が1つだけのとき）の順。
 * 曖昧な場合は無理に紐づけず undefined（未紐づけとして保存される）。
 */
export function matchProblemIdForTitle(title: string, problems: MathProblem[]): string | undefined {
  const target = normalizeForTitleMatch(title);
  if (!target) return undefined;
  const norms = (problems || []).map((p) => ({ id: p.id, norm: normalizeForTitleMatch(p.title || '') }));
  const exact = norms.find((n) => n.norm && n.norm === target);
  if (exact) return exact.id;
  if (target.length < 4) return undefined;
  let best: { id: string; score: number } | null = null;
  let tie = false;
  for (const n of norms) {
    if (!n.norm) continue;
    let score = 0;
    if (n.norm.includes(target)) score = target.length;
    else if (n.norm.length >= 6 && target.includes(n.norm)) score = n.norm.length;
    if (score > 0) {
      if (!best || score > best.score) {
        best = { id: n.id, score };
        tie = false;
      } else if (score === best.score && best.id !== n.id) {
        tie = true;
      }
    }
  }
  return best && !tie ? best.id : undefined;
}

// ----------------------------------------------------------------------------
// 取り込み（パース＋紐づけ＋ID採番）
// ----------------------------------------------------------------------------

export interface MistakeImportResult {
  records: MistakeRecord[];
  /** 項目行はあるのに記録として成立しなかったブロック数 */
  skipped: number;
  /** 問題に紐づいた件数 */
  linkedCount: number;
}

export function buildImportedMistakeRecords(
  text: string,
  problems: MathProblem[],
  now: Date = new Date()
): MistakeImportResult {
  const { drafts, skipped } = parseMistakeRecordsText(text);
  const createdAt = now.toISOString();
  const records: MistakeRecord[] = drafts.map((d) => {
    const problemId = d.problemTitle ? matchProblemIdForTitle(d.problemTitle, problems) : undefined;
    const linked = problemId ? problems.find((p) => p.id === problemId) : undefined;
    const subject = d.subject
      || (linked?.subjectPayload?.subject as ScienceSubject | undefined)
      || normalizeScienceSubject(linked?.field || '');
    const subjectCategory = normalizeSubjectMistakeCategory(d.subjectCategory || '', subject);
    return {
    id: createMistakeRecordId(createdAt),
    createdAt,
    problemTitle: d.problemTitle,
    problemId,
    sourceKind: d.sourceKind,
    sourceName: d.sourceName,
    kind: d.kind,
    ...(subject ? { subject } : {}),
    ...(subjectCategory ? { subjectCategory } : {}),
    ...(d.droppedLayer ? { droppedLayer: d.droppedLayer } : {}),
    ...mistakeDetailFields(d),
    whatWrong: d.whatWrong,
    shouldHave: d.shouldHave,
    relatedSignals: d.relatedSignals,
    field: d.field,
    occurredAt: d.occurredAt,
    };
  });
  return { records, skipped, linkedCount: records.filter((r) => r.problemId).length };
}

// ----------------------------------------------------------------------------
// あっちの AI に渡す指示文（取り込み欄の「指示文をコピー」で使う完成文）
// ----------------------------------------------------------------------------

export const MISTAKE_RECORD_INSTRUCTION = `【お願い：ミス記録の出力】
この振り返りの最後に、私のミスを学習アプリへ取り込むための「ミス記録」を、必ず次の形式で出力してください。

■ルール
・間違えた小問1つにつき、【ミス記録】で始まるブロックを1つ書く。同じ大問で複数小問を落としたら小問ごとに分ける。
・各項目は「項目名：内容」の形で、1項目1行で書く。
・分からない項目は行ごと省略してよい。推測で埋めない。
・「ミスの種類」は、次の6つから1つだけ選ぶ：合図の見落とし／方針ミス／計算ミス／条件の読み落とし／時間切れ／その他
・「科目」は化学／生物／物理／地学から1つ。「科目別分類」は科目に合うものだけを1つ選ぶ。化学：過不足／係数／物質量表。生物：部位混同／因果の向き／対照分離／キーワード落とし。物理：力の落とし／向き逆／保存則と運動方程式の選び／単位。地学：軸の向き／鍵層・不整合の見落とし／折れ点混同。合うものが無ければ行ごと省略する
・「落ちた層」は、モデル化・図示／誘導・条件切替／立式・計算・近似／論述の要素・因果抜け から、最初に崩れた所を1つ選ぶ。分からなければ省略する
・「合図」は、その問題で効いていた合図・ルールを短く書く。複数あれば「、」で区切る。
・ブロックの外に説明文を書かない。

■形式
【ミス記録】
問題：（問題の名前。大学・年度・大問番号など、分かる範囲で具体的に）
出典：（模試なら模試の名前、過去問演習なら大学と年度）
ミスの種類：（上の6つから1つ）
科目：（化学／生物／物理／地学）
科目別分類：（科目に合う分類を1つ。無ければ省略）
落ちた層：（モデル化・図示／誘導・条件切替／立式・計算・近似／論述の要素・因果抜け）
小問：（(2)など。無ければ省略）
場面：（どの実験・図表・条件で落ちたか）
落とし方：（どう落としたか）
連鎖の切れた場所：（前小問の何を使えなかったか。無ければ省略）
対照との差：（生物の実験だけ）
変えた条件：（生物だけ）
そろえた条件：（生物だけ）
測ったもの：（生物だけ）
読み始め：（地学だけ。どこから読むか）
軸の罠：（地学だけ）
間違えたこと：（何をどう間違えたか、1〜2文で短く）
本当は：（どうすべきだったか、1〜2文で短く）
合図：（関係する合図・ルール）
分野：（分野名。例：化学、生物、物理、地学）`;
