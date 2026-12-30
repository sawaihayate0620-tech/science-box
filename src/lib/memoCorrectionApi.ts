/**
 * メモ演習の添削を Gemini API で直接行うための部品（v325）。
 *
 * - 本番セット添削（v293、examGradingApi）と同じ流儀: モデルは
 *   gemini-helium、思考レベル HIGH、5問一括で1リクエスト、キーは
 *   添削専用プロジェクト用（Math Grading）の端末内保存キー、使用回数も
 *   同じカウンタで数える（同じプロジェクトの枠を分け合うため）。
 * - 送る材料は従来のコピー往復と同じ範囲: 選んだコーチの指示文
 *   （出力形式の付録込み）を system instruction にし、5問の問題文・
 *   突破口（formatProblemsForAiStudio = コピーボタンと同一の整形）と
 *   メモ写真を送る。解説全文・ノート本文・ルール全文は送らない。
 * - 自動再試行は付けない（2026-12-16 ユーザー決定で廃止済み）。
 *   失敗時は理由を表示し、従来のコピー往復に戻れるようにする。
 */

import type { FilePayload, MathProblem } from '../types';
import {
  EXAM_GRADING_API_ENDPOINT,
  extractExamApiResponseText,
  recordExamApiUsage,
} from './examGradingApi';
import { formatProblemsForAiStudio } from './memoExerciseUtils';
import type { SystemInstructionConfig } from './memoExerciseInstructions';

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

function photoToInlinePart(photo: FilePayload): GeminiPart {
  const data = photo.data.startsWith('data:')
    ? photo.data.slice(photo.data.indexOf(',') + 1)
    : photo.data;
  const mimeType =
    photo.mimeType ||
    (photo.data.startsWith('data:') ? photo.data.slice(5, photo.data.indexOf(';')) : '') ||
    'image/jpeg';
  return { inlineData: { mimeType, data } };
}

export interface MemoCorrectionApiRequestInput {
  /** 選んだコーチ（指示文は出力形式の付録込みの公開用リストから渡す） */
  coach: SystemInstructionConfig;
  problems: MathProblem[];
  photos: { photo: FilePayload; problemId?: string }[];
}

export function buildMemoCorrectionApiRequestBody(
  input: MemoCorrectionApiRequestInput
): Record<string, unknown> {
  const { coach, problems, photos } = input;
  const parts: GeminiPart[] = [
    {
      text:
        '15・20分メモ演習の添削をお願いします。' +
        `System Instruction「${coach.name}」に従って添削してください。` +
        '手書きメモの写真はこの依頼文の後に添付します。\n\n' +
        formatProblemsForAiStudio(problems),
    },
  ];
  // v343: 対応が分かる手書きは第N問と明記し、欠けがあっても並びがずれないようにする
  const countByProblem = new Map<string, number>();
  photos.forEach((p) => {
    if (p.problemId) countByProblem.set(p.problemId, (countByProblem.get(p.problemId) ?? 0) + 1);
  });
  const seenByProblem = new Map<string, number>();
  photos.forEach((p, i) => {
    const idx = p.problemId ? problems.findIndex((problem) => problem.id === p.problemId) : -1;
    if (idx >= 0 && p.problemId) {
      const nth = (seenByProblem.get(p.problemId) ?? 0) + 1;
      seenByProblem.set(p.problemId, nth);
      const total = countByProblem.get(p.problemId) ?? 1;
      parts.push({ text: `第${idx + 1}問のメモの写真${total > 1 ? `（${nth}/${total}枚目）` : ''}:` });
    } else {
      parts.push({ text: `メモの写真 ${i + 1}枚目（問題の割り当てなし。内容から対応する問題を判断してください）:` });
    }
    parts.push(photoToInlinePart(p.photo));
  });

  return {
    systemInstruction: { parts: [{ text: coach.instructionText }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      thinkingConfig: { thinkingLevel: 'HIGH' },
    },
  };
}

export function memoCorrectionApiErrorMessage(status: number): string {
  if (status === 429) {
    return '無料枠の上限に達しました（1日20回・1分5回まで）。太平洋時間の0時（日本時間の夕方）にリセットされます。待つか、従来のコピー往復で進めてください。';
  }
  if (status === 400 || status === 401 || status === 403) {
    return 'APIキーが使えませんでした。添削専用プロジェクトのキーが入っているか確認してください。従来のコピー往復でも進められます。';
  }
  if (status >= 500) {
    return `Gemini側で一時的なエラーが起きました（${status}）。少し待って再試行するか、従来のコピー往復で進めてください。`;
  }
  return `添削に失敗しました（${status}）。従来のコピー往復でも進められます。`;
}

/**
 * メモ演習の添削を1リクエストで実行し、返信テキストを返す。
 * 失敗時は日本語メッセージの Error を投げる（呼び出し側で表示する）。
 */
export async function runMemoCorrectionApi(
  apiKey: string,
  input: MemoCorrectionApiRequestInput
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(EXAM_GRADING_API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(buildMemoCorrectionApiRequestBody(input)),
    });
  } catch {
    throw new Error('通信に失敗しました。接続を確認して再試行するか、従来のコピー往復で進めてください。');
  }
  // 応答が返った時点で枠を1回分使っている（429も含む。本番セット添削と同じカウンタ）
  recordExamApiUsage();
  if (!res.ok) {
    throw new Error(memoCorrectionApiErrorMessage(res.status));
  }
  const data: unknown = await res.json().catch(() => null);
  const text = extractExamApiResponseText(data);
  if (!text) {
    throw new Error('返信が空でした。もう一度試すか、従来のコピー往復で進めてください。');
  }
  return text;
}
