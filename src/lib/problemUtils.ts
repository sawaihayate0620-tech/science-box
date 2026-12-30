/**
 * Copyright 2026 Google LLC
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express governing permissions and
 * limitations under the License.
 */

import { MathProblem } from '../types';

// ============================================================================
// Top-Level Pre-Compiled Regular Expressions (High Performance)
// ============================================================================

// Prompt boilerplate & header cleanup
const REGEX_PROMPT_BOILERPLATE_1 = /^\[画像を解読し[^\n\]]*\]\s*/i;
const REGEX_PROMPT_BOILERPLATE_2 = /^\[.*?再掲してください.*?\]\s*/i;
const REGEX_H3_START = /^###[^\n]*\n/;
const REGEX_H2_START = /^##[^\n]*\n/;
const REGEX_BOLD_1_START = /^\*\*1\.[^\n]*\*\*\n?/;

// Label & math symbol patterns
const REGEX_LABEL = /^(?:第\s*[0-9０-９一二三四五六七八九十]+\s*[問題]|問\s*[0-9０-９一二三四五六七八九十]+|大問\s*[0-9０-９一二三四五六七八九十]+|No\.?\s*[0-9]+|[0-9０-９]+|無題(?:の問題)?)$/i;
const REGEX_MATH_OR_PUNCT = /[$=+\\^_{}。、\n]/;

// Section 1 (Problem text extraction patterns)
const REGEX_SECTION_1_PATTERN_1 = /(?:^|\n)(?:###|##|\*\*)\s*[^\n]*(?:1\.\s*|問題の再掲|問題文|問題|設問)[^\n]*(?:\*\*|\n)([\s\S]*?)(?=(?:\n(?:###|##|\*\*)\s*[^\n]*(?:2\.|突破口|ここさえ|💡|急所|ポイント)|(?:\n---+\s*\n\s*(?:###|##|\*\*))|\n###\s*🗣️|\n###\s*🔄|\n###\s*📝|\n###\s*💎|$))/i;
const REGEX_SECTION_1_PATTERN_2 = /(?:^|\n)###\s*[^\n]*(?:1\.|問題)[^\n]*\n([\s\S]*?)(?=(?:\n###\s*[^\n]*(?:2\.|突破口|💡)|$))/i;
const REGEX_SECTION_2_SPLIT = /\n###\s*(?:💡\s*)?2[\.|\s|【]/i;
const REGEX_SECTION_1_BROAD = /(?:^|\n)###[^\n]*問題[^\n]*\n([\s\S]*?)(?=(?:\n###|$))/i;
const REGEX_SECTION_1_FALLBACK = /(?:^|\n)(?:###|##)\s*[^\n]*(?:1\.\s*|問題)[^\n]*\n([\s\S]*?)(?=(?:\n###|$))/i;

// Section 2 (Breakthrough & Strategy patterns)
const REGEX_BREAKTHROUGH_SECTION_2 = /(?:^|\n)(?:###|##)\s*[^\n]*(?:2\.\s*|本番戦略|突破口|ここさえ分かれば|合否を分ける初手|急所|ポイント)[^\n]*\n([\s\S]*?)(?=(?:\n(?:###|##)\s*[^\n]*(?:3\.|独り言|実況|模範|別解)|(?:\n---+\s*\n\s*(?:###|##))|\n###\s*🗣️|\n###\s*🔄|\n###\s*📝|\n###\s*💎|$))/i;
const REGEX_STRATEGY_SECTION_2 = /(?:^|\n)(?:###|##)\s*[^\n]*(?:2\.\s*|本番戦略|突破口|合否を分ける初手|ここさえ分かれば|急所|ポイント)[^\n]*\n([\s\S]*?)(?=(?:\n(?:###|##)\s*[^\n]*(?:3\.|独り言|実況|模範|別解)|(?:\n---+\s*\n\s*(?:###|##))|\n###\s*🗣️|\n###\s*🔄|\n###\s*📝|\n###\s*💎|$))/i;
const REGEX_STRATEGY_ALT_KEYWORDS = /(?:【|◆|■|\*\*)(?:思考の初手|最初の一歩|初手|方針の決定|突破口|急所)(?:】|◆|■|\*\*)[：:\s]*([\s\S]*?)(?=(?:\n\n|\n[【◆■]|\n###|$))/;
const REGEX_CLEAN_HEADERS = /^#+.*$/gm;
const REGEX_CLEAN_BRACKETS = /\[.*?\]/g;
const REGEX_SENTENCE_SPLIT = /(?<=[。！？\n])/;

// Section 6 cleanup patterns
const REGEX_META_DIVIDER_START = /^(?:[ \t]*[-*_]{3,}[ \t]*(?:\n|$))+/;
const REGEX_META_HEADER_H = /^(?:#{1,6}\s*)[^\n]*\n?/;
const REGEX_META_HEADER_SEC6 = /^(?:\*\*)?(?:6|６|第\s*[6６六]\s*章)[.．、:：\s\-]*[^\n]*(?:\*\*|\n)?/;
const REGEX_META_HEADER_BRACKET = /^【(?:6|６|第\s*[6６六]\s*章)?[^】\n]*】\s*\n?/;
const REGEX_META_DIVIDER_END_MULTILINE = /(?:\n[ \t]*[-*_]{3,}[ \t]*)+$/g;
const REGEX_META_DIVIDER_END_SINGLE = /[ \t]*[-*_]{3,}[ \t]*$/g;
const REGEX_META_FOOTER_CLOSING = /\n\s*(?:以上[、。が]|解説は以上|以上で解説).*$/s;

// Newline normalization patterns
const REGEX_NEWLINE_CRLF = /\r\n/g;
const REGEX_NEWLINE_CR = /\r/g;

// Section 6 extraction patterns (Pre-compiled once at module load)
const NEXT_SECTION_LOOKAHEAD = '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:7|７|第\\s*[7７七]\\s*章|まとめ|終わりに|おわりに|補足|総括)[^\\n]*|$))';

const REGEX_SECTION_6_PATTERN_1 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)?(?:💎|🔷|✨|🔶|🎯|💡)?\\s*(?:\\*{1,3})?\\s*' +
  '(?:(?:6|６|第\\s*[6６六]\\s*章|第\\s*[6６六]\\s*節)[.．、:：\\s\\-_・)）】\\]\\*]*|【\\s*(?:6|６|第\\s*[6６六]\\s*章)[.．、:：\\s\\-_・)）\\*]*)' +
  '[^\\n]*(?:一生モノ|抽象化|メタ解法|大原則|普遍的|鉄則|武器|ルール|定石|フレームワーク|思考法|解法)' +
  '[^\\n]*(?:\\n|\\*\\*\\n?)([\\s\\S]*?)' +
  NEXT_SECTION_LOOKAHEAD,
  'i'
);

const REGEX_SECTION_6_PATTERN_2 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)(?:💎|🔷|✨|🔶|🎯|💡)?\\s*(?:\\*{1,3})?\\s*' +
  '(?:6|６|第\\s*[6６六]\\s*章)[.．、:：\\s\\-_・)）】\\]\\*][^\\n]*\\n' +
  '([\\s\\S]*?)' +
  NEXT_SECTION_LOOKAHEAD,
  'i'
);

const REGEX_SECTION_6_PATTERN_3 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|【\\s*|\\*{1,3}\\s*)(?:💎|🔷|✨|🔶)?\\s*' +
  '(?:一生モノの武器|抽象化メタ解法|普遍的メタ解法|思考のフレームワーク|一生モノの[^\\n]*メタ解法|メタ解法ルール)' +
  '[^\\n]*(?:\\n|】\\n?|\\*\\*\\n?)' +
  '([\\s\\S]*?)' +
  NEXT_SECTION_LOOKAHEAD,
  'i'
);

const REGEX_SECTION_6_PATTERN_4 = /(?:^|\n)(?:【|◆|■|\*\*)(?:一生モノの武器(?:にする「?抽象化メタ解法ルール」?)?|抽象化メタ解法(?:ルール)?|普遍的テクニック|普遍的メタ解法|大原則|思考フレームワーク)(?:】|◆|■|\*\*)[：:\s]*\n?([\s\S]*?)(?=(?:\n[ \t]*#{1,3}\s+[^#\n]+|\n\n(?=[【◆■])|$))/i;

const REGEX_SECTION_6_SPLIT_FALLBACK = /(?:^|\n)[ \t]*(?:#{1,6}\s*|\*{1,3}\s*)(?:💎|🔷|✨|🔶)?\s*(?:6|６|第\s*[6６六]\s*章)[.．、:：\s]/i;

// Section 3 (Thought Process / 脳内実況)
const REGEX_SECTION_3_PATTERN_1 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)?(?:🗣️|💬|🧠|💭)?\\s*(?:\\*{1,3})?' +
  '(?:(?:3|３|第\\s*[3３三]\\s*章)[.．、:：\\s\\-_・)）】\\]\\*]*|【\\s*(?:3|３|第\\s*[3３三]\\s*章)[.．、:：\\s\\-_・)）\\*]*)' +
  '[^\\n]*(?:脳内実況|思考過程|試行錯誤|独り言|実況)' +
  '[^\\n]*(?:\\n|\\*\\*\\n?)([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:4|４|5|５|6|６|第\\s*[456４５６]\\s*章)|[🔄🔁📝💎]|別解|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

const REGEX_SECTION_3_PATTERN_2 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)?(?:🗣️|💬|🧠|💭)?\\s*(?:\\*{1,3})?' +
  '(?:3|３|第\\s*[3３三]\\s*章)[.．、:：\\s\\-_・)）】\\]\\*][^\\n]*\\n' +
  '([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:4|４|5|５|6|６|第\\s*[456４５６]\\s*章)|[🔄🔁📝💎]|別解|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

const REGEX_SECTION_3_PATTERN_3 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|【\\s*|\\*{1,3}\\s*)(?:🗣️|💬|🧠|💭)?\\s*' +
  '(?:合格者の脳内実況|脳内実況|思考過程|試験場での試行錯誤)' +
  '[^\\n]*(?:\\n|】\\n?|\\*\\*\\n?)' +
  '([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:4|４|5|５|6|６|第\\s*[456４５６]\\s*章)|[🔄🔁📝💎]|別解|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

// Section 4 (Alternative Solutions & Verification / 別解研究と検算)
const REGEX_SECTION_4_PATTERN_1 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)?(?:🔄|🔁|⚖️|💡)?\\s*(?:\\*{1,3})?' +
  '(?:(?:4|４|第\\s*[4４四]\\s*章)[.．、:：\\s\\-_・)）】\\]\\*]*|【\\s*(?:4|４|第\\s*[4４四]\\s*章)[.．、:：\\s\\-_・)）\\*]*)' +
  '[^\\n]*(?:別解|別解研究|検算|別アプローチ)' +
  '[^\\n]*(?:\\n|\\*\\*\\n?)([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:5|５|6|６|第\\s*[56５６]\\s*章)|[📝💎]|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

const REGEX_SECTION_4_PATTERN_2 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|\\*{1,3}\\s*)?(?:🔄|🔁|⚖️|💡)?\\s*(?:\\*{1,3})?' +
  '(?:4|４|第\\s*[4４四]\\s*章)[.．、:：\\s\\-_・)）】\\]\\*][^\\n]*\\n' +
  '([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:5|５|6|６|第\\s*[56５６]\\s*章)|[📝💎]|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

const REGEX_SECTION_4_PATTERN_3 = new RegExp(
  '(?:^|\\n)[ \\t]*(?:#{1,6}\\s*|【\\s*|\\*{1,3}\\s*)(?:🔄|🔁|⚖️)?\\s*' +
  '(?:別解研究と1分検算ルーティン|別解研究|別解の徹底解説|別解)' +
  '[^\\n]*(?:\\n|】\\n?|\\*\\*\\n?)' +
  '([\\s\\S]*?)' +
  '(?=(?:\\n[ \\t]*#{1,3}\\s+(?:(?:5|５|6|６|第\\s*[56５６]\\s*章)|[📝💎]|模範解答|減点|抽象化|メタ解法)[^\\n]*|\\n[ \\t]*[-*_]{3,}[ \\t]*(?:\\n[ \\t]*#{1,3})|$))',
  'i'
);

// ============================================================================
// In-Memory Caches for O(1) Instant Retrieval (800+ Problems)
// ============================================================================

// v246: 抽出キャッシュの同一判定は「抽出に使う項目そのものの一致」で行う。
// 以前は呼ぶたびに解説全文を連結してハッシュを取っていたため、キャッシュが
// 当たっていても全問題分の全文走査が走っていた（起動時・カード表示・検索）。
// 文字列は不変なので、項目が === で一致すれば中身も一致する（同じ文字列
// オブジェクトなら参照比較で即決まる）。長さだけの判定ではないので、
// 同じ長さで中身が変わった場合も取り違えない。
interface ExtractionCacheEntry {
  title?: string;
  problemText?: string;
  analysisResult?: string;
  strategyAndBreakthrough?: string;
  breakthroughPoint?: string;
  metaSolutionRule?: string;
  // IDの無い下書き用（v238の取り違え対策）。IDがある問題では使わない。
  contentHash?: string;
  result: string;
}
type ExtractionCache = Map<string, ExtractionCacheEntry>;

const problemTextCache: ExtractionCache = new Map();
const strategyCache: ExtractionCache = new Map();
const metaRuleCache: ExtractionCache = new Map();
const breakthroughCache: ExtractionCache = new Map();
const thoughtProcessCache: ExtractionCache = new Map();
const altSolutionsCache: ExtractionCache = new Map();

/**
 * 検索中カードの当たり判定＋抜粋（getProblemSearchCardMatch）の結果。
 * snippetSource は抜粋の出どころ（表示ラベル・アイコンは呼び出し側が付ける）。
 */
export type ProblemSearchSnippetSource = 'memo' | 'chat' | 'analysis' | 'problem';
export interface ProblemSearchCardMatch {
  hasProblemMatch: boolean;
  hasAnalysisMatch: boolean;
  hasMemoMatch: boolean;
  hasChatMatch: boolean;
  snippetSource: ProblemSearchSnippetSource | null;
  snippetText: string | null;
}

interface SearchCardMatchCacheEntry {
  // 無効化の材料: 判定・抜粋に使う項目そのもの。文字列は不変なので
  // === で一致すれば中身も一致し、編集されれば必ず不一致になる
  // （抽出キャッシュと同じ方式。updatedAt の付け忘れにも左右されない）。
  problemText?: string;
  analysisResult?: string;
  breakthroughPoint?: string;
  insightMemo?: string;
  chatTexts: (string | undefined)[];
  result: ProblemSearchCardMatch;
}
// キーは「問題ID＋検索語」。検索語を変えるたびに増えるので上限で古い順に捨てる。
// 1,790問×検索語数件が収まる大きさ（項目への参照と短い抜粋だけを持つ）。
const SEARCH_CARD_MATCH_CACHE_MAX = 8192;
const searchCardMatchCache = new Map<string, SearchCardMatchCacheEntry>();

/**
 * Clear in-memory caches when data is re-imported or reset
 */
export function clearProblemUtilsCache(): void {
  problemTextCache.clear();
  strategyCache.clear();
  metaRuleCache.clear();
  breakthroughCache.clear();
  thoughtProcessCache.clear();
  altSolutionsCache.clear();
  searchCardMatchCache.clear();
}

/**
 * Clean up extracted section text:
 * - Strip leftover instructions like "[画像を解読し...]"
 * - Remove redundant header titles
 * - Trim whitespace
 */
function cleanExtractedText(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Remove common prompt boilerplate if echoed
  text = text.replace(REGEX_PROMPT_BOILERPLATE_1, '');
  text = text.replace(REGEX_PROMPT_BOILERPLATE_2, '');
  text = text.replace(REGEX_H3_START, '');
  text = text.replace(REGEX_H2_START, '');
  text = text.replace(REGEX_BOLD_1_START, '');

  return text.trim();
}

/**
 * Determine if a string is just a short label (e.g. "第4問", "第3問", "問1", "大問2", "無題", "[画像ファイル...]")
 * rather than an actual substantive math problem statement.
 */
function isShortLabelOnly(text: string): boolean {
  if (!text) return true;
  const trimmed = text.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.startsWith('[画像ファイル') || trimmed.startsWith('（画像') || trimmed.startsWith('【画像')) return true;

  // Short labels like "第4問", "第3問", "問1", "問題1", "大問4", "4", "第 4 問"
  if (REGEX_LABEL.test(trimmed)) {
    return true;
  }

  // If it is very short (< 12 chars) and contains no math symbols ($ \ + = ^ _ \frac) or sentence punctuation (。、)
  if (trimmed.length < 12 && !REGEX_MATH_OR_PUNCT.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Internal un-cached extraction of problem statement
 */
function computeEffectiveProblemText(problem: Partial<MathProblem>): string {
  const directText = (problem.problemText || '').trim();
  const analysis = (problem.analysisResult || '').trim();

  // Try extracting Section 1 from analysisResult first
  if (analysis.length > 0) {
    // Pattern 1: Heading with 1. or 問題 or 再掲
    const match1 = analysis.match(REGEX_SECTION_1_PATTERN_1);
    if (match1 && match1[1]) {
      const cleaned = cleanExtractedText(match1[1]);
      if (cleaned.length > 0 && !isShortLabelOnly(cleaned)) {
        return cleaned;
      }
    }

    // Pattern 2: Secondary flexible search for anything before Section 2
    const match2 = analysis.match(REGEX_SECTION_1_PATTERN_2);
    if (match2 && match2[1]) {
      const cleaned = cleanExtractedText(match2[1]);
      if (cleaned.length > 0 && !isShortLabelOnly(cleaned)) {
        return cleaned;
      }
    }

    // Pattern 3: If analysis begins before the first "### 2." or "### 💡 2."
    const splitBySection2 = analysis.split(REGEX_SECTION_2_SPLIT);
    if (splitBySection2.length > 1 && splitBySection2[0]) {
      const firstBlock = splitBySection2[0];
      const cleaned = cleanExtractedText(firstBlock);
      if (cleaned.length > 0 && !isShortLabelOnly(cleaned)) {
        return cleaned;
      }
    }

    // Pattern 4: Broad check if there is any section with "問題" in heading
    const broadMatch = analysis.match(REGEX_SECTION_1_BROAD);
    if (broadMatch && broadMatch[1]) {
      const cleaned = cleanExtractedText(broadMatch[1]);
      if (cleaned.length > 0 && !isShortLabelOnly(cleaned)) {
        return cleaned;
      }
    }
  }

  // If analysisResult didn't yield a long problem statement, check direct problemText
  if (directText.length > 0 && !directText.startsWith('[画像ファイル') && !directText.startsWith('（画像')) {
    return directText;
  }

  // If analysis had a short extraction that we filtered out, use it if nothing else is available
  if (analysis.length > 0) {
    const match1 = analysis.match(REGEX_SECTION_1_FALLBACK);
    if (match1 && match1[1]) {
      const cleaned = cleanExtractedText(match1[1]);
      if (cleaned.length > 0) return cleaned;
    }
  }

  // Fallback to title
  if (problem.title && problem.title !== '無題の問題' && !problem.title.startsWith('無題の大学')) {
    return problem.title;
  }

  return directText || '（問題文）';
}

/**
 * 抽出キャッシュ用の中身ハッシュ（v238）。
 * 以前は長さだけで同一判定していたため、IDの無い下書き同士
 * （取り込み箱・一括取り込みの解析中）で、長さが同じ別問題の
 * 抽出結果を返してしまうことがあった。中身そのもので判定する。
 */
function extractionContentHash(problem: Partial<MathProblem>): string {
  const src = `${problem.problemText || ''}\u0000${problem.analysisResult || ''}\u0000${problem.strategyAndBreakthrough || ''}\u0000${problem.breakthroughPoint || ''}\u0000${problem.metaSolutionRule || ''}`;
  let h = 5381;
  for (let i = 0; i < src.length; i++) {
    h = ((h << 5) + h + src.charCodeAt(i)) | 0;
  }
  return `${src.length}:${(h >>> 0).toString(36)}`;
}

/**
 * 抽出結果のキャッシュ取得（v246）。
 * IDがある問題は、抽出に使う項目が前回と一致する時だけ再利用する
 * （全文ハッシュは取らない）。IDの無い下書きは、長さが同じ別問題と
 * 取り違えないよう従来どおり中身ハッシュで判定する（v238）。
 */
function cachedExtraction(
  cache: ExtractionCache,
  problem: Partial<MathProblem>,
  compute: (problem: Partial<MathProblem>) => string
): string {
  if (!problem.id) {
    const contentHash = extractionContentHash(problem);
    const cachedAnon = cache.get('anonymous');
    if (cachedAnon && cachedAnon.contentHash === contentHash && cachedAnon.title === problem.title) {
      return cachedAnon.result;
    }
    const result = compute(problem);
    cache.set('anonymous', { title: problem.title, contentHash, result });
    return result;
  }
  const cached = cache.get(problem.id);
  if (
    cached &&
    cached.title === problem.title &&
    cached.problemText === problem.problemText &&
    cached.analysisResult === problem.analysisResult &&
    cached.strategyAndBreakthrough === problem.strategyAndBreakthrough &&
    cached.breakthroughPoint === problem.breakthroughPoint &&
    cached.metaSolutionRule === problem.metaSolutionRule
  ) {
    return cached.result;
  }
  const result = compute(problem);
  cache.set(problem.id, {
    title: problem.title,
    problemText: problem.problemText,
    analysisResult: problem.analysisResult,
    strategyAndBreakthrough: problem.strategyAndBreakthrough,
    breakthroughPoint: problem.breakthroughPoint,
    metaSolutionRule: problem.metaSolutionRule,
    result,
  });
  return result;
}

/**
 * Robustly extract the full problem statement text from:
 * 1. Section 1 "問題の再掲" from problem.analysisResult (AI-transcribed from photo/PDF with LaTeX)
 * 2. problem.problemText (if substantive)
 * 3. Fallback to problem title or short label
 * 
 * Uses in-memory Map caching for O(1) instantaneous response.
 */
export function extractEffectiveProblemText(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '';
  return cachedExtraction(problemTextCache, problem, computeEffectiveProblemText);
}

/**
 * Internal computation of breakthrough point
 */
function computeEffectiveBreakthroughPoint(problem: Partial<MathProblem>): string {
  const analysis = (problem.analysisResult || '').trim();

  // Try extracting from analysisResult Section 2
  if (analysis.length > 0) {
    const match = analysis.match(REGEX_BREAKTHROUGH_SECTION_2);
    if (match && match[1]) {
      const cleaned = cleanExtractedText(match[1]);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
  }

  if (problem.strategyAndBreakthrough && problem.strategyAndBreakthrough.trim().length > 0) {
    return problem.strategyAndBreakthrough.trim();
  }

  if (problem.breakthroughPoint && problem.breakthroughPoint.trim().length > 0) {
    return problem.breakthroughPoint.trim();
  }

  return '【突破口・思考の初手】問題文の条件や図表に着目し、反応式・物質量、対照実験、保存量、図表の読み順などの解法アプローチを素早く選択すること。';
}

/**
 * Robustly extract the breakthrough point from:
 * 1. Section 2 "突破口ポイント" of problem.analysisResult
 * 2. problem.breakthroughPoint
 * 3. Default fallback
 */
export function extractEffectiveBreakthroughPoint(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '【突破口】問題の条件や図表に着目し、解法アプローチを選択する。';
  return cachedExtraction(breakthroughCache, problem, computeEffectiveBreakthroughPoint);
}

/**
 * Internal computation of strategy and breakthrough
 */
function computeEffectiveStrategyAndBreakthrough(problem: Partial<MathProblem>): string {
  if (problem.strategyAndBreakthrough && problem.strategyAndBreakthrough.trim().length > 0) {
    return problem.strategyAndBreakthrough.trim();
  }

  const analysis = (problem.analysisResult || '').trim();
  if (analysis.length > 0) {
    // 1. Check for standard Section 2 markers
    const match = analysis.match(REGEX_STRATEGY_SECTION_2);
    if (match && match[1]) {
      const cleaned = cleanExtractedText(match[1]);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }

    // 2. Check for keywords like "思考の初手", "最初の一歩", "方針", "アプローチ" inside analysis
    const altMatch = analysis.match(REGEX_STRATEGY_ALT_KEYWORDS);
    if (altMatch && altMatch[1]) {
      const cleaned = cleanExtractedText(altMatch[1]);
      if (cleaned.length > 0) {
        return cleaned;
      }
    }
  }

  if (problem.breakthroughPoint && problem.breakthroughPoint.trim().length > 0) {
    return problem.breakthroughPoint.trim();
  }

  // Fallback synthesis: derive from field/title/analysis snippet
  if (analysis.length > 0) {
    // Extract first meaningful 1-2 sentences of commentary/solution
    const sentences = analysis
      .replace(REGEX_CLEAN_HEADERS, '')
      .replace(REGEX_CLEAN_BRACKETS, '')
      .split(REGEX_SENTENCE_SPLIT)
      .map(s => s.trim())
      .filter(s => s.length > 10 && !s.startsWith('-') && !s.startsWith('*'));
    if (sentences.length > 0) {
      return `【初手の一歩・着眼点】${sentences.slice(0, 2).join(' ')}`;
    }
  }

  return '【初手の一歩・着眼点】問題文の条件や図表に着目し、物質量への換算・対照の切り分け・保存量の選択などの最適解法アプローチを素早く選択する。';
}

/**
 * Extract Section 2: "本番戦略と突破口：合否を分ける初手の一歩"
 * 優先順位:
 * 1. problem.strategyAndBreakthrough (明示的プロパティ)
 * 2. analysisResult のセクション2 (「本番戦略と突破口」「合否を分ける初手」「突破口ポイント」「ここさえ分かれば」等)
 * 3. problem.breakthroughPoint
 * 
 * Uses in-memory Map caching for O(1) instantaneous response.
 */
export function extractEffectiveStrategyAndBreakthrough(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '';
  return cachedExtraction(strategyCache, problem, computeEffectiveStrategyAndBreakthrough);
}

/**
 * 過去の固定テンプレ文（ハードコードされていたフォールバック文・汚染データ）かどうかを判定する
 */
export function isLegacyFallbackMetaRule(text?: string | null): boolean {
  if (!text) return false;
  const trimmed = text.trim();
  if (trimmed.length === 0) return false;

  // 「💎【抽象化メタ解法】」や「整数問題の三大鉄則」を含む文字列
  if (trimmed.includes('💎【抽象化メタ解法】') || trimmed.includes('【抽象化メタ解法】')) {
    return true;
  }
  if (trimmed.includes('整数問題の三大鉄則')) {
    return true;
  }
  // 過去の各単元ごとの固定フォールバック文
  if (trimmed.includes('動く変数が複数あるなら1文字固定')) {
    return true;
  }
  if (trimmed.includes('直接求めるのが複雑なら余事象・包除原理')) {
    return true;
  }
  if (trimmed.includes('数学的帰納法または特性方程式で仕留めよ')) {
    return true;
  }
  if (trimmed.includes('基底ベクトル（1次独立な基本ベクトル）を設定し')) {
    return true;
  }
  if (trimmed.includes('回転・拡大は極形式、垂直・同一円周上は偏角')) {
    return true;
  }
  if (trimmed.includes('初見問題はまず特殊値・具体例で実験して構造を見抜き、普遍的な定石ルール')) {
    return true;
  }

  return false;
}

/**
 * 抽出されたメタ解法ルールテキストのクリーンアップ
 */
function cleanMetaRuleText(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // 先頭の境界区切り線（---, ***, ___, ----------------- 等）を除去
  text = text.replace(REGEX_META_DIVIDER_START, '').trim();

  // 見出し行が重複して先頭に含まれている場合は除去
  text = text.replace(REGEX_META_HEADER_H, '').trim();
  text = text.replace(REGEX_META_HEADER_SEC6, '').trim();
  text = text.replace(REGEX_META_HEADER_BRACKET, '').trim();

  // 再度、見出し直後にあった境界区切り線を除去
  text = text.replace(REGEX_META_DIVIDER_START, '').trim();

  // 末尾の境界区切り線（---, ***, ___, ----------------- 等）を除去
  text = text.replace(REGEX_META_DIVIDER_END_MULTILINE, '').trim();
  text = text.replace(REGEX_META_DIVIDER_END_SINGLE, '').trim();

  // 末尾の挨拶・フッター除去
  text = text.replace(REGEX_META_FOOTER_CLOSING, '').trim();
  text = text.replace(REGEX_META_DIVIDER_END_MULTILINE, '').trim();

  return text.trim();
}

/**
 * 解説本文（analysisResult）から第6章（セクション6）の原文を柔軟に抽出する
 * 「### 💎 6.」「### 6.」「## 6.」「全角の６.」「末尾の --- 区切り」など、あらゆる表記ゆれに対応
 * すべて事前コンパイル済み正規表現を使用。
 */
function extractSection6FromAnalysis(analysisText: string): string | null {
  if (!analysisText || analysisText.trim().length === 0) return null;

  // 改行コードの正規化
  const analysis = analysisText.replace(REGEX_NEWLINE_CRLF, '\n').replace(REGEX_NEWLINE_CR, '\n').trim();

  // パターン1: 見出しに「6」または「６」または「第6章」と、メタ解法・武器・抽象化などの関連語が含まれる場合
  const match1 = analysis.match(REGEX_SECTION_6_PATTERN_1);
  if (match1 && match1[1]) {
    const cleaned = cleanMetaRuleText(match1[1]);
    if (cleaned.length > 0 && !isLegacyFallbackMetaRule(cleaned)) {
      return cleaned;
    }
  }

  // パターン2: 見出しが「6.」「６.」「第6章」で始まる場合（キーワードが一部省略されているケース）
  const match2 = analysis.match(REGEX_SECTION_6_PATTERN_2);
  if (match2 && match2[1]) {
    const cleaned = cleanMetaRuleText(match2[1]);
    if (cleaned.length > 0 && !isLegacyFallbackMetaRule(cleaned)) {
      return cleaned;
    }
  }

  // パターン3: 見出しに章番号6がなく、キーワード（一生モノの武器、抽象化メタ解法など）が含まれる場合
  const match3 = analysis.match(REGEX_SECTION_6_PATTERN_3);
  if (match3 && match3[1]) {
    const cleaned = cleanMetaRuleText(match3[1]);
    if (cleaned.length > 0 && !isLegacyFallbackMetaRule(cleaned)) {
      return cleaned;
    }
  }

  // パターン4: インライン囲み【普遍的テクニック】 / 【一生モノの武器】 / 【大原則】 / 【思考フレームワーク】
  const match4 = analysis.match(REGEX_SECTION_6_PATTERN_4);
  if (match4 && match4[1]) {
    const cleaned = cleanMetaRuleText(match4[1]);
    if (cleaned.length > 0 && !isLegacyFallbackMetaRule(cleaned)) {
      return cleaned;
    }
  }

  // パターン5: 最後の砦として、テキスト全体から「6.」または「６.」のセクション見出しを探し、そこから末尾までを取得
  const lastSectionSplit = analysis.split(REGEX_SECTION_6_SPLIT_FALLBACK);
  if (lastSectionSplit.length > 1) {
    const candidateBlock = lastSectionSplit[lastSectionSplit.length - 1];
    const firstNewlineIdx = candidateBlock.indexOf('\n');
    if (firstNewlineIdx !== -1) {
      const body = candidateBlock.substring(firstNewlineIdx + 1);
      const cleaned = cleanMetaRuleText(body);
      if (cleaned.length > 0 && !isLegacyFallbackMetaRule(cleaned)) {
        return cleaned;
      }
    }
  }

  return null;
}

/**
 * Internal computation of Section 6 Meta Solution Rule
 */
function computeEffectiveMetaSolutionRule(problem: Partial<MathProblem>): string {
  // 1. 【最優先】解説本文（analysisResult）から第6章の原文を最優先で抽出
  const analysis = (problem.analysisResult || '').trim();
  if (analysis.length > 0) {
    const extractedFromAnalysis = extractSection6FromAnalysis(analysis);
    if (extractedFromAnalysis && extractedFromAnalysis.length > 0) {
      return extractedFromAnalysis;
    }
  }

  // 2. 本文から取れず、かつ problem.metaSolutionRule が存在する場合のみ採用
  // （ただし「過去の固定テンプレ文」に該当する場合は無視して破棄）
  if (problem.metaSolutionRule && typeof problem.metaSolutionRule === 'string') {
    const trimmed = problem.metaSolutionRule.trim();
    if (trimmed.length > 0 && !isLegacyFallbackMetaRule(trimmed)) {
      return trimmed;
    }
  }

  // 3. それでも見つからない場合は、勝手な固定テンプレ文を捏造せず、空文字 ('') を返す
  return '';
}

/**
 * Extract Section 6: "💎 6. 一生モノの武器にする抽象化メタ解法ルール"
 *
 * 優先順位:
 * 1. 【最優先】解説本文 (problem.analysisResult) から第6章の原文を柔軟に抽出
 * 2. 本文から取れず、かつ problem.metaSolutionRule が存在する場合のみ採用
 *    （ただし、過去の固定テンプレ文に該当する場合は無視・破棄する）
 * 3. それでも見つからない場合は、固定テンプレ文を捏造せず、空文字 ('') を返す
 * 
 * Uses in-memory Map caching for O(1) instantaneous response.
 */
export function extractEffectiveMetaSolutionRule(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '';
  return cachedExtraction(metaRuleCache, problem, computeEffectiveMetaSolutionRule);
}

/**
 * Auto-detect and synthesize both Strategy and Meta Rule for a problem
 */
export function generateStrategyAndMetaRuleForProblem(problem: MathProblem): {
  strategyAndBreakthrough: string;
  metaSolutionRule: string;
  hasExistingStrategy: boolean;
  hasExistingMetaRule: boolean;
} {
  const hasExistingStrategy = Boolean(problem.strategyAndBreakthrough && problem.strategyAndBreakthrough.trim().length > 0);
  const hasExistingMetaRule = Boolean(problem.metaSolutionRule && problem.metaSolutionRule.trim().length > 0 && !isLegacyFallbackMetaRule(problem.metaSolutionRule));

  const strategyAndBreakthrough = extractEffectiveStrategyAndBreakthrough(problem);
  const metaSolutionRule = extractEffectiveMetaSolutionRule(problem);

  return {
    strategyAndBreakthrough,
    metaSolutionRule,
    hasExistingStrategy,
    hasExistingMetaRule,
  };
}

/**
 * 検索抜粋用に、LaTeX記号を読める形へ落とす（v239）。
 * \cdots や $to$ のような生の残りを出さない。よく出る記号は文字に置き換え、
 * 残りのコマンド名は落とす。数式そのものの表示はカード側のKaTeXが担う。
 */
const LATEX_SNIPPET_SYMBOLS: Record<string, string> = {
  cdots: '…', ldots: '…', dots: '…', to: '→', rightarrow: '→', leftarrow: '←',
  le: '≤', leq: '≤', leqq: '≤', ge: '≥', geq: '≥', geqq: '≥', ne: '≠', neq: '≠',
  infty: '∞', times: '×', cdot: '・', pm: '±', mp: '∓', approx: '≈', equiv: '≡',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', theta: 'θ', lambda: 'λ', mu: 'μ',
  pi: 'π', sigma: 'σ', phi: 'φ', omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω',
  in: '∈', notin: '∉', subset: '⊂', supset: '⊃', cup: '∪', cap: '∩',
  angle: '∠', perp: '⊥', parallel: '∥', triangle: '△', sqrt: '√',
  sin: 'sin', cos: 'cos', tan: 'tan', log: 'log', lim: 'lim', max: 'max', min: 'min',
  sum: 'Σ', prod: 'Π', int: '∫', partial: '∂', forall: '∀', exists: '∃',
};

export function cleanSnippetText(rawText: string): string {
  return rawText
    // バックスラッシュ無しの $to$ のような書き方も記号へ落とす（v240、気づきメモ抜粋）
    .replace(/\$([a-zA-Z]+)\$/g, (m, name: string) => LATEX_SNIPPET_SYMBOLS[name] ?? m)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\\(text|textbf|mathbf|mathrm|textit|operatorname)\{([^}]+)\}/g, '$2')
    .replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1/$2')
    .replace(/\\([a-zA-Z]+)/g, (_m, name: string) => LATEX_SNIPPET_SYMBOLS[name] ?? '')
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/[{}$#*`>]/g, '')
    .replace(/_([0-9a-zA-Z])/g, '$1')
    .replace(/\^([0-9a-zA-Z])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract clean text snippet centered around matched token for search results.
 * v239: 一致した文の前後を長く取り、文の区切り（。）で切る。
 */
export function extractCleanSnippet(rawText?: string | null, tokens: string[] = []): string | null {
  if (!rawText) return null;
  const clean = cleanSnippetText(rawText);
  if (!clean) return null;
  if (!tokens.length) return clean.slice(0, 90) + (clean.length > 90 ? '…' : '');

  const normClean = clean.normalize('NFKC').toLowerCase();
  let bestIdx = -1;
  let matchedLen = 0;

  for (const token of tokens) {
    const idx = normClean.indexOf(token);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx;
      matchedLen = token.length;
    }
  }

  if (bestIdx === -1) {
    return clean.slice(0, 90) + (clean.length > 90 ? '…' : '');
  }

  // 前は最大60字さかのぼり、文の区切りがあればそこから始める
  let start = Math.max(0, bestIdx - 60);
  if (start > 0) {
    const boundary = Math.max(clean.lastIndexOf('。', bestIdx - 1), clean.lastIndexOf('．', bestIdx - 1));
    if (boundary >= start) start = boundary + 1;
  }
  // 後ろは最大110字進み、文の区切りがあればそこで終える
  let end = Math.min(clean.length, bestIdx + matchedLen + 110);
  if (end < clean.length) {
    const boundary = clean.indexOf('。', bestIdx + matchedLen);
    if (boundary !== -1 && boundary + 1 <= end) end = boundary + 1;
  }
  let snippet = clean.substring(start, end).trim();
  if (start > 0) snippet = '…' + snippet;
  if (end < clean.length) snippet = snippet + '…';
  return snippet;
}

// extractMathSnippet の一括正規化を許す文字の集合。日本語・英数字・
// 数式記号・絵文字など、解説に普通に出る文字だけ。ここに無い文字
// （結合文字、半角カナの濁点、文末で形が変わる Σ、合字など）は
// 「縮む／前後とくっつく」正規化があり得るため含めない。
// この集合の文字はどれも正規化で1文字（絵文字は2コード単位のまま）
// 以上になり縮まないので、一括正規化後の長さが原文と一致すれば
// 全文字が1対1に対応し、位置の対応表は恒等になる（当たり位置は不変）。
// 長さが変わる文字（…→...、①→1 は1対1、㌀→アパート等）が混じれば
// 長さが一致せず、従来の1文字ずつの正規化に落ちる。
const SNIPPET_BULK_NORMALIZE_RE =
  /^[\u0000-\u007F\u00A0-\u00FF\u0390-\u03A2\u03A4-\u03CF\u2000-\u200D\u2010-\u2027\u2030-\u205E\u2070-\u209C\u20A0-\u20BF\u2100-\u218F\u2190-\u22FF\u2300-\u23FF\u2460-\u27BF\u3000-\u3098\u309B-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7A3\uF900-\uFAFF\uFE0F\uFE30-\uFE6F\uFF01-\uFF5E\uFF61-\uFF65\uFFE0-\uFFE6\u{1F300}-\u{1FAFF}]*$/u;

// 1文字ずつ正規化する経路用: 同じ文字の正規化結果を使い回す。
// 出てくる文字の種類は限られるので、際限なく増えないよう上限で空にする。
const snippetCharNormalizeCache = new Map<string, string>();
function normalizeSnippetChar(ch: string): string {
  let n = snippetCharNormalizeCache.get(ch);
  if (n === undefined) {
    if (snippetCharNormalizeCache.size >= 8192) snippetCharNormalizeCache.clear();
    n = ch.normalize('NFKC').toLowerCase();
    snippetCharNormalizeCache.set(ch, n);
  }
  return n;
}

/**
 * 検索一致抜粋を、数式を保ったまま切り出す（v242）。
 * 問題文プレビューと同じ KaTeX 表示（renderBoldAndMathInline）で出すため、
 * extractCleanSnippet のような平たい文字への変換はしない。
 * 別行立て数式はインライン（$...$）に畳み、数式の途中で切らない。
 * 一致した文の前後を長く取り、文の区切り（。）で切るのは v239 と同じ。
 */
export function extractMathSnippet(rawText?: string | null, tokens: string[] = []): string | null {
  if (!rawText) return null;
  const flat = rawText
    .replace(/＄/g, '$')
    .replace(/\\\[([\s\S]*?)\\\]/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`)
    .replace(/\\\(([\s\S]*?)\\\)/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`)
    .replace(/\$\$([\s\S]*?)\$\$/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`);
  if (!flat.trim()) return null;

  // 正規化（NFKC・小文字）した形で探し、原文の位置へ戻す。
  // 普通の文字だけ＋一括正規化で長さが変わらない場合は位置対応が
  // 恒等なので対応表を作らない（上の SNIPPET_BULK_NORMALIZE_RE 参照）。
  // それ以外は従来どおり1文字ずつ正規化して対応表を作る。
  let normalized: string;
  let map: number[] | null = null;
  const bulk = SNIPPET_BULK_NORMALIZE_RE.test(flat)
    ? flat.normalize('NFKC').toLowerCase()
    : null;
  if (bulk !== null && bulk.length === flat.length) {
    normalized = bulk;
  } else {
    const parts: string[] = [];
    map = [];
    for (let i = 0; i < flat.length; i++) {
      const n = normalizeSnippetChar(flat[i]);
      for (let j = 0; j < n.length; j++) map.push(i);
      parts.push(n);
    }
    normalized = parts.join('');
  }
  let bestIdx = -1;
  let matchedLen = 0;
  for (const token of tokens) {
    if (!token) continue;
    const idx = normalized.indexOf(token);
    if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
      bestIdx = idx;
      matchedLen = token.length;
    }
  }

  let start: number;
  let end: number;
  if (bestIdx === -1) {
    start = 0;
    end = Math.min(flat.length, 170);
  } else {
    const rawStart = map ? map[bestIdx] : bestIdx;
    const rawEnd = (map ? map[bestIdx + matchedLen - 1] : bestIdx + matchedLen - 1) + 1;
    start = Math.max(0, rawStart - 60);
    if (start > 0) {
      // 上限の中で一番早い文の区切りから始めて、前後の文脈を長く取る
      const boundaries = [flat.indexOf('。', start), flat.indexOf('．', start)]
        .filter((b) => b !== -1 && b < rawStart);
      if (boundaries.length > 0) start = Math.min(...boundaries) + 1;
    }
    end = Math.min(flat.length, rawEnd + 110);
    if (end < flat.length) {
      // 上限の中で一番遅い文の区切りで終える
      const boundary = Math.max(flat.lastIndexOf('。', end - 1), flat.lastIndexOf('．', end - 1));
      if (boundary >= rawEnd) end = boundary + 1;
    }
  }

  // 数式の途中で切らない: 開始位置が数式の中なら開きの $ まで戻し、
  // 終了位置が数式の中なら閉じの $ まで伸ばす
  const dollarsBefore = (flat.slice(0, start).match(/\$/g) || []).length;
  if (dollarsBefore % 2 === 1) {
    const open = flat.lastIndexOf('$', start - 1);
    if (open >= 0) start = open;
  }
  const dollarsIn = (flat.slice(start, end).match(/\$/g) || []).length;
  if (dollarsIn % 2 === 1) {
    const close = flat.indexOf('$', end);
    end = close === -1 ? flat.length : close + 1;
  }

  let snippet = flat
    .slice(start, end)
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!snippet) return null;
  if (start > 0) snippet = '…' + snippet;
  if (end < flat.length) snippet = snippet + '…';
  return snippet;
}

const EMPTY_SEARCH_CARD_MATCH: ProblemSearchCardMatch = {
  hasProblemMatch: false,
  hasAnalysisMatch: false,
  hasMemoMatch: false,
  hasChatMatch: false,
  snippetSource: null,
  snippetText: null,
};

/**
 * 検索中カード1枚分の当たり判定（バッジ用）と抜粋をまとめて返す。
 *
 * 問題一覧の段階描画では、チャンクが足されるたび描画済みの全カードが
 * 再描画される。ここで解説全文の正規化＋抜粋抽出を毎回やると、
 * 全件ヒット検索では全チャンク完了までに描画済み分を何十回も
 * 繰り返すことになる（実測で十数秒）。そこで「問題ID＋検索語」で
 * 結果を覚え、判定に使った項目そのものが前回と === で一致する間は
 * 再計算しない。問題内容が編集されれば項目が変わって不一致になる
 * ので、古い抜粋を出し続けることはない。
 *
 * 当たり方・抜粋の優先順位（気づきメモ→AI対話→解説→問題文）は
 * 従来の ProblemCatalogTab のカード描画と同一。返り値は共有される
 * ので呼び出し側で書き換えないこと。
 */
export function getProblemSearchCardMatch(
  problem: Pick<
    MathProblem,
    'id' | 'problemText' | 'analysisResult' | 'breakthroughPoint' | 'insightMemo' | 'chatHistory'
  >,
  searchTokens: string[]
): ProblemSearchCardMatch {
  if (searchTokens.length === 0) return EMPTY_SEARCH_CARD_MATCH;

  const chatTexts = (problem.chatHistory || []).map((c) => c.text);
  const cacheKey = JSON.stringify([problem.id, searchTokens]);
  const cached = searchCardMatchCache.get(cacheKey);
  if (
    cached &&
    cached.problemText === problem.problemText &&
    cached.analysisResult === problem.analysisResult &&
    cached.breakthroughPoint === problem.breakthroughPoint &&
    cached.insightMemo === problem.insightMemo &&
    cached.chatTexts.length === chatTexts.length &&
    cached.chatTexts.every((t, i) => t === chatTexts[i])
  ) {
    // 最近使ったものとして並び直す（上限で捨てるのは古い順）
    searchCardMatchCache.delete(cacheKey);
    searchCardMatchCache.set(cacheKey, cached);
    return cached.result;
  }

  const normProblem = (problem.problemText || '').normalize('NFKC').toLowerCase();
  const normAnalysis = (problem.analysisResult || '').normalize('NFKC').toLowerCase();
  const normBreakthrough = (problem.breakthroughPoint || '').normalize('NFKC').toLowerCase();
  const normMemo = (problem.insightMemo || '').normalize('NFKC').toLowerCase();
  const normChats = chatTexts.map((t) => (t || '').normalize('NFKC').toLowerCase());

  const hasProblemMatch = searchTokens.some((t) => normProblem.includes(t));
  const hasAnalysisMatch = searchTokens.some(
    (t) => normAnalysis.includes(t) || normBreakthrough.includes(t)
  );
  const hasMemoMatch = searchTokens.some((t) => normMemo.includes(t));
  const matchedChatIndex = normChats.findIndex((norm) =>
    searchTokens.some((t) => norm.includes(t))
  );
  const hasChatMatch = matchedChatIndex !== -1;

  let snippetSource: ProblemSearchSnippetSource | null = null;
  let snippetText: string | null = null;
  if (hasMemoMatch) {
    snippetText = extractMathSnippet(problem.insightMemo, searchTokens);
    if (snippetText) snippetSource = 'memo';
  } else if (hasChatMatch) {
    snippetText = extractMathSnippet(chatTexts[matchedChatIndex], searchTokens);
    if (snippetText) snippetSource = 'chat';
  } else if (hasAnalysisMatch) {
    snippetText = extractMathSnippet(
      problem.analysisResult || problem.breakthroughPoint,
      searchTokens
    );
    if (snippetText) snippetSource = 'analysis';
  } else if (hasProblemMatch) {
    snippetText = extractMathSnippet(problem.problemText, searchTokens);
    if (snippetText) snippetSource = 'problem';
  }

  const result: ProblemSearchCardMatch = {
    hasProblemMatch,
    hasAnalysisMatch,
    hasMemoMatch,
    hasChatMatch,
    snippetSource,
    snippetText,
  };
  if (searchCardMatchCache.size >= SEARCH_CARD_MATCH_CACHE_MAX) {
    const oldestKey = searchCardMatchCache.keys().next().value;
    if (oldestKey !== undefined) searchCardMatchCache.delete(oldestKey);
  }
  searchCardMatchCache.set(cacheKey, {
    problemText: problem.problemText,
    analysisResult: problem.analysisResult,
    breakthroughPoint: problem.breakthroughPoint,
    insightMemo: problem.insightMemo,
    chatTexts,
    result,
  });
  return result;
}

/**
 * Clean up extracted section content (strip boundary markdown HRs, repetitive heading titles, trim whitespace)
 */
function cleanExtractedSectionBody(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Strip leading horizontal rules (---, ***, ___)
  text = text.replace(/^(?:[ \t]*[-*_]{3,}[ \t]*(?:\n|$))+/, '').trim();
  // Strip redundant leading heading line if matched
  text = text.replace(/^(?:#{1,6}\s*)[^\n]*\n?/, '').trim();
  // Strip trailing horizontal rules
  text = text.replace(/(?:\n[ \t]*[-*_]{3,}[ \t]*)+$/g, '').trim();
  text = text.replace(/[ \t]*[-*_]{3,}[ \t]*$/g, '').trim();

  return text.trim();
}

/**
 * Internal computation of Section 3: 脳内実況・思考過程 (Thought Process)
 */
function computeEffectiveThoughtProcess(problem: Partial<MathProblem>): string {
  const analysis = (problem.analysisResult || '').trim();
  if (analysis.length > 0) {
    const norm = analysis.replace(REGEX_NEWLINE_CRLF, '\n').replace(REGEX_NEWLINE_CR, '\n');

    // Pattern 1: Chapter 3 with keywords (脳内実況, 思考過程, 試行錯誤, etc.)
    const m1 = norm.match(REGEX_SECTION_3_PATTERN_1);
    if (m1 && m1[1]) {
      const cleaned = cleanExtractedSectionBody(m1[1]);
      if (cleaned.length > 0) return cleaned;
    }

    // Pattern 2: Chapter 3 heading
    const m2 = norm.match(REGEX_SECTION_3_PATTERN_2);
    if (m2 && m2[1]) {
      const cleaned = cleanExtractedSectionBody(m2[1]);
      if (cleaned.length > 0) return cleaned;
    }

    // Pattern 3: Explicit keywords without chapter number
    const m3 = norm.match(REGEX_SECTION_3_PATTERN_3);
    if (m3 && m3[1]) {
      const cleaned = cleanExtractedSectionBody(m3[1]);
      if (cleaned.length > 0) return cleaned;
    }
  }

  return '';
}

/**
 * Robustly extract Section 3 "合格者の脳内実況・思考過程" from problem.analysisResult.
 * Returns empty string if not registered (so callers can output "未登録" cleanly).
 * Cached in thoughtProcessCache for O(1) performance.
 */
export function extractEffectiveThoughtProcess(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '';
  return cachedExtraction(thoughtProcessCache, problem, computeEffectiveThoughtProcess);
}

/**
 * Internal computation of Section 4: 別解研究と検算ルーティン (Alternative Solutions)
 */
function computeEffectiveAlternativeSolutions(problem: Partial<MathProblem>): string {
  const analysis = (problem.analysisResult || '').trim();
  if (analysis.length > 0) {
    const norm = analysis.replace(REGEX_NEWLINE_CRLF, '\n').replace(REGEX_NEWLINE_CR, '\n');

    // Pattern 1: Chapter 4 with keywords (別解, 別解研究, 検算, etc.)
    const m1 = norm.match(REGEX_SECTION_4_PATTERN_1);
    if (m1 && m1[1]) {
      const cleaned = cleanExtractedSectionBody(m1[1]);
      if (cleaned.length > 0) return cleaned;
    }

    // Pattern 2: Chapter 4 heading
    const m2 = norm.match(REGEX_SECTION_4_PATTERN_2);
    if (m2 && m2[1]) {
      const cleaned = cleanExtractedSectionBody(m2[1]);
      if (cleaned.length > 0) return cleaned;
    }

    // Pattern 3: Explicit keywords without chapter number
    const m3 = norm.match(REGEX_SECTION_4_PATTERN_3);
    if (m3 && m3[1]) {
      const cleaned = cleanExtractedSectionBody(m3[1]);
      if (cleaned.length > 0) return cleaned;
    }
  }

  return '';
}

/**
 * Robustly extract Section 4 "別解研究と1分検算ルーティン" from problem.analysisResult.
 * Returns empty string if not registered (so callers can output "未登録" cleanly).
 * Cached in altSolutionsCache for O(1) performance.
 */
export function extractEffectiveAlternativeSolutions(problem: Partial<MathProblem> | null | undefined): string {
  if (!problem) return '';
  return cachedExtraction(altSolutionsCache, problem, computeEffectiveAlternativeSolutions);
}

