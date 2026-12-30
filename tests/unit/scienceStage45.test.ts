import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 45 exercise / vault sticking points', () => {
  it('版番号は49', () => expect(APP_VERSION).toBe(49));

  it('演習の既定は1問演習で、並びは1問・本番・設計図、切り替えは44px以上', () => {
    const app = source('src/App.tsx');
    expect(app).toContain("saved === 'exam' || saved === 'memo' ? saved : 'single'");
    expect(app.indexOf('id="exercise-mode-single-btn"')).toBeLessThan(app.indexOf('id="exercise-mode-exam-btn"'));
    expect(app.indexOf('id="exercise-mode-exam-btn"')).toBeLessThan(app.indexOf('id="exercise-mode-memo-btn"'));
    expect(app).toContain('既定は1問演習（v45、設計図は補助）');
    for (const id of ['exercise-mode-single-btn', 'exercise-mode-exam-btn', 'exercise-mode-memo-btn', 'vault-mode-single-btn', 'vault-mode-exam-btn', 'vault-mode-memo-btn']) {
      const at = app.indexOf(`id="${id}"`);
      expect(app.slice(at, at + 400)).toContain('min-h-[44px]');
    }
  });

  it('保管庫の空表示から対応する演習へ直接進める', () => {
    const app = source('src/App.tsx');
    expect(app).toContain('data-testid="single-vault-empty"');
    expect(app).toContain('data-testid="exam-vault-empty"');
    expect(app).toContain('data-testid="memo-vault-empty"');
    expect(app).toContain('本番セットの記録（採点履歴）');
    expect(app).not.toContain('答案の記録（採点履歴）');
  });

  it('1問演習は候補0で抽選できず、空表示と時間終了に次の一手がある', () => {
    const tab = source('src/components/SingleExerciseTab.tsx');
    expect(tab).toContain('disabled={candidates.length === 0}');
    expect(tab).toContain('data-testid="single-start-guide"');
    expect(tab).toContain('data-testid="single-empty-pick"');
    expect(tab).toContain('data-testid="single-empty-go-problems"');
    expect(tab).toContain('data-testid="single-time-up-next"');
    expect(tab).toContain('data-testid="single-after-memo-eval"');
    expect(tab).toContain('設計図評価（ブラインド）');
  });

  it('本番セットは問題0・候補0で再抽選に詰まらず、採点後に解説とミスへ進める', () => {
    const tab = source('src/components/ExamSetTab.tsx');
    expect(tab).toContain('data-testid="exam-empty-go-problems"');
    expect(tab).toContain('再抽選しても同じです');
    expect(tab).toContain('disabled={candidateProblems.length === 0}');
    expect(tab).toContain("{ key: 'memo', label: '設計図', range: '0〜15分' }");
    expect(tab).toContain('data-testid="exam-after-grading-explanation"');
    expect(tab).toContain('data-testid="exam-after-grading-next"');
  });

  it('設計図演習は問題0の時に条件リセットではなく問題一覧へ進める', () => {
    const tab = source('src/components/MemoExerciseTab.tsx');
    expect(tab).toContain('まだ問題が入っていません');
    expect(tab).toContain('条件をリセットしても問題は増えません');
    expect(tab).toContain('data-testid="memo-empty-go-problems"');
    expect(tab).toContain('添削を取り込んだ後は、各問題の解説と比べてミスを残してください');
  });
});
