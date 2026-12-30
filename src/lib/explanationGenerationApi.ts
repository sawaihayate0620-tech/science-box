/**
 * 解説生成を Gemini API で直接行うための部品（v295・第1段）。
 *
 * - モデルは gemini-helium、思考レベル HIGH、1問ずつ単独生成。
 * - 指示文はアプリ保存済みの生成プロンプト（ai_prompt /
 *   externalAiPromptUtils の generateHokudaiMarkdownAiPrompt）をそのまま
 *   system instruction として使う。送るのは問題文（＋出典・分野）だけで、
 *   記録・ノート・ルール本文は送らない。
 * - キーは判定用に端末保存されている Math プロジェクトのキーを流用する
 *   （decisionClient の getStoredDecisionApiKey）。新しいキー欄は作らない。
 * - 生成結果は既存の解説の取り込み箱（explanationInbox）へ積む前に、
 *   実パーサ（planExplanationInboxImport）で検証する。error になる形は
 *   理由を表示して積まない（error になった id は復活できないため）。
 */

import type { MathProblem } from '../types';
import { extractExamApiResponseText, pacificDateKey } from './examGradingApi';
import { generateHokudaiMarkdownAiPrompt } from './externalAiPromptUtils';
import {
  planExplanationInboxImport,
  type ExplanationInboxContext,
} from './explanationInbox';
import type { MuseExplanationInboxItem } from './musePatrol';
import { extractEffectiveProblemText } from './problemUtils';
import { parseProblemFields } from './tagUtils';

export const EXPLANATION_API_MODEL = 'gemini-helium';
export const EXPLANATION_API_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${EXPLANATION_API_MODEL}:generateContent`;
const EXPLANATION_API_USAGE_STORAGE_KEY = 'science_explanation_api_usage_v1';
/** 無料枠の目安（1日あたりのリクエスト数）。表示用で、実際の上限はプロジェクト側が決める。 */
export const EXPLANATION_API_DAILY_LIMIT = 20;

// ---------------------------------------------------------------------------
// 今日の使用回数（添削用カウンタとは別。リセットは太平洋時間0時基準）
// ---------------------------------------------------------------------------

interface ExplanationApiUsage {
  dateKey: string;
  count: number;
}

function readUsage(now: Date): ExplanationApiUsage {
  const today = pacificDateKey(now);
  try {
    const raw = localStorage.getItem(EXPLANATION_API_USAGE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ExplanationApiUsage>;
      if (parsed.dateKey === today && typeof parsed.count === 'number') {
        return { dateKey: today, count: Math.max(0, Math.floor(parsed.count)) };
      }
    }
  } catch {
    // 読めなければ0から
  }
  return { dateKey: today, count: 0 };
}

export function loadExplanationApiUsageToday(now: Date = new Date()): number {
  return readUsage(now).count;
}

/** APIへ実際に届いたリクエストを1回分として数える（枠切れの応答も含む）。 */
export function recordExplanationApiUsage(now: Date = new Date()): number {
  const usage = readUsage(now);
  const next: ExplanationApiUsage = { dateKey: usage.dateKey, count: usage.count + 1 };
  try {
    localStorage.setItem(EXPLANATION_API_USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 数えられなくても生成は止めない
  }
  return next.count;
}

// ---------------------------------------------------------------------------
// リクエストの組み立て
// ---------------------------------------------------------------------------

export function buildExplanationApiRequestBody(
  problem: MathProblem,
  image?: { mimeType: string; data: string } | null
): Record<string, unknown> {
  const problemText =
    extractEffectiveProblemText(problem) || problem.problemText || '';
  const systemText = generateHokudaiMarkdownAiPrompt(
    problemText,
    problem.field || '',
    'text',
    problem.university || '北海道大学 理科'
  );
  return {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: image
              ? '上記の対象の問題について、指示通りに6章解説のMarkdownだけを出力してください。添付は元の問題の写真です。図の条件は写真からも読み取ってください。'
              : '上記の対象の問題について、指示通りに6章解説のMarkdownだけを出力してください。',
          },
          ...(image ? [{ inlineData: image }] : []),
        ],
      },
    ],
    generationConfig: {
      thinkingConfig: { thinkingLevel: 'HIGH' },
    },
  };
}

// ---------------------------------------------------------------------------
// 生成結果の整えと検証
// ---------------------------------------------------------------------------

/**
 * モデルが指示に反して付けた外側の飾りを外す。
 * - 全体を囲むコードフェンス（```markdown ... ```）
 * - 見出しの直前にある単独の `---` 行（パーサがフロントマターと誤認して
 *   第1章を落とす形になるため）
 */
export function cleanGeneratedExplanationMarkdown(raw: string): string {
  let text = (raw || '').trim();
  const fence = text.match(/^```(?:markdown|md)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/);
  if (fence) text = fence[1].trim();
  text = text.replace(/^\s*---[ \t]*\r?\n(?=\s*#)/, '');
  return text.trim();
}

export type ExplanationGenerationValidation =
  | {
      ok: true;
      item: MuseExplanationInboxItem;
      /** 取り込み箱に入れた後の行き先（重複は確認待ち、新規は自動取り込み） */
      action: 'apply' | 'duplicate' | 'already-applied';
    }
  | { ok: false; reason: string };

/**
 * 生成結果を取り込み箱へ積む前に実パーサで検証する。
 * error になる形は積まず、理由を返す。重複（duplicate）や新規（apply）は
 * 既存の取り込み箱の流れ（確認待ち・自動取り込み）に任せる。
 */
export function validateGeneratedExplanation(
  problem: MathProblem,
  rawMarkdown: string,
  ctx: ExplanationInboxContext,
  now: string = new Date().toISOString()
): ExplanationGenerationValidation {
  const markdown = cleanGeneratedExplanationMarkdown(rawMarkdown);
  if (!markdown) {
    return { ok: false, reason: '生成結果が空でした。もう一度試してください。' };
  }
  const item: MuseExplanationInboxItem = {
    id: `api_gen_${Date.parse(now).toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    proposer: 'API生成（Helium）',
    createdAt: now,
    title: problem.title || undefined,
    source: problem.university || undefined,
    tags: parseProblemFields(problem.field).slice(0, 3),
    markdown,
    status: 'pending',
  };
  const plans = planExplanationInboxImport([item], ctx, { now });
  const plan = plans[0];
  if (!plan || plan.action === 'error') {
    return {
      ok: false,
      reason:
        plan && plan.action === 'error'
          ? `生成結果の形式が取り込み条件を満たさないため、取り込み箱には入れませんでした（${plan.reason}）。もう一度生成するか、AI Studio で解説を作成してください。`
          : '生成結果を検証できませんでした。もう一度試してください。',
    };
  }
  // overwriteIds を渡していないので overwrite にはならない
  return {
    ok: true,
    item,
    action: plan.action as 'apply' | 'duplicate' | 'already-applied',
  };
}

// ---------------------------------------------------------------------------
// 応答とエラーの読み取り
// ---------------------------------------------------------------------------

export function explanationApiErrorMessage(status: number): string {
  if (status === 429) {
    return '無料枠の上限に達しました（1日20回・1分5回まで）。太平洋時間の0時（日本時間の夕方）にリセットされます。待つか、AI Studio で解説を作成してください。';
  }
  if (status === 400 || status === 401 || status === 403) {
    return 'APIキーが使えませんでした。判定用（Mathプロジェクト）のキーが入っているか確認してください。AI Studio でも作成できます。';
  }
  if (status >= 500) {
    return `Gemini側で一時的なエラーが起きました（${status}）。少し待って再試行するか、AI Studio で解説を作成してください。`;
  }
  return `解説生成に失敗しました（${status}）。AI Studio でも作成できます。`;
}

/**
 * 解説を1問分生成し、Markdownテキストを返す。
 * 失敗時は日本語メッセージの Error を投げる（呼び出し側で表示する）。
 */
export async function runExplanationGeneration(
  apiKey: string,
  problem: MathProblem,
  image?: { mimeType: string; data: string } | null
): Promise<string> {
  let res: Response;
  try {
    res = await fetch(EXPLANATION_API_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(buildExplanationApiRequestBody(problem, image)),
    });
  } catch {
    throw new Error(
      '通信に失敗しました。接続を確認して再試行するか、AI Studio で解説を作成してください。'
    );
  }
  // 応答が返った時点で枠を1回分使っている（429も含む）
  recordExplanationApiUsage();
  if (!res.ok) {
    throw new Error(explanationApiErrorMessage(res.status));
  }
  const data: unknown = await res.json().catch(() => null);
  const text = extractExamApiResponseText(data);
  if (!text) {
    throw new Error(
      '返信が空でした。もう一度試すか、AI Studio で解説を作成してください。'
    );
  }
  return text;
}
