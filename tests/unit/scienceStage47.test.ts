import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 47 subject solving entrances', () => {
  it('版番号は48', () => expect(APP_VERSION).toBe(48));

  it('四科目とも問題の図への入口があり、ボタンは44px以上', () => {
    const flow = source('src/components/SubjectSolvingFlow.tsx');
    expect(flow).toContain('装置図・グラフを見る');
    expect(flow).toContain('実験図・経路図を見る');
    expect(flow).toContain('問題の図で白図を描く');
    expect(flow).toContain('図表の読み始めを見る');
    expect(flow).not.toContain('min-h-[36px]');
    expect(flow).toContain('flow.hasFigure && onScrollToFigure');
  });

  it('1問演習でも計算用紙・論述手書き・図への入口がつながる', () => {
    const tab = source('src/components/SingleExerciseTab.tsx');
    expect(tab).toContain('onOpenScratchpad=');
    expect(tab).toContain('onOpenDiscourse=');
    expect(tab).toContain('論述を手書きで書く');
    expect(tab).toContain('single-problem-figure-anchor');
    expect(tab).not.toContain('answerFigureFile');
  });

  it('本番セットと設計図演習でも展開した問題文の後に解く順が出る', () => {
    for (const path of ['src/components/ExamSetTab.tsx', 'src/components/MemoExerciseTab.tsx']) {
      const tab = source(path);
      expect(tab).toContain("import SubjectSolvingFlow from './SubjectSolvingFlow';");
      expect(tab).toContain('<SubjectSolvingFlow problem={problem} />');
      expect(tab).toContain('<span>問題の図:</span>');
      expect(tab).not.toContain('添付図・画像');
    }
  });

  it('おすすめから開く窓でも解く順が出て、解説は出ない', () => {
    const peek = source('src/components/ProblemPeekModal.tsx');
    expect(peek).toContain('<SubjectSolvingFlow problem={problem} />');
    expect(peek.indexOf('problem-peek-figure')).toBeLessThan(peek.indexOf('<SubjectSolvingFlow'));
    expect(peek).not.toContain('answerFigureFile');
  });
});
