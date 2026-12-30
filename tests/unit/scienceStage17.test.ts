import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import {
  buildImportedMistakeRecords, mergeMistakeRecords, sanitizeMistakeRecords,
  sortMistakeRecordsBySubquestion,
} from '../../src/lib/mistakeRecords';
import { sanitizeAgentInboxDoc, mergeAgentInboxDocs } from '../../src/lib/agentInbox';
import { selectSmallUnitsForReview } from '../../src/lib/smallUnits';
import { selectTodayDiscourse } from '../../src/lib/discourseShelf';
import type { MathProblem, SmallUnit } from '../../src/types';

const unit = (patch: Partial<SmallUnit> = {}): SmallUnit => ({
  id: 'u1', parentProblemId: 'p1', prompt: '問い', answer: '答え', trap: '罠',
  status: 'unseen', createdAt: '2026-12-20T00:00:00.000Z', updatedAt: '2026-12-20T00:00:00.000Z',
  ...patch,
});

describe('v28 plan steps 4-6', () => {
  it('version is 37', () => { expect(APP_VERSION).toBe(37); });

  it('mistake records are per-subquestion with scene, dropping way and chain break', () => {
    const text = [
      '【ミス記録】', '問題：北大2025 第1問', '科目：生物', '小問：(2)',
      '場面：酵素実験の対照', '落とし方：対照の見落とし', '連鎖の切れた場所：(1)の対照との差を使えなかった',
      '対照との差：加熱で失活', '変えた条件：温度', 'そろえた条件：pH', '測ったもの：生成量',
      '間違えたこと：対照を見なかった', '本当は：差を見る',
      '【ミス記録】', '問題：北大2025 第2問', '科目：地学', '小問：(1)',
      '場面：走時曲線', '落とし方：読み始めの誤り', '読み始め：原点から', '軸の罠：縦軸が時間',
      '間違えたこと：軸を逆に読んだ', '本当は：軸を確認する',
    ].join('\n');
    const { records } = buildImportedMistakeRecords(text, []);
    expect(records).toHaveLength(2);
    const bio = records.find((r) => r.subject === '生物')!;
    expect(bio.subquestionLabel).toBe('(2)');
    expect(bio.scene).toContain('酵素');
    expect(bio.droppingWay).toContain('対照');
    expect(bio.chainBreak).toContain('(1)');
    expect(bio.bioControlDifference).toBe('加熱で失活');
    expect([bio.bioVariableChanged, bio.bioVariableMatched, bio.bioVariableMeasured])
      .toEqual(['温度', 'pH', '生成量']);
    const earth = records.find((r) => r.subject === '地学')!;
    expect(earth.earthReadingStart).toBe('原点から');
    expect(earth.earthAxisTrap).toBe('縦軸が時間');
    // sanitize / merge keep optional fields, old records still readable
    expect(sanitizeMistakeRecords(records)[0].subquestionLabel).toBeTruthy();
    expect(mergeMistakeRecords(records, [])).toHaveLength(2);
    expect(sanitizeMistakeRecords([{ id: 'old', problemTitle: '旧', whatWrong: 'x' }])).toHaveLength(1);
    expect(sortMistakeRecordsBySubquestion(records).map((r) => r.subquestionLabel)).toEqual(['(2)', '(1)']);
  });

  it('rejected patrol proposals are not reproposed under a new id (all kinds)', () => {
    const doc = sanitizeAgentInboxDoc({
      versionId: 'v', updatedAt: '2026-12-30T00:00:00.000Z', prunedProposalIds: [],
      proposals: [
        { id: 'a1', kind: 'mistake', proposer: '巡回', createdAt: '2026-12-29T00:00:00.000Z', status: 'rejected', problemId: 'p1', problemTitle: '問題1', body: '同じミス提案', sourceMistakeId: 'm1', sourceSubquestionLabel: '(2)' },
        { id: 'a2', kind: 'mistake', proposer: '巡回', createdAt: '2026-12-30T00:00:00.000Z', status: 'pending', problemId: 'p1', body: '同じミス提案' },
        { id: 'a3', kind: 'mistake', proposer: '巡回', createdAt: '2026-12-30T00:00:00.000Z', status: 'pending', problemId: 'p1', body: '別の提案' },
      ],
    })!;
    expect(doc.proposals.map((p) => p.id)).toEqual(['a1', 'a3']);
    expect(doc.proposals[0].sourceSubquestionLabel).toBe('(2)');
    const merged = mergeAgentInboxDocs(doc, sanitizeAgentInboxDoc({
      versionId: 'v2', updatedAt: '2026-12-30T01:00:00.000Z', prunedProposalIds: [],
      proposals: [{ id: 'a9', kind: 'mistake', proposer: '巡回', createdAt: '2026-12-30T01:00:00.000Z', status: 'pending', problemId: 'p1', body: '同じミス提案' }],
    }))!;
    expect(merged.proposals.some((p) => p.id === 'a9')).toBe(false);
  });

  it('today review auxiliary units come only from recommended / own-list problems, not due date alone', () => {
    const p1 = { id: 'p1', title: '生物', field: '生物', smallUnits: [unit({ id: 'k1', subject: '生物', kind: 'part' }), unit({ id: 'd1', subject: '生物', kind: 'discourse' })], discourseSubmissions: [] } as unknown as MathProblem;
    const p2 = { id: 'p2', title: '化学', field: '化学', smallUnits: [unit({ id: 'k2', parentProblemId: 'p2', subject: '化学', kind: 'reaction' })] } as unknown as MathProblem;
    const now = new Date('2026-12-30T09:00:00');
    // due alone (no allowed set passed by old callers) still works for compatibility,
    // but with today's problem set only those problems appear
    const entries = selectSmallUnitsForReview([p1, p2], 20, now, { allowedProblemIds: new Set(['p2']) });
    expect(entries.map((e) => e.unit.id)).toEqual(['k2']);
    expect(selectSmallUnitsForReview([p1, p2], 20, now, { allowedProblemIds: new Set() })).toEqual([]);
    expect(selectTodayDiscourse([p1], 5, now, undefined, { allowedProblemIds: new Set() })).toEqual([]);
    expect(selectTodayDiscourse([p1], 5, now, undefined, { allowedProblemIds: new Set(['p1']) }).length).toBeGreaterThan(0);
  });
});
