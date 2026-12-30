/**
 * 問題一覧の絞り込み（記録・出典・年度）の判定ロジック。
 * 出典は university 欄の自由文字から読み取るだけで、データは書き換えない。
 * 分類は実データ（2026-12-12 時点の君の問題ぜんぶ1,787問）の表記に合わせた。
 */

export type RecordFilterKey =
  | 'mistake'
  | 'realMistake'
  | 'insightMemo'
  | 'sideMemo'
  | 'exercised'
  | 'untouched';

export const RECORD_FILTER_OPTIONS: { key: RecordFilterKey; label: string }[] = [
  { key: 'mistake', label: 'ミス記録あり' },
  { key: 'realMistake', label: '実戦ミス記録あり' },
  { key: 'insightMemo', label: '気づきメモあり' },
  { key: 'sideMemo', label: '付箋メモあり' },
  { key: 'exercised', label: '演習したことあり' },
  { key: 'untouched', label: '一度も触ってない' },
];

/** 問題ごとの記録の有無（App 側で各記録から集めた問題ID集合＋気づきメモ） */
export interface ProblemRecordFlags {
  mistake: boolean;
  realMistake: boolean;
  insightMemo: boolean;
  sideMemo: boolean;
  exercised: boolean;
}

export function isUntouched(flags: ProblemRecordFlags): boolean {
  return !flags.mistake && !flags.realMistake && !flags.insightMemo && !flags.sideMemo && !flags.exercised;
}

/** 記録の絞り込み（複数選択は AND。「一度も触ってない」は単独で使う想定） */
export function matchesRecordFilters(
  flags: ProblemRecordFlags,
  selected: RecordFilterKey[]
): boolean {
  return selected.every((key) => (key === 'untouched' ? isUntouched(flags) : flags[key]));
}

export type SourceKind = 'exam' | 'mock' | 'predicted' | 'workbook' | 'unknown';

export const SOURCE_KIND_OPTIONS: { key: SourceKind | 'all'; label: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 'exam', label: '本番' },
  { key: 'mock', label: '模試' },
  { key: 'predicted', label: '予想問題' },
  { key: 'workbook', label: '問題集・テキスト' },
  { key: 'unknown', label: '不明' },
];

/** university 欄から年度（西暦4桁）を読み取る。無ければ null */
export function parseSourceYear(university: string | undefined | null): number | null {
  const m = (university || '').match(/(?:19|20)\d{2}/);
  return m ? Number(m[0]) : null;
}

const MOCK_PATTERN = /オープン|実戦|実践|模試|本レ|駿ベネ/;
const EXAM_PATTERN = /北大\s*\d{4}|北大[\s　]*昔|神戸|筑波|九州\s*\d{4}|他大学|^後期$/;
const WORKBOOK_PATTERN =
  /プラチカ|青チャート|解法への道|入試のツボ|マスマティック|XS|ZS|重要|いっしき|分野別|研究|テキスト|難関国公立|ハッと目覚める|統計的な推測|問題集|駿台その他|Z会/;

/**
 * university 欄の自由文字から出典の種類を読み取る。
 * 実データの表記: 北大2024・神戸 2025・筑波 2024・九州 2025・北大昔・後期・他大学＝本番、
 * 北大オープン・2026北大実戦・第1回駿台全国模試・本レ・駿ベネ＝模試、
 * オリジナル予想問題・Z会予想問題＝予想問題、
 * プラチカ・青チャート・XS §4・北大 分野別など＝問題集・テキスト。
 * 空・出典未設定・どれにも当たらないものは不明。
 */
export function parseSourceKind(university: string | undefined | null): SourceKind {
  const text = (university || '').trim();
  if (!text || text === '出典未設定') return 'unknown';
  if (text.includes('予想問題')) return 'predicted';
  if (MOCK_PATTERN.test(text)) return 'mock';
  if (EXAM_PATTERN.test(text)) return 'exam';
  if (WORKBOOK_PATTERN.test(text)) return 'workbook';
  return 'unknown';
}

export type YearRangeKey = 'all' | 'from2020' | 'from2015' | 'before2020' | 'unknown';

export const YEAR_RANGE_OPTIONS: { key: YearRangeKey; label: string }[] = [
  { key: 'all', label: '年度すべて' },
  { key: 'from2020', label: '2020年以降' },
  { key: 'from2015', label: '2015年以降' },
  { key: 'before2020', label: '2020年より前' },
  { key: 'unknown', label: '年度不明' },
];

export function matchesYearRange(year: number | null, range: YearRangeKey): boolean {
  switch (range) {
    case 'all':
      return true;
    case 'from2020':
      return year !== null && year >= 2020;
    case 'from2015':
      return year !== null && year >= 2015;
    case 'before2020':
      return year !== null && year < 2020;
    case 'unknown':
      return year === null;
  }
}
