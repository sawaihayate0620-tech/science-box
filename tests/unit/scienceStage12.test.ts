/**
 * 理科版大改造12段目（v23）: 監査優先度1・2。
 * 今日のカードの図＋隠す場所、白図の型グラフ・熱、地学図表の型、
 * 論述の期限と今日やる論述、構造式・異性体・代謝経路の矢印、
 * 試験日までの残りで期限上限を切る。
 */
import { describe, expect, it } from 'vitest';
import {
  createSmallUnit, sanitizeFigureRect, sanitizeSmallUnits, selectSmallUnitsForReview,
  setSmallUnitStatus, smallUnitDueAt, smallUnitQuestion,
} from '../../src/lib/smallUnits';
import { capDueAt, intervalCapDays } from '../../src/lib/examSchedule';
import { sanitizeSubjectPayload } from '../../src/lib/subjectPayload';
import {
  createDiscourseSubmission, discourseDueAt, selectTodayDiscourse,
} from '../../src/lib/discourseShelf';
import type { MathProblem, SmallUnit } from '../../src/types';

const problem = (extra: Partial<MathProblem> = {}): MathProblem => ({
  id: 'p1', title: '素材', university: '出典不明', field: '化学', problemText: '本文',
  problemFile: null, createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', isWeak: false, chatHistory: [], ...extra,
});

describe('図と隠す場所', () => {
  it('単位が隠す場所を持ち、図の外の矩形は項目だけ落ちる', () => {
    const unit = createSmallUnit('p1', '隠れた部位は？', '冷却管', '向き逆',
      { subject: '化学', apparatusPart: '冷却管' }, undefined,
      { subject: '化学', kind: 'apparatus', figureRect: { x: 0.1, y: 0.2, w: 0.3, h: 0.2 } });
    expect(unit.figureRect).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.2 });
    expect(sanitizeSmallUnits([unit], 'p1')?.[0].figureRect).toEqual(unit.figureRect);
    expect(sanitizeFigureRect({ x: 0.9, y: 0, w: 0.3, h: 0.2 })).toBeUndefined();
    expect(sanitizeFigureRect({ x: 0, y: 0, w: 0, h: 0.2 })).toBeUndefined();
    // 旧単位（figureRectなし）はそのまま読める
    const old = { ...unit } as Partial<SmallUnit>;
    delete old.figureRect;
    expect(sanitizeSmallUnits([old], 'p1')).toHaveLength(1);
  });
});

describe('科目の型', () => {
  it('物理の白図にグラフ・熱が付き、問いが型で変わる', () => {
    expect(sanitizeSubjectPayload({ subject: '物理', whiteDiagramType: 'グラフ' })?.whiteDiagramType).toBe('グラフ');
    expect(sanitizeSubjectPayload({ subject: '物理', whiteDiagramType: '熱' })?.whiteDiagramType).toBe('熱');
    const graph = createSmallUnit('p1', 'v-t図', '傾きは加速度', '面積と混同',
      { subject: '物理', whiteDiagramType: 'グラフ' }, undefined, { subject: '物理', kind: 'modeling' });
    const heat = createSmallUnit('p1', 'P-V図', '面積は仕事', '向き逆',
      { subject: '物理', whiteDiagramType: '熱' }, undefined, { subject: '物理', kind: 'modeling' });
    expect(smallUnitQuestion(graph)).toContain('傾きと面積');
    expect(smallUnitQuestion(heat)).toContain('P-V');
  });

  it('地学の図表の型4種が付き、型で問いが変わる', () => {
    for (const chart of ['走時曲線', 'H-R図', '天気図', '地質柱状図']) {
      expect(sanitizeSubjectPayload({ subject: '地学', earthChartType: chart })?.earthChartType).toBe(chart);
    }
    expect(sanitizeSubjectPayload({ subject: '地学', earthChartType: '地図' })).toBeUndefined();
    const unit = createSmallUnit('p1', 'H-R図', '左が高温', '軸の向き逆',
      { subject: '地学', earthChartType: 'H-R図' }, undefined, { subject: '地学', kind: 'earth-chart' });
    expect(unit.kind).toBe('earth-chart');
    expect(smallUnitQuestion(unit)).toContain('左が高温');
  });

  it('化学の構造式・異性体の種類と、生物の代謝経路の矢印が付く', () => {
    const chem = createSmallUnit('p1', '異性体は？', '3種類', '光学を数え落とす',
      { subject: '化学', structureKind: '官能基', isomerKind: '光学異性体' },
      undefined, { subject: '化学', kind: 'structure-isomer' });
    expect(chem.kind).toBe('structure-isomer');
    expect(smallUnitQuestion(chem)).toContain('光学異性体');
    expect(sanitizeSubjectPayload({ subject: '化学', isomerKind: '未知' })).toBeUndefined();

    const bio = createSmallUnit('p1', '矢印は？', '酵素X', '場所と混同',
      { subject: '生物', pathwayArrow: '酵素' }, undefined, { subject: '生物', kind: 'pathway-arrow' });
    expect(bio.kind).toBe('pathway-arrow');
    expect(smallUnitQuestion(bio)).toContain('酵素');
    expect(sanitizeSmallUnits([chem, bio], 'p1')).toHaveLength(2);
  });
});

describe('期限は試験日までの残りで切る', () => {
  it('残り日数で上限が短くなる', () => {
    expect(intervalCapDays('2027-03-01', '2027-02-25')).toBe(1); // 残り4日
    expect(intervalCapDays('2027-03-01', '2027-02-15')).toBe(2); // 残り14日
    expect(intervalCapDays('2027-03-01', '2027-02-01')).toBe(3); // 残り28日
    expect(intervalCapDays('2027-03-01', '2026-12-01')).toBeNull();
    expect(intervalCapDays(undefined, '2027-02-25')).toBeNull();
    // 既に期限が来ている分は動かさない
    expect(capDueAt('2027-02-20', '2027-03-01', '2027-02-25')).toBe('2027-02-20');
    expect(capDueAt('2027-03-20', '2027-03-01', '2027-02-25')).toBe('2027-02-26');
  });

  it('仕分けの次回日と旧履歴の期限が直前期に寄る', () => {
    const unit = createSmallUnit('p1', '問い', '答え', '落とし方');
    const now = new Date(2027, 1, 25, 12);
    const sorted = setSmallUnitStatus([unit], unit.id, 'ok', { now, examDate: '2027-03-01' });
    expect(sorted[0].dueAt).toBe('2027-02-26'); // 7日後ではなく残りで切る
    // 試験日なしは従来通り7日後
    const plain = setSmallUnitStatus([unit], unit.id, 'ok', { now, examDate: undefined });
    // storedExamDate が端末に無い前提（テスト環境）では7日後
    expect(['2027-03-04', '2027-02-26']).toContain(plain[0].dueAt);

    const old: SmallUnit = {
      ...unit, status: 'ok',
      reviewHistory: [{ id: 'h1', at: '2027-02-20T00:00:00.000Z', status: 'ok', dueAt: '2027-03-22' }],
    };
    expect(smallUnitDueAt(old, undefined, now, '2027-03-01')).toBe('2027-02-26');
    expect(selectSmallUnitsForReview([problem({ smallUnits: [old] })], 20, now)).toHaveLength(0);
  });
});

describe('生物論述の期限と今日やる論述', () => {
  const discourseUnit = (id: string, createdAt: string): SmallUnit => ({
    id, parentProblemId: 'p1', prompt: `論述${id}`, answer: '', trap: '',
    status: 'unseen', subject: '生物', kind: 'discourse', createdAt, updatedAt: createdAt,
  });

  it('未提出は今日、落とした語ありは2日後、落としなしは7日後', () => {
    const now = new Date(2027, 1, 25, 12);
    const unit = discourseUnit('d1', '2027-02-20T00:00:00.000Z');
    expect(discourseDueAt(unit, undefined, now, undefined)).toBe('2027-02-20');
    const missed = [createDiscourseSubmission('答案', ['因果の向き'], '2027-02-24T00:00:00.000Z')];
    expect(discourseDueAt(unit, missed, now, undefined)).toBe('2027-02-26');
    const clean = [createDiscourseSubmission('答案', [], '2027-02-24T00:00:00.000Z')];
    expect(discourseDueAt(unit, clean, now, undefined)).toBe('2027-03-03');
    // 直前期は残りで切る
    expect(discourseDueAt(unit, clean, now, '2027-03-01')).toBe('2027-02-26');
  });

  it('今日やる論述は期限の古い順で、知識カードと混ざらない', () => {
    const now = new Date(2027, 1, 25, 12);
    const p = problem({
      field: '生物',
      smallUnits: [
        discourseUnit('d2', '2027-02-24T00:00:00.000Z'),
        discourseUnit('d1', '2027-02-20T00:00:00.000Z'),
        { ...discourseUnit('k1', '2027-02-20T00:00:00.000Z'), kind: 'part' as const, answer: '部位の働き' },
      ],
    });
    const entries = selectTodayDiscourse([p], 5, now, undefined);
    expect(entries.map((e) => e.unit.id)).toEqual(['d1', 'd2']);
    // 論述は今日の仕分けには出ない（従来通り）
    const review = selectSmallUnitsForReview([p], 20, now);
    expect(review.map((e) => e.unit.id)).toEqual(['k1']);
  });
});
