/**
 * 理科版大改造5段目（v16）: 仕分け履歴と期限、科目ごとのミス分類、
 * 化学の手順・検算と物理の崩れる場面。
 * 旧データ（履歴・分類・新項目なし）がそのまま読めることを固定する。
 */
import { describe, expect, it } from 'vitest';
import {
  mergeSmallUnits,
  sanitizeSmallUnits,
  selectSmallUnitsForReview,
  setSmallUnitStatus,
  smallUnitDueAt,
  undoSmallUnitSort,
} from '../../src/lib/smallUnits';
import {
  mergeMistakeRecords,
  parseMistakeRecordsText,
  sanitizeMistakeRecords,
  type MistakeRecord,
} from '../../src/lib/mistakeRecords';
import { sanitizeSubjectPayload, subjectPayloadEntries } from '../../src/lib/subjectPayload';
import type { SmallUnit } from '../../src/types';

const unit = (patch: Partial<SmallUnit> = {}): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '',
  status: 'unseen', createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', ...patch,
});

describe('small unit review history and due dates', () => {
  it('分かったは7日→連続14日→30日、曖昧2日、無理当日で履歴に積む', () => {
    const at = (day: string) => new Date(`${day}T12:00:00`);
    let units = setSmallUnitStatus([unit()], 'u1', 'ok', { now: at('2027-01-01') });
    expect(units[0].reviewHistory?.map((e) => e.dueAt)).toEqual(['2027-01-08']);
    units = setSmallUnitStatus(units, 'u1', 'ok', { now: at('2027-01-08') });
    expect(units[0].reviewHistory?.map((e) => e.dueAt)).toEqual(['2027-01-08', '2027-01-22']);
    units = setSmallUnitStatus(units, 'u1', 'ok', { now: at('2027-01-22') });
    expect(units[0].dueAt).toBe('2027-02-21');
    units = setSmallUnitStatus(units, 'u1', 'vague', { now: at('2027-02-21') });
    expect(units[0].dueAt).toBe('2027-02-23');
    units = setSmallUnitStatus(units, 'u1', 'impossible', { now: at('2027-02-23') });
    expect(units[0].dueAt).toBe('2027-02-23');
    expect(units[0].reviewHistory).toHaveLength(5);
    // 曖昧・無理で連続が切れた後の分かったは7日に戻る
    units = setSmallUnitStatus(units, 'u1', 'ok', { now: at('2027-02-23') });
    expect(units[0].dueAt).toBe('2027-03-02');
  });

  it('今日の分は期限到来分だけ最大20件で、両方向は向きごとに期限を持つ', () => {
    const many = Array.from({ length: 25 }, (_, i) => unit({ id: `u${i}` }));
    const due = selectSmallUnitsForReview(
      [{ id: 'p1', smallUnits: many }], 20, new Date('2027-01-01T12:00:00'),
    );
    expect(due).toHaveLength(20);

    const both = unit({ direction: 'both', subject: '化学', kind: 'reaction' });
    let units = setSmallUnitStatus([both], 'u1', 'ok', {
      direction: 'forward', now: new Date('2027-01-01T12:00:00'),
    });
    let entries = selectSmallUnitsForReview(
      [{ id: 'p1', smallUnits: units }], 20, new Date('2027-01-01T12:00:00'),
    );
    expect(entries.map((e) => e.direction)).toEqual(['reverse']);
    units = undoSmallUnitSort(units, 'u1', { direction: 'forward' });
    entries = selectSmallUnitsForReview(
      [{ id: 'p1', smallUnits: units }], 20, new Date('2027-01-01T12:00:00'),
    );
    expect(entries.map((e) => e.direction)).toEqual(['forward', 'reverse']);
    // 取り消し印があるので、古いコピーと合体しても履歴は復活しない
    const sorted = setSmallUnitStatus([both], 'u1', 'ok', {
      direction: 'forward', now: new Date('2027-01-01T12:00:00'),
    });
    const undone = undoSmallUnitSort(sorted, 'u1', { direction: 'forward' });
    expect(mergeSmallUnits(sorted, undone)?.[0].reviewHistory).toBeUndefined();
  });

  it('履歴なし旧単位は状態と更新日から期限を引く', () => {
    const now = new Date('2027-01-10T12:00:00');
    expect(smallUnitDueAt(unit({ status: 'unseen' }), undefined, now)).toBe('2026-12-01');
    expect(smallUnitDueAt(unit({ status: 'impossible' }), undefined, now)).toBe('2026-12-01');
    expect(smallUnitDueAt(unit({ status: 'vague' }), undefined, now)).toBe('2026-12-03');
    expect(smallUnitDueAt(unit({ status: 'ok' }), undefined, now)).toBe('2026-12-08');
    const sanitized = sanitizeSmallUnits([{ ...unit(), reviewHistory: [{ id: 'x' }, null] }], 'p1');
    expect(sanitized?.[0].reviewHistory).toBeUndefined();
    expect(sanitized?.[0].prompt).toBe('問い');
  });
});

describe('subject mistake categories', () => {
  const record = (patch: Partial<MistakeRecord> = {}): MistakeRecord => ({
    id: 'm1', createdAt: '2027-01-01T00:00:00.000Z', problemTitle: '素材',
    sourceKind: 'past', sourceName: '', kind: 'other', whatWrong: '間違えた',
    shouldHave: '', relatedSignals: [], field: '', ...patch,
  });

  it('科目別分類を取り込み、科目と食い違う分類は落とす', () => {
    const { drafts } = parseMistakeRecordsText([
      '【ミス記録】', '問題：滴定', '科目：化学', '科目別分類：物質量表',
      '間違えたこと：表が崩れた', '分野：化学',
      '【ミス記録】', '問題：実験', '科目：生物', '科目別分類：係数',
      '間違えたこと：対照を分けた', '分野：生物',
    ].join('\n'));
    expect(drafts[0]).toMatchObject({ subject: '化学', subjectCategory: 'chem-amount-table' });
    expect(drafts[1].subject).toBe('生物');
    expect(drafts[1].subjectCategory).toBeUndefined();
  });

  it('分類なし旧記録はそのまま読め、合体で分類が落ちない', () => {
    expect(sanitizeMistakeRecords([record()])[0].subjectCategory).toBeUndefined();
    const classified = record({ subject: '物理', subjectCategory: 'phys-force-omission' });
    expect(mergeMistakeRecords([record()], [classified])[0].subjectCategory)
      .toBe('phys-force-omission');
    expect(mergeMistakeRecords([classified], [record()])[0].subjectCategory)
      .toBe('phys-force-omission');
  });
});

describe('chemistry and physics back-side fields', () => {
  it('化学は手順・検算、物理は崩れる場面を裏に持てる', () => {
    const chem = sanitizeSubjectPayload({
      subject: '化学', procedure: '物質量表を書く', verification: '単位と有効数字を見る',
    });
    expect(subjectPayloadEntries(chem).map((e) => e.label)).toEqual(['手順', '検算']);
    const phys = sanitizeSubjectPayload({
      subject: '物理', law: '運動量保存', applicability: '外力の力積が無視できる',
      breakdownScene: '壁から力積を受ける衝突',
    });
    expect(subjectPayloadEntries(phys).map((e) => e.label))
      .toEqual(['法則', '適用条件', '崩れる場面']);
    expect(sanitizeSubjectPayload({ subject: '化学' })).toBeUndefined();
  });
});
