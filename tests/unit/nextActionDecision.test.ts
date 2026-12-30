import { describe, expect, it } from 'vitest';
import { nextActionButtonLabel, nextActionDecisionParts } from '../../src/lib/nextActionDecision';

describe('nextActionButtonLabel', () => {
  it('決めていない問題は従来通り', () => {
    expect(nextActionButtonLabel(undefined)).toBe('次にどうする');
    expect(nextActionButtonLabel({ memo: false, exam: false, single: false, review: false })).toBe('次にどうする');
  });
  it('1つ決めたら中身が出る', () => {
    expect(nextActionButtonLabel({ memo: true, exam: false, single: false, review: false })).toBe('決めた：設計図演習');
    expect(nextActionButtonLabel({ memo: false, exam: true, single: false, review: false })).toBe('決めた：本番セット');
    // 復習リストだけでは出さない（v259）
    expect(nextActionButtonLabel({ memo: false, exam: false, single: false, review: true })).toBe('次にどうする');
  });
  it('複数決めたら全部出る', () => {
    expect(nextActionButtonLabel({ memo: true, exam: true, single: true, review: true })).toBe(
      '決めた：設計図演習・本番セット・1問演習'
    );
    expect(nextActionDecisionParts({ memo: true, exam: false, single: true, review: true })).toEqual([
      '設計図演習',
      '1問演習',
    ]);
    expect(nextActionButtonLabel({ memo: false, exam: false, single: true, review: false })).toBe(
      '決めた：1問演習'
    );
  });
});
