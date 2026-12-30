import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BOTTOM_BAR_TABS, DEFAULT_TAB_ORDER, PRIMARY_TAB_ORDER,
  primaryTabFor, sanitizeBottomBarTabs, sanitizeTabOrder,
} from '../../src/lib/tabOrder';
import {
  effectiveRequiredPieces, sanitizeRequiredPieces, sanitizeSmallUnits, setSmallUnitStatus,
} from '../../src/lib/smallUnits';
import { previousGuidanceStep, sanitizeGuidanceChain } from '../../src/lib/guidanceChain';
import {
  agentProposalOneLine, capSmallUnitProposals, sanitizeAgentInboxDoc,
  smallUnitCandidateCap, type AgentProposal,
} from '../../src/lib/agentInbox';
import { planHokudaiImport } from '../../src/lib/hokudaiImport';
import {
  buildImportedMistakeRecords, mergeMistakeRecords, sanitizeMistakeRecords,
} from '../../src/lib/mistakeRecords';
import type { MathProblem, SmallUnit } from '../../src/types';

const unit = (patch: Partial<SmallUnit> = {}): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '罠',
  status: 'unseen', createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
  ...patch,
});

describe('v26 four tabs', () => {
  it('primary tabs put problem list and today recommendations first', () => {
    expect(PRIMARY_TAB_ORDER).toEqual(['materials', 'today', 'candidates', 'vault']);
    expect(DEFAULT_TAB_ORDER).toEqual(PRIMARY_TAB_ORDER);
    expect(DEFAULT_BOTTOM_BAR_TABS).toEqual(PRIMARY_TAB_ORDER);
  });
  it('legacy ids migrate without reviving home/review/notes entrances', () => {
    expect(sanitizeTabOrder(['home', 'review', 'notes', 'crossNotes', 'examVault']))
      .toEqual(['materials', 'today', 'vault', 'candidates']);
    expect(sanitizeBottomBarTabs(['home', 'review', 'notes', 'vault']))
      .toEqual(['materials', 'today', 'vault', 'candidates']);
    expect(primaryTabFor('home')).toBe('materials');
    expect(primaryTabFor('review')).toBe('today');
    expect(primaryTabFor('crossNotes')).toBe('materials');
    expect(primaryTabFor('candidates')).toBe('candidates');
  });
});

describe('v24 required pieces', () => {
  it('sanitizes to 2-4 pieces and old units get subject defaults', () => {
    expect(sanitizeRequiredPieces(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', 'd']);
    expect(sanitizeRequiredPieces(['only'])).toBeUndefined();
    expect(effectiveRequiredPieces(unit({ subject: '物理', kind: 'modeling' })))
      .toEqual(['図（力・軸・向き）', '法則の選び方', '適用条件']);
    expect(effectiveRequiredPieces(unit({ requiredPieces: ['骨格', '検算'] })))
      .toEqual(['骨格', '検算']);
  });
  it('missed pieces are recorded in sorting history and survive sanitize', () => {
    const sorted = setSmallUnitStatus([unit()], 'u1', 'vague', {
      now: new Date('2026-12-30T09:00:00'), missedPieces: ['検算', '単位'],
    });
    expect(sorted[0].reviewHistory?.[0].missedPieces).toEqual(['検算', '単位']);
    const clean = sanitizeSmallUnits(sorted, 'p1');
    expect(clean?.[0].reviewHistory?.[0].missedPieces).toEqual(['検算', '単位']);
  });
  it('old unit without pieces/guidance stays readable', () => {
    const clean = sanitizeSmallUnits([unit()], 'p1');
    expect(clean?.[0].prompt).toBe('問い');
    expect(clean?.[0].requiredPieces).toBeUndefined();
  });
});

describe('v24 guidance chain', () => {
  const problem = {
    id: 'p1',
    guidanceChain: [
      { id: 's2', order: 2, label: '(2)', conditionChange: '温度が変わる', unitId: 'u2' },
      { id: 's1', order: 1, label: '(1)', unitId: 'u1' },
      { id: 'bad', order: 0, label: '(0)' },
    ],
    smallUnits: [unit({ id: 'u1', prompt: '最初' }), unit({ id: 'u2', prompt: '次', guidanceOrder: 2 })],
  } as unknown as MathProblem;
  it('sanitizes, sorts, and finds previous question', () => {
    expect(sanitizeGuidanceChain(problem.guidanceChain)?.map((s) => s.id)).toEqual(['s1', 's2']);
    const prev = previousGuidanceStep(problem, problem.smallUnits![1]);
    expect(prev?.step.label).toBe('(1)');
    expect(prev?.unit?.prompt).toBe('最初');
  });
  it('old material derives order from unit guidanceOrder', () => {
    const old = {
      id: 'p1',
      smallUnits: [
        unit({ id: 'u1', prompt: '最初', guidanceOrder: 1 }),
        unit({ id: 'u2', prompt: '次', guidanceOrder: 2, conditionChange: '条件が変わる' }),
      ],
    } as unknown as MathProblem;
    expect(previousGuidanceStep(old, old.smallUnits![1])?.unit?.prompt).toBe('最初');
  });
});

describe('v24 candidate caps and one line', () => {
  const proposal = (i: number, subject: '生物' | '地学' | '化学'): AgentProposal => ({
    id: `c${i}`, kind: 'small-unit', proposer: '巡回', status: 'pending',
    createdAt: `2026-12-30T00:00:${String(i).padStart(2, '0')}.000Z`,
    problemId: 'p1', problemTitle: '素材', unitSubject: subject,
    unitPrompt: `問い${i}`, unitAnswer: `答え${i}`,
    unitFingerprint: `p1|問い${i}|答え${i}`,
  });
  it('caps per material: biology 8, earth 6, chemistry 8', () => {
    expect(smallUnitCandidateCap('生物')).toBe(8);
    expect(smallUnitCandidateCap('地学')).toBe(6);
    expect(capSmallUnitProposals(Array.from({ length: 10 }, (_, i) => proposal(i, '生物')))).toHaveLength(8);
    expect(capSmallUnitProposals(Array.from({ length: 10 }, (_, i) => proposal(i, '地学')))).toHaveLength(6);
    const doc = sanitizeAgentInboxDoc({
      versionId: 'v', updatedAt: '2026-12-30T00:00:00.000Z', prunedProposalIds: [],
      proposals: Array.from({ length: 10 }, (_, i) => proposal(i, '化学')),
    });
    expect(doc?.proposals).toHaveLength(8);
  });
  it('one line proposal is front-ready', () => {
    expect(agentProposalOneLine(proposal(1, '生物'))).toBe('素材：問い1 → 答え1');
  });
  it('hokudai import plan stops over-cap candidates with a reason', () => {
    const units = Array.from({ length: 9 }, (_, i) =>
      `- 問い: 問い${i} | 答え: 答え${i} | 種類: 部位`).join('\n');
    const md = `## 生物 2025 第1問\n- 科目: 生物\n- 年度: 2025\n- 大問: 第1問\n### 問題文\n問題文です。\n### 小さい単位候補\n${units}`;
    const plan = planHokudaiImport(md, [], []);
    expect(plan.counts.newUnitCandidates).toBe(8);
    expect(plan.counts.invalidUnitCandidates).toBe(1);
    expect(plan.lines.join('\n')).toContain('候補上限');
  });
});

describe('v24 mistake dropped layer', () => {
  it('parses, sanitizes, merges; old records without layer stay readable', () => {
    const text = `【ミス記録】\n問題：北大2025 化学 第1問\n科目：化学\n科目別分類：過不足\n落ちた層：立式・計算・近似\n間違えたこと：限界試薬を見なかった\n本当は：物質量表を書く`;
    const { records } = buildImportedMistakeRecords(text, []);
    expect(records[0].droppedLayer).toBe('equation-calculation');
    expect(sanitizeMistakeRecords(records)[0].droppedLayer).toBe('equation-calculation');
    const old = sanitizeMistakeRecords([{ id: 'm1', problemTitle: '旧', whatWrong: '旧ミス' }]);
    expect(old[0].droppedLayer).toBeUndefined();
    const merged = mergeMistakeRecords(
      [{ ...records[0], droppedLayer: undefined }],
      records,
    );
    expect(merged[0].droppedLayer).toBe('equation-calculation');
  });
});
