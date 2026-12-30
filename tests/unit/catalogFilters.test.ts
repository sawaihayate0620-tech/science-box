import { describe, expect, it } from 'vitest';
import {
  isUntouched,
  matchesRecordFilters,
  matchesYearRange,
  parseSourceKind,
  parseSourceYear,
  ProblemRecordFlags,
} from '../../src/lib/catalogFilters';

const flags = (patch: Partial<ProblemRecordFlags>): ProblemRecordFlags => ({
  mistake: false,
  realMistake: false,
  insightMemo: false,
  sideMemo: false,
  exercised: false,
  ...patch,
});

describe('記録の絞り込み', () => {
  it('複数選択は AND', () => {
    const f = flags({ mistake: true, exercised: true });
    expect(matchesRecordFilters(f, ['mistake'])).toBe(true);
    expect(matchesRecordFilters(f, ['mistake', 'exercised'])).toBe(true);
    expect(matchesRecordFilters(f, ['mistake', 'sideMemo'])).toBe(false);
    expect(matchesRecordFilters(f, [])).toBe(true);
  });

  it('一度も触ってないは記録が1つでもあれば外れる', () => {
    expect(isUntouched(flags({}))).toBe(true);
    expect(matchesRecordFilters(flags({}), ['untouched'])).toBe(true);
    expect(matchesRecordFilters(flags({ insightMemo: true }), ['untouched'])).toBe(false);
    expect(matchesRecordFilters(flags({ exercised: true }), ['untouched'])).toBe(false);
  });
});

describe('出典の種類（実データの表記）', () => {
  it('本番', () => {
    for (const s of ['北大2024', '北大 2015', '北大昔', '北大　昔', '後期', '他大学', '神戸2023', '筑波　2022', '九州 2025']) {
      expect(parseSourceKind(s), s).toBe('exam');
    }
  });

  it('模試', () => {
    for (const s of ['北大オープン', '北大オープン　2026', '2026北大実戦', '北大実践', '第1回駿台全国模試', '2025駿台実戦', '九州大学実戦模試', '本レ', '駿ベネ']) {
      expect(parseSourceKind(s), s).toBe('mock');
    }
  });

  it('予想問題', () => {
    expect(parseSourceKind('オリジナル予想問題')).toBe('predicted');
    expect(parseSourceKind('Z会予想問題')).toBe('predicted');
  });

  it('問題集・テキスト', () => {
    for (const s of ['北大理系化学研究', '北大理系生物研究', '重要問題集', '化学テキスト', '生物問題集', '物理テキスト', '地学問題集', '北大　分野別', 'Z会', 'その他問題集']) {
      expect(parseSourceKind(s), s).toBe('workbook');
    }
  });

  it('不明', () => {
    expect(parseSourceKind('')).toBe('unknown');
    expect(parseSourceKind('出典未設定')).toBe('unknown');
    expect(parseSourceKind(undefined)).toBe('unknown');
    expect(parseSourceKind('なにか新しい出典')).toBe('unknown');
  });
});

describe('年度', () => {
  it('西暦4桁を読み取る', () => {
    expect(parseSourceYear('北大2024')).toBe(2024);
    expect(parseSourceYear('筑波　2022')).toBe(2022);
    expect(parseSourceYear('2026北大実戦')).toBe(2026);
    expect(parseSourceYear('プラチカ')).toBeNull();
    expect(parseSourceYear('')).toBeNull();
  });

  it('範囲選択', () => {
    expect(matchesYearRange(2024, 'from2020')).toBe(true);
    expect(matchesYearRange(2019, 'from2020')).toBe(false);
    expect(matchesYearRange(2019, 'from2015')).toBe(true);
    expect(matchesYearRange(2019, 'before2020')).toBe(true);
    expect(matchesYearRange(null, 'from2020')).toBe(false);
    expect(matchesYearRange(null, 'unknown')).toBe(true);
    expect(matchesYearRange(2024, 'unknown')).toBe(false);
    expect(matchesYearRange(null, 'all')).toBe(true);
  });
});
