import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { SUBJECT_ANSWER_CHECKS, SUBJECT_MISTAKE_HINTS, subjectOfProblem } from '../../src/lib/subjectPayload';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v30 problem loop', () => {
  it('version is 44', () => { expect(APP_VERSION).toBe(56); });

  it('subject answer checks and mistake hints are not forced into one form', () => {
    expect(SUBJECT_ANSWER_CHECKS['化学']).toContain('物質量');
    expect(SUBJECT_ANSWER_CHECKS['生物']).toContain('対照');
    expect(SUBJECT_ANSWER_CHECKS['物理']).toContain('適用条件');
    expect(SUBJECT_ANSWER_CHECKS['地学']).toContain('読み始め');
    expect(new Set(Object.values(SUBJECT_MISTAKE_HINTS).map((h) => h.join('/'))).size).toBe(4);
    expect(subjectOfProblem({ field: '生物・実験' })).toBe('生物');
    expect(subjectOfProblem({ field: '全般', subjectPayload: { subject: '物理' } })).toBe('物理');
  });

  it('mistake input comes before folded context and hints stay optional', () => {
    const dialog = source('src/components/StuckMemoDialog.tsx');
    expect(dialog.indexOf('data-testid="stuck-memo-input"')).toBeLessThan(dialog.indexOf('data-testid="stuck-memo-context"'));
    expect(dialog).toContain('合図は任意。使わなくても保存できる。');
    expect(dialog).toContain('SUBJECT_MISTAKE_HINTS');
  });

  it('problem text comes before optional subject fields in registration/edit', () => {
    const form = source('src/components/ProblemEditForm.tsx');
    expect(form.indexOf('id="edit-problem-text-textarea"')).toBeLessThan(form.indexOf('data-testid="problem-subject-payload-optional"'));
    expect(form).toContain('科目別の項目（任意・空でもよい）');
  });

  it('single exercise goes explanation, mistake, then after grading to review decision', () => {
    const tab = source('src/components/SingleExerciseTab.tsx');
    expect(tab.indexOf('data-testid="single-open-explanation"')).toBeLessThan(tab.indexOf('data-testid="single-mistake-record"'));
    expect(tab).toContain('data-testid="single-subject-answer-check"');
    expect(tab).toContain('採点の次：解説を読む → ミスを1行残す → 必要なら復習に入れる');
    expect(tab).toContain('data-testid="single-after-grading"');
  });
});
