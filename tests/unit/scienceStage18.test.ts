import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import {
  canManuallyAddSmallUnit, figureSmallUnitApproval, figureToolGuidance,
} from '../../src/lib/smallUnits';
import { SUBJECT_SHELVES } from '../../src/components/ProblemCatalogTab';
import type { MathProblem } from '../../src/types';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const problem = (patch: Partial<MathProblem> = {}): MathProblem => ({
  id: 'p1', title: '問題', field: '生物',
  problemFile: { name: '図.png', data: 'data:image/png;base64,x' },
  ...patch,
} as unknown as MathProblem);

describe('v29 plan steps 7 and 9', () => {
  it('version is 44', () => { expect(APP_VERSION).toBe(51); });

  it('figure tools are folded as auxiliary inside the problem screen, figure stays visible', () => {
    const fig = source('src/components/FigureMaskImage.tsx');
    expect(fig).toContain('foldTools');
    expect(fig).toContain('data-testid="figure-tools-toggle"');
    expect(fig).toContain('補助：図の道具を開く（隠す・ピン・白図・正解図）');
    // image itself is outside the folded toolbar
    expect(fig.indexOf('<img')).toBeLessThan(fig.indexOf('data-testid="figure-tools"'));
    const app = source('src/App.tsx');
    expect(app).toContain('foldTools');
    expect(app).toContain('data-testid="figure-tool-guidance"');
    expect(app).toContain('data-testid="answer-figure-auxiliary"');
    // problem order unchanged: statement, figure, explanation, mistakes, talk, auxiliary
    const order = [
      app.indexOf('Prominent Problem Statement'),
      app.indexOf('問題の図（図/写真）'),
      app.indexOf('data-testid="problem-explanation-section"'),
      app.indexOf('ミス記録（解説から選んだ段落'),
      app.indexOf('data-testid="problem-talk-box"'),
      app.indexOf('data-testid="problem-auxiliary-section"'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(source('src/components/ProblemFullscreenModal.tsx')).toContain('foldTools');
  });

  it('subject guidance keeps the problem as protagonist for all four subjects', () => {
    expect(figureToolGuidance('化学')).toContain('反応マップと系統分離');
    expect(figureToolGuidance('物理')).toContain('白図');
    expect(figureToolGuidance('物理')).toContain('正解図');
    expect(figureToolGuidance('生物')).toContain('解けなかった問題の図からだけ');
    expect(figureToolGuidance('地学')).toContain('解けなかった問題の図表からだけ');
    for (const shelf of SUBJECT_SHELVES.filter((s) => ['化学', '生物', '物理', '地学'].includes(s.value))) {
      expect(shelf.sub.startsWith('問題・')).toBe(true);
    }
  });

  it('bio/earth figure units are approved only from an unsolved problem figure', () => {
    // no unsolved evidence yet
    expect(figureSmallUnitApproval({
      subject: '生物', kind: 'part', hasFigureRect: true, problem: problem(),
    }).ok).toBe(false);
    // failed mark, mistake record, or source mistake each count as evidence
    expect(figureSmallUnitApproval({
      subject: '生物', kind: 'part', hasFigureRect: true,
      problem: problem({ masteryStatus: 'failed' }),
    }).ok).toBe(true);
    expect(figureSmallUnitApproval({
      subject: '地学', kind: 'reading-start', hasReadingStartPin: true,
      problem: problem({ field: '地学' }), hasMistakeRecord: true,
    }).ok).toBe(true);
    expect(figureSmallUnitApproval({
      subject: '地学', kind: 'earth-chart',
      problem: problem({ field: '地学' }), sourceMistakeId: 'm1',
    }).ok).toBe(true);
    // no figure on the problem: never approved, even with evidence
    expect(figureSmallUnitApproval({
      subject: '生物', kind: 'pathway-arrow',
      problem: problem({ problemFile: undefined, masteryStatus: 'failed' }),
    }).ok).toBe(false);
    // mistake-derived (non-figure) bio/earth units and chem/physics are not gated here
    expect(figureSmallUnitApproval({
      subject: '生物', kind: 'discourse', problem: problem({ problemFile: undefined }),
    }).ok).toBe(true);
    expect(figureSmallUnitApproval({
      subject: '地学', kind: 'axis-trap', problem: problem({ problemFile: undefined }),
    }).ok).toBe(true);
    expect(figureSmallUnitApproval({
      subject: '化学', kind: 'separation', hasFigureRect: true,
      problem: problem({ field: '化学', problemFile: undefined }),
    }).ok).toBe(true);
    expect(figureSmallUnitApproval({
      subject: '物理', kind: 'modeling', hasFigureRect: true,
      problem: problem({ field: '物理', problemFile: undefined }),
    }).ok).toBe(true);
  });

  it('bio/earth small units are not created by hand; chem/physics manual add stays auxiliary', () => {
    expect(canManuallyAddSmallUnit('生物')).toBe(false);
    expect(canManuallyAddSmallUnit('地学')).toBe(false);
    expect(canManuallyAddSmallUnit('化学')).toBe(true);
    expect(canManuallyAddSmallUnit('物理')).toBe(true);
    const section = source('src/components/SmallUnitsSection.tsx');
    expect(section).toContain('data-testid="small-unit-figure-only-note"');
    expect(section).toContain('候補箱で承認して作る');
    // existing units remain listed/sortable for every subject
    expect(section).toContain('visibleSmallUnits(problem.smallUnits)');
  });

  it('blocked approval stays pending with a visible reason, so it can be retried after solving', () => {
    const app = source('src/App.tsx');
    expect(app).toContain('figureSmallUnitApproval({');
    expect(app).toContain("setProposalStatus(proposal.id, 'pending', {");
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain("p.status === 'pending') && p.errorReason");
  });
});
