/**
 * 理科版大改造4段目（v15）: 巡回提案の小さい単位候補箱、
 * 生物の論述棚（提出記録・AIフィードバック）、保存使用量表示。
 * 旧データ（候補・提出・使用量なし）がそのまま読めることを固定する。
 */
import { describe, expect, it } from 'vitest';
import {
  sanitizeAgentInboxDoc,
  sanitizeAgentProposal,
  smallUnitProposalFingerprint,
} from '../../src/lib/agentInbox';
import {
  attachDiscourseFeedback,
  createDiscourseSubmission,
  mergeDiscourseSubmissions,
  sanitizeDiscourseSubmissions,
  splitBioShelves,
} from '../../src/lib/discourseShelf';
import { selectSmallUnitsForReview } from '../../src/lib/smallUnits';
import { storageLevelForPercent, toStorageEstimateInfo } from '../../src/lib/storageEstimate';

const baseProposal = {
  id: 'p1', kind: 'small-unit', proposer: '巡回', createdAt: '2026-12-30T00:00:00.000Z',
  status: 'pending', problemId: 'prob1', problemTitle: '素材',
  unitSubject: '生物', unitKind: 'part', unitPrompt: 'この部位は？', unitAnswer: '葉緑体',
  unitTrap: 'ミトコンドリアと混同', figureRect: { x: 0.1, y: 0.2, w: 0.3, h: 0.2 },
};

describe('small-unit candidate box', () => {
  it('候補は素材・科目・種類・問い・答え・落とし方・座標を持つ', () => {
    const p = sanitizeAgentProposal(baseProposal);
    expect(p?.unitSubject).toBe('生物');
    expect(p?.unitKind).toBe('part');
    expect(p?.figureRect).toEqual({ x: 0.1, y: 0.2, w: 0.3, h: 0.2 });
    expect(p?.unitFingerprint).toBe(
      smallUnitProposalFingerprint({ problemId: 'prob1', unitPrompt: 'この部位は？', unitAnswer: '葉緑体' }),
    );
  });

  it('問い・答えが無い候補と、科目と食い違う種類は落とす／種類だけ落とす', () => {
    expect(sanitizeAgentProposal({ ...baseProposal, unitAnswer: '' })).toBeNull();
    expect(sanitizeAgentProposal({ ...baseProposal, unitKind: 'reaction' })?.unitKind).toBeUndefined();
    expect(sanitizeAgentProposal({ ...baseProposal, figureRect: { x: 0.9, y: 0, w: 0.5, h: 0.5 } })?.figureRect).toBeUndefined();
  });

  it('却下・反映済みと同じ内容の再提案は受け付けない', () => {
    const doc = sanitizeAgentInboxDoc({
      versionId: 'v', updatedAt: '2026-12-30T00:00:00.000Z', prunedProposalIds: [],
      proposals: [
        { ...baseProposal, id: 'old', status: 'rejected', unitPrompt: undefined, unitAnswer: undefined,
          unitFingerprint: smallUnitProposalFingerprint({ problemId: 'prob1', unitPrompt: 'この部位は？', unitAnswer: '葉緑体' }) },
        { ...baseProposal, id: 'new-again' },
        { ...baseProposal, id: 'other', unitPrompt: '別の問い？' },
      ],
    });
    expect(doc?.proposals.map((p) => p.id)).toEqual(['old', 'other']);
  });
});

describe('biology discourse shelf', () => {
  const problem = {
    field: '["生物"]',
    smallUnits: [
      { id: 'u1', parentProblemId: 'p', prompt: '部位', answer: 'a', trap: '', status: 'unseen' as const, subject: '生物' as const, kind: 'part' as const, createdAt: '', updatedAt: '' },
      { id: 'u2', parentProblemId: 'p', prompt: '論述', answer: 'a', trap: '', status: 'unseen' as const, subject: '生物' as const, kind: 'discourse' as const, createdAt: '', updatedAt: '' },
      { id: 'u3', parentProblemId: 'p', prompt: '実験差', answer: 'a', trap: '', status: 'vague' as const, subject: '生物' as const, kind: 'experiment' as const, createdAt: '', updatedAt: '' },
    ],
  };

  it('知識カード棚と論述棚に分かれ、論述単位は今日の分に出ない', () => {
    const shelves = splitBioShelves(problem);
    expect(shelves.knowledge.map((u) => u.id)).toEqual(['u1']);
    expect(shelves.discourse.map((u) => u.id)).toEqual(['u2', 'u3']);
    const review = selectSmallUnitsForReview([{ id: 'p', smallUnits: problem.smallUnits }]);
    // v25: 論述棚（論述・実験差）は今日の仕分け上限に入らない
    expect(review.map((e) => e.unit.id)).toEqual(['u1']);
  });

  it('提出記録に落とした語とAIフィードバックが積み、合体で消えない', () => {
    const sub = createDiscourseSubmission('答案', ['基質が飽和する'], '2026-12-30T00:00:00.000Z');
    const withFeedback = attachDiscourseFeedback([sub], sub.id, '因果が1つ抜けている', '2026-12-30T01:00:00.000Z');
    expect(withFeedback[0].missedKeywords).toEqual(['基質が飽和する']);
    expect(withFeedback[0].aiFeedback).toContain('因果');
    const merged = mergeDiscourseSubmissions([sub], withFeedback);
    expect(merged?.[0].aiFeedback).toContain('因果');
    // 旧データ（提出なし・壊れた提出）はそのまま
    expect(sanitizeDiscourseSubmissions(undefined)).toBeUndefined();
    expect(sanitizeDiscourseSubmissions([{ id: 'x' }, null])).toBeUndefined();
  });
});

describe('storage estimate', () => {
  it('80%注意・95%危険、取れない値は null', () => {
    expect(storageLevelForPercent(79.9)).toBe('ok');
    expect(storageLevelForPercent(80)).toBe('warn');
    expect(storageLevelForPercent(95)).toBe('danger');
    expect(toStorageEstimateInfo({ usage: 800, quota: 1000 })).toMatchObject({ percent: 80, level: 'warn' });
    expect(toStorageEstimateInfo({ usage: undefined, quota: 1000 })).toBeNull();
    expect(toStorageEstimateInfo({ usage: 10, quota: 0 })).toBeNull();
    expect(toStorageEstimateInfo(null)).toBeNull();
  });
});
