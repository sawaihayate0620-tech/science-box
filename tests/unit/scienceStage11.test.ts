/**
 * 理科版大改造11段目（v22）: dev・engの不足の取り込み。
 * 化学=系統分離の分岐めくり・装置図・グラフ読み取り、
 * 物理=白図の型・単位と次元の検算、生物=対照なし実験候補の停止・論述再提出、
 * 地学=読み始めピンの履歴・同じ軸の罠2回で罠だけの単位候補。
 */
import { describe, expect, it } from 'vitest';
import {
  createSmallUnit, mergeSmallUnits, physicsCalculationBack, repeatedAxisTraps,
  sanitizeSmallUnits, selectSmallUnitsForReview, separationBranch, setReadingStartPin,
  setSmallUnitStatus, smallUnitQuestion,
} from '../../src/lib/smallUnits';
import { sanitizeAgentProposal } from '../../src/lib/agentInbox';
import { planHokudaiImport } from '../../src/lib/hokudaiImport';
import {
  createDiscourseSubmission, mergeDiscourseSubmissions, sanitizeDiscourseSubmissions,
} from '../../src/lib/discourseShelf';
import { sanitizeSubjectPayload } from '../../src/lib/subjectPayload';
import type { MathProblem, SmallUnit } from '../../src/types';

const problem = (extra: Partial<MathProblem> = {}): MathProblem => ({
  id: 'p1', title: '素材', university: '出典不明', field: '化学', problemText: '本文',
  problemFile: null, createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', isWeak: false, chatHistory: [], ...extra,
});

describe('化学', () => {
  it('系統分離は1分岐=1単位で試薬と沈殿・色を双方向にめくれる', () => {
    const unit = createSmallUnit('p1', '試薬Xで？', '沈殿Y', '過剰で溶ける',
      { subject: '化学', reagent: '試薬X', precipitate: '沈殿Y', colorChange: '赤色' },
      'both', { subject: '化学', kind: 'separation' });
    expect(unit.kind).toBe('separation');
    expect(separationBranch(unit)).toEqual({ reagent: '試薬X', outcome: '沈殿Y・赤色' });
    expect(smallUnitQuestion(unit, 'forward')).toContain('何が沈む');
    expect(smallUnitQuestion(unit, 'reverse')).toContain('どの試薬');
    const entries = selectSmallUnitsForReview([problem({ smallUnits: [unit] })]);
    expect(entries.map((e) => e.direction).sort()).toEqual(['forward', 'reverse']);
  });

  it('装置図・グラフ読み取りの種類と問いが付く', () => {
    const apparatus = createSmallUnit('p1', '隠れた部位は？', '冷却管', '向き逆',
      { subject: '化学', apparatusPart: '冷却管' }, undefined, { subject: '化学', kind: 'apparatus' });
    const graph = createSmallUnit('p1', '終点は？', 'pH7付近', '半中和点と混同',
      { subject: '化学', graphPoint: '終点' }, undefined, { subject: '化学', kind: 'graph-reading' });
    expect(smallUnitQuestion(apparatus)).toContain('部位');
    expect(smallUnitQuestion(graph)).toContain('半中和点');
    expect(sanitizeSmallUnits([apparatus, graph], 'p1')).toHaveLength(2);
  });
});

describe('物理', () => {
  it('白図の型は波・回路・力学・グラフ・熱だけ通り、問いが型で変わる', () => {
    expect(sanitizeSubjectPayload({ subject: '物理', whiteDiagramType: '回路' })?.whiteDiagramType).toBe('回路');
    expect(sanitizeSubjectPayload({ subject: '物理', whiteDiagramType: '熱' })?.whiteDiagramType).toBe('熱');
    expect(sanitizeSubjectPayload({ subject: '物理', whiteDiagramType: '未知' })).toBeUndefined();
    const unit = createSmallUnit('p1', '回路図', '電流の向き', '電位の落差',
      { subject: '物理', whiteDiagramType: '回路' }, undefined, { subject: '物理', kind: 'modeling' });
    expect(smallUnitQuestion(unit)).toContain('電流の向き');
  });

  it('計算単位は単位・次元の検算が裏に無いと今日に出ず、候補も受け付けない', () => {
    const bare = createSmallUnit('p1', '速さは？', '3 m/s', '単位落とし',
      { subject: '物理', procedure: '距離÷時間' }, undefined, { subject: '物理', kind: 'physics-calculation' });
    expect(physicsCalculationBack(bare)).toBeNull();
    expect(selectSmallUnitsForReview([problem({ field: '物理', smallUnits: [bare] })])).toHaveLength(0);
    const ready = { ...bare, subjectPayload: { ...bare.subjectPayload, dimensionCheck: 'm÷s=m/s' } };
    expect(selectSmallUnitsForReview([problem({ field: '物理', smallUnits: [ready] })])).toHaveLength(1);
    const proposal = sanitizeAgentProposal({
      id: 'x1', kind: 'small-unit', problemId: 'p1', unitSubject: '物理',
      unitKind: 'physics-calculation', unitPrompt: '速さは？', unitAnswer: '3 m/s', unitTrap: '単位',
      unitSubjectPayload: { subject: '物理', procedure: '距離÷時間' },
    });
    expect(proposal).toBeNull();
  });
});

describe('生物', () => {
  it('対照が無い実験候補は候補箱に出す前に止まる', () => {
    const base = {
      id: 'x2', kind: 'small-unit', problemId: 'p1', unitSubject: '生物',
      unitKind: 'experiment', unitPrompt: '差は？', unitAnswer: '増えた',
    };
    expect(sanitizeAgentProposal(base)).toBeNull();
    expect(sanitizeAgentProposal({
      ...base, id: 'x3',
      unitSubjectPayload: { subject: '生物', difference: '条件Zだけ違う' },
    })).not.toBeNull();
    const plan = planHokudaiImport([
      '## 生物 2025 第1問', '- 科目: 生物', '- 年度: 2025', '- 大問: 第1問',
      '### 問題文', '架空の実験。', '### 小さい単位候補',
      '- 問い: 差は？ | 答え: 増えた | 種類: 実験差',
    ].join('\n'), [], []);
    expect(plan.counts.invalidUnitCandidates).toBe(1);
    expect(plan.lines.join('\n')).toContain('対照が無い実験候補');
  });

  it('論述の再提出は落とした語だけ伏せ、前の答案を消さない', () => {
    const first = createDiscourseSubmission('最初の答案', ['条件Zが増えるため'], '2026-12-30T00:00:00.000Z');
    const second = createDiscourseSubmission('書き直した答案', [], '2026-12-31T00:00:00.000Z',
      { resubmissionOf: first.id, maskedKeywords: ['条件Zが増えるため'] });
    const merged = mergeDiscourseSubmissions([first], [second]) || [];
    expect(merged).toHaveLength(2);
    expect(merged[0].answerText).toBe('最初の答案');
    expect(merged[1]).toMatchObject({ resubmissionOf: first.id, maskedKeywords: ['条件Zが増えるため'] });
    expect(sanitizeDiscourseSubmissions(merged)).toHaveLength(2);
  });
});

describe('地学', () => {
  it('読み始めピンの履歴が残り、合体でも消えない', () => {
    const unit = createSmallUnit('p1', 'どこから読む？', '左上', '軸の向き',
      { subject: '地学', axisTrap: '温度軸が逆' }, undefined,
      { subject: '地学', kind: 'reading-start', readingStartPin: { x: 0.1, y: 0.2 } });
    const moved = setReadingStartPin([unit], unit.id, { x: 0.3, y: 0.4 },
      new Date('2026-12-31T00:00:00.000Z'))[0];
    expect(moved.readingStartPin).toEqual({ x: 0.3, y: 0.4 });
    expect(moved.readingStartPinHistory).toHaveLength(2);
    const merged = mergeSmallUnits([unit], [moved]) || [];
    expect(merged[0].readingStartPinHistory).toHaveLength(2);
    expect(sanitizeSmallUnits([moved], 'p1')?.[0].readingStartPinHistory).toHaveLength(2);
  });

  it('同じ軸の罠を2回踏んだら罠だけの単位候補の対象になる', () => {
    let unit: SmallUnit = createSmallUnit('p1', 'どこから読む？', '左上', '温度軸が逆',
      { subject: '地学', axisTrap: '温度軸が逆' }, undefined,
      { subject: '地学', kind: 'axis-trap', readingStartPin: { x: 0.1, y: 0.2 } });
    let units = setSmallUnitStatus([unit], unit.id, 'vague', { now: new Date('2026-12-30T00:00:00') });
    expect(repeatedAxisTraps([{ id: 'p1', smallUnits: units }])).toHaveLength(0);
    units = setSmallUnitStatus(units, unit.id, 'impossible', { now: new Date('2026-12-31T00:00:00') });
    expect(repeatedAxisTraps([{ id: 'p1', smallUnits: units }]))
      .toEqual([{ problemId: 'p1', trap: '温度軸が逆', count: 2 }]);
    unit = units[0];
    expect(unit.reviewHistory).toHaveLength(2);
  });
});

describe('旧データ互換', () => {
  it('新しい項目が無い旧単位・旧提出がそのまま読める', () => {
    const old = {
      id: 'old-unit', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '',
      status: 'unseen', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    };
    expect(sanitizeSmallUnits([old], 'p1')?.[0]).toMatchObject({ id: 'old-unit', prompt: '問い' });
    const oldSubmission = {
      id: 'old-sub', answerText: '旧答案', submittedAt: '2026-12-01T00:00:00.000Z',
    };
    expect(sanitizeDiscourseSubmissions([oldSubmission])?.[0].answerText).toBe('旧答案');
  });
});
