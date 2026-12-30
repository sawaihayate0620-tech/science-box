import { describe, expect, it } from 'vitest';
import { MathProblem } from '../../src/types';
import {
  buildMemoCorrectionApiRequestBody,
  memoCorrectionApiErrorMessage,
} from '../../src/lib/memoCorrectionApi';
import {
  CORRECTION_OUTPUT_FORMAT_APPENDIX,
  MEMO_EXERCISE_SYSTEM_INSTRUCTIONS,
} from '../../src/lib/memoExerciseInstructions';
import { AI_STUDIO_NEW_CHAT_URL } from '../../src/lib/aiStudioLink';

function problem(n: number): MathProblem {
  return {
    id: `p${n}`,
    title: `問題${n}`,
    field: '化学',
    university: '北大',
    problemText: `第${n}問の問題文`,
    breakthroughPoint: `第${n}問の突破口`,
    analysisResult: `第${n}問の解説全文（送ってはいけない）`,
    insightMemo: `第${n}問の気づきメモ（送ってはいけない）`,
  } as MathProblem;
}

const problems = [1, 2, 3, 4, 5].map(problem);
const photo = (name: string) => ({
  name,
  mimeType: 'image/jpeg',
  data: 'data:image/jpeg;base64,QUJD',
});

function partsOf(body: Record<string, unknown>): any[] {
  return (body.contents as any[])[0].parts;
}
function allText(body: Record<string, unknown>): string {
  return partsOf(body)
    .map((p) => p.text || '')
    .join('\n');
}

describe('memoCorrectionApi リクエスト組み立て（v325）', () => {
  it('コーチは4種で、既定（先頭）は総合実戦', () => {
    expect(MEMO_EXERCISE_SYSTEM_INSTRUCTIONS).toHaveLength(4);
    expect(MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0].name).toContain('総合実戦');
  });

  it('選んだコーチの指示文（出力形式の付録込み）がsystem instructionに入る', () => {
    const coach = MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[1]; // 読み始め・着眼点特化
    const body = buildMemoCorrectionApiRequestBody({
      coach,
      problems,
      photos: [{ photo: photo('memo.jpg') }],
    });
    const systemText = (body.systemInstruction as any).parts[0].text as string;
    expect(systemText).toBe(coach.instructionText);
    expect(coach.name).toContain('読み始め');
    expect(systemText).toContain('最初に何を見る');
    expect(systemText).toContain(CORRECTION_OUTPUT_FORMAT_APPENDIX.trim().slice(0, 40));
    expect((body.generationConfig as any).thinkingConfig.thinkingLevel).toBe('HIGH');
    expect(allText(body)).toContain(coach.name);
  });

  it('5問分の問題文・突破口が入り、解説全文と気づきメモは入らない', () => {
    const body = buildMemoCorrectionApiRequestBody({
      coach: MEMO_EXERCISE_SYSTEM_INSTRUCTIONS[0],
      problems,
      photos: [{ photo: photo('a.jpg') }, { photo: photo('b.jpg') }],
    });
    const text = allText(body);
    for (let n = 1; n <= 5; n++) {
      expect(text).toContain(`第${n}問の問題文`);
      expect(text).toContain(`第${n}問の突破口`);
    }
    expect(text).not.toContain('解説全文（送ってはいけない）');
    expect(text).not.toContain('気づきメモ（送ってはいけない）');
    const inline = partsOf(body).filter((p) => p.inlineData);
    expect(inline).toHaveLength(2);
    expect(inline[0].inlineData).toEqual({ mimeType: 'image/jpeg', data: 'QUJD' });
    expect(text).toContain('メモの写真 1枚目');
    expect(text).toContain('メモの写真 2枚目');
  });

  it('エラーは日本語で、コピー往復への誘導を含む', () => {
    expect(memoCorrectionApiErrorMessage(429)).toContain('無料枠の上限');
    expect(memoCorrectionApiErrorMessage(403)).toContain('APIキーが使えませんでした');
    expect(memoCorrectionApiErrorMessage(503)).toContain('一時的なエラー');
    expect(memoCorrectionApiErrorMessage(503)).toContain('コピー往復');
  });

  it('AI Studioボタンは既存ボタンと同じ新規チャットURL', () => {
    expect(AI_STUDIO_NEW_CHAT_URL).toBe('https://aistudio.google.com/u/2/prompts/new_chat');
  });
});
