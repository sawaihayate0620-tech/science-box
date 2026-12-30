/**
* Gemini Decision 連携（フェーズ2: ルール整形 / フェーズ3: アプリ組み込み）
*
* - 役割は「判定だけ」：問題文を材料に、候補メタ解法（原子化した合図）が
* その問題に効く確率を Gemini Decision 2 に返させる。文章生成はしない。
* - API キーは端末内（localStorage）にのみ保存し、Gist には同期しない
* （Gist トークンと同じ方式）。
* - 送信するのは問題文と「合図＋行動の見出し」に圧縮したルールだけ。
* ルール全文・ノート本文は送らない。
* - 2026-11-17: 本人の許可により、メタ解法精査の材料には対象問題の突破口
* （＋本番戦略、類題判定と同じバンドル）も含める。第6章の全文は送らない。
* - 判定質問の文面はフェーズ1の精度実験（微積30件＋分野横断30件、
* 高信頼帯の正解率98%）で検証したテンプレートと同一。
*/

import type { DecisionRefinedItem, MathProblem, SimilarRefinedItem } from '../types';
import { problemStatementText } from './similarityUtils';
import { splitMetaSolutionRules } from './metaRules';

export const DECISION_API_KEY_STORAGE_KEY = 'science_gemini_decision_api_key';
export const DECISIONS_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/decisions';
/** 判定モデル（類題・ミスりそう・接続テスト共通）。2026-12-16 に Decision 1 から切り替え */
export const DECISION_MODEL = 'gemini-decision-2';
/** ルール整形の版。整形ロジックや質問文面を変えたら上げて、古いキャッシュを無効化する */
export const RULE_SHAPE_VERSION = 7;
/** 類題判定の整形の版。整形ロジックや質問文面を変えたら上げて、古いキャッシュを無効化する */
export const SIMILAR_SHAPE_VERSION = 3;

// ---------------------------------------------------------------------------
// API キー（端末内のみ）
// ---------------------------------------------------------------------------

export function getStoredDecisionApiKey(): string | null {
try {
return localStorage.getItem(DECISION_API_KEY_STORAGE_KEY) || null;
} catch {
return null;
}
}

export function setStoredDecisionApiKey(key: string): void {
try {
localStorage.setItem(DECISION_API_KEY_STORAGE_KEY, key.trim());
} catch (err) {
console.warn('[Decision] Failed to store API key:', err);
}
}

export function clearStoredDecisionApiKey(): void {
try {
localStorage.removeItem(DECISION_API_KEY_STORAGE_KEY);
} catch (err) {
console.warn('[Decision] Failed to clear API key:', err);
}
}

// ---------------------------------------------------------------------------
// ハッシュ（キャッシュの無効化判定用）
// ---------------------------------------------------------------------------

/** FNV-1a 32bit ハッシュ（16進文字列）。問題文が変わったかを検出する用途のみ */
export function hashText(text: string): string {
let h = 0x811c9dc5;
const s = text || '';
for (let i = 0; i < s.length; i++) {
h ^= s.charCodeAt(i);
h = Math.imul(h, 0x01000193);
}
return (h >>> 0).toString(16);
}

// ---------------------------------------------------------------------------
// フェーズ2: ルール整形（メタ解法ルール文 → 原子ルール）
// ---------------------------------------------------------------------------

export interface AtomicRule {
trigger: string; // 合図の見出し
action: string; // 行動の見出し（抽出できなければ空）
}

const BRACKET_OPEN = String.fromCharCode(0x3010);
const BRACKET_CLOSE = String.fromCharCode(0x3011);

/**
 * ルール文を原子単位（合図→行動）に分解する。
 * 分割そのものは lib/metaRules の splitMetaSolutionRules に委譲する
 * （ラベル形式・ペア形式・『』形式・定石テンプレート形式に対応し、
 *   行動側の括弧を合図と誤認しない）。ルール文そのものは変更しない。
 */
export function extractAtomicRules(ruleText: string, max = 3): AtomicRule[] {
  return splitMetaSolutionRules(ruleText || '')
    .slice(0, max)
    .map((r) => ({ trigger: r.trigger, action: r.action }));
}

// ---------------------------------------------------------------------------
// 判定リクエスト（フェーズ1で検証済みの質問テンプレート）
// ---------------------------------------------------------------------------

export interface DecisionQuestion {
type: 'noul';
instructions: string;
criteria: { true_description: string; false_description: string};
}

export function buildDecisionQuestion(atomic: AtomicRule): DecisionQuestion {
return {
type: 'noul',
instructions: `次の方針が、この問題を解くのに必須かどうか。方針の合図: ${atomic.trigger}。方針の行動: ${atomic.action}`,
criteria: {
true_description: `合図「${atomic.trigger}」に当たる場面がこの問題に実際にあり、しかもその方針に気づかないと、この問題は解けないか、答えを間違える。あるいは、制限時間のある試験本番では、その方針が現実的に唯一の道になる（別の道が理屈の上ではあっても、長すぎて現実的でない場合を含む）`,
false_description:
'合図に当たる場面がこの問題にない。似た単語・記号・数式があっても、構造が異なればfalse。また、場面はあっても、その方針に気づかなくても現実的な手間で解ける場合（他に現実的な方法がある、検算・確認だけの役割など）もfalse。また、材料の中で検討の末に退けられた方針（煩雑さやミスの危険などを理由に採用されなかったもの）は、その問題では必須に数えない',
},
};
}

export interface DecisionAnswer {
probability: number;
confidence: number;
}

/** API 応答（answers）から質問キーごとの確率・自信度を取り出す */
export function parseDecisionAnswers(response: unknown): Map<string, DecisionAnswer> {
const out = new Map<string, DecisionAnswer>();
const answers = (response as { answers?: Record<string, unknown>} | null)?.answers;
if (!answers || typeof answers!== 'object') return out;
for (const [key, value] of Object.entries(answers)) {
const a = value as { noul?: unknown; confidence?: unknown};
const probability = typeof a?.noul === 'number'? a.noul: NaN;
if (!Number.isFinite(probability)) continue;
out.set(key, {
probability,
confidence: typeof a?.confidence === 'number'? a.confidence: 0,
});
}
return out;
}

/**
* Decisions API への共通呼び出し（リトライ・エラーメッセージ整形込み）。
* 失敗時は日本語の理由を message に持つ Error を投げる（呼び出し側で表示する）。
*/
async function callDecisions(
apiKey: string,
input: string,
questions: Record<string, DecisionQuestion>
): Promise<Map<string, DecisionAnswer>> {
const body = JSON.stringify({ model: DECISION_MODEL, input, questions});
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// 5xx（502等）や通信エラーは一時的なことが多いので、間隔を空けて最大3回まで再試行する。
// 429（上限）と 400/401/403（キー・リクエストの問題）は再試行しても直らないので即時に失敗させる。
const RETRY_DELAYS_MS = [1500, 4000];
let lastServerStatus = 0;
for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
let res: Response | null = null;
try {
res = await fetch(DECISIONS_ENDPOINT, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
'x-goog-api-key': apiKey,
},
body,
});
} catch {
res = null;
}

if (res && res.ok) {
const data: unknown = await res.json().catch(() => null);
return parseDecisionAnswers(data);
}

if (res && res.status === 429) {
throw new Error('無料枠の上限に達しました。少し時間をおいてから再試行してください。');
}
if (res && (res.status === 400 || res.status === 401 || res.status === 403)) {
let detail = '（Googleの応答本文なし）';
try {
const raw = typeof res.text === 'function' ? await res.text() : '';
if (raw) {
let msg = '';
try {
const parsedErr: unknown = JSON.parse(raw);
const m = (parsedErr as { error?: { message?: unknown } } | null)?.error?.message;
if (typeof m === 'string' && m.length > 0) msg = m;
} catch {
// JSONでない本文（HTML等）はそのまま抜粋する
}
detail = ` Googleの応答: ${(msg || raw).slice(0, 220)}`;
}
} catch {
// 応答本文が読めなくてもエラー自体は伝える
}
throw new Error(`APIキーが無効か、リクエストが拒否されました（${res.status}）。キー設定を確認してください。${detail}`);
}

if (res) lastServerStatus = res.status;
if (attempt < RETRY_DELAYS_MS.length) {
await sleep(RETRY_DELAYS_MS[attempt]);
}
}

if (lastServerStatus > 0) {
throw new Error(`判定APIが一時的なエラーを返しました（${lastServerStatus}）。時間をおいて再試行してください。`);
}
throw new Error('通信エラーが発生しました。ネットワーク接続を確認してください。');
}

/**
* メタ解法精査の共有入力（対象問題の問題文＋突破口バンドル）を組み立てる。
* 突破口が無い問題では問題文だけになる。contentHash はキャッシュ照合用
* （問題文か突破口が変われば再判定が必要になる）。
*/
const REFINEMENT_BREAKTHROUGH_CAP = 2400;

export function prepareRefinementInput(problem: MathProblem): { input: string; contentHash: string } {
const statement = problemStatementText(problem);
// 突破口と本番戦略が同一文のことがある（全体の約1/3）ため重複を除く。
// 上限は類題判定（900字）より広く取る：解法選択の結論まで届かないと、
// 検討だけされて退けられた方針が必須と誤判定されるため。
const bt = (problem.breakthroughPoint || '').trim();
const st = (problem.strategyAndBreakthrough || '').trim();
const bundle = (bt === st ? bt : bt && st ? `${bt}\n${st}` : bt || st).slice(0, REFINEMENT_BREAKTHROUGH_CAP);
const input = bundle
? `${LBL_TARGET_STATEMENT}\n${statement}\n${LBL_TARGET_BREAKTHROUGH}\n${bundle}`
: statement;
return { input, contentHash: hashText(`${statement}\n${bundle}`) };
}

/**
* 問題文＋原子ルール群を1リクエストで判定する。
* 失敗時は日本語の理由を message に持つ Error を投げる（呼び出し側で表示する）。
*/
export async function judgeAtomicRules(
apiKey: string,
statement: string,
atomics: AtomicRule[]
): Promise<DecisionAnswer[]> {
const questions: Record<string, DecisionQuestion> = {};
atomics.forEach((a, i) => {
questions[`q${i}`] = buildDecisionQuestion(a);
});
const parsed = await callDecisions(apiKey, statement, questions);
return atomics.map((_, i) => {
const hit = parsed.get(`q${i}`);
if (!hit) throw new Error('判定APIの応答を読み取れませんでした。');
return hit;
});
}

// ---------------------------------------------------------------------------
// 候補の精査（ルール単位：同一出典問題の複数ルールを個別に判定し、全件返す）
// ---------------------------------------------------------------------------

export interface RefinementCandidate {
  sourceProblemId: string;
  ruleIndex: number; // 出典問題内でのルールの順序（0始まり）
  label?: string; // 'ルール1' など（元文にラベルがある場合）
  trigger: string;
  action: string;
}

/**
 * ローカル候補ルール（最大30件程度）を Decision で精査し、確率降順の結果を返す。
 * 候補はルール単位で、判定結果もルールごとに全件返す（最良のみへの集約はしない）。
 */
export async function refineMetaRuleCandidates(
  apiKey: string,
  statement: string,
  candidates: RefinementCandidate[]
): Promise<DecisionRefinedItem[]> {
  const usable = candidates.slice(0, 60);
  if (usable.length === 0) return [];
  const answers = await judgeAtomicRules(
    apiKey,
    statement,
    usable.map((c) => ({ trigger: c.trigger, action: c.action }))
  );
  return usable
    .map((c, i) => ({
      sourceProblemId: c.sourceProblemId,
      ruleIndex: c.ruleIndex,
      label: c.label,
      trigger: c.trigger,
      action: c.action,
      probability: answers[i].probability,
      confidence: answers[i].confidence,
    }))
    .sort((a, b) => b.probability - a.probability);
}

// ---------------------------------------------------------------------------
// フェーズ4b: 類題検索（解法モード）の精査
// 質問文面・上限字数・基準はフェーズ4aのオフライン検証
// （対象15件×候補15件、監査で Decision 59勝・ローカル2勝、確率>=0.70 は 19/20 が骨格一致）
// で検証したプロトコルと同一。送信するのは問題文と突破口だけ。
// フェーズ4c（2026-11-14）: 「何を問われているか」軸を追加し二軸判定にした。
// 問い軸の質問文面・基準は 4c のオフライン検証（121組を問題文だけで目視ラベル、
// AUC 0.911、>=0.70帯は 6/6 が同一の問い）と同一。骨格軸の質問は不変で、
// 二軸を1回の呼び出しに混ぜても骨格確率はビット同一であることを 4c で確認済み。
// ---------------------------------------------------------------------------

export const SIMILAR_STATEMENT_CAP = 800;
export const SIMILAR_BREAKTHROUGH_CAP = 900;

const LBL_TARGET_STATEMENT = `${BRACKET_OPEN}対象問題の問題文${BRACKET_CLOSE}`;
const LBL_TARGET_BREAKTHROUGH = `${BRACKET_OPEN}対象問題の突破口${BRACKET_CLOSE}`;
const LBL_CANDIDATE_STATEMENT = `${BRACKET_OPEN}候補問題の問題文${BRACKET_CLOSE}`;
const LBL_CANDIDATE_BREAKTHROUGH = `${BRACKET_OPEN}候補問題の突破口${BRACKET_CLOSE}`;

/** 判定用に問題文を整える（前置きの番号を落とし、上限800字まで）。フェーズ4aと同一 */
export function statementForJudging(text: string): string {
const s = (text || '').trim().replace(/^\d+\s+/, '');
return s.slice(0, SIMILAR_STATEMENT_CAP);
}

/**
* 突破口バンドル（突破口＋本番戦略）を判定用に整える（上限900字）。フェーズ4aと同一。
* 問題の突破口・戦略テキストそのものは変更しない。
*/
export function breakthroughBundleForJudging(
breakthroughPoint?: string | null,
strategyAndBreakthrough?: string | null
): string {
const bt = (breakthroughPoint || '').trim();
const st = (strategyAndBreakthrough || '').trim();
const bundle = bt && st ? `${bt}\n${st}` : bt || st;
return bundle.slice(0, SIMILAR_BREAKTHROUGH_CAP);
}

/** 対象問題の判定材料（共有入力・キャッシュ用ハッシュの材料） */
export interface SimilarJudgeTarget {
statement: string;
breakthroughBundle: string;
contentHash: string;
}

export function prepareSimilarTarget(problem: MathProblem): SimilarJudgeTarget {
const statement = statementForJudging(problemStatementText(problem));
const breakthroughBundle = breakthroughBundleForJudging(
problem.breakthroughPoint,
problem.strategyAndBreakthrough
);
return {
statement,
breakthroughBundle,
contentHash: hashText(`${statement}\n${breakthroughBundle}`),
};
}

export interface SimilarCandidateInput {
problemId: string;
statement: string;
breakthroughBundle: string;
localRank: number; // ローカル順位（1始まり）
}

export function prepareSimilarCandidate(problem: MathProblem, localRank: number): SimilarCandidateInput {
return {
problemId: problem.id,
statement: statementForJudging(problemStatementText(problem)),
breakthroughBundle: breakthroughBundleForJudging(
problem.breakthroughPoint,
problem.strategyAndBreakthrough
),
localRank,
};
}

/** 共有入力（対象問題の問題文＋突破口）の組み立て。フェーズ4aと同一 */
export function buildSimilarInput(targetStatement: string, targetBreakthroughBundle: string): string {
return `${LBL_TARGET_STATEMENT}\n${targetStatement}\n\n${LBL_TARGET_BREAKTHROUGH}\n${targetBreakthroughBundle}`;
}

/** 候補1件分の判定質問。フェーズ4aで検証した文面・基準と同一 */
export function buildSimilarQuestion(candidateStatement: string, candidateBreakthroughBundle: string): DecisionQuestion {
return {
type: 'noul',
instructions:
'次の候補問題が、対象問題と解法の骨格（初手・主要な方針）を共有するかを判定する。\n' +
`${LBL_CANDIDATE_STATEMENT}\n${candidateStatement}\n${LBL_CANDIDATE_BREAKTHROUGH}\n${candidateBreakthroughBundle}`,
criteria: {
true_description: '解法の骨格（初手・主要な方針）が対象問題と同じ',
false_description: '骨格が異なる。分野・見た目・扱う対象が似ていても、初手や主要方針が違えば false',
},
};
}

/**
 * 候補1件分の「何を問われているか」軸の判定質問。フェーズ4cで検証した文面・基準と同一。
 * 判定材料は候補の問題文だけ（突破口は送らない）。判定も両問題文の要求だけに基づく。
 */
export function buildSimilarAskQuestion(candidateStatement: string): DecisionQuestion {
return {
type: 'noul',
instructions:
'次の候補問題が、対象問題と「何を問われているか」を共有するかを判定する。' +
`判定は、対象問題と候補問題の${BRACKET_OPEN}問題文${BRACKET_CLOSE}に書かれた要求（各小問が最終的に何を求めさせているか）だけに基づいて行い、解法・突破口・解き方は一切考慮しない。\n` +
`${LBL_CANDIDATE_STATEMENT}\n${candidateStatement}`,
criteria: {
true_description:
'問われていることの種類と対象が同じ（各小問が最終的に求めるもの——値・個数・最大値/最小値・軌跡や図形・証明すべき命題・存在や一意性の条件など——の種類と、その対象が対応する）',
false_description:
'問われていることが異なる。分野・扱う対象・見た目が似ていても、最終的に求めるものの種類や対象が違えば false',
},
};
}

/**
* 類題候補（ローカル上位30件）を Decision で二軸精査し、結果を返す。
* 骨格軸（キー cN）と問い軸（キー aN）を1回の呼び出しでまとめて判定する
* （フェーズ4cで、二軸を混ぜても骨格確率はビット同一であることを確認済み）。
* 骨格軸の応答が欠けた候補は結果に含めない。問い軸の応答が欠けた場合は確率0として扱う。
* 並び順は骨格×問いの確率の積の降順。
*/
export async function refineSimilarProblems(
apiKey: string,
target: SimilarJudgeTarget,
candidates: SimilarCandidateInput[]
): Promise<SimilarRefinedItem[]> {
const questions: Record<string, DecisionQuestion> = {};
candidates.forEach((c, i) => {
questions[`c${i}`] = buildSimilarQuestion(c.statement, c.breakthroughBundle);
questions[`a${i}`] = buildSimilarAskQuestion(c.statement);
});
const answers = await callDecisions(
apiKey,
buildSimilarInput(target.statement, target.breakthroughBundle),
questions
);
const items: SimilarRefinedItem[] = [];
candidates.forEach((c, i) => {
const hit = answers.get(`c${i}`);
if (!hit) return;
const askHit = answers.get(`a${i}`);
items.push({
problemId: c.problemId,
probability: hit.probability,
confidence: hit.confidence,
askProbability: askHit ? askHit.probability : 0,
askConfidence: askHit ? askHit.confidence : 0,
localRank: c.localRank,
});
});
return items.sort(
(a, b) => b.probability * b.askProbability - a.probability * a.askProbability
);
}

// ---------------------------------------------------------------------------
// 類題精査の表示用グルーピング（フェーズ4a・4cの校正知見に基づく）
// 確率は全体に低めに出るため、主役は並び替え結果と各軸の一致帯。
// 並び順は骨格×問いの確率の積（両軸とも非自明な候補ほど上位に来る）。
// ---------------------------------------------------------------------------

/**
 * 確率がこの値以上なら「骨格が一致」とみなす。
 * Decision 2 は確率の校正が Decision 1 より下へずれるため、フェーズ4aの
 * ラベル付き集合を Decision 2 で再走して決め直した（2026-12-16、フェーズ4d）。
 * 0.25 以上で骨格一致17/32件を拾い、不一致・曖昧の混入は0件だった
 * （Decision 1 時代の 0.70 帯は一致19件・混入0件に相当する拾い方）。
 */
export const SKELETON_MATCH_THRESHOLD = 0.25;
/** 骨格の最高確率がこの値未満なら「骨格の合う類題は見つからなかった」側に倒す */
export const SIMILAR_NO_MATCH_THRESHOLD = 0.15;
/**
 * 問い軸で「問いが一致」とみなす帯（フェーズ4dの校正に基づく）。
 * Decision 2 では問い軸の確率も下へずれる。ラベル付き集合の再走では
 * 0.20 以上で同一の問い8/22件、部分一致の混入2件、相違の混入0件だった
 * （Decision 1 時代の 0.40 帯は同一11件・部分2件・相違0件）。
 */
export const ASK_MATCH_THRESHOLD = 0.2;

export function isSkeletonMatch(probability: number): boolean {
return probability >= SKELETON_MATCH_THRESHOLD;
}

export function isAskMatch(askProbability: number): boolean {
return (askProbability ?? 0) >= ASK_MATCH_THRESHOLD;
}

/** 二軸の積（並び替え用）。問い確率が無い旧データは 0 として扱う */
export function similarCombinedScore(item: SimilarRefinedItem): number {
return item.probability * (item.askProbability ?? 0);
}

export interface SimilarRefinementDisplay {
main: SimilarRefinedItem[]; // 二軸の積の上位10件
rest: SimilarRefinedItem[]; // 残り（折りたたみ表示）
topProbability: number; // 骨格の最高確率（0件なら0）
topAskProbability: number; // 問いの最高確率（0件なら0）
noMatch: boolean; // 骨格も問いも一致帯に届く候補が無い
askOnlyMatch: boolean; // 骨格は全滅だが、問いの一致する候補はある
}

export function groupSimilarRefinedItems(items: SimilarRefinedItem[]): SimilarRefinementDisplay {
const sorted = [...items].sort((a, b) => similarCombinedScore(b) - similarCombinedScore(a));
const topProbability = sorted.reduce((m, it) => Math.max(m, it.probability), 0);
const topAskProbability = sorted.reduce((m, it) => Math.max(m, it.askProbability ?? 0), 0);
const noMatch =
sorted.length > 0 &&
topProbability < SIMILAR_NO_MATCH_THRESHOLD &&
topAskProbability < ASK_MATCH_THRESHOLD;
return {
main: sorted.slice(0, 10),
rest: sorted.slice(10),
topProbability,
topAskProbability,
noMatch,
askOnlyMatch: !noMatch && topProbability < SIMILAR_NO_MATCH_THRESHOLD && topAskProbability >= ASK_MATCH_THRESHOLD,
};
}

// ---------------------------------------------------------------------------
// 接続テスト（診断用：キー長・通常API・判定APIの応答をそのまま返す）
// ---------------------------------------------------------------------------

export async function testDecisionConnection(apiKey: string, sourceLabel = '保存済みのキー'): Promise<string> {
const lines: string[] = [];
lines.push(`対象: ${sourceLabel}`);
lines.push(`キー長: ${apiKey.length}文字 / キー指紋: ${hashText(apiKey)}（キー自体は表示しません）`);

try {
const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
headers: { 'x-goog-api-key': apiKey },
});
const text = await res.text().catch(() => '');
lines.push(`通常API（モデル一覧）: HTTP ${res.status}${text ? ` / ${text.slice(0, 160)}` : ''}`);
} catch {
lines.push('通常API（モデル一覧）: 通信エラー（応答なし）');
}

try {
const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent', {
method: 'POST',
headers: {
'Content-Type': 'application/json',
'x-goog-api-key': apiKey,
},
body: JSON.stringify({
contents: [{ parts: [{ text: '接続テストです。OKとだけ答えてください。' }] }],
generationConfig: { maxOutputTokens: 8 },
}),
});
const text = await res.text().catch(() => '');
lines.push(`通常API（生成POST）: HTTP ${res.status}${text ? ` / ${text.slice(0, 160)}` : ''}`);
} catch {
lines.push('通常API（生成POST）: 通信エラー（応答なし）');
}

try {
const res = await fetch(DECISIONS_ENDPOINT, {
method: 'POST',
headers: {
'Content-Type': 'application/json',
'x-goog-api-key': apiKey,
},
body: JSON.stringify({
model: DECISION_MODEL,
input: '接続テストです。これはテスト文です。',
questions: {
q0: {
type: 'noul',
instructions: 'この文は接続テスト用ですか',
criteria: {
true_description: '接続テスト用の文である',
false_description: '接続テスト用の文ではない',
},
},
},
}),
});
const text = await res.text().catch(() => '');
lines.push(`判定API（テスト1件）: HTTP ${res.status}${text ? ` / ${text.slice(0, 160)}` : ''}`);
} catch {
lines.push('判定API（テスト1件）: 通信エラー（応答なし）');
}

return lines.join('\n');
}

// ---------------------------------------------------------------------------
// フェーズ5: ミス分析フィードバックによる「ミスりそう」判定
//
// 物差しは、外部AIの分析フィードバックから取り込んだ「判定用パターン」
// （状況・条件・ミスの形）。問題ごとに「この問題には、君がミスる状況が
// 含まれているか」をパターン単位で確率判定する。
//
// 【第6章を送る例外】①メタ解法精査では対象問題自身の第6章ルールは送らない
// 決まりだが、この機能では 2026-11-21 のユーザー明示決定により、判定材料に
// 対象問題の第6章ルール（抽象化メタ解法ルール）を含める。理由: パターンは
// 解く過程の段階（途中の操作や最後の処理）についてのものが多く、入口の
// 突破口だけでは当たるかどうか判定できないため。①精査の決まりは不変。
// ---------------------------------------------------------------------------

export const MISTAKE_STATEMENT_CAP = 1200;
export const MISTAKE_SECTION6_CAP = 1600;
/** 1回の判定で送るパターンの上限（無料枠の1リクエストに収める） */
export const MISTAKE_PATTERN_JUDGE_CAP = 40;

const LBL_MISTAKE_SECTION6 = `${BRACKET_OPEN}対象問題の第6章ルール（抽象化メタ解法ルール）${BRACKET_CLOSE}`;

export interface MistakeJudgeInput {
  input: string;
  contentHash: string;
}

/**
 * 「ミスりそう」判定の入力（問題文＋突破口＋第6章ルール）を組み立てる。
 * contentHash はキャッシュ照合用（どれかが変われば再判定が必要になる）。
 */
export function prepareMistakeJudgeInput(problem: MathProblem): MistakeJudgeInput {
  const statement = problemStatementText(problem).slice(0, MISTAKE_STATEMENT_CAP);
  const breakthroughBundle = breakthroughBundleForJudging(
    problem.breakthroughPoint,
    problem.strategyAndBreakthrough
  );
  const section6 = (problem.metaSolutionRule || '').trim().slice(0, MISTAKE_SECTION6_CAP);
  const parts = [`${LBL_TARGET_STATEMENT}\n${statement}`];
  if (breakthroughBundle) parts.push(`${LBL_TARGET_BREAKTHROUGH}\n${breakthroughBundle}`);
  if (section6) parts.push(`${LBL_MISTAKE_SECTION6}\n${section6}`);
  const input = parts.join('\n\n');
  return { input, contentHash: hashText(`${statement}\n${breakthroughBundle}\n${section6}`) };
}

export interface MistakePatternForJudging {
  id: string;
  situation: string;
  condition: string;
  mistakeForm: string;
}

/** パターン1件分の判定質問 */
export function buildMistakePatternQuestion(pattern: MistakePatternForJudging): DecisionQuestion {
  return {
    type: 'noul',
    instructions:
      '次のミスパターンが、この問題に当てはまるかどうか。' +
      `パターンの状況: ${pattern.situation}。条件: ${pattern.condition}。ミスの形: ${pattern.mistakeForm}`,
    criteria: {
      true_description:
        `この問題には、パターンの状況・条件に当たる場面が実際に含まれており、その場面で「${pattern.mistakeForm}」というミスをしそう`,
      false_description:
        'パターンの状況・条件に当たる場面がこの問題にない。似た単語・記号・式があっても、構造や解く過程が異なればfalse。また、場面はあっても、そのミスが起きる現実味が薄い場合もfalse',
    },
  };
}

/**
 * 1問 × パターン一覧を1リクエストで判定する。
 * 失敗時は日本語の理由を message に持つ Error を投げる（呼び出し側で表示する）。
 * 応答が欠けたパターンは結果に含めない。
 */
export async function judgeMistakePatterns(
  apiKey: string,
  input: string,
  patterns: MistakePatternForJudging[]
): Promise<Map<string, DecisionAnswer>> {
  const usable = patterns.slice(0, MISTAKE_PATTERN_JUDGE_CAP);
  const questions: Record<string, DecisionQuestion> = {};
  usable.forEach((p, i) => {
    questions[`p${i}`] = buildMistakePatternQuestion(p);
  });
  const parsed = await callDecisions(apiKey, input, questions);
  const out = new Map<string, DecisionAnswer>();
  usable.forEach((p, i) => {
    const hit = parsed.get(`p${i}`);
    if (hit) out.set(p.id, hit);
  });
  return out;
}
