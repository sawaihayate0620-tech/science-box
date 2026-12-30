/**
* 問題を放り込む箱（v296・解説生成API化 第2段）。
*
* - 写真・スクショ・PDF・問題文の貼り付けを「取り込み待ち」として端末内
* （Dexie / IndexedDB）に保存する。同期には載せない。放り込んだ端末で
* 処理まで済ませる形で、取り込み完了後は写真を消す。
* - 文字起こしは gemini-3.1-flash-lite（実測: 致命的誤り10枚中0件、
* ~/workspace/research_notes/transcription-test-20261214/）。Heliumの
* 1日20回の枠は食わない。複数問は分割し、図の有無・図中条件・
* 出典/分野候補・要確認箇所を部品で返させる。
* - 重複チェックは生成前に行い、既存問題と似ていれば止めて知らせる。
* - 解説生成は第1段の経路（explanationGenerationApi）を再利用し、
* 実パーサ検証を通して既存の解説の取り込み箱へ積む。図がある問題は
* 元の写真も生成に渡す。
* - キーは判定用に端末保存されているMathプロジェクトのキーを流用する。
*/

import type { MathProblem} from '../types';
import { normalizeProblemText} from './batchMarkdownImport';
import { dexieGetCollectionRow, dexiePutCollectionRow} from './dexieStore';
import { extractExamApiResponseText} from './examGradingApi';
import {
runExplanationGeneration,
validateGeneratedExplanation,
type ExplanationGenerationValidation,
} from './explanationGenerationApi';
import type { ExplanationInboxContext} from './explanationInbox';
import { extractEffectiveProblemText} from './problemUtils';

export const INTAKE_STORAGE_KEY = 'science_problem_intake_v1';
export const TRANSCRIPTION_MODEL = 'gemini-3.1-flash-lite';
export const TRANSCRIPTION_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${TRANSCRIPTION_MODEL}:generateContent`;
/** PDFをそのまま送る場合の上限（base64化で約1.33倍になるため控えめに） */
export const INTAKE_PDF_MAX_BYTES = 12 * 1024 * 1024;

// ---------------------------------------------------------------------------
// 型
// ---------------------------------------------------------------------------

export type IntakeProblemStatus =
| 'transcribed' // 文字起こし済み（要確認・重複などで本人の確認待ち）
| 'duplicate' // 既存問題と似ているため生成前に停止
| 'generating'
| 'done' // 取り込み箱へ積んだ
| 'failed';

export interface IntakeProblem {
id: string;
title: string;
statement: string;
fieldCandidate: string;
sourceCandidate: string;
hasFigure: boolean;
figureConditions: string;
uncertain: string[];
status: IntakeProblemStatus;
duplicateTitle?: string;
duplicateSimilarity?: number;
error?: string;
doneMessage?: string;
}

export type IntakeItemStatus =
| 'pending' // 未処理
| 'transcribing'
| 'ready' // 文字起こし済み（確認・生成待ち）
| 'failed';

export interface IntakeItem {
id: string;
kind: 'photo' | 'pdf' | 'text';
createdAt: string;
status: IntakeItemStatus;
/** 圧縮済み写真/PDF（data URL）。完了後に消す。同期には載せない */
fileName?: string;
mimeType?: string;
dataUrl?: string;
/** 貼り付けた問題文（kind=text） */
pastedText?: string;
problems: IntakeProblem[];
error?: string;
}

export function intakeItemLabel(item: IntakeItem): string {
if (item.kind === 'text') return '貼り付けた問題文';
return item.fileName || (item.kind === 'pdf'? 'PDF': '写真');
}

/** 一覧に出す状態文 */
export function intakeItemStatusText(item: IntakeItem): string {
if (item.status === 'pending') return '未処理';
if (item.status === 'transcribing') return '文字起こし中…';
if (item.status === 'failed') return `失敗: ${item.error || '不明なエラー'}`;
const ps = item.problems;
if (ps.length === 0) return '問題が見つかりませんでした';
if (ps.some((p) => p.status === 'generating')) return '生成中…';
if (ps.every((p) => p.status === 'done')) return '取り込み済み';
const uncertain = ps.reduce((n, p) => n + p.uncertain.length, 0);
const dup = ps.filter((p) => p.status === 'duplicate').length;
const failed = ps.filter((p) => p.status === 'failed').length;
const parts = [`文字起こし済み（${ps.length}問）`];
if (uncertain > 0) parts.push(`要確認${uncertain}件`);
if (dup > 0) parts.push(`重複の疑い${dup}件`);
if (failed > 0) parts.push(`失敗${failed}件`);
return parts.join('・');
}

export function intakeItemIsFinished(item: IntakeItem): boolean {
return (
item.status === 'ready' &&
item.problems.length > 0 &&
item.problems.every((p) => p.status === 'done')
);
}

// ---------------------------------------------------------------------------
// 端末内保存（Dexie。同期には載せない）
// ---------------------------------------------------------------------------

export async function loadIntakeItems(): Promise<IntakeItem[]> {
try {
const row = await dexieGetCollectionRow(INTAKE_STORAGE_KEY);
if (!row) return [];
const parsed = JSON.parse(row.json) as IntakeItem[];
if (!Array.isArray(parsed)) return [];
// 処理中に閉じられた分は未処理・確認待ちへ戻す（送信はやり直し）
return parsed.map((item) => ({
...item,
status: item.status === 'transcribing'? 'pending': item.status,
problems: (item.problems || []).map((p) =>
p.status === 'generating'
? {...p, status: 'transcribed' as const}
: p
),
}));
} catch {
return [];
}
}

export async function saveIntakeItems(items: IntakeItem[]): Promise<void> {
await dexiePutCollectionRow(
INTAKE_STORAGE_KEY,
JSON.stringify(items),
items.length
);
}

// ---------------------------------------------------------------------------
// 文字起こし
// ---------------------------------------------------------------------------

export const TRANSCRIPTION_INSTRUCTION = [
'あなたは数学の問題文の文字起こし係です。添付（または貼り付け）の中にある数学の問題を、解かずにそのまま文字に起こしてください。',
'',
'条件:',
'- 写真は普通のカメラで撮られたもので、斜め・影・ページの湾曲・余計な写り込みがあることがあります。問題の部分だけを読み取ってください。',
'- 数式はLaTeXで書き、$...$ で囲んでください。条件・数値・符号・小問の区切りを落とさないでください。',
'- 1枚に複数の問題が写っていたら、問題ごとに分けてください。',
'- 図がある場合は hasFigure を true にし、図の中の条件（長さ・比・角度・点の名前など）を figureConditions に書いてください。',
'- 出典（大学名・模試名・年度など）が読み取れたら sourceCandidate に、分野（微積分・確率・数列・ベクトル・図形・複素数平面・整数など）を fieldCandidate に書いてください。分からなければ空文字にしてください。',
'- 判読に自信がない箇所は、推測で埋めず uncertain に「どの部分がどう読めないか」を書いてください。',
'- 解法・答え・解説は書かないでください。',
'',
'出力は次のJSONだけにしてください（前置き・コードフェンス禁止）:',
'{"problems":[{"title":"短い題名","statement":"問題文（LaTeX込み）","fieldCandidate":"","sourceCandidate":"","hasFigure":false,"figureConditions":"","uncertain":[]}]}',
].join('\n');

interface RawTranscribedProblem {
title?: unknown;
statement?: unknown;
fieldCandidate?: unknown;
sourceCandidate?: unknown;
hasFigure?: unknown;
figureConditions?: unknown;
uncertain?: unknown;
}

/**
 * 文字起こしの返信JSONの崩れを修復する（v297）。
 *
 * 実写真で「文字起こしの返信を読み取れませんでした」が起きた。原因は
 * 問題文のLaTeXのバックスラッシュ（\frac・\sin・\theta 等）がJSON文字列内で
 * そのまま返り、不正エスケープ（\s・\d 等）でJSON.parseが落ちること。
 * \frac の \f や \tan の \t のように正しいエスケープと紛れるものは、
 * 落ちずに制御文字へ化けて問題文が壊れる。
 *
 * 文字列の中だけを走査し、正しいエスケープ（\\ \" \/ と、後ろに英字が
 * 続かない \b \f \n \r \t、4桁16進数の \uXXXX）はそのまま残し、
 * それ以外のバックスラッシュは \\ に直す。文字列内の生の制御文字も
 * エスケープし直す。文字列の外は触らない。
 */
export function repairTranscriptionJson(text: string): string {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (!inString) {
      out += ch;
      if (ch === '"') inString = true;
      continue;
    }
    if (ch === '"') {
      out += ch;
      inString = false;
      continue;
    }
    if (ch === '\\') {
      const next = text[i + 1] || '';
      if (next === '"' || next === '\\' || next === '/') {
        out += ch + next;
        i++;
        continue;
      }
      if ('bfnrt'.includes(next)) {
        const after = text[i + 2] || '';
        if (/[A-Za-z]/.test(after)) {
          // \frac・\tan・\neq のようなLaTeXコマンド。バックスラッシュを残す
          out += '\\\\' + next;
        } else {
          out += ch + next;
        }
        i++;
        continue;
      }
      if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(text.slice(i + 2, i + 6))) {
        out += text.slice(i, i + 6);
        i += 5;
        continue;
      }
      // \sin・\theta・\uparrow 等の不正エスケープ
      out += '\\\\';
      continue;
    }
    if (ch < ' ') {
      out +=
        ch === '\n'
          ? '\\n'
          : ch === '\r'
            ? '\\r'
            : ch === '\t'
              ? '\\t'
              : '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0');
      continue;
    }
    out += ch;
  }
  return out;
}

/** 返信が読めない形だったことを示すエラー（自動再試行の対象） */
export class TranscriptionParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranscriptionParseError';
  }
}

export function parseTranscriptionResponse(text: string): IntakeProblem[] {
let body = (text || '').trim();
const fence = body.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/);
if (fence) body = fence[1].trim();
const start = body.indexOf('{');
const end = body.lastIndexOf('}');
if (start < 0 || end <= start) {
throw new TranscriptionParseError(
'文字起こしの返信を読み取れませんでした。再試行してください。'
);
}
let parsed: { problems?: RawTranscribedProblem[]};
try {
// LaTeXのバックスラッシュで崩れたJSONを修復してから読む（v297）。
// 正しいJSONでは修復は素通りする。
parsed = JSON.parse(repairTranscriptionJson(body.slice(start, end + 1)));
} catch {
throw new TranscriptionParseError(
'文字起こしの返信を読み取れませんでした。再試行してください。'
);
}
const list = Array.isArray(parsed.problems)? parsed.problems: [];
const problems = list
.map((raw, i): IntakeProblem | null => {
const statement = typeof raw.statement === 'string'? raw.statement.trim(): '';
if (!statement) return null;
return {
id: `intake_p_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 7)}`,
title:
typeof raw.title === 'string' && raw.title.trim()
? raw.title.trim()
: `取り込み待ちの問題${i + 1}`,
statement,
fieldCandidate:
typeof raw.fieldCandidate === 'string'? raw.fieldCandidate.trim(): '',
sourceCandidate:
typeof raw.sourceCandidate === 'string'? raw.sourceCandidate.trim(): '',
hasFigure: raw.hasFigure === true,
figureConditions:
typeof raw.figureConditions === 'string'? raw.figureConditions.trim(): '',
uncertain: Array.isArray(raw.uncertain)
? raw.uncertain.filter((u): u is string => typeof u === 'string' &&!!u.trim())
: [],
status: 'transcribed',
};
})
.filter((p): p is IntakeProblem => p!== null);
if (problems.length === 0) {
throw new TranscriptionParseError(
'問題文を読み取れませんでした。写真を撮り直すか、問題文を貼り付けてください。'
);
}
return problems;
}

export function dataUrlToInlineData(dataUrl: string): { mimeType: string; data: string} | null {
const m = (dataUrl || '').match(/^data:([^;,]+);base64,(.*)$/s);
if (!m) return null;
return { mimeType: m[1], data: m[2]};
}

export function buildTranscriptionRequestBody(item: IntakeItem): Record<string, unknown> {
const parts: Record<string, unknown>[] = [{ text: TRANSCRIPTION_INSTRUCTION}];
if (item.kind === 'text') {
parts.push({ text: `\n${item.pastedText || ''}`});
} else if (item.dataUrl) {
const inline = dataUrlToInlineData(item.dataUrl);
if (inline) parts.push({ inlineData: inline});
}
return {
contents: [{ role: 'user', parts}],
generationConfig: {
temperature: 0,
// 返信をJSONに固定する（v297）。LaTeXのバックスラッシュが
// 不正エスケープになって読めなくなるのを防ぐ。
responseMimeType: 'application/json',
responseSchema: {
type: 'OBJECT',
properties: {
problems: {
type: 'ARRAY',
items: {
type: 'OBJECT',
properties: {
title: { type: 'STRING' },
statement: { type: 'STRING' },
fieldCandidate: { type: 'STRING' },
sourceCandidate: { type: 'STRING' },
hasFigure: { type: 'BOOLEAN' },
figureConditions: { type: 'STRING' },
uncertain: { type: 'ARRAY', items: { type: 'STRING' } },
},
required: ['title', 'statement'],
},
},
},
required: ['problems'],
},
},
};
}

export function transcriptionErrorMessage(status: number): string {
if (status === 429) {
return '文字起こしの無料枠の上限に達しました。少し待って再試行してください。';
}
if (status === 400 || status === 401 || status === 403) {
return 'APIキーが使えませんでした。判定用（Mathプロジェクト）のキーが入っているか確認してください。';
}
if (status >= 500) {
return `Gemini側で一時的なエラーが起きました（${status}）。再試行してください。`;
}
return `文字起こしに失敗しました（${status}）。再試行してください。`;
}

export async function runTranscription(
apiKey: string,
item: IntakeItem,
onAutoRetry?: () => void
): Promise<IntakeProblem[]> {
// 返信が読めない形だった時だけ、自動で1回再試行する（v297）。
// 枠はFlash-Liteの別枠（1日500回級）なのでHeliumの枠は食わない。
for (let attempt = 0; attempt < 2; attempt++) {
let res: Response;
try {
res = await fetch(TRANSCRIPTION_ENDPOINT, {
method: 'POST',
headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
body: JSON.stringify(buildTranscriptionRequestBody(item)),
});
} catch {
throw new Error('通信に失敗しました。接続を確認して再試行してください。');
}
if (!res.ok) throw new Error(transcriptionErrorMessage(res.status));
const data: unknown = await res.json().catch(() => null);
const text = extractExamApiResponseText(data);
try {
if (!text) {
throw new TranscriptionParseError(
'文字起こしの返信が空でした。再試行してください。'
);
}
return parseTranscriptionResponse(text);
} catch (err) {
if (err instanceof TranscriptionParseError && attempt === 0) {
onAutoRetry?.();
continue;
}
if (err instanceof TranscriptionParseError) {
throw new Error(`${err.message}（自動で1回再試行しました）`);
}
throw err;
}
}
throw new Error('文字起こしの返信を読み取れませんでした。再試行してください。');
}

// ---------------------------------------------------------------------------
// 重複チェック（生成前に止める）
// ---------------------------------------------------------------------------

function bigrams(text: string): Set<string> {
const norm = normalizeProblemText(text);
const set = new Set<string>();
for (let i = 0; i + 1 < norm.length; i++) set.add(norm.slice(i, i + 2));
return set;
}

export function problemTextSimilarity(a: string, b: string): number {
const na = normalizeProblemText(a);
const nb = normalizeProblemText(b);
if (!na ||!nb) return 0;
if (na === nb) return 1;
const sa = bigrams(a);
const sb = bigrams(b);
if (sa.size === 0 || sb.size === 0) return 0;
let hit = 0;
for (const g of sa) if (sb.has(g)) hit++;
return hit / (sa.size + sb.size - hit);
}

export const DUPLICATE_SIMILARITY_THRESHOLD = 0.8;

export function findDuplicateProblem(
statement: string,
problems: MathProblem[]
): { problem: MathProblem; similarity: number} | null {
let best: { problem: MathProblem; similarity: number} | null = null;
for (const p of problems) {
const text = extractEffectiveProblemText(p) || p.problemText || '';
if (!text) continue;
const sim = problemTextSimilarity(statement, text);
if (sim >= DUPLICATE_SIMILARITY_THRESHOLD && (!best || sim > best.similarity)) {
best = { problem: p, similarity: sim};
if (sim >= 0.999) break;
}
}
return best;
}

/** 文字起こし直後に重複判定を付け、似ていれば生成前に止める */
export function applyDuplicateCheck(
problems: IntakeProblem[],
existing: MathProblem[]
): IntakeProblem[] {
return problems.map((p) => {
const dup = findDuplicateProblem(p.statement, existing);
if (!dup) return p;
return {
...p,
status: 'duplicate' as const,
duplicateTitle: dup.problem.title,
duplicateSimilarity: dup.similarity,
};
});
}

// ---------------------------------------------------------------------------
// 解説生成（第1段の経路を再利用）
// ---------------------------------------------------------------------------

export function intakeProblemToMathProblem(
p: IntakeProblem,
chosen: { title: string; field: string; source: string}
): MathProblem {
const statement = p.figureConditions
? `${p.statement}\n\n（図の条件: ${p.figureConditions}）`
: p.statement;
return {
id: p.id,
title: chosen.title || p.title,
university: chosen.source || p.sourceCandidate || '',
field: chosen.field || p.fieldCandidate || 'その他',
problemText: statement,
problemFile: null,
createdAt: new Date().toISOString(),
isWeak: false,
isFavorite: false,
masteryStatus: 'unattempted',
chatHistory: [],
};
}

export async function generateIntakeExplanation(
apiKey: string,
item: IntakeItem,
p: IntakeProblem,
chosen: { title: string; field: string; source: string},
ctx: ExplanationInboxContext
): Promise<ExplanationGenerationValidation> {
const problem = intakeProblemToMathProblem(p, chosen);
// 図がある問題は元の写真（PDF）も生成に渡す
const image =
p.hasFigure && item.dataUrl? dataUrlToInlineData(item.dataUrl): null;
const markdown = await runExplanationGeneration(apiKey, problem, image);
return validateGeneratedExplanation(problem, markdown, ctx);
}
