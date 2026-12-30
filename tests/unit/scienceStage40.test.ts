import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { SUBJECT_SOLVING_STEPS, subjectSolvingFlow } from '../../src/lib/subjectFlow';
import type { MathProblem } from '../../src/types';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const problem = (patch: Partial<MathProblem> = {}): MathProblem => ({
  id: 'p1', title: '問題', field: '化学', ...patch,
} as unknown as MathProblem);

describe('science stage 40 subject solving flow', () => {
  it('版番号は46', () => expect(APP_VERSION).toBe(46));

  it('四科目とも解く順があり、答えや採点観点を含まない', () => {
    expect(SUBJECT_SOLVING_STEPS['化学'].join('')).toContain('物質量');
    expect(SUBJECT_SOLVING_STEPS['化学'].join('')).toContain('有効数字');
    expect(SUBJECT_SOLVING_STEPS['生物'].join('')).toContain('対照との差');
    expect(SUBJECT_SOLVING_STEPS['生物'].join('')).toContain('変えた条件');
    expect(SUBJECT_SOLVING_STEPS['物理'].join('')).toContain('白図');
    expect(SUBJECT_SOLVING_STEPS['物理'].join('')).toContain('適用条件');
    expect(SUBJECT_SOLVING_STEPS['地学'].join('')).toContain('読み始め');
    expect(SUBJECT_SOLVING_STEPS['地学'].join('')).toContain('軸・凡例');
    for (const steps of Object.values(SUBJECT_SOLVING_STEPS)) {
      expect(steps.length).toBeGreaterThanOrEqual(3);
      expect(steps.join('')).not.toContain('模範解答を開く');
    }
  });

  it('図が無くても止まらない案内が出て、図があれば出ない', () => {
    const noFig = subjectSolvingFlow(problem({ field: '物理' }));
    expect(noFig?.hasFigure).toBe(false);
    expect(noFig?.figureMissingNotice).toContain('白図');
    const withFig = subjectSolvingFlow(problem({
      field: '地学',
      problemFile: { name: '図.png', data: 'data:image/png;base64,x' } as MathProblem['problemFile'],
      subjectPayload: { subject: '地学', earthChartType: 'H-R図' },
    }));
    expect(withFig?.hasFigure).toBe(true);
    expect(withFig?.figureMissingNotice).toBeUndefined();
    // 型名だけ出し、軸の罠や結論は解く前に出さない
    expect(withFig?.chartType).toBe('H-R図');
    expect(subjectSolvingFlow(problem({ field: '全般' }))).toBeUndefined();
  });

  it('問題詳細では図の後・解説の前に解く順、科目ごとの入口付き', () => {
    const app = source('src/App.tsx');
    const flow = app.indexOf('<SubjectSolvingFlow');
    expect(flow).toBeGreaterThan(app.indexOf('問題の図（図/写真）'));
    expect(flow).toBeLessThan(app.indexOf('data-testid="problem-explanation-section"'));
    expect(app).toContain('onOpenScratchpad={() => setIsScratchpadOpen(true)}');
    expect(app).toContain('problem-auxiliary-anchor');
    expect(app).toContain('bio-discourse-anchor');
    const comp = source('src/components/SubjectSolvingFlow.tsx');
    expect(comp).toContain('計算用紙を開く');
    expect(comp).toContain('論述を書いて提出する');
    expect(comp).toContain('問題の図で白図を描く');
    expect(comp).toContain('図表の読み始めを見る');
  });

  it('1問演習でも問題の図と解く順が出て、正解図は出ない', () => {
    const tab = source('src/components/SingleExerciseTab.tsx');
    expect(tab).toContain('data-testid="single-problem-figure"');
    expect(tab).toContain('problem.problemFile?.data');
    expect(tab).toContain('<SubjectSolvingFlow problem={problem} />');
    expect(tab).not.toContain('answerFigureFile');
    expect(tab).toContain('読み始め・解説・正解図は出しません');
    // 図は問題文の直後、手書きボタンより前
    expect(tab.indexOf('single-problem-figure')).toBeLessThan(tab.indexOf('single-open-memo-handwriting'));
  });

  it('生物論述は書いて提出するまで採点観点・模範解答を畳む', () => {
    const shelf = source('src/components/BioDiscourseShelf.tsx');
    expect(shelf).toContain('data-testid="discourse-guide-folded"');
    expect(shelf).toContain('submissions.length > 0 || revealedGuide');
    expect(shelf).toContain('まず対照との差と変数を分けて');
    // 提出入力自体は畳みの外にあり、書く導線は止まらない
    expect(shelf.indexOf('discourse-guide-folded')).toBeLessThan(shelf.indexOf('discourse-answer-input'));
  });
});
