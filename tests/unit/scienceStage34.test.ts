import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import {
  answerPhotoPins, finalCompressionSheet, graduationCandidates,
  mergeAnswerPhotoPins, problemFigurePins, wholeRedoProposals,
} from '../../src/lib/problemLoopExtras';
import { selectSmallUnitsForReview, setSmallUnitStatus } from '../../src/lib/smallUnits';
import type { MathProblem, SmallUnit } from '../../src/types';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const unit = (id: string, status: SmallUnit['status'], okCount = 0): SmallUnit => ({
  id, parentProblemId: 'p1', prompt: `問い${id}`, answer: '答え', trap: '落とし方',
  status, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
  reviewHistory: Array.from({ length: okCount }, (_, i) => ({
    id: `${id}-h${i}`, at: `2026-12-0${i + 1}T00:00:00.000Z`,
    status: 'ok' as const, dueAt: '2026-12-02',
  })),
});
const problem = (partial: Partial<MathProblem> = {}): MathProblem => ({
  id: 'p1', title: '化学 2025 第1問', university: '', field: '化学',
  problemText: '問題文', problemFile: null, createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z', isWeak: false, chatHistory: [], ...partial,
});

describe('v34 答案写真・解き直し提案・卒業・直前圧縮', () => {
  it('版番号は40', () => expect(APP_VERSION).toBe(40));

  it('答案写真のピンは問題の図のピンと混ざらない', () => {
    const pins = [
      { id: 'pin_1', x: 0.1, y: 0.1, label: '注目点', note: '' },
      { id: 'answerpin_1', x: 0.5, y: 0.5, label: '詰まった所', note: '条件' },
    ];
    expect(problemFigurePins(pins).map((p) => p.id)).toEqual(['pin_1']);
    expect(answerPhotoPins(pins).map((p) => p.id)).toEqual(['answerpin_1']);
    const merged = mergeAnswerPhotoPins(pins, [
      { id: 'answerpin_2', x: 0.2, y: 0.2, label: '詰まった所', note: '' },
    ]);
    expect(merged.map((p) => p.id)).toEqual(['pin_1', 'answerpin_2']);
  });

  it('答案写真は全科目でミスの直後に出て、無い時は畳める', () => {
    const app = read('src/App.tsx');
    expect(app).toContain('data-testid="answer-photo-section"');
    expect(app).toContain('自分の答案写真と詰まった所');
    expect(app).toContain('pinOnly');
    expect(app.indexOf('answer-photo-section')).toBeLessThan(app.indexOf('TransferPracticeSection\n                  key'));
    expect(app).not.toContain("problemSubject(activeProblem) === '化学' || problemSubject(activeProblem) === '物理'\n                  || activeProblem.whiteOutputPhotoFile");
  });

  it('全体を解き直す提案は根拠がある問題だけ最大3件、今日分と習得済みは除く', () => {
    const weak = problem({ smallUnits: [unit('u1', 'vague'), unit('u2', 'impossible')] });
    const mastered = problem({ id: 'p2', masteryStatus: 'mastered', smallUnits: [unit('u3', 'vague'), unit('u4', 'vague')] });
    const plain = problem({ id: 'p3' });
    const out = wholeRedoProposals([weak, mastered, plain], { mistakeCounts: new Map([['p1', 1]]) });
    expect(out.map((x) => x.problem.id)).toEqual(['p1']);
    expect(out[0].reason).toContain('全体を解き直す');
    expect(wholeRedoProposals([weak], { excludeProblemIds: new Set(['p1']) })).toEqual([]);
  });

  it('卒業候補は分かった3回連続だけ。承認で4回になり今日の仕分けから外れる', () => {
    const candidate = unit('u1', 'ok', 3);
    const p = problem({ smallUnits: [candidate, unit('u2', 'ok', 2)] });
    expect(graduationCandidates([p]).map((x) => x.unit.id)).toEqual(['u1']);
    const approved = setSmallUnitStatus(p.smallUnits, 'u1', 'ok', { now: new Date(2026, 11, 30) });
    const entries = selectSmallUnitsForReview(
      [{ id: 'p1', smallUnits: approved }], 20, new Date(2027, 0, 20),
    );
    expect(entries.map((e) => e.unit.id)).not.toContain('u1');
  });

  it('直前圧縮は今日の問題だけ最大30行で、解説全文を入れない', () => {
    const p = problem({ smallUnits: [unit('u1', 'vague')] });
    const other = problem({ id: 'p2', title: '今日でない問題' });
    const sheet = finalCompressionSheet([p, other], {
      todayProblemIds: new Set(['p1']),
      mistakeLinesByProblem: new Map([['p1', ['条件を見落とした']]]),
    });
    expect(sheet).toContain('化学 2025 第1問');
    expect(sheet).toContain('条件を見落とした');
    expect(sheet).not.toContain('今日でない問題');
    expect(sheet.split('\n').length).toBeLessThanOrEqual(30);
    expect(finalCompressionSheet([p], { todayProblemIds: new Set() })).toBe('');
  });

  it('今日の画面では提案・卒業・圧縮がおすすめより下で畳める', () => {
    const review = read('src/components/ReviewTab.tsx');
    expect(review).toContain('data-testid="review-whole-redo"');
    expect(review).toContain('承認して復習リストへ');
    expect(review).toContain('data-testid="review-graduation-compression"');
    expect(review.indexOf('review-whole-redo')).toBeGreaterThan(review.indexOf('review-own-list'));
  });
});
