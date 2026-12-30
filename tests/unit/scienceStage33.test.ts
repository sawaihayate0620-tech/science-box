import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { AI_TASK_CONFIGS } from '../../src/lib/geminiExportUtils';
import { EXAM_MEMO_EVAL_INSTRUCTION } from '../../src/lib/examSetInstructions';
import { SINGLE_MEMO_EVAL_INSTRUCTION } from '../../src/lib/singleExerciseInstructions';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v33 設定なし開始・理科演習・書き出し文', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(59));

  it('空の問題一覧から同期・API設定なしで始められる', () => {
    const catalog = read('src/components/ProblemCatalogTab.tsx');
    expect(catalog).toContain('同期やAPIキーの設定は要りません');
    expect(catalog).toContain('設定なしで問題を入れる');
    expect(catalog).toContain('問題を解く→解説を読む→ミスを残す');
  });

  it('理科演習が前面の入口にあり、科目と図・条件・手順を示す', () => {
    expect(read('src/components/NotesHubSwitcher.tsx')).toContain("label: '理科演習'");
    const app = read('src/App.tsx');
    expect(app).toContain('化学・生物・物理・地学の問題を解き、図・条件・手順を確かめ');
    expect(app).toContain('設計図演習');
  });

  it('書き出し文に古い数学の言い方が残らない', () => {
    const sop = AI_TASK_CONFIGS.sop_note.systemPrompt;
    expect(sop).not.toContain('幾何構造');
    expect(sop).not.toContain('定義域');
    expect(sop).toContain('化学：反応・物質量・単位・有効数字');
    expect(EXAM_MEMO_EVAL_INSTRUCTION.instructionText).not.toContain('定義域、変域');
    expect(SINGLE_MEMO_EVAL_INSTRUCTION.instructionText).not.toContain('定義域、変域');
    expect(read('src/components/ApiKeySettings.tsx')).not.toContain('Mathプロジェクト');
    expect(read('src/components/ApiKeySettings.tsx')).not.toContain('Math Grading');
  });
});
