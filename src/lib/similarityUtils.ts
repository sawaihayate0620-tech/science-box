/**
* @license
* SPDX-License-Identifier: Apache-2.0
*
* ローカル類似度エンジン（AI不使用）
*
* 日本語テキストを文字 n-gram（バイグラム）集合に変換し、Dice係数で
* 類似度を測る。形態素解析ライブラリは使わない。
* - 問題⇔問題（類題検索：見た目＝問題文 / 解法＝突破口・戦略テキスト）
* - ノート⇔問題（双方向おすすめ）
* - メタ解法おすすめ（トリガー表現のキーワード一致）
* に共用する。シグネチャはモジュール内キャッシュで再利用し、
* 1,600問規模でも実用速度で動くようにしている。
*/

import type { CrossProblemNote, MathProblem} from '../types';
import { parseProblemFields} from './tagUtils';
import {
extractEffectiveMetaSolutionRule,
extractEffectiveProblemText,
extractEffectiveStrategyAndBreakthrough,
isLegacyFallbackMetaRule,
} from './problemUtils';
import { getMasteryStatus} from './masteryUtils';
import { splitMetaSolutionRules } from './metaRules';

// ---------------------------------------------------------------------------
// テキスト正規化・特徴抽出
// ---------------------------------------------------------------------------

/** Markdown記法や装飾を取り除き、類似度計算用の素テキストにする */
export function normalizeForSimilarity(raw?: string | null): string {
if (!raw) return '';
let t = String(raw);
// 画像・リンクはラベルのみ残す
t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
// LaTeXデリミタは外し、中身は残す
t = t.replace(/\$\$?/g, ' ');
t = t.replace(/\\[a-zA-Z]+/g, (m) => m.slice(1));
// Markdown装飾
t = t.replace(/[#>*`_~|]/g, ' ');
t = t.replace(/<[^>]+>/g, ' ');
// 全角英数を半角へ
t = t.replace(/[Ａ-Ｚａ-ｚ０-９]/g, (s) => String.fromCharCode(s.charCodeAt(0) - 0xfee0));
t = t.toLowerCase();
// 空白・句読点・記号を除去（数式変数や数字は残る）
t = t.replace(/[\s。、・．，,：:；;！!？?（）()「」『』［］\[\]{}<>＜＞"'’”/／\\^+=*×÷±\-]/g, '');
return t;
}

/** 文字バイグラム集合 */
export function charBigrams(normalized: string): Set<string> {
const grams = new Set<string>();
if (normalized.length === 1) {
grams.add(normalized);
return grams;
}
for (let i = 0; i < normalized.length - 1; i++) {
grams.add(normalized.slice(i, i + 2));
}
return grams;
}

/**
* 理由表示用のキーワード抽出：2文字以上の漢字・カタカナ連続と英数字語。
* 一般的すぎる語は除外する。
*/
const KEYWORD_STOP = new Set([
'問題', '以下', 'とき', 'もの', 'こと', 'ため', 'について', 'における', 'に対して',
'ただし', 'である', 'とする', '求めよ', '示せ', '証明', '答え', '関数', '実数',
'整数', '条件', '範囲', '値', '点', '直線', '平面',
// LaTeXコマンド片・解説テンプレートの定型語（解法の判別に効かないノイズ）
'frac', 'sqrt', 'cdot', 'vec', 'mathrm', 'mathbf', 'theta', 'alpha', 'beta',
'gamma', 'delta', 'lambda', 'implies', 'left', 'right', 'displaystyle', 'text',
'begin', 'end', 'cases', 'dfrac', 'tfrac', 'times', 'div', 'le', 'ge', 'ne',
'leqq', 'geqq', 'neqq', 'leq', 'geq', 'neq', 'infty', 'sum', 'int', 'prod',
'lim', 'log', 'sin', 'cos', 'tan', 'exp', 'max', 'min', 'approx', 'equiv',
'sim', 'subset', 'cup', 'cap', 'forall', 'exists', 'partial', 'cdots',
'ldots', 'quad', 'qquad', 'circ', 'angle', 'triangle', 'perp', 'parallel',
'mathbb', 'mathcal', 'binom', 'pmod', 'mod', 'pm', 'mp', 'to', 'in',
'意思決定フロー', '目標解答時間', '前提チェック', '戦略的位置', '高校数学',
'分検算ルーティン', '検算ルーティン', '本番での立ち回り', '難易度',
]);

export function extractKeywords(raw?: string | null): string[] {
if (!raw) return [];
// $デリミタとLaTeXコマンド（\leqq 等）は先に取り除く。
// コマンド名そのものが英字キーワードとして混ざるのを防ぐため。
const text = String(raw)
.replace(/\$\$?/g, ' ')
.replace(/\\[a-zA-Z]+/g, ' ');
const found = new Set<string>();
const cjk = text.match(/[一-龯ァ-ヶー]{2,8}/g) || [];
for (const w of cjk) {
if (!KEYWORD_STOP.has(w)) found.add(w);
}
const latin = text.toLowerCase().match(/[a-z][a-z0-9]{2,}/g) || [];
for (const w of latin) {
if (!KEYWORD_STOP.has(w)) found.add(w);
}
return Array.from(found);
}

/** Dice係数による集合類似度 (0..1) */
export function diceSimilarity(a: Set<string>, b: Set<string>): number {
if (a.size === 0 || b.size === 0) return 0;
let inter = 0;
const [small, large] = a.size <= b.size? [a, b]: [b, a];
small.forEach((g) => {
if (large.has(g)) inter++;
});
return (2 * inter) / (a.size + b.size);
}

/** 2つのキーワード配列の共通部分（長い語を優先して最大件数まで） */
export function sharedKeywords(a: string[], b: string[], max = 5): string[] {
const bSet = new Set(b);
const common = a.filter((w) => bSet.has(w));
common.sort((x, y) => y.length - x.length);
return Array.from(new Set(common)).slice(0, max);
}

/** タグ配列の共通部分 */
export function sharedTags(a: string[], b: string[]): string[] {
const bSet = new Set(b);
return a.filter((t) => bSet.has(t) && t!== 'その他');
}

// ---------------------------------------------------------------------------
// 問題シグネチャ（キャッシュ付き）
// ---------------------------------------------------------------------------

export interface ProblemSignature {
surfaceGrams: Set<string>;
solutionGrams: Set<string>;
surfaceKeywords: string[];
solutionKeywords: string[];
tags: string[];
metaRule: string;
}

const signatureCache = new Map<string, { key: string; sig: ProblemSignature}>();

export function getProblemSignature(problem: MathProblem): ProblemSignature {
const key = `${problem.updatedAt || problem.createdAt || ''}:${(problem.problemText || '').length}:${(problem.strategyAndBreakthrough || '').length}:${(problem.metaSolutionRule || '').length}:${problem.field || ''}`;
const hit = signatureCache.get(problem.id);
if (hit && hit.key === key) return hit.sig;

const surfaceText = `${problem.title || ''} ${extractEffectiveProblemText(problem) || problem.problemText || ''}`;
const strategy = extractEffectiveStrategyAndBreakthrough(problem) || '';
const breakthrough = problem.breakthroughPoint || '';
let metaRule = extractEffectiveMetaSolutionRule(problem) || '';
if (isLegacyFallbackMetaRule(metaRule)) metaRule = '';
// 解法テキストは「突破口（簡潔で判別力が高い）＋メタ解法」を主軸にし、
// 長文の戦略テキストは定型文ノイズを避けるため先頭部分だけ補助的に使う
const solutionText = `${breakthrough} ${metaRule} ${strategy.slice(0, 1200)}`;

const sig: ProblemSignature = {
surfaceGrams: charBigrams(normalizeForSimilarity(surfaceText)),
solutionGrams: charBigrams(normalizeForSimilarity(solutionText)),
surfaceKeywords: extractKeywords(surfaceText),
solutionKeywords: extractKeywords(solutionText),
tags: parseProblemFields(problem.field),
metaRule,
};
signatureCache.set(problem.id, { key, sig});
return sig;
}

export function problemStatementText(problem: MathProblem): string {
return extractEffectiveProblemText(problem) || problem.problemText || '';
}

/**
* 数式セーフな切り詰め：Markdown/LaTeXテキストを、$...$ の途中・
* ** の途中・{ } の途中・\command の途中で切らない位置まで戻して切る。
* 戻した先の近くに句読点や空白があれば、なるべくそこで切る。
*/
export function truncateMarkdownSafe(raw: string, maxLen: number): string {
if (!raw) return '';
const chars = Array.from(raw);
if (chars.length <= maxLen) return raw;

const isSafeCut = (n: number): boolean => {
const prefix = chars.slice(0, n).join('');
// $...$ / $$...$$ の内側でないこと（デリミタを走査して開閉を判定）
let inInline = false;
let inDisplay = false;
for (let i = 0; i < prefix.length; i++) {
if (prefix[i] === '$') {
if (prefix[i + 1] === '$') {
inDisplay =!inDisplay;
i++;
} else if (!inDisplay) {
inInline =!inInline;
}
}
}
if (inInline || inDisplay) return false;
// \( \) / \[ \] の内側でないこと
const openInline = (prefix.match(/\\\(/g) || []).length;
const closeInline = (prefix.match(/\\\)/g) || []).length;
if (openInline!== closeInline) return false;
const openDisp = (prefix.match(/\\\[/g) || []).length;
const closeDisp = (prefix.match(/\\\]/g) || []).length;
if (openDisp!== closeDisp) return false;
// ** の途中（奇数個）でないこと
const bolds = (prefix.match(/\*\*/g) || []).length;
if (bolds % 2!== 0) return false;
// { } の深さが0で、途中で負にならないこと
let depth = 0;
for (const c of prefix) {
if (c === '{') depth++;
else if (c === '}') depth--;
if (depth < 0) return false;
}
if (depth!== 0) return false;
// LaTeXコマンド名の途中・バックスラッシュ直後でないこと
if (/\\[a-zA-Z]+$/.test(prefix) || /\\$/.test(prefix)) return false;
return true;
};

let end = maxLen;
while (end > 0 &&!isSafeCut(end)) end--;
if (end <= 0) return '';
// 句読点・空白の区切りが近くにあれば、そこで切る（ただし安全な場合のみ）
const prefix = chars.slice(0, end).join('');
const boundary = Math.max(
prefix.lastIndexOf('。'),
prefix.lastIndexOf('、'),
prefix.lastIndexOf(' ')
);
if (boundary > end * 0.55 && isSafeCut(boundary + 1)) {
return chars.slice(0, boundary + 1).join('').trimEnd() + '…';
}
return prefix.trimEnd() + '…';
}

/**
* 表示用：問題文の冒頭抜粋（概要、Markdownのまま RenderMarkdown で描画する前提）。
* 改行・連続空白を1つの空白に正規化し、$$...$$ はインライン数式に寄せてから、
* 数式セーフな位置で maxLen 文字程度に切り詰める。
* 問題文そのものだけを使うので、突破口などのネタバレ情報は含まれない。
*/
export function problemExcerpt(problem: MathProblem, maxLen = 140): string {
const raw = problemStatementText(problem);
if (!raw) return '';
let t = String(raw);
t = t.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
t = t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
// ディスプレイ数式はインライン数式に寄せる（小さなカード内での表示用）
t = t.replace(/\$\$([\s\S]*?)\$\$/g, (_m, inner) => '$' + inner + '$');
// 見出し記号だけは落とす（抜粋内で大きな見出しにならないように）
t = t.replace(/(^|\n)#{1,6}\s+/g, '$1');
t = t.replace(/\s+/g, ' ').trim();
return truncateMarkdownSafe(t, maxLen);
}

// ---------------------------------------------------------------------------
// 1. 類題検索（問題⇔問題）
// ---------------------------------------------------------------------------

export type SimilarMode = 'surface' | 'solution';

export interface SimilarProblemResult {
problem: MathProblem;
score: number; // 0..1
textScore: number;
reasons: string[];
sharedTags: string[];
sharedWords: string[];
isPossibleDuplicate: boolean;
}

// v276: 結果キャッシュ。problems配列が同じ間は再計算しない
// （解説を開くたび・切り替えるたびの全件採点を避ける）。
const similarCache = new WeakMap<MathProblem[], Map<string, SimilarProblemResult[]>>();
const metaScoredCache = new WeakMap<MathProblem[], Map<string, MetaRuleRecommendation[]>>();

export function findSimilarProblems(
target: MathProblem,
problems: MathProblem[],
mode: SimilarMode,
limit = 10
): SimilarProblemResult[] {
const cacheKey = `${target.id}:${target.updatedAt || ''}:${mode}:${limit}`;
let byKey = similarCache.get(problems);
if (byKey?.has(cacheKey)) return byKey.get(cacheKey)!;
const result = findSimilarProblemsUncached(target, problems, mode, limit);
if (!byKey) { byKey = new Map(); similarCache.set(problems, byKey); }
if (byKey.size > 200) byKey.clear();
byKey.set(cacheKey, result);
return result;
}

function findSimilarProblemsUncached(
target: MathProblem,
problems: MathProblem[],
mode: SimilarMode,
limit = 10
): SimilarProblemResult[] {
const tSig = getProblemSignature(target);
const results: SimilarProblemResult[] = [];

for (const p of problems) {
if (p.id === target.id) continue;
const sig = getProblemSignature(p);
const textScore =
mode === 'surface'
? diceSimilarity(tSig.surfaceGrams, sig.surfaceGrams)
: diceSimilarity(tSig.solutionGrams, sig.solutionGrams);
const commonTags = sharedTags(tSig.tags, sig.tags);
const tagScore = Math.max(tSig.tags.length, sig.tags.length) > 0
? commonTags.length / Math.max(tSig.tags.length, sig.tags.length)
: 0;
const words =
mode === 'surface'
? sharedKeywords(tSig.surfaceKeywords, sig.surfaceKeywords)
: sharedKeywords(tSig.solutionKeywords, sig.solutionKeywords);

// 解法モードでは問題文の近さも第3の要素として加える。突破口・戦略の
// 言い回しが離れていると解法シグネチャだけでは沈んでしまう「問題文が
// ほぼ同構造」の類題を取りこぼさないため。重みはオフライン検証で決定
// （フェーズ4a監査ペアの上位30件内件数が悪化せず、北大2023第3問の
// 同構造問題が212位→23位に入る配分）：解法 0.58 / 問題文 0.32 / タグ 0.10。
// 見た目モードの配点は従来通り（解法テキスト相当 0.78 / タグ 0.22）。
const score =
mode === 'surface'
? textScore * 0.78 + tagScore * 0.22
: textScore * 0.58 +
diceSimilarity(tSig.surfaceGrams, sig.surfaceGrams) * 0.32 +
tagScore * 0.1;
if (score < 0.08) continue;

const reasons: string[] = [];
if (commonTags.length > 0) reasons.push(`共通タグ: ${commonTags.join('・')}`);
if (words.length > 0) {
reasons.push(mode === 'surface'? `共通キーワード: ${words.join('・')}`: `解法の共通語: ${words.join('・')}`);
}
if (p.university && target.university && p.university === target.university) {
reasons.push(`同じ出典: ${p.university}`);
}

results.push({
problem: p,
score,
textScore,
reasons,
sharedTags: commonTags,
sharedWords: words,
isPossibleDuplicate: mode === 'surface' && textScore >= 0.82,
});
}

results.sort((a, b) => b.score - a.score);
return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// 2. メタ解法おすすめ（AIなし）
// ---------------------------------------------------------------------------

/** ルール文から「〜を見たら」等のトリガー表現を抽出する */
export function extractRuleTriggers(ruleText: string): string[] {
if (!ruleText) return [];
const triggers = new Set<string>();
const patterns: RegExp[] = [
/[「【]([^」】]{2,30})[」】]\s*(?:を見たら|を見た|のとき|の場合)/g,
/([^\s、。・「」]{2,24})を見たら/g,
/([^\s、。・「」]{2,24})のとき(?:は)?[、,]/g,
/([^\s、。・「」]{2,24})の場合/g,
];
for (const re of patterns) {
let m: RegExpExecArray | null;
while ((m = re.exec(ruleText))!== null) {
const core = m[1].replace(/^[・、,\s「『【]+|[・、,\s」』】]+$/g, '').trim();
if (core.length >= 2) triggers.add(core);
}
}
return Array.from(triggers).slice(0, 6);
}

export interface MetaRuleRecommendation {
  sourceProblem: MathProblem;
  ruleIndex: number; // 出典問題内でのルールの順序（0始まり）
  label?: string; // 'ルール1' など（元文にラベルがある場合）
  trigger: string; // このルールの合図
  action: string; // このルールの行動（無ければ空）
  ruleText: string; // このルール分のテキスト（表示用スライス）
  score: number;
  reasons: string[];
  trigScore?: number; // 合図の証拠チャンネルの内訳（表示ゲート用）
  btScore?: number; // 突破口カバレッジチャンネルの内訳（表示ゲート用）
  s6Score?: number; // 第6章一致チャンネルの内訳（表示ゲート用）
}

/**
 * 合図が名指しする対象物の語彙。対象問題に（問題文・突破口・タグのいずれにも）
 * 皆無なら、そのルールは構造的に無関係である可能性が高い（マイナス証拠）。
 */
const META_RULE_OBJECT_WORDS = [
  '内積', 'ベクトル', '円周', '円', '複素数', '確率', '漸化式', '数列', '行列',
  '接線', '法線', '楕円', '双曲線', '放物線', '微分', '積分', '極限', '場合の数',
  '順列', '組合せ', '期待値', '分散', '正弦', '余弦', '対数', '指数', '絶対値',
  '不等式', '方程式', '通過領域', '軌跡', '領域', '線分', '直線', '平面', '空間',
  '四面体', '球', '円錐', '回転体', '体積', '面積', '最大', '最小', '値域',
  '存在条件', 'パラメータ', '包絡線', 'ファクシミリ', '逆像法', '対称性', '周期性', '単調性',
];

interface MetaRuleUnit {
  sourceProblem: MathProblem;
  ruleIndex: number;
  label?: string;
  trigger: string;
  action: string;
  ruleText: string;
  words: string[];
}

/**
 * メタ解法おすすめの採点（v3: 2026-11-17 設計し直し＋第6章一致）
 *
 * 旧採点は「タグ一致＋汎用キーワードの重なり」の足し算だけで、上限に張り付いた
 * 同点が大量発生し、無関係なルールが根拠なしに高スコアになっていた。
 * チャンネルを役割ごとに分ける：
 * - 第6章一致（最大0.35）: 候補ルールと、対象問題自身の第6章ルールとの
 *   ルール対ルール照合（出現頻度で重み付けたコサイン類似の最大値）。
 *   自分の第6章は「この問題で気づくべきこと」の一覧そのものなので、
 *   それと重なる候補は必須候補に近い。
 * - 突破口カバレッジ（最大0.30）: ルールの語彙（出現頻度で重み付け）のうち、
 *   対象問題の突破口に実際に現れる割合。突破口も「気づかなきゃいけないもの」
 *   の記録である。
 * - 合図の証拠（最大0.25）: 合図の特徴語が対象の問題文にある割合。
 *   旧「全文一致で+0.34、全か無か」を割合制にした。
 * - タグ（最大0.10）: 出典問題単位の弱い事前情報として格下げ。
 * - マイナス証拠（-0.30）: 合図が名指しする対象物が対象問題に皆無なら減点。
 */
function scoreMetaRuleRecommendations(
  target: MathProblem,
  problems: MathProblem[],
): MetaRuleRecommendation[] {
  const cacheKey = `${target.id}:${target.updatedAt || ''}`;
  let byKey = metaScoredCache.get(problems);
  if (byKey?.has(cacheKey)) return byKey.get(cacheKey)!;
  const result = scoreMetaRuleRecommendationsUncached(target, problems);
  if (!byKey) { byKey = new Map(); metaScoredCache.set(problems, byKey); }
  if (byKey.size > 100) byKey.clear();
  byKey.set(cacheKey, result);
  return result;
}

function scoreMetaRuleRecommendationsUncached(
  target: MathProblem,
  problems: MathProblem[],
): MetaRuleRecommendation[] {
  const tSig = getProblemSignature(target);
  const targetStatement = problemStatementText(target);
  const targetStatementNorm = normalizeForSimilarity(targetStatement);
  const stmtWords = new Set(extractKeywords(targetStatement));

  // 対象問題の突破口（気づかなきゃいけないものの記録）
  const breakthroughText = `${target.breakthroughPoint || ''} ${extractEffectiveStrategyAndBreakthrough(target) || ''}`;
  const btWords = new Set(extractKeywords(breakthroughText));
  const btNorm = normalizeForSimilarity(breakthroughText);

  // 対象問題自身の第6章ルール（ルール対ルール照合の基準）
  const ownRuleUnits = splitMetaSolutionRules(tSig.metaRule || '').map(r => ({
    trigger: r.trigger,
    words: Array.from(new Set(extractKeywords(r.text))),
  }));

  // 全ルールを単位化し、語彙の出現頻度（IDF用）を数える
  const units: MetaRuleUnit[] = [];
  const df = new Map<string, number>();
  for (const p of problems) {
    if (p.id === target.id) continue;
    const sig = getProblemSignature(p);
    if (!sig.metaRule || sig.metaRule.trim().length < 10) continue;
    for (const rule of splitMetaSolutionRules(sig.metaRule)) {
      const words = Array.from(new Set(extractKeywords(rule.text)));
      units.push({
        sourceProblem: p,
        ruleIndex: rule.index,
        label: rule.label,
        trigger: rule.trigger,
        action: rule.action,
        ruleText: rule.text,
        words,
      });
      for (const w of words) df.set(w, (df.get(w) || 0) + 1);
    }
  }
  const totalUnits = Math.max(1, units.length);
  const idf = (w: string) => Math.log(1 + totalUnits / (df.get(w) || totalUnits));
  const ownRuleData = ownRuleUnits.map(o => {
    const set = new Set(o.words);
    let total = 0;
    for (const w of o.words) total += idf(w);
    return { trigger: o.trigger, set, total };
  });

  const results: MetaRuleRecommendation[] = [];
  for (const u of units) {
    const reasons: string[] = [];
    let score = 0;

    // タグ（出典問題単位の弱い事前情報）
    const sSig = getProblemSignature(u.sourceProblem);
    const commonTags = sharedTags(tSig.tags, sSig.tags);
    if (commonTags.length > 0) {
      score += Math.min(0.10, commonTags.length * 0.05);
      reasons.push(`同分野・同目的地タグ: ${commonTags.join('・')}`);
    }

    // 合図の証拠（合図の特徴語が問題文にある割合、頻度重み付き）
    const trigWords = Array.from(new Set([
      ...extractKeywords(u.trigger),
      ...META_RULE_OBJECT_WORDS.filter(w => u.trigger.includes(w)),
    ]));
    let trigTotal = 0;
    let trigHit = 0;
    const trigHitWords: string[] = [];
    for (const w of trigWords) {
      const weight = idf(w);
      trigTotal += weight;
      if (stmtWords.has(w) || targetStatementNorm.includes(normalizeForSimilarity(w))) {
        trigHit += weight;
        trigHitWords.push(w);
      }
    }
    const trigScore = trigTotal > 0 ? 0.25 * (trigHit / trigTotal) : 0;
    score += trigScore;
    if (trigScore >= 0.05) {
      reasons.push(`合図が問題文に出現: ${trigHitWords.slice(0, 3).join('・')}`);
    }

    // 突破口カバレッジ（ルールの語彙が対象の突破口に現れる割合、頻度重み付き）
    let ruleWeight = 0;
    let btShared = 0;
    const btHitWords: string[] = [];
    for (const w of u.words) {
      const weight = idf(w);
      ruleWeight += weight;
      if (btWords.has(w)) {
        btShared += weight;
        btHitWords.push(w);
      }
    }
    const btScore = ruleWeight > 0 ? 0.30 * (btShared / ruleWeight) : 0;
    score += btScore;
    if (btScore >= 0.05) {
      reasons.push(`突破口と一致: ${btHitWords.slice(0, 3).join('・')}`);
    }

    // 第6章一致（候補ルールと対象問題自身の第6章ルールとの照合、頻度重み付きコサイン）
    let s6Score = 0;
    let s6OwnTrigger = '';
    if (ruleWeight > 0) {
      for (const o of ownRuleData) {
        if (o.total <= 0) continue;
        let sharedW = 0;
        for (const w of u.words) {
          if (o.set.has(w)) sharedW += idf(w);
        }
        const cos = sharedW / Math.sqrt(ruleWeight * o.total);
        if (0.35 * cos > s6Score) {
          s6Score = 0.35 * cos;
          s6OwnTrigger = o.trigger;
        }
      }
    }
    score += s6Score;
    if (s6Score >= 0.05 && s6OwnTrigger) {
      reasons.push(`この問題の第6章と一致: 「${s6OwnTrigger.slice(0, 40)}」`);
    }

    // マイナス証拠（合図の対象物が対象問題に皆無）
    const trigObjects = META_RULE_OBJECT_WORDS.filter(w => u.trigger.includes(w));
    if (trigObjects.length > 0) {
      const targetHas = (w: string) =>
        targetStatementNorm.includes(normalizeForSimilarity(w)) ||
        btNorm.includes(normalizeForSimilarity(w)) ||
        tSig.tags.some(t => t.includes(w));
      if (trigObjects.every(w => !targetHas(w))) {
        score -= 0.30;
      }
    }

    results.push({
      sourceProblem: u.sourceProblem,
      ruleIndex: u.ruleIndex,
      label: u.label,
      trigger: u.trigger,
      action: u.action,
      ruleText: u.ruleText,
      score: Math.max(0, Math.min(1, score)),
      reasons,
      trigScore,
      btScore,
      s6Score,
    });
  }

  results.sort((a, b) => b.score - a.score);
  return results;
}

/** 合図の正規化キー（重複潰し用） */
function metaRuleTriggerKey(trigger: string): string {
  return normalizeForSimilarity(trigger).replace(/\s+/g, '');
}

export function recommendMetaRules(
  target: MathProblem,
  problems: MathProblem[],
  limit = 5,
  minScore = 0.18
): MetaRuleRecommendation[] {
  const scored = scoreMetaRuleRecommendations(target, problems);
  const picked: MetaRuleRecommendation[] = [];
  const seenTriggers = new Set<string>();
  const perSource = new Map<string, number>();
  for (const r of scored) {
    if (picked.length >= limit) break;
    if (r.score < minScore) continue;
    // 根拠ゼロ（合図の証拠も突破口一致も無い）のルールは表示しない
    if (!((r.trigScore ?? 0) >= 0.05 || (r.btScore ?? 0) >= 0.05 || (r.s6Score ?? 0) >= 0.05)) continue;
    const key = metaRuleTriggerKey(r.trigger);
    if (key && seenTriggers.has(key)) continue;
    // 同じ出典問題からの表示は2件まで（多様性のため）
    const count = perSource.get(r.sourceProblem.id) || 0;
    if (count >= 2) continue;
    seenTriggers.add(key);
    perSource.set(r.sourceProblem.id, count + 1);
    picked.push(r);
  }
  return picked;
}

/** AI精査（Gemini Decision）用の広めの候補プール。表示用より閾値を下げて多めに拾う */
export function recommendMetaRuleCandidates(
  target: MathProblem,
  problems: MathProblem[],
  limit = 30
): MetaRuleRecommendation[] {
  const scored = scoreMetaRuleRecommendations(target, problems);
  const picked: MetaRuleRecommendation[] = [];
  const seenTriggers = new Set<string>();
  for (const r of scored) {
    if (picked.length >= limit) break;
    if (r.score < 0.05) continue;
    const key = metaRuleTriggerKey(r.trigger);
    if (key && seenTriggers.has(key)) continue;
    seenTriggers.add(key);
    picked.push(r);
  }
  return picked;
}

// ---------------------------------------------------------------------------
// 3. ノート⇔問題の双方向おすすめ
// ---------------------------------------------------------------------------

interface NoteSignature {
grams: Set<string>;
keywords: string[];
tags: string[];
}

const noteSigCache = new Map<string, { key: string; sig: NoteSignature}>();

function getNoteSignature(note: CrossProblemNote): NoteSignature {
const key = `${note.updatedAt || note.createdAt || ''}:${(note.content || '').length}`;
const hit = noteSigCache.get(note.id);
if (hit && hit.key === key) return hit.sig;
const text = `${note.title || ''} ${note.content || ''}`;
const tags: string[] = [];
if (Array.isArray(note.categories)) tags.push(...note.categories);
if (note.category) tags.push(...parseProblemFields(note.category));
if (note.field) tags.push(note.field);
const sig: NoteSignature = {
grams: charBigrams(normalizeForSimilarity(text)),
keywords: extractKeywords(text),
tags: Array.from(new Set(tags.filter(Boolean))),
};
noteSigCache.set(note.id, { key, sig});
return sig;
}

function noteProblemScore(
nSig: NoteSignature,
pSig: ProblemSignature,
problem: MathProblem,
basis: 'solution' | 'surface'
): { score: number; reasons: string[]} {
const grams = basis === 'solution'? pSig.solutionGrams: pSig.surfaceGrams;
const kws = basis === 'solution'? pSig.solutionKeywords: pSig.surfaceKeywords;
// ノートは長文・問題側は短文で長さが大きく違うため、Diceではなく
// 「短い側のどれだけが長い側に含まれているか」（被覆率）で測る
let interCount = 0;
const [smallG, largeG] = nSig.grams.size <= grams.size ? [nSig.grams, grams] : [grams, nSig.grams];
smallG.forEach((g) => {
if (largeG.has(g)) interCount++;
});
const textScore = smallG.size > 0 ? interCount / smallG.size : 0;
const words = sharedKeywords(nSig.keywords, kws, 4);
const commonTags = sharedTags(
nSig.tags.filter((t) => t!== '全般'),
pSig.tags
);
let score = textScore * 0.8;
const reasons: string[] = [];
if (commonTags.length > 0) {
score += Math.min(0.2, commonTags.length * 0.09);
reasons.push(`共通分野: ${commonTags.join('・')}`);
}
if (words.length > 0) {
reasons.push(`共通キーワード: ${words.join('・')}`);
}
void problem;
return { score, reasons};
}

export interface RelatedNoteResult {
note: CrossProblemNote;
score: number;
reasons: string[];
isManuallyLinked: boolean;
}

/** 問題 → 関係する経験則ノート */
export function recommendNotesForProblem(
target: MathProblem,
notes: CrossProblemNote[],
limit = 5
): RelatedNoteResult[] {
const results: RelatedNoteResult[] = [];
for (const note of notes) {
const nSig = getNoteSignature(note);
const pSig = getProblemSignature(target);
const isLinked = (note.relatedProblemIds || []).includes(target.id);
const sol = noteProblemScore(nSig, pSig, target, 'solution');
const sur = noteProblemScore(nSig, pSig, target, 'surface');
const best = sol.score >= sur.score? sol: sur;
let score = best.score;
const reasons = [...best.reasons];
if (isLinked) {
score += 0.5;
reasons.unshift('手動で紐付け済み');
}
if (score >= 0.1 && (reasons.length > 0 || isLinked)) {
results.push({ note, score, reasons, isManuallyLinked: isLinked});
}
}
results.sort((a, b) => b.score - a.score);
return results.slice(0, limit);
}

export interface NoteProblemMatch {
problem: MathProblem;
score: number;
reasons: string[];
isManuallyLinked: boolean;
}

export interface NoteProblemRecommendations {
/** この経験則が効いた問題（突破口テキストとの一致＝実績） */
proven: NoteProblemMatch[];
/** 練習セット（未挑戦・要復習から、問題文とタグだけで選定） */
practice: NoteProblemMatch[];
}

export function recommendProblemsForNote(
note: CrossProblemNote,
problems: MathProblem[],
limits = { proven: 6, practice: 5}
): NoteProblemRecommendations {
const nSig = getNoteSignature(note);
const linkedIds = new Set(note.relatedProblemIds || []);
const proven: NoteProblemMatch[] = [];
const practiceCandidates: NoteProblemMatch[] = [];

for (const p of problems) {
const pSig = getProblemSignature(p);
const isLinked = linkedIds.has(p.id);
const sol = noteProblemScore(nSig, pSig, p, 'solution');
if (isLinked || sol.score >= 0.1) {
const reasons = [...sol.reasons];
let score = sol.score;
if (isLinked) {
score += 0.5;
reasons.unshift('手動で紐付け済み');
}
if (reasons.length > 0 || isLinked) {
proven.push({ problem: p, score, reasons, isManuallyLinked: isLinked});
}
}

// 練習セット：未挑戦 or 要復習、かつ実績リストに出ていないもの。
// 判定は問題文（surface）とタグのみ＝突破口などのネタバレ情報は使わない。
const status = getMasteryStatus(p);
if ((status === 'unattempted' || status === 'failed') &&!isLinked) {
const sur = noteProblemScore(nSig, pSig, p, 'surface');
if (sur.score >= 0.09 && sur.reasons.length > 0) {
practiceCandidates.push({ problem: p, score: sur.score, reasons: sur.reasons, isManuallyLinked: false});
}
}
}

proven.sort((a, b) => b.score - a.score);
const provenTop = proven.slice(0, limits.proven);
// 練習セットから除くのは「実績として実際に表示する」分だけ
// （実績候補の全件で除くと、突破口が少しでも重なる問題が全滅してしまう）
const provenIds = new Set(provenTop.map((r) => r.problem.id));
const practice = practiceCandidates
.filter((r) =>!provenIds.has(r.problem.id))
.sort((a, b) => b.score - a.score)
.slice(0, limits.practice);

return { proven: provenTop, practice};
}
