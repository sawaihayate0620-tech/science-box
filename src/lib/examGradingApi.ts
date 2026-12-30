/**
* 本番セット演習のメモ評価・採点を Gemini API で直接行うための部品（v293）。
*
* - モデルは gemini-helium、思考レベル HIGH、5問一括で1リクエスト。
* - キーは添削専用プロジェクト用に、判定用キーとは別に端末内（localStorage）
* だけに保存する。同期データには乗せない。
* - 材料の範囲は従来の外部AIリレーと同じ: メモ評価は問題文＋突破口だけ
* （答案・解説は渡さないブラインド）、採点は問題文＋解説全文＋答案写真。
* 採点ではメモ段階の方針との一致を見るため、取り込み済みのメモ評価が
* あればその本文も渡す（従来は同じチャットの履歴で参照していた分）。
* - 写真は取り込みモーダルで圧縮済み（白黒・長辺1600px）のものをそのまま
* inline data で送る。保存形式は変えない。
*/

import type { FilePayload, MathProblem} from '../types';
import {
formatExamGradingProblemsForAiStudio,
formatExamMemoProblemsForAiStudio,
formatSingleGradingProblemForAiStudio,
formatSingleMemoProblemForAiStudio,
} from './examSetUtils';
import {
EXAM_GRADING_INSTRUCTION,
EXAM_MEMO_EVAL_INSTRUCTION,
} from './examSetInstructions';
import {
SINGLE_GRADING_INSTRUCTION,
SINGLE_MEMO_EVAL_INSTRUCTION,
} from './singleExerciseInstructions';

export const EXAM_GRADING_API_MODEL = 'gemini-helium';
export const EXAM_GRADING_API_ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${EXAM_GRADING_API_MODEL}:generateContent`;
export const EXAM_GRADING_API_KEY_STORAGE_KEY = 'science_exam_grading_gemini_api_key';
const EXAM_GRADING_API_USAGE_STORAGE_KEY = 'science_exam_grading_api_usage_v1';
/** 無料枠の目安（1日あたりのリクエスト数）。表示用で、実際の上限はプロジェクト側が決める。 */
export const EXAM_GRADING_API_DAILY_LIMIT = 20;

export type ExamApiKind = 'memo' | 'grading-batch';

export interface ExamApiPhoto {
photo: FilePayload;
/** 割り当て先の問題ID（採点の一括取り込みで問題ごとに選んだ写真） */
problemId?: string;
}

// ---------------------------------------------------------------------------
// キーの保存（端末内のみ）
// ---------------------------------------------------------------------------

export function loadExamGradingApiKey(): string {
try {
return (localStorage.getItem(EXAM_GRADING_API_KEY_STORAGE_KEY) || '').trim();
} catch {
return '';
}
}

export function saveExamGradingApiKey(key: string): void {
try {
const trimmed = key.trim();
if (trimmed) localStorage.setItem(EXAM_GRADING_API_KEY_STORAGE_KEY, trimmed);
else localStorage.removeItem(EXAM_GRADING_API_KEY_STORAGE_KEY);
} catch {
// 保存できなくても採点自体は止めない
}
}

// ---------------------------------------------------------------------------
// 今日の使用回数（アプリが数えた分だけ。リセットは太平洋時間0時基準）
// ---------------------------------------------------------------------------

/** 太平洋時間の日付キー（YYYY-MM-DD）。無料枠の日次リセットに合わせる。 */
export function pacificDateKey(now: Date = new Date()): string {
try {
const parts = new Intl.DateTimeFormat('en-CA', {
timeZone: 'America/Los_Angeles',
year: 'numeric',
month: '2-digit',
day: '2-digit',
}).formatToParts(now);
const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
return `${get('year')}-${get('month')}-${get('day')}`;
} catch {
return now.toISOString().slice(0, 10);
}
}

interface ExamApiUsage {
dateKey: string;
count: number;
}

function readUsage(now: Date): ExamApiUsage {
const today = pacificDateKey(now);
try {
const raw = localStorage.getItem(EXAM_GRADING_API_USAGE_STORAGE_KEY);
if (raw) {
const parsed = JSON.parse(raw) as Partial<ExamApiUsage>;
if (parsed.dateKey === today && typeof parsed.count === 'number') {
return { dateKey: today, count: Math.max(0, Math.floor(parsed.count))};
}
}
} catch {
// 読めなければ0から
}
return { dateKey: today, count: 0};
}

export function loadExamApiUsageToday(now: Date = new Date()): number {
return readUsage(now).count;
}

/** APIへ実際に届いたリクエストを1回分として数える（枠切れの応答も含む）。 */
export function recordExamApiUsage(now: Date = new Date()): number {
const usage = readUsage(now);
const next: ExamApiUsage = { dateKey: usage.dateKey, count: usage.count + 1};
try {
localStorage.setItem(EXAM_GRADING_API_USAGE_STORAGE_KEY, JSON.stringify(next));
} catch {
// 数えられなくても採点は止めない
}
return next.count;
}

// ---------------------------------------------------------------------------
// リクエストの組み立て
// ---------------------------------------------------------------------------

type GeminiPart = { text: string} | { inlineData: { mimeType: string; data: string}};

function photoToInlinePart(photo: FilePayload): GeminiPart {
const data = photo.data.startsWith('data:')
? photo.data.slice(photo.data.indexOf(',') + 1)
: photo.data;
const mimeType =
photo.mimeType ||
(photo.data.startsWith('data:')? photo.data.slice(5, photo.data.indexOf(';')): '') ||
'image/jpeg';
return { inlineData: { mimeType, data}};
}

export interface ExamApiRequestInput {
kind: ExamApiKind;
problems: MathProblem[];
photos: ExamApiPhoto[];
/** 取り込み済みメモ評価の本文（採点で方針との一致を見るため。無ければ対象外） */
memoEvalText?: string;
/** 単問演習用。未指定は本番セット（従来通り） */
variant?: 'exam' | 'single';
}

export function buildExamApiRequestBody(input: ExamApiRequestInput): Record<string, unknown> {
const { kind, problems, photos, memoEvalText, variant = 'exam'} = input;
const isSingle = variant === 'single';
const instruction =
kind === 'memo'
? (isSingle ? SINGLE_MEMO_EVAL_INSTRUCTION : EXAM_MEMO_EVAL_INSTRUCTION)
: (isSingle ? SINGLE_GRADING_INSTRUCTION : EXAM_GRADING_INSTRUCTION);
const parts: GeminiPart[] = [];

if (kind === 'memo') {
parts.push({
text: isSingle
? '単問演習のメモ評価をお願いします。' +
'System Instructionに従い、答案を見る前のブラインド評価をしてください。' +
'メモの写真はこの依頼文の後に添付します。\n\n' +
formatSingleMemoProblemForAiStudio(problems[0])
: '本番セット演習（5問・120分）のメモ評価をお願いします。' +
'System Instruction「① メモ評価」に従い、答案を見る前のブラインド評価をしてください。' +
'メモの写真はこの依頼文の後に添付します。\n\n' +
formatExamMemoProblemsForAiStudio(problems),
});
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
parts.push({ text: `第${idx + 1}問のメモの写真${total > 1 ? `（${nth}/${total}枚目）` : ''}:`});
} else {
parts.push({ text: `メモの写真 ${i + 1}枚目（問題の割り当てなし。内容から対応する問題を判断してください）:`});
}
parts.push(photoToInlinePart(p.photo));
});
} else {
const memoSection = memoEvalText?.trim()
? `\n\n\n${memoEvalText.trim()}`
: '\n\nメモ評価は渡されていません。メモ段階の方針との一致は「対象外」としてください。';
parts.push({
text: isSingle
? '単問演習の採点をお願いします。' +
'System Instructionに従い、この1問を30点満点で採点してください。全体講評は書かないでください。' +
'答案写真はこの依頼文の後に「第1問の答案写真」と明記して添付します。' +
memoSection +
'\n\n' +
formatSingleGradingProblemForAiStudio(problems[0])
: '本番セット演習（5問・120分）の採点をお願いします。' +
'System Instruction「② 採点」に従い、5問分をまとめて採点し、最後に全体講評を書いてください。' +
'答案写真は問題ごとに分けて、この依頼文の後に「第N問の答案写真」と明記して添付します。' +
memoSection +
'\n\n' +
formatExamGradingProblemsForAiStudio(problems),
});
// 問題ごとに分けて添付し、対応を明記する。割り当ての無い写真は最後にまとめる。
problems.forEach((problem, idx) => {
const assigned = photos.filter((p) => p.problemId === problem.id);
assigned.forEach((p, i) => {
parts.push({
text: `第${idx + 1}問の答案写真${assigned.length > 1? `（${i + 1}/${assigned.length}枚目）`: ''}:`,
});
parts.push(photoToInlinePart(p.photo));
});
});
const unassigned = photos.filter(
(p) =>!p.problemId ||!problems.some((problem) => problem.id === p.problemId)
);
unassigned.forEach((p, i) => {
parts.push({ text: `問題の割り当てが無い答案写真 ${i + 1}枚目（内容から対応する問題を判断してください）:`});
parts.push(photoToInlinePart(p.photo));
});
}

return {
systemInstruction: { parts: [{ text: instruction.instructionText}]},
contents: [{ role: 'user', parts}],
generationConfig: {
thinkingConfig: { thinkingLevel: 'HIGH'},
},
};
}

// ---------------------------------------------------------------------------
// 応答とエラーの読み取り
// ---------------------------------------------------------------------------

export function extractExamApiResponseText(data: unknown): string {
const parts = (data as any)?.candidates?.[0]?.content?.parts;
if (!Array.isArray(parts)) return '';
return parts
.map((p: any) => (typeof p?.text === 'string'? p.text: ''))
.join('')
.trim();
}

export function examApiErrorMessage(status: number): string {
if (status === 429) {
return '無料枠の上限に達しました（1日20回・1分5回まで）。太平洋時間の0時（日本時間の夕方）にリセットされます。待つか、従来のコピー往復で進めてください。';
}
if (status === 400 || status === 401 || status === 403) {
return 'APIキーが使えませんでした。添削専用プロジェクトのキーが入っているか確認してください。従来のコピー往復でも進められます。';
}
if (status >= 500) {
return `Gemini側で一時的なエラーが起きました（${status}）。少し待って再試行するか、従来のコピー往復で進めてください。`;
}
return `採点に失敗しました（${status}）。従来のコピー往復でも進められます。`;
}

/**
* メモ評価／採点を1リクエストで実行し、返信テキストを返す。
* 失敗時は日本語メッセージの Error を投げる（呼び出し側で表示する）。
*/
export async function runExamApiGrading(
apiKey: string,
input: ExamApiRequestInput
): Promise<string> {
let res: Response;
try {
res = await fetch(EXAM_GRADING_API_ENDPOINT, {
method: 'POST',
headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey},
body: JSON.stringify(buildExamApiRequestBody(input)),
});
} catch {
throw new Error('通信に失敗しました。接続を確認して再試行するか、従来のコピー往復で進めてください。');
}
// 応答が返った時点で枠を1回分使っている（429も含む）
recordExamApiUsage();
if (!res.ok) {
throw new Error(examApiErrorMessage(res.status));
}
const data: unknown = await res.json().catch(() => null);
const text = extractExamApiResponseText(data);
if (!text) {
throw new Error('返信が空でした。もう一度試すか、従来のコピー往復で進めてください。');
}
return text;
}
