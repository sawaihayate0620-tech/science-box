import { describe, expect, it } from 'vitest';
import type { MathProblem, SmallUnit } from '../../src/types';
import { sanitizeAgentProposal } from '../../src/lib/agentInbox';
import {
  latestMissedKeywords, maskDiscourseKeyword, repeatedMissedKeywords,
} from '../../src/lib/discourseShelf';
import {
  chemistryCalculationBack, sanitizeReadingStartPin, sanitizeSmallUnits, selectSmallUnitsForReview,
} from '../../src/lib/smallUnits';
import {
  bioClassificationValues, problemMatchesBioClassification, sanitizeSubjectPayload,
} from '../../src/lib/subjectPayload';

const unit = (partial: Partial<SmallUnit>): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '落とし方',
  status: 'unseen', createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
  ...partial,
});
const problem = (partial: Partial<MathProblem>): MathProblem => ({
  id: 'p1', title: '素材', university: '', field: '化学', problemText: '', problemFile: null,
  createdAt: '2026-12-30T00:00:00.000Z', isWeak: false, chatHistory: [], ...partial,
});

describe('stage6 chemistry calculation', () => {
  it('裏3段が揃わない化学計算は今日の分に出ない', () => {
    const incomplete = unit({ subject: '化学', kind: 'calculation', subjectPayload: { subject: '化学', procedure: '手順' } });
    const complete = unit({
      id: 'u2', subject: '化学', kind: 'calculation',
      subjectPayload: { subject: '化学', procedure: '手順', verification: '検算' },
    });
    expect(chemistryCalculationBack(incomplete)).toBeNull();
    expect(selectSmallUnitsForReview([problem({ smallUnits: [incomplete, complete] })]).map((e) => e.unit.id)).toEqual(['u2']);
  });

  it('候補箱でも裏3段が揃わない化学計算候補は受け付けない', () => {
    const base = {
      id: 'c1', kind: 'small-unit', proposer: '巡回', createdAt: '2026-12-30T00:00:00.000Z',
      problemId: 'p1', unitSubject: '化学', unitKind: 'calculation',
      unitPrompt: '問い', unitAnswer: '答え', unitTrap: '落とし方',
    };
    expect(sanitizeAgentProposal(base)).toBeNull();
    expect(sanitizeAgentProposal({
      ...base, unitSubjectPayload: { subject: '化学', procedure: '手順', verification: '検算' },
    })?.unitSubjectPayload?.procedure).toBe('手順');
  });
});

describe('stage6 biology classification and keywords', () => {
  it('分野9分類だけ通り、章・テーマと合わせて棚を絞れる', () => {
    expect(sanitizeSubjectPayload({ subject: '生物', bioField: '代謝・エネルギー', bioChapter: '呼吸', bioTheme: 'ATP' }))
      .toMatchObject({ bioField: '代謝・エネルギー', bioChapter: '呼吸', bioTheme: 'ATP' });
    expect(sanitizeSubjectPayload({ subject: '生物', bioField: '未知分野' })).toBeUndefined();
    const p = problem({
      field: '生物',
      smallUnits: [unit({ subject: '生物', subjectPayload: { subject: '生物', bioField: '代謝・エネルギー', bioChapter: '呼吸' } })],
    });
    expect(problemMatchesBioClassification(p, { bioField: '代謝・エネルギー', bioChapter: '呼吸' })).toBe(true);
    expect(problemMatchesBioClassification(p, { bioField: '細胞・生体膜' })).toBe(false);
    expect(bioClassificationValues([p], 'bioChapter')).toEqual(['呼吸']);
  });

  it('直近の落とした語を伏せ、2回落とした語を拾う', () => {
    const submissions = [
      { id: 's1', answerText: 'a', submittedAt: '2026-12-29T00:00:00.000Z', missedKeywords: ['基質が飽和する', 'ATPが増える'] },
      { id: 's2', answerText: 'b', submittedAt: '2026-12-30T00:00:00.000Z', missedKeywords: ['基質が飽和する'] },
    ];
    expect(latestMissedKeywords(submissions)).toEqual(['基質が飽和する']);
    expect(maskDiscourseKeyword('ATP が増える')).toBe('□□□ □□□□');
    expect(repeatedMissedKeywords(submissions)).toEqual([{ keyword: '基質が飽和する', count: 2 }]);
  });
});

describe('stage6 earth reading-start pin', () => {
  it('相対座標だけ通り、旧単位はピンなしで読める', () => {
    expect(sanitizeReadingStartPin({ x: 0.2, y: 0.8 })).toEqual({ x: 0.2, y: 0.8 });
    expect(sanitizeReadingStartPin({ x: 1.2, y: 0.8 })).toBeUndefined();
    const units = sanitizeSmallUnits([
      unit({ subject: '地学', kind: 'reading-start', readingStartPin: { x: 0.2, y: 0.8 }, subjectPayload: { subject: '地学', axisTrap: 'H-R図は左が高温' } }),
      unit({ id: 'old', subject: '地学', kind: 'axis-trap' }),
    ], 'p1');
    expect(units?.[0].readingStartPin).toEqual({ x: 0.2, y: 0.8 });
    expect(units?.[0].subjectPayload?.axisTrap).toBe('H-R図は左が高温');
    expect(units?.[1].readingStartPin).toBeUndefined();
  });

  it('ピン候補は候補箱を通る', () => {
    const proposal = sanitizeAgentProposal({
      id: 'c2', kind: 'small-unit', proposer: '巡回', createdAt: '2026-12-30T00:00:00.000Z',
      problemId: 'p1', unitSubject: '地学', unitKind: 'reading-start',
      unitPrompt: 'どこから読む？', unitAnswer: '折れ点', unitTrap: '軸の向き',
      unitSubjectPayload: { subject: '地学', axisTrap: '深さは下向きが正' },
      readingStartPin: { x: 0.3, y: 0.4 },
    });
    expect(proposal?.readingStartPin).toEqual({ x: 0.3, y: 0.4 });
    expect(proposal?.unitSubjectPayload?.axisTrap).toBe('深さは下向きが正');
  });
});
