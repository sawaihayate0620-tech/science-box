import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { buildTransferPractice, deterministicShuffle, isOrderCorrect } from '../../src/lib/transferPractice';
import type { MathProblem, SmallUnit } from '../../src/types';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const unit = (partial: Partial<SmallUnit>): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '落とし方',
  status: 'unseen', createdAt: '2027-02-01T00:00:00.000Z', updatedAt: '2027-02-01T00:00:00.000Z',
  ...partial,
});

const problem = (): Pick<MathProblem, 'id' | 'field' | 'subjectPayload' | 'smallUnits' | 'guidanceChain'> => ({
  id: 'p1',
  field: '生物',
  smallUnits: [
    unit({ id: 'u1', prompt: '対照との差は', answer: '差A', guidanceOrder: 1, kind: 'experiment',
      requiredPieces: ['対照との差', '因果の向き', '必須キーワード'], conditionChange: '対照を入れ替える' }),
    unit({ id: 'u2', prompt: '結論は', answer: '結論B', guidanceOrder: 2, kind: 'discourse' }),
    unit({ id: 'u3', prompt: '消えた単位', deletedAt: '2027-02-02T00:00:00.000Z' }),
  ],
  guidanceChain: [
    { id: 's1', order: 1, label: '(1)', unitId: 'u1' },
    { id: 's2', order: 2, label: '(2)', unitId: 'u2', conditionChange: '条件が変わる' },
  ],
});

describe('v32 transfer practice inside problem solving', () => {
  it('version is 44', () => { expect(APP_VERSION).toBe(45); });

  it('builds variant, hidden guidance, causal pieces, and combined units from existing material only', () => {
    const practice = buildTransferPractice(problem());
    expect(practice.units.map((u) => u.id)).toEqual(['u1', 'u2']); // 削除印は使わない
    expect(practice.conditionSeeds.map((s) => s.text)).toContain('対照を入れ替える');
    expect(practice.conditionSeeds.map((s) => s.text)).toContain('条件が変わる');
    expect(practice.steps.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(practice.hiddenSteps.map((s) => s.id)).not.toEqual(['s1', 's2']);
    expect(practice.causalPieces).toEqual(['対照との差', '因果の向き', '必須キーワード']);
    expect([...practice.shuffledPieces].sort()).toEqual([...practice.causalPieces].sort());
    expect(practice.shuffledPieces).not.toEqual(practice.causalPieces);
    expect(practice.combinedUnits.map((u) => u.id)).toEqual(['u1', 'u2']);
  });

  it('empty and single-material problems stay readable without inventing material', () => {
    const empty = buildTransferPractice({ id: 'p0', field: '化学', smallUnits: [] });
    expect(empty.units).toEqual([]);
    expect(empty.hiddenSteps).toEqual([]);
    expect(empty.combinedUnits).toEqual([]);
    const single = buildTransferPractice({ id: 'p2', field: '化学', smallUnits: [unit({ id: 'only' })] });
    expect(single.hiddenSteps).toEqual([]);
    expect(single.combinedUnits).toHaveLength(1);
    expect(single.causalPieces.length).toBeGreaterThanOrEqual(2);
  });

  it('shuffle is deterministic and order check needs every item', () => {
    expect(deterministicShuffle([1, 2, 3], 'x')).toEqual(deterministicShuffle([1, 2, 3], 'x'));
    expect(isOrderCorrect(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(isOrderCorrect(['b', 'a'], ['a', 'b'])).toBe(false);
    expect(isOrderCorrect(['a'], ['a', 'b'])).toBe(false);
  });

  it('section sits after mistake records and before patrol question, with mistake handoff', () => {
    const app = source('src/App.tsx');
    expect(app.indexOf('<MistakeRecordsSection')).toBeLessThan(app.indexOf('<TransferPracticeSection'));
    expect(app.indexOf('<TransferPracticeSection')).toBeLessThan(app.indexOf('data-testid="problem-talk-box"'));
    expect(app.indexOf('<TransferPracticeSection')).toBeLessThan(app.indexOf('data-testid="problem-auxiliary-section"'));
    const section = source('src/components/TransferPracticeSection.tsx');
    for (const id of ['transfer-variant', 'transfer-hidden-guidance', 'transfer-causal', 'transfer-combined', 'transfer-write-mistake']) {
      expect(section).toContain(id);
    }
    // 保存形式・同期・削除・移行には触らない
    expect(section).not.toContain('localStorage');
    expect(source('src/lib/transferPractice.ts')).not.toContain('githubGistSync');
  });
});
