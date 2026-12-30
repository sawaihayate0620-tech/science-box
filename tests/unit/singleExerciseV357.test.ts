import { describe, expect, it } from 'vitest';

class StubStorage {
  store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  clear(): void {
    this.store.clear();
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  get length(): number {
    return this.store.size;
  }
}
(globalThis as any).localStorage = new StubStorage();

import {
  applyReservationPriorities,
  combineReservationDocsFromSync,
  mergeReservationDocs,
  sanitizeReservationDoc,
  splitReservationDocForSync,
  type ExerciseReservationDoc,
  type ExerciseReservationItem,
} from '../../src/lib/exerciseReservations';
import {
  mergeExerciseSyncDocs,
  sanitizeExerciseSyncDoc,
  type ExerciseSyncDoc,
} from '../../src/lib/exerciseSessions';
import {
  createSingleExerciseSession,
  sanitizeSingleExerciseSession,
  sanitizeSingleExerciseTimer,
} from '../../src/lib/singleExerciseStorage';
import { parseCorrectionText } from '../../src/lib/correctionStorage';
import {
  getExamSectionParts,
  mergeParsedIntoSingleRecord,
} from '../../src/lib/examSetUtils';
import { buildExamApiRequestBody } from '../../src/lib/examGradingApi';
import {
  SINGLE_GRADING_INSTRUCTION,
  SINGLE_MEMO_EVAL_INSTRUCTION,
} from '../../src/lib/singleExerciseInstructions';
import {
  assembleMultiFileGist,
  buildMultiFileGistFiles,
  SINGLE_EXERCISE_RESERVATIONS_FILE_NAME,
  SINGLE_EXERCISE_SESSION_FILE_NAME,
  type GistBackupPayload,
} from '../../src/lib/githubGistSync';
import { pickReservedProblemsRandomly, replenishProblem } from '../../src/lib/memoExerciseUtils';
import { findOwnReviewDone } from '../../src/lib/ownReview';
import { findRecommendationDone } from '../../src/lib/musePatrol';
import type { MathProblem } from '../../src/types';

const T0 = '2026-12-22T00:00:00.000Z';
const T1 = '2026-12-22T01:00:00.000Z';
const T2 = '2026-12-22T02:00:00.000Z';

function reservation(
  problemId: string,
  kind: ExerciseReservationItem['kind'],
  priority?: number
): ExerciseReservationItem {
  return {
    id: `rsv_${kind}_${problemId}`,
    problemId,
    kind,
    createdAt: T0,
    updatedAt: T0,
    ...(priority ? { priority } : {}),
  };
}

function problem(id: string, field = '確率'): MathProblem {
  return {
    id,
    title: `問題${id}`,
    field,
    university: '北大',
    problemText: `${id}の問題文`,
    breakthroughPoint: `${id}の突破口`,
    analysisResult: `${id}の解説全文（秘密）`,
  } as MathProblem;
}

describe('単問演習の予約ボックス（v357）', () => {
  const doc: ExerciseReservationDoc = {
    versionId: 'rsv_doc',
    updatedAt: T1,
    items: [
      reservation('p1', 'memo', 1),
      reservation('p2', 'exam'),
      reservation('p3', 'single', 2),
      reservation('p4', 'single', 1),
    ],
    deletedItemIds: ['rsv_deleted'],
  };

  it('single kindをsanitize・優先順位付け・マージで保持する', () => {
    const clean = sanitizeReservationDoc(doc);
    expect(clean?.items.filter((it) => it.kind === 'single').map((it) => it.problemId)).toEqual([
      'p4',
      'p3',
    ]);
    const ranked = applyReservationPriorities(
      clean!.items,
      'single',
      ['rsv_single_p3', 'rsv_single_p4'],
      T2
    );
    expect(ranked.filter((it) => it.kind === 'single').map((it) => [it.problemId, it.priority])).toEqual([
      ['p3', 1],
      ['p4', 2],
    ]);
    const merged = mergeReservationDocs(
      { ...doc, items: doc.items.filter((it) => it.kind !== 'single'), updatedAt: T0 },
      { ...doc, items: ranked, updatedAt: T2 }
    );
    expect(merged?.items.filter((it) => it.kind === 'single')).toHaveLength(2);
    expect(merged?.deletedItemIds).toContain('rsv_deleted');
  });

  it('同期ファイル用に単問予約だけを分け、合体で戻る', () => {
    const split = splitReservationDocForSync(doc);
    expect(split.main?.items.map((it) => it.kind)).toEqual(['memo', 'exam']);
    expect(split.single?.items.map((it) => it.kind)).toEqual(['single', 'single']);
    expect(split.main?.deletedItemIds).toEqual(['rsv_deleted']);
    expect(split.single?.deletedItemIds).toEqual(['rsv_deleted']);
    const combined = combineReservationDocsFromSync(split.main, split.single);
    expect(combined?.items).toHaveLength(4);
  });

  it('1問抽選は単問予約の優先順位を先に使う', () => {
    const candidates = [problem('p3'), problem('p4'), problem('p5')];
    const picked = pickReservedProblemsRandomly(
      doc.items.filter((it) => it.kind === 'single'),
      candidates,
      1,
      () => 0.99
    );
    expect(picked.map((p) => p.id)).toEqual(['p4']);
  });

  it('予約なしの1問抽選は微積保証に寄らない候補から選べる', () => {
    const candidates = [problem('calc', '微分・積分'), problem('prob', '確率')];
    const seen = new Set<string>();
    for (let i = 0; i < 80; i++) {
      const picked = replenishProblem(candidates, [], new Set(), 'coverage');
      if (picked) seen.add(picked.id);
    }
    expect(seen).toEqual(new Set(['calc', 'prob']));
  });
});

describe('単問演習セッション・タイマー同期（v357）', () => {
  it('初期値は答案まで20分・メモ3分で、壊れた値は安全側に整える（v359で自由調整化）', () => {
    const session = createSingleExerciseSession('p1', undefined, T0);
    expect(session.mode).toBe('answer');
    expect(session.durationMinutes).toBe(20);
    expect(session.modeDurations).toEqual({ answer: 20, memo: 3 });
    expect(sanitizeSingleExerciseSession({ problemId: 'p1', mode: 'x', durationMinutes: 'x' })).toMatchObject({
      problemId: 'p1',
      mode: 'answer',
      durationMinutes: 20,
    });
    expect(
      sanitizeSingleExerciseTimer({
        durationMinutes: 20,
        remainingSeconds: 99999,
        status: 'paused',
        targetEndTime: null,
      })
    ).toEqual({
      durationMinutes: 20,
      remainingSeconds: 1200,
      status: 'paused',
      targetEndTime: null,
    });
  });

  it('新しい単問セクションが勝ち、新しい終了も伝播する', () => {
    const active: ExerciseSyncDoc = {
      version: 1,
      memo: null,
      examSet: null,
      single: {
        session: createSingleExerciseSession('p1', undefined, T0),
        timer: { durationMinutes: 25, remainingSeconds: 1200, status: 'paused', targetEndTime: null },
        updatedAt: T1,
      },
    };
    const ended: ExerciseSyncDoc = {
      version: 1,
      memo: null,
      examSet: null,
      single: {
        session: null,
        timer: { durationMinutes: 25, remainingSeconds: 1500, status: 'idle', targetEndTime: null },
        updatedAt: T2,
      },
    };
    expect(sanitizeExerciseSyncDoc(active)?.single?.session?.problemId).toBe('p1');
    expect(mergeExerciseSyncDocs(active, ended)?.single?.session).toBeNull();
    expect(mergeExerciseSyncDocs(ended, active)?.single?.session).toBeNull();
  });
});

describe('単問記録の取り込み（v357）', () => {
  const memoText = `## 第1問
### メモの書き起こし
置換する方針
### 評価
初手は合っている
## 全体講評
メモのまとめ`;
  const gradingText = `## 第1問
### 答案の書き起こし
計算した
### 採点
点数：18 / 30
後半の条件確認が不足`;

  it('見出しあり・なしの単問採点から30点満点の点数を読む', () => {
    expect(parseCorrectionText(gradingText, ['p1'], 'single').sections[0].score).toBe(18);
    const noHeading = parseCorrectionText('答案本文\n点数：21 / 30\n講評', ['p1'], 'single');
    expect(noHeading.sections[0].score).toBe(21);
    const memo = parseCorrectionText(memoText, ['p1'], 'single');
    expect(memo.overallText).toBe('メモのまとめ');
    expect(memo.sections[0].transcription).toContain('置換する方針');
  });

  it('メモ評価と答案採点を同じsingle記録に保持し、片方の取り込み直しで消さない', () => {
    const afterMemo = mergeParsedIntoSingleRecord(
      null,
      ['p1'],
      parseCorrectionText(memoText, ['p1'], 'single'),
      memoText,
      T0,
      'memo'
    );
    expect(afterMemo.kind).toBe('single');
    expect(afterMemo.memoOverallText).toBe('メモのまとめ');
    const afterGrading = mergeParsedIntoSingleRecord(
      afterMemo,
      ['p1'],
      parseCorrectionText(gradingText, ['p1'], 'single'),
      gradingText,
      T1,
      'grading'
    );
    let parts = getExamSectionParts(afterGrading.sections[0]);
    expect(parts.hasMemo).toBe(true);
    expect(parts.hasGrading).toBe(true);
    expect(afterGrading.sections[0].score).toBe(18);
    expect(afterGrading.memoOverallText).toBe('メモのまとめ');

    const memoAgain = mergeParsedIntoSingleRecord(
      afterGrading,
      ['p1'],
      parseCorrectionText(memoText.replace('初手は合っている', '初手はさらに良い'), ['p1'], 'single'),
      'memo again',
      T2,
      'memo'
    );
    expect(memoAgain.sections[0].score).toBe(18);
    expect(getExamSectionParts(memoAgain.sections[0]).gradingBody).toContain('後半の条件確認');

    const gradingNoScore = mergeParsedIntoSingleRecord(
      memoAgain,
      ['p1'],
      parseCorrectionText('## 第1問\n### 答案の書き起こし\n計算した\n### 採点\n点数行なし', ['p1'], 'single'),
      'grading no score',
      T2,
      'grading'
    );
    expect(gradingNoScore.sections[0].score).toBeUndefined();
    parts = getExamSectionParts(gradingNoScore.sections[0]);
    expect(parts.hasMemo).toBe(true);
    expect(parts.memoBody).toContain('初手はさらに良い');
  });

  it('採点先行でも後のメモ評価で採点・点数を消さない', () => {
    const afterGrading = mergeParsedIntoSingleRecord(
      null,
      ['p1'],
      parseCorrectionText(gradingText, ['p1'], 'single'),
      gradingText,
      T0,
      'grading'
    );
    const afterMemo = mergeParsedIntoSingleRecord(
      afterGrading,
      ['p1'],
      parseCorrectionText(memoText, ['p1'], 'single'),
      memoText,
      T1,
      'memo'
    );
    expect(afterMemo.sections[0].score).toBe(18);
    expect(getExamSectionParts(afterMemo.sections[0]).hasMemo).toBe(true);
    expect(getExamSectionParts(afterMemo.sections[0]).hasGrading).toBe(true);
  });
});

describe('単問API添削の送信範囲（v357）', () => {
  const photo = { name: 'memo.jpg', mimeType: 'image/jpeg', data: 'data:image/jpeg;base64,QUJD' };
  const textOf = (body: Record<string, unknown>) =>
    ((body.contents as any[])[0].parts as any[]).map((p) => p.text || '').join('\n');

  it('メモ評価は突破口だけを送り、解説全文・5問文言を送らない', () => {
    const body = buildExamApiRequestBody({
      kind: 'memo',
      variant: 'single',
      problems: [problem('p1')],
      photos: [{ photo, problemId: 'p1' }],
    });
    expect((body.systemInstruction as any).parts[0].text).toBe(
      SINGLE_MEMO_EVAL_INSTRUCTION.instructionText
    );
    const text = textOf(body);
    expect(text).toContain('p1の突破口');
    expect(text).not.toContain('解説全文（秘密）');
    expect(text).not.toContain('5問・120分');
  });

  it('答案採点は解説全文と30点満点を送り、全体講評を要求しない', () => {
    const body = buildExamApiRequestBody({
      kind: 'grading-batch',
      variant: 'single',
      problems: [problem('p1')],
      photos: [{ photo, problemId: 'p1' }],
      memoEvalText: '取り込み済みメモ評価',
    });
    expect((body.systemInstruction as any).parts[0].text).toBe(
      SINGLE_GRADING_INSTRUCTION.instructionText
    );
    const text = textOf(body);
    expect(text).toContain('p1の解説全文（秘密）');
    expect(text).toContain('30点満点');
    expect(text).toContain('全体講評は書かない');
    expect(text).not.toContain('5問・120分');
  });
});

describe('単問データの同期ファイル分離（v357）', () => {
  it('buildでは単問分を別ファイルにし、assembleで合体する', async () => {
    const payload = {
      problems: [problem('p1')],
      tags: [],
      sources: [],
      folders: [],
      crossNotes: [],
      triggerCards: [],
      solutionThemes: [],
      subconsciousMemos: [],
      correctionRecords: [],
      exerciseReservations: {
        versionId: 'rsv_doc',
        updatedAt: T1,
        items: [reservation('p1', 'memo'), reservation('p1', 'single', 1)],
        deletedItemIds: ['rsv_deleted'],
      },
      exerciseSessions: {
        version: 1,
        memo: null,
        examSet: null,
        single: {
          session: createSingleExerciseSession('p1', undefined, T0),
          timer: { durationMinutes: 25, remainingSeconds: 1500, status: 'idle', targetEndTime: null },
          updatedAt: T1,
        },
      },
    } as unknown as GistBackupPayload;
    const files = buildMultiFileGistFiles(payload);
    const mainReservations = JSON.parse((files['exercise_reservations.json'] as any).content);
    const singleReservations = JSON.parse(
      (files[SINGLE_EXERCISE_RESERVATIONS_FILE_NAME] as any).content
    );
    const mainSessions = JSON.parse((files['exercise_sessions.json'] as any).content);
    const singleSession = JSON.parse((files[SINGLE_EXERCISE_SESSION_FILE_NAME] as any).content);
    expect(mainReservations.items.map((it: any) => it.kind)).toEqual(['memo']);
    expect(singleReservations.items.map((it: any) => it.kind)).toEqual(['single']);
    expect(mainSessions.single).toBeUndefined();
    expect(singleSession.single.session.problemId).toBe('p1');

    const gistData = {
      updated_at: T1,
      files: Object.fromEntries(
        Object.entries(files)
          .filter(([, f]) => f !== null)
          .map(([name, f]) => [name, { filename: name, content: (f as any).content, truncated: false }])
      ),
    };
    const assembled: any = await assembleMultiFileGist(gistData as any);
    expect(assembled.exerciseReservations.items.map((it: any) => it.kind).sort()).toEqual([
      'memo',
      'single',
    ]);
    expect(assembled.exerciseSessions.single.session.problemId).toBe('p1');
  });
});

describe('単問記録の復習判定（v357）', () => {
  it('自分の復習リストとおすすめの「やった」に単問演習として数える', () => {
    const record = { id: 'r1', createdAt: T1, kind: 'single' as const, problemIds: ['p1'] };
    expect(
      findOwnReviewDone(
        { id: 'ori1', problemId: 'p1', reason: 'x', createdAt: T0, updatedAt: T0 },
        [record]
      )?.kindLabel
    ).toBe('1問演習');
    expect(
      findRecommendationDone(
        { problemId: 'p1', createdAt: T0 } as any,
        [record],
        T0
      )?.kindLabel
    ).toBe('1問演習');
  });
});
