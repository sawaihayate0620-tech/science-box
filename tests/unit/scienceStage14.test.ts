import { describe, expect, it } from 'vitest';
import {
  earthFailedStep, earthReadingChain, repeatedMissedRequiredPieces,
  selectSmallUnitsForReview,
} from '../../src/lib/smallUnits';
import {
  isDiscourseUnit, requiredPiecesFromMissedKeywords, selectTodayDiscourse, splitBioShelves,
} from '../../src/lib/discourseShelf';
import { earthReadingPattern } from '../../src/lib/subjectPayload';
import {
  mergeProblemWhiteOutputPhoto, sanitizeWhiteOutputPhotoFile,
} from '../../src/lib/figureAnnotations';
import { sanitizeAgentInboxDoc, type AgentProposal } from '../../src/lib/agentInbox';
import type { MathProblem, SmallUnit } from '../../src/types';

const unit = (patch: Partial<SmallUnit> = {}): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '罠',
  status: 'unseen', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
  ...patch,
});
const history = (missedPieces: string[], at = '2026-12-28T00:00:00.000Z') => [{
  id: `h-${at}-${missedPieces.join('-')}`, at, status: 'vague' as const,
  dueAt: '2026-12-20', missedPieces,
}];

describe('v25 bio shelves fully separated', () => {
  const problem = {
    id: 'p1', title: '生物', field: '生物',
    smallUnits: [
      unit({ id: 'k1', subject: '生物', kind: 'part', prompt: '部位' }),
      unit({ id: 'd1', subject: '生物', kind: 'discourse', prompt: '論述' }),
      unit({ id: 'e1', subject: '生物', kind: 'experiment', prompt: '実験差' }),
    ],
    discourseSubmissions: [
      { id: 's1', answerText: '答案1', submittedAt: '2026-12-25T00:00:00.000Z', missedKeywords: ['対照より増えたため', '酵素が働く'] },
      { id: 's2', answerText: '答案2', submittedAt: '2026-12-27T00:00:00.000Z', missedKeywords: ['対照より増えたため'] },
    ],
  } as unknown as MathProblem;

  it('discourse and experiment never enter today sorting limit', () => {
    expect(isDiscourseUnit({ kind: 'experiment' })).toBe(true);
    const entries = selectSmallUnitsForReview([problem], 20, new Date('2026-12-30T09:00:00'));
    expect(entries.map((e) => e.unit.id)).toEqual(['k1']);
    const shelves = splitBioShelves(problem);
    expect(shelves.knowledge.map((u) => u.id)).toEqual(['k1']);
    expect(shelves.discourse.map((u) => u.id)).toEqual(['d1', 'e1']);
  });

  it('required pieces are made from missed keywords, most-missed first', () => {
    expect(requiredPiecesFromMissedKeywords(problem.discourseSubmissions))
      .toEqual(['対照より増えたため', '酵素が働く']);
    expect(requiredPiecesFromMissedKeywords([])).toBeUndefined();
    expect(requiredPiecesFromMissedKeywords([
      { id: 's', answerText: 'a', submittedAt: '2026-12-27T00:00:00.000Z', missedKeywords: ['一語だけ'] },
    ])).toEqual(['一語だけ', '対照との差']);
  });

  it('today discourse carries pieces from missed keywords, separate from sorting', () => {
    const today = selectTodayDiscourse([problem], 5, new Date('2026-12-30T09:00:00'), undefined);
    expect(today.length).toBeGreaterThan(0);
    expect(today[0].requiredPieces).toEqual(['対照より増えたため', '酵素が働く']);
  });
});

describe('v25 earth reading pattern and 3-step chain', () => {
  it('each chart type has a fixed start/trap/conclusion pattern', () => {
    for (const type of ['走時曲線', 'H-R図', '天気図', '地質柱状図']) {
      const pattern = earthReadingPattern(type);
      expect(pattern?.start).toBeTruthy();
      expect(pattern?.trap).toBeTruthy();
      expect(pattern?.conclusion).toBeTruthy();
    }
    expect(earthReadingPattern('未知の図')).toBeUndefined();
  });

  it('chain is limited to start -> trap -> conclusion, unit trap wins', () => {
    const chain = earthReadingChain(unit({
      subject: '地学', kind: 'earth-chart', trap: 'この図の罠',
      subjectPayload: { subject: '地学', earthChartType: 'H-R図' },
    }));
    expect(chain?.map((s) => s.label)).toEqual(['読み始め', '罠', '結論']);
    expect(chain?.[0].text).toContain('左が高温');
    expect(chain?.[1].text).toBe('この図の罠');
    expect(earthReadingChain(unit({ subject: '化学' }))).toBeUndefined();
  });

  it('failed step is derived and prioritized next time', () => {
    const failed = unit({
      id: 'earth-failed', subject: '地学', kind: 'earth-chart',
      reviewHistory: history(['軸・凡例の向き']),
    });
    const plain = unit({ id: 'earth-plain', subject: '地学', kind: 'earth-chart' });
    expect(earthFailedStep(failed)).toBe('trap');
    const problem = { id: 'p1', field: '地学', smallUnits: [plain, failed] } as unknown as MathProblem;
    const entries = selectSmallUnitsForReview([problem], 20, new Date('2026-12-30T09:00:00'));
    // 同じ期限・状態なら、間違えた段がある方を先に出す
    expect(entries[0].unit.id).toBe('earth-failed');
  });
});

describe('v25 chemistry/physics missed pieces and white output photo', () => {
  it('same required piece missed twice becomes a candidate target (chem/phys only)', () => {
    const problem = {
      id: 'p1', field: '化学',
      smallUnits: [
        unit({
          id: 'c1', subject: '化学', kind: 'calculation',
          reviewHistory: [
            ...history(['検算'], '2026-12-26T00:00:00.000Z'),
            ...history(['検算', '単位・有効数字'], '2026-12-28T00:00:00.000Z'),
          ],
        }),
        unit({ id: 'b1', subject: '生物', kind: 'part', reviewHistory: history(['部位の名前']) }),
      ],
    } as unknown as MathProblem;
    expect(repeatedMissedRequiredPieces(problem)).toEqual([
      { unitId: 'c1', piece: '検算', count: 2, subject: '化学', kind: 'calculation' },
    ]);
  });

  it('white output photo sanitizes, merges by time, deletion propagates, old data readable', () => {
    const photo = { name: '白紙.jpg', mimeType: 'image/jpeg', data: 'data:image/jpeg;base64,abc' };
    expect(sanitizeWhiteOutputPhotoFile(photo)).toEqual(photo);
    expect(sanitizeWhiteOutputPhotoFile({ data: '壊れた' })).toBeUndefined();
    expect(sanitizeWhiteOutputPhotoFile(null)).toBeNull();
    expect(mergeProblemWhiteOutputPhoto({}, {})).toEqual({
      whiteOutputPhotoFile: undefined, whiteOutputPhotoUpdatedAt: undefined,
    });
    const merged = mergeProblemWhiteOutputPhoto(
      { whiteOutputPhotoFile: photo, whiteOutputPhotoUpdatedAt: '2026-12-29T00:00:00.000Z' },
      { whiteOutputPhotoFile: null, whiteOutputPhotoUpdatedAt: '2026-12-30T00:00:00.000Z' },
    );
    expect(merged.whiteOutputPhotoFile).toBeNull();
  });
});

describe('v25 candidate box promise', () => {
  it('rejected small-unit candidate is not reproposed under a new id', () => {
    const base: AgentProposal = {
      id: 'old', kind: 'small-unit', proposer: '巡回', status: 'rejected',
      createdAt: '2026-12-29T00:00:00.000Z', problemId: 'p1', problemTitle: '素材',
      unitSubject: '化学', unitPrompt: '問い', unitAnswer: '答え',
      unitFingerprint: 'p1|問い|答え',
    };
    const doc = sanitizeAgentInboxDoc({
      versionId: 'v', updatedAt: '2026-12-30T00:00:00.000Z', prunedProposalIds: [],
      proposals: [base, { ...base, id: 'new', status: 'pending' }],
    });
    expect(doc?.proposals.map((p) => p.id)).toEqual(['old']);
  });
});
