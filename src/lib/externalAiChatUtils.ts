/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem, CrossProblemNote, SolutionTheme, CorrectionRecord, CorrectionSection } from '../types';
import { extractEffectiveProblemText } from './problemUtils';
import { parseProblemFields } from './tagUtils';

export interface ExternalAiService {
  id: string;
  name: string;
  url: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}

export const EXTERNAL_AI_SERVICES: ExternalAiService[] = [
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    url: 'https://chatgpt.com/',
    badgeBg: 'bg-emerald-50',
    badgeText: 'text-emerald-800',
    badgeBorder: 'border-emerald-200',
  },
  {
    id: 'claude',
    name: 'Claude',
    url: 'https://claude.ai/',
    badgeBg: 'bg-amber-50',
    badgeText: 'text-amber-800',
    badgeBorder: 'border-amber-200',
  },
  {
    id: 'aistudio',
    name: 'Google AI Studio',
    url: 'https://aistudio.google.com/',
    badgeBg: 'bg-blue-50',
    badgeText: 'text-blue-800',
    badgeBorder: 'border-blue-200',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    url: 'https://gemini.google.com/',
    badgeBg: 'bg-indigo-50',
    badgeText: 'text-indigo-800',
    badgeBorder: 'border-indigo-200',
  },
  {
    id: 'other',
    name: 'その他の外部AI',
    url: '',
    badgeBg: 'bg-slate-100',
    badgeText: 'text-slate-800',
    badgeBorder: 'border-slate-300',
  },
];

export interface MarkedTextResult {
  markedFullText: string;
  isFound: boolean;
  sectionTitle?: string;
  contextBefore?: string;
  contextAfter?: string;
}

/**
 * Searches for a quote inside a text and marks it with high-visibility ASCII banners,
 * while extracting the containing section title and surrounding context.
 */
export function markQuoteInText(fullText: string, rawQuote: string): MarkedTextResult {
  const quote = rawQuote.trim();
  if (!fullText || !quote) {
    return { markedFullText: fullText, isFound: false };
  }

  // 1. Direct match
  let startIndex = fullText.indexOf(quote);
  let matchLength = quote.length;

  // 2. Normalized match if direct fails (e.g. whitespace, newlines, or slight punctuation differences)
  if (startIndex === -1) {
    // Attempt anchor-based matching using the first and last portions of the quote
    const anchorStart = quote.slice(0, Math.min(25, quote.length)).trim();
    const anchorEnd = quote.slice(-Math.min(25, quote.length)).trim();
    
    if (anchorStart) {
      const foundStart = fullText.indexOf(anchorStart);
      if (foundStart !== -1) {
        if (anchorEnd && anchorEnd !== anchorStart) {
          const foundEnd = fullText.indexOf(anchorEnd, foundStart);
          if (foundEnd !== -1 && foundEnd >= foundStart) {
            startIndex = foundStart;
            matchLength = (foundEnd + anchorEnd.length) - foundStart;
          } else {
            startIndex = foundStart;
            matchLength = quote.length;
          }
        } else {
          startIndex = foundStart;
          matchLength = quote.length;
        }
      }
    }
  }

  if (startIndex === -1) {
    return { markedFullText: fullText, isFound: false };
  }

  const beforeText = fullText.slice(0, startIndex);
  const matchedText = fullText.slice(startIndex, startIndex + matchLength);
  const afterText = fullText.slice(startIndex + matchLength);

  // Detect containing section title (e.g. "### 3. 【思考プロセス】" or "### 5. 模範解答プロセス")
  let sectionTitle: string | undefined;
  const headingMatches = [...beforeText.matchAll(/^(#{1,4}\s+[^\n]+)/gm)];
  if (headingMatches.length > 0) {
    sectionTitle = headingMatches[headingMatches.length - 1][1].replace(/^#+\s*/, '').trim();
  }

  // Extract surrounding context (1~2 non-empty lines before and after)
  const beforeLines = beforeText.trim().split('\n').filter(l => l.trim().length > 0);
  const contextBefore = beforeLines.slice(-2).join(' / ').trim();

  const afterLines = afterText.trim().split('\n').filter(l => l.trim().length > 0);
  const contextAfter = afterLines.slice(0, 2).join(' / ').trim();

  // Create high-visibility marked text
  const markerTop = '▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼▼\n【★ここが質問者の疑問箇所です（注目してください）★】';
  const markerBottom = '▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲▲';

  const markedFullText = `${beforeText.trimEnd()}\n\n${markerTop}\n${matchedText.trim()}\n${markerBottom}\n\n${afterText.trimStart()}`;

  return {
    markedFullText,
    isFound: true,
    sectionTitle,
    contextBefore,
    contextAfter,
  };
}

/**
 * 質問ログ保存用に、引用を【疑問箇所】ブロックの繰り返しへ整形する。
 * 1件のときは従来形式（【疑問箇所】\n<引用>）と完全に同一になる。
 */
export function formatQuoteBlocks(quotes: string[]): string {
  return quotes
    .map((q) => q.trim())
    .filter((q) => q.length > 0)
    .map((q) => `【疑問箇所】\n${q}`)
    .join('\n\n');
}

/**
 * プロンプト内の疑問箇所ブロック用に、引用の一覧を行配列にする。
 * 1件のときは引用そのまま、複数件のときは【疑問箇所N】見出し付きで並べる。
 */
export function formatPromptQuoteLines(quotes: string[]): string[] {
  const cleaned = quotes.map((q) => q.trim()).filter((q) => q.length > 0);
  if (cleaned.length <= 1) return cleaned;
  const lines: string[] = [];
  cleaned.forEach((q, i) => {
    if (i > 0) lines.push('');
    lines.push(`【疑問箇所${i + 1}】`);
    lines.push(q);
  });
  return lines;
}

/** quotes（複数）と quoteOrContext（単一）を正規化した引用配列にする */
export function normalizeQuotes(quotes?: string[], quoteOrContext?: string): string[] {
  const source = quotes && quotes.length > 0 ? quotes : quoteOrContext ? [quoteOrContext] : [];
  return source.map((q) => q.trim()).filter((q) => q.length > 0);
}

export type QuestionIntent = 'doubt' | 'alternative_solution' | 'my_alternative_solution';

export interface GenerateExternalAiPromptOptions {
  problem: MathProblem;
  question: string;
  quoteOrContext?: string;
  /** 複数の引用（疑問箇所）。指定時は quoteOrContext より優先 */
  quotes?: string[];
  intent?: QuestionIntent;
}

/**
 * Generate a complete, context-rich question prompt to send to external AI
 */
export function generateExternalAiQuestionPrompt(options: GenerateExternalAiPromptOptions): string {
  const { problem, question, quoteOrContext, intent = 'doubt' } = options;
  const effectiveQuotes = normalizeQuotes(options.quotes, quoteOrContext);
  const hasQuotes = effectiveQuotes.length > 0;
  const singleQuote = effectiveQuotes.length === 1 ? effectiveQuotes[0] : undefined;
  const effectiveText = extractEffectiveProblemText(problem) || problem.problemText || '';
  const tags = parseProblemFields(problem.field);

  const lines: string[] = [];

  if (intent === 'alternative_solution') {
    lines.push('以下の大学入試数学問題について、現在手元にある解説に記載されていない【別解（別のアプローチ・別解法）】を教えてください。');
    lines.push('高校生・大学受験生向けに、論理的かつ厳密に、かつ初手の方針が理解できるように丁寧に解説してください。');
  } else if (intent === 'my_alternative_solution') {
    lines.push('以下の大学入試数学問題について、私が考えた【別解の方針・アイデア】が数学的に正しく成立するかを検証・添削してください。');
    lines.push('もし成立する場合は最後まで解き切る答案を、不備や困難がある場合は改善点や落とし穴を教えてください。');
  } else {
    lines.push('以下の大学入試数学問題、およびその解説について疑問点があります。');
    lines.push('高校数学学習者向けに、論理的かつ直感的に分かりやすく解説してください。');
  }
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【問題の前提情報】');
  if (problem.university && problem.university.trim()) {
    lines.push(`・出典・大学: ${problem.university.trim()}`);
  }
  if (problem.title && problem.title.trim()) {
    lines.push(`・タイトル: ${problem.title.trim()}`);
  }
  if (tags.length > 0) {
    lines.push(`・分野・単元: ${tags.join(', ')}`);
  }
  lines.push('');

  // Process location marking in explanation or problem text
  let analysisResultMarked = problem.analysisResult?.trim() || '';
  let problemTextMarked = effectiveText.trim();
  const locationSummary: string[] = [];

  if (singleQuote) {
    const rawQuote = singleQuote;
    // Try finding and marking the quote in the explanation first
    const analysisMark = markQuoteInText(analysisResultMarked, rawQuote);
    if (analysisMark.isFound) {
      analysisResultMarked = analysisMark.markedFullText;
      locationSummary.push('【疑問箇所の位置（全体の中での場所）】');
      if (analysisMark.sectionTitle) {
        locationSummary.push(`・該当セクション: 『${analysisMark.sectionTitle}』の中`);
      }
      locationSummary.push('・解説全文の中の該当箇所を『▼▼▼ 【★ここが質問者の疑問箇所です】 ▼▼▼』のマーカーで強調しています。');
      if (analysisMark.contextBefore) {
        locationSummary.push(`・直前の文脈: 「${analysisMark.contextBefore}」`);
      }
      locationSummary.push(`・疑問の該当箇所: 「${rawQuote}」`);
      if (analysisMark.contextAfter) {
        locationSummary.push(`・直後の文脈: 「${analysisMark.contextAfter}」`);
      }
      locationSummary.push('');
    } else {
      // Check if it was selected from the problem statement
      const problemMark = markQuoteInText(problemTextMarked, rawQuote);
      if (problemMark.isFound) {
        problemTextMarked = problemMark.markedFullText;
        locationSummary.push('【疑問箇所の位置（全体の中での場所）】');
        locationSummary.push('・該当箇所: 問題文の中');
        locationSummary.push('・下記の【問題文】の中の該当箇所を『▼▼▼ 【★ここが質問者の疑問箇所です】 ▼▼▼』のマーカーで強調しています。');
        locationSummary.push(`・疑問の該当箇所: 「${rawQuote}」`);
        locationSummary.push('');
      } else {
        // Fallback when exact text matching in explanation wasn't found
        locationSummary.push('【疑問箇所の抜粋（注目ポイント）】');
        locationSummary.push(rawQuote);
        locationSummary.push('※解説全文の該当する論理展開・数式ステップに注目してご回答ください。');
        locationSummary.push('');
      }
    }
  } else if (hasQuotes) {
    // 複数引用: 1件ずつ「解説→問題文」の順に探してマーカーを差し込み、位置を要約する
    locationSummary.push('【疑問箇所の位置（全体の中での場所）】');
    locationSummary.push(`・疑問箇所は全部で${effectiveQuotes.length}件あります。各箇所を『▼▼▼ 【★ここが質問者の疑問箇所です】 ▼▼▼』のマーカーで強調しています。`);
    let notFoundCount = 0;
    effectiveQuotes.forEach((rawQuote, i) => {
      const label = `疑問箇所${i + 1}`;
      const analysisMark = markQuoteInText(analysisResultMarked, rawQuote);
      if (analysisMark.isFound) {
        analysisResultMarked = analysisMark.markedFullText;
        locationSummary.push(`・${label}: ${analysisMark.sectionTitle ? `『${analysisMark.sectionTitle}』の中` : '解説全文の中'} — 「${rawQuote}」`);
        return;
      }
      const problemMark = markQuoteInText(problemTextMarked, rawQuote);
      if (problemMark.isFound) {
        problemTextMarked = problemMark.markedFullText;
        locationSummary.push(`・${label}: 問題文の中 — 「${rawQuote}」`);
        return;
      }
      notFoundCount++;
      locationSummary.push(`・${label}: 「${rawQuote}」`);
    });
    if (notFoundCount > 0) {
      locationSummary.push('※全文中に見つからなかった箇所は、下記の【ピンポイントの疑問箇所】の抜粋を参照してください。');
    }
    locationSummary.push('');
  }

  // Location summary section right near the top so external AI instantly grasps the position
  if (locationSummary.length > 0) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(...locationSummary);
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【問題文】');
  lines.push(problemTextMarked || '（問題文は添付画像または別途提示）');
  lines.push('');

  // Always include the COMPLETE explanation, with in-line markers indicating the exact doubt position
  if (analysisResultMarked) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    if (intent === 'alternative_solution' || intent === 'my_alternative_solution') {
      lines.push('【現在手元にある本解説（※この解法とは異なる別解を求めています）】');
    } else if (hasQuotes) {
      lines.push('【解説の全文（★疑問箇所にマーカー ▼▼▼ を挿入済み★）】');
    } else {
      lines.push('【解説の全文】');
    }
    lines.push(analysisResultMarked);
    lines.push('');
  }

  // Specific question quote block
  if (hasQuotes) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push(intent === 'alternative_solution' ? '【別解を考える上で注目したい箇所】' : '【ピンポイントの疑問箇所】');
    lines.push(...formatPromptQuoteLines(effectiveQuotes));
    lines.push('');
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  if (intent === 'alternative_solution') {
    lines.push('【希望する別解のリクエスト・相談内容】');
  } else if (intent === 'my_alternative_solution') {
    lines.push('【私が考えた別解の方針・アイデア】');
  } else {
    lines.push('【私の疑問・質問したい内容】');
  }
  lines.push(question.trim());
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの回答リクエスト】');
  if (intent === 'alternative_solution') {
    lines.push('1. 【本解説と異なる別アプローチの提示】: 上記に記載した「現在手元にある本解説」で用いられている解法方針（主解法）とは異なる、別のアプローチによる【別解】を提示してください（例: 代数的手法に対する幾何的考察、座標設定、ベクトル導入、関数の微積分的アプローチ、対称性の利用、不等式評価、背理法・対偶法など）。');
    lines.push('2. 【発想の糸口（なぜその解法を思いつくのか）】: 問題文のどの条件や数式の特徴からその別解のアプローチが着想できるのか（思考プロセス・着眼点）を冒頭で解説してください。');
    lines.push('3. 【完答までの完全な答案記述】: 別解の方針に基づいて、答案としてそのまま通用する厳密な解答プロセスをステップごとに記述してください。');
    lines.push('4. 【本解説との比較】: 「手元の本解説」と今回提示した「別解」を比較し、計算量の多寡（どちらが速く解けるか）、発想の難易度（初見で思いつきやすいか）、他の問題への汎用性の観点からアドバイスを記載してください。');
  } else if (intent === 'my_alternative_solution') {
    lines.push('1. 【成否の判定】: 私が考えた上記の方針（別解アイデア）が数学的に正しく成立するかを明確に判定してください。');
    lines.push('2. 【論理の検証と落とし穴】: 方針に論理の飛躍、反例の存在、十分性の不足、同値性の崩れ、あるいは計算量の爆発など、入試答案としての注意点や欠陥がないかを具体的に指摘してください。');
    lines.push('3. 【完答までの模範プロセス】: この方針で最後まで解き進める場合の正しい解答プロセスを示してください。');
    lines.push('4. 【本解説との比較とアドバイス】: 手元の本解説のアプローチと比べて、この別解の優れている点や使いどころを解説してください。');
  } else {
    lines.push('1. 解説全文の文脈と、上記でマーキングした『★ここが質問者の疑問箇所です★』の位置関係を踏まえて、この疑問が生じる背景や誤解しやすいポイントを丁寧に解きほぐしてください。');
    lines.push('2. 式変形の根拠、定理・公式適用の前提条件、またはグラフ・図形的イメージを明示してください。');
    lines.push('3. 途中式を省略せず、つまずきやすいステップほど丁寧に式変形を記述してください。');
  }
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【最重要：数式表記と出力フォーマットの厳格ルール（解説アプリで数式をハッキリ美しく表示するため）】');
  lines.push('当アプリの数式ビューア（KaTeX）で本解説と同じようにハッキリ綺麗に数式を表示するため、以下の数式フォーマットを必ず厳守してください：');
  lines.push('1. 【すべての数式・変数は半角ドル記号で囲む】:');
  lines.push('   ・文中の文字・変数・数字・式は、必ず半角ドル記号 $...$ で囲んでください（例: $x > 0$, $f\'(x) = 0$, $\\alpha, \\beta$）。ドル記号なしのプレーンテキストでの数式記述は厳禁です。');
  lines.push('2. 【重要式や計算ステップは独立行のブロック数式 $$ ... $$ を使用】:');
  lines.push('   ・重要な定理の適用式、途中の主たる式変形、最終結果の結論は、必ず独立行で $$ ... $$ で囲んで記述してください。');
  lines.push('3. 【複数行の式変形・連立方程式は aligned 環境を使用】:');
  lines.push('   ・等号を綺麗に縦に揃えるため、複数行の等式変形は必ず以下のように記述してください：');
  lines.push('     $$');
  lines.push('     \\begin{aligned}');
  lines.push('       f(x) &= 2x^2 + 4x + 1 \\\\');
  lines.push('            &= 2(x + 1)^2 - 1');
  lines.push('     \\end{aligned}');
  lines.push('     $$');
  lines.push('4. 【LaTeX記法の統一】:');
  lines.push('   ・分数はスラッシュ a/b ではなく必ず \\frac{a}{b} を用いてください。');
  lines.push('   ・根号は \\sqrt{...}、上付き添字は x^{2}、下付き添字は a_{n+1}、ベクトルは \\vec{v} または \\overrightarrow{AB}、極限は \\lim_{x \\to a}、積分は \\int_{a}^{b} を正確に記述してください。');
  lines.push('   ・\\[ ... \\] や \\( ... \\) の記法は使わず、必ず $...$（文中）と $$...$$（独立ブロック）を使用してください。');
  lines.push('5. 【見出しと箇条書き】:');
  lines.push('   ・解説と同じように ### 1. 着眼点・発想の糸口, ### 2. 答案プロセス, ### 3. まとめ など、Markdown見出し（### ）や箇条書き（・）を用いて構造化してください。');

  return lines.join('\n');
}

export interface CrossNoteQuestionTemplate {
  id: string;
  badge: string;
  label: string;
  description: string;
  defaultQuestion: string;
}

/**
 * 経験則ノート専用テンプレート（思考の型・反省・If-Thenルール）
 */
export const CROSS_NOTE_QUESTION_TEMPLATES: CrossNoteQuestionTemplate[] = [
  {
    id: 'triggers',
    badge: '🎯 想起トリガー(If-Then)',
    label: '🎯「問題文の何を見たら想起すべきか？（発想トリガーの言語化）」',
    description: '本番でパッと頭に浮かべるための問題文シグナル・発動条件を特定',
    defaultQuestion: '入試本番でこの経験則を迷わず想起するために、問題文の「どのような数式形状・条件文・キーワード（例: 対称性、不等式評価、文字の消去順序など）」を見た瞬間にこの思考ルールを発動すべきでしょうか？発想のシグナル（If-Thenの「もし〜なら」の条件部分）を具体的に言語化してください。',
  },
  {
    id: 'exceptions',
    badge: '⚠️ 思考の罠・反例',
    label: '⚠️「この思考ルールを盲信するとハマる罠・反例・通用しないケース」',
    description: '安易な適用で泥沼化する境界線や反例・盲点を洗い出す',
    defaultQuestion: '私がまとめたこの【経験則・思考ルール】を安易に適用すると計算量が爆発したり、前提が崩れて行き詰まる具体例（反例や罠の問題パターン）があれば教えてください。どのような特徴の問題の時にこの方針を疑うべきでしょうか？',
  },
  {
    id: 'cutoff',
    badge: '🛑 撤退・損切りライン',
    label: '🛑「行き詰まった時の撤退サイン（何手目で別方針に切り替えるか）」',
    description: '泥沼化を防ぐための損切り基準と次の一手への切り替え判断',
    defaultQuestion: 'この思考ルールに従って手を進めた際、「何手目・どのような状態で行き詰まったら」泥沼化する前に即座に撤退し、別の方針へ切り替えるべきでしょうか？試験時間内で被害を最小限に抑えるための損切り・方針転換の明確な基準を教えてください。',
  },
  {
    id: 'cross_field',
    badge: '🔄 他分野へのメタ転用',
    label: '🔄「他分野（微積・整数・数列・ベクトル等）へのメタ転用・抽象化」',
    description: '異なる分野でも通用する普遍的な「思考の型」へ昇華させる',
    defaultQuestion: 'この経験則の根底にある「思考の型・着眼点」は、他の分野（例えば微積分、整数、数列、ベクトル、確率、複素数など）では具体的にどのようなシチュエーションで応用できるでしょうか？普遍的なメタ解法としての横断的な活用例や共通する数学的本質を教えてください。',
  },
];

export interface GenerateCrossNoteAiPromptOptions {
  note: CrossProblemNote;
  question: string;
  relatedProblems?: MathProblem[];
  templateTheme?: string;
}

/**
 * 経験則ノート用：外部AI送信用プロンプト生成（思考の型・反省・If-Thenに特化）
 */
export function generateCrossNoteAiPrompt(options: GenerateCrossNoteAiPromptOptions): string {
  const { note, question, relatedProblems = [], templateTheme } = options;

  const lines: string[] = [];

  lines.push('【大学入試数学：自作の思考鉄則・解法経験則（If-Thenルール）の検証と深掘り依頼】');
  lines.push('高校数学・難関大入試数学の過去問演習を通じて、私がまとめた以下の「思考の型・反省教訓・マイルール」について、入試本番の実戦力向上という観点からアドバイスをお願いします。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【前提情報】');
  lines.push(`・経験則タイトル: ${note.title || '（無題の経験則メモ）'}`);
  const noteTags = Array.isArray(note.categories) && note.categories.length > 0
    ? note.categories
    : (note.category ? parseProblemFields(note.category) : []);
  if (noteTags.length > 0) {
    lines.push(`・分野・カテゴリ（タグ）: ${noteTags.join(', ')}`);
  }

  if (relatedProblems.length > 0) {
    lines.push(`・この経験則を痛感した関連問題（${relatedProblems.length}問）:`);
    relatedProblems.slice(0, 5).forEach((p, idx) => {
      const sourceStr = p.university ? `【${p.university}】` : '';
      const fieldStr = p.field ? ` (${p.field})` : '';
      lines.push(`  ${idx + 1}. ${sourceStr}${p.title || '無題の問題'}${fieldStr}`);
    });
  }
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【自分のまとめた思考ルール・教訓・If-Then本文】');
  lines.push(note.content ? note.content.trim() : '（本文未入力）');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの質問・相談内容】');
  if (templateTheme) {
    const matchedTpl = CROSS_NOTE_QUESTION_TEMPLATES.find((t) => t.id === templateTheme || t.label.includes(templateTheme));
    if (matchedTpl) {
      lines.push(`【質問テーマ: ${matchedTpl.badge}】`);
    }
  }
  lines.push(question.trim() || 'この経験則について、想起トリガーや落とし穴、撤退基準、他分野への転用を教えてください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの回答リクエスト（経験則・思考の型としての深掘り）】');
  lines.push('1. 【思考ルールの本質と妥当性の講評】: 私がまとめた上記の「思考ルール・If-Then教訓」の有効性を数学的に評価し、より洗練された「思考の言語化」があれば補足してください。');
  lines.push('2. 【発動トリガーの鋭利化】: 本番の緊張下でも見落とさないよう、問題文中の「何を見たらこのルールを即座に想起すべきか」という認知シグナル（If-Then）を明確に示してください。');
  lines.push('3. 【過信の罠と反例・損切りライン】: このルールが破綻するケースや、方針適用後に行き詰まった時の「撤退判断（損切り基準）」を具体的に提示してください。');
  lines.push('4. 【他分野への展開】: 整数・微積・数列・幾何など、異なる単元で同じ思考法が決め手となる相似形の入試問題例を挙げてください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【最重要：数式表記と出力フォーマットの厳格ルール（解説アプリで数式をハッキリ美しく表示するため）】');
  lines.push('当アプリの数式ビューア（KaTeX）で数式をハッキリ綺麗に表示するため、以下の数式フォーマットを必ず厳守してください：');
  lines.push('1. 【すべての数式・変数は半角ドル記号で囲む】: 文中の文字・変数・数字・式は、必ず半角ドル記号 $...$ で囲んでください（例: $x > 0$, $f\'(x) = 0$, $\\alpha, \\beta$）。プレーンテキストの数式は厳禁です。');
  lines.push('2. 【重要式や計算ステップは独立行のブロック数式 $$ ... $$ を使用】: 重要な定理式、主たる変形、結論は独立行で $$ ... $$ で囲んでください。');
  lines.push('3. 【複数行の式変形・連立方程式は aligned 環境を使用】:');
  lines.push('     $$');
  lines.push('     \\begin{aligned}');
  lines.push('       f(x) &= 2x^2 + 4x + 1 \\\\');
  lines.push('            &= 2(x + 1)^2 - 1');
  lines.push('     \\end{aligned}');
  lines.push('     $$');
  lines.push('4. 【LaTeX記法の統一】: 分数は \\frac{a}{b}、根号は \\sqrt{...}、ベクトルは \\vec{v} または \\overrightarrow{AB}、極限は \\lim_{x \\to a}、積分は \\int_{a}^{b} を使用してください。');
  lines.push('5. 【見出しと箇条書き】: ### 1. 評価・講評, ### 2. 想起シグナル, ### 3. 罠と損切り基準, ### 4. 他分野への展開 など、Markdown見出し（### ）で構造化してください。');

  return lines.join('\n');
}

/**
 * 解法辞典専用テンプレート（定石アルゴリズム・記述解答の厳密性・道具箱）
 */
export const SOLUTION_DICT_QUESTION_TEMPLATES: CrossNoteQuestionTemplate[] = [
  {
    id: 'rigor_check',
    badge: '⚖️ 記述・減点チェック',
    label: '⚖️「入試採点官目線の減点ポイント・論理の穴チェック」',
    description: '同値性の崩れ、十分性の確認漏れ、答案の不備を徹底検証',
    defaultQuestion: 'この典型解法の手順を記述答案として書く際、大学入試の採点官から減点されやすい曖昧な記述や論理の飛躍（同値変形の崩れ、十分性の確認漏れ、分母=0の除外、存在条件の吟味漏れ、等号成立条件など）のチェックポイントを具体的に指摘してください。',
  },
  {
    id: 'prerequisites',
    badge: '📋 適用条件・前提リスト',
    label: '📋「この定石・公式が使える厳密な前提条件と使えない場合」',
    description: '成立要件（連続性、定義域、実数条件等）と適用限界を整理',
    defaultQuestion: 'この典型解法・アルゴリズムが数学的に成立するための【厳密な前提条件（定義域、連続・微分可能性、正負、同値条件など）】を整理し、逆に「この条件が欠けていると適用できない・誤答になるケース」を明確に示してください。',
  },
  {
    id: 'cost_comparison',
    badge: '⚡ 別解との使い分け比較',
    label: '⚡「他の競合解法（代数 vs 幾何 vs ベクトル等）とのコスト比較」',
    description: '計算量、ミス誘発率、初見での思いつきやすさの優劣を分析',
    defaultQuestion: 'この解法テーマと同じ目標を達成できる他の定番解法（例: 代数的計算 vs 幾何的考察 vs ベクトル vs 座標設定 vs 微分など）と比較して、この解法が圧倒的に優位になる問題設定と、逆に別解の方が計算量・ミス防止の観点で速い場合の使い分け基準を教えてください。',
  },
  {
    id: 'exam_disguise',
    badge: '🏫 難関大での偽装パターン',
    label: '🏫「難関大（東大・京大等）での変形・隠され方・誘導の乗り方」',
    description: '典型解法が見抜けないよう難関大が仕掛ける偽装パターン',
    defaultQuestion: 'この典型解法が、東大・京大・旧帝大・医学部などの難関大で出題される際、一見してこの解法だと気付かせないために「どのような変形や設定で隠されて出題されるか」、見抜くための着眼点と典型的な出題例を教えてください。',
  },
];

export interface GenerateSolutionDictAiPromptOptions {
  theme: SolutionTheme;
  question: string;
  relatedProblems?: MathProblem[];
  templateTheme?: string;
}

/**
 * 解法辞典用：外部AI送信用プロンプト生成（定石アルゴリズム・記述の厳密性に特化）
 */
export function generateSolutionDictAiPrompt(options: GenerateSolutionDictAiPromptOptions): string {
  const { theme, question, relatedProblems = [], templateTheme } = options;

  const lines: string[] = [];

  lines.push('【大学入試数学：自作の解法辞典・典型解法アルゴリズムの厳密検証と体系化依頼】');
  lines.push('高校数学・難関大入試数学の学習において、私が整理した以下の「典型解法・定石アルゴリズム手順（解法インデックス）」について、記述答案の厳密性・採点基準・適用限界の観点からアドバイスをお願いします。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【前提情報】');
  lines.push(`・解法テーマ名: ${theme.title || theme.themeTitle || '（無題の解法）'}`);
  const themeTags = Array.isArray(theme.categories) && theme.categories.length > 0
    ? theme.categories
    : (theme.category ? parseProblemFields(theme.category) : []);
  if (themeTags.length > 0) {
    lines.push(`・分野・カテゴリ（タグ）: ${themeTags.join(', ')}`);
  }

  if (relatedProblems.length > 0) {
    lines.push(`・この解法を適用する関連過去問（${relatedProblems.length}問）:`);
    relatedProblems.slice(0, 5).forEach((p, idx) => {
      const sourceStr = p.university ? `【${p.university}】` : '';
      const fieldStr = p.field ? ` (${p.field})` : '';
      lines.push(`  ${idx + 1}. ${sourceStr}${p.title || '無題の問題'}${fieldStr}`);
    });
  }
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【自分のまとめた解法定石・手順アルゴリズム本文】');
  lines.push(theme.content ? theme.content.trim() : '（本文未入力）');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの質問・相談内容】');
  if (templateTheme) {
    const matchedTpl = SOLUTION_DICT_QUESTION_TEMPLATES.find((t) => t.id === templateTheme || t.label.includes(templateTheme));
    if (matchedTpl) {
      lines.push(`【質問テーマ: ${matchedTpl.badge}】`);
    }
  }
  lines.push(question.trim() || 'この典型解法について、記述の減点チェックや適用条件、別解との使い分けを教えてください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの回答リクエスト（典型解法・定石アルゴリズムとしての厳密検証）】');
  lines.push('1. 【記述解答の厳密性・減点防止】: 私がまとめた手順・記述を大学入試の採点基準に照らし、論理の飛躍や同値性の崩れによる減点リスクがないか厳密に添削してください。');
  lines.push('2. 【成立前提と適用限界の明確化】: この解法が破綻しないための前提条件（定義域、実数条件、連続性など）のチェックリストを過不足なく整理してください。');
  lines.push('3. 【競合する別解とのコスト・計算量比較】: 他の定番アプローチとの使い分け（どちらが計算ミスが少なく短時間で解けるか）の判断指針を示してください。');
  lines.push('4. 【難関大での偽装出題の見抜き方】: 難関大でこの定石が隠されて出題されるときの典型パターンと看破のコツを解説してください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【最重要：数式表記と出力フォーマットの厳格ルール（解説アプリで数式をハッキリ美しく表示するため）】');
  lines.push('当アプリの数式ビューア（KaTeX）で数式をハッキリ綺麗に表示するため、以下の数式フォーマットを必ず厳守してください：');
  lines.push('1. 【すべての数式・変数は半角ドル記号で囲む】: 文中の文字・変数・数字・式は、必ず半角ドル記号 $...$ で囲んでください（例: $x > 0$, $f\'(x) = 0$, $\\alpha, \\beta$）。プレーンテキストの数式は厳禁です。');
  lines.push('2. 【重要式や計算ステップは独立行のブロック数式 $$ ... $$ を使用】: 重要な定理式、主たる変形、結論は独立行で $$ ... $$ で囲んでください。');
  lines.push('3. 【複数行の式変形・連立方程式は aligned 環境を使用】:');
  lines.push('     $$');
  lines.push('     \\begin{aligned}');
  lines.push('       f(x) &= 2x^2 + 4x + 1 \\\\');
  lines.push('            &= 2(x + 1)^2 - 1');
  lines.push('     \\end{aligned}');
  lines.push('     $$');
  lines.push('4. 【LaTeX記法の統一】: 分数は \\frac{a}{b}、根号は \\sqrt{...}、ベクトルは \\vec{v} または \\overrightarrow{AB}、極限は \\lim_{x \\to a}、積分は \\int_{a}^{b} を使用してください。');
  lines.push('5. 【見出しと箇条書き】: ### 1. 減点チェック, ### 2. 成立前提, ### 3. 別解とのコスト比較, ### 4. 難関大での出題 など、Markdown見出し（### ）で構造化してください。');

  return lines.join('\n');
}

export interface GenerateFreeCustomCrossNotePromptOptions {
  note: CrossProblemNote;
  customPrompt: string;
  includeMathRule?: boolean;
}

/**
 * 自由に外部AIへ送るプロンプト生成（手入力プロンプト ＋ 経験則ノート本文のみ）
 */
export function generateFreeCustomCrossNotePrompt(options: GenerateFreeCustomCrossNotePromptOptions): string {
  const { note, customPrompt, includeMathRule = true } = options;
  const lines: string[] = [];

  const trimmedPrompt = customPrompt.trim();
  if (trimmedPrompt) {
    lines.push(trimmedPrompt);
  } else {
    lines.push('以下の数学経験則ノートについて、内容の確認とアドバイスをお願いします。');
  }
  lines.push('');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【対象の経験則ノート】');
  lines.push(`タイトル: ${note.title || '（無題の経験則メモ）'}`);
  const noteTags = Array.isArray(note.categories) && note.categories.length > 0
    ? note.categories
    : (note.category ? parseProblemFields(note.category) : []);
  if (noteTags.length > 0) {
    lines.push(`分野・カテゴリ: ${noteTags.join(', ')}`);
  }
  lines.push('');
  lines.push('【ノート本文（私の経験則・思考ルール）】');
  lines.push(note.content ? note.content.trim() : '（本文なし）');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');

  if (includeMathRule) {
    lines.push('');
    lines.push('※数式表示アプリ（KaTeX）で確認するため、文中の文字・数式は $...$、主要な独立式は $$...$$、等号を揃える複数行の変形は \\begin{aligned} ... \\end{aligned} で記述してください。');
  }

  return lines.join('\n');
}

export interface GenerateFreeCustomSolutionDictPromptOptions {
  theme: SolutionTheme;
  customPrompt: string;
  includeMathRule?: boolean;
}

/**
 * 自由に外部AIへ送るプロンプト生成（手入力プロンプト ＋ 解法辞典エントリー本文のみ）
 */
export function generateFreeCustomSolutionDictPrompt(options: GenerateFreeCustomSolutionDictPromptOptions): string {
  const { theme, customPrompt, includeMathRule = true } = options;
  const lines: string[] = [];

  const trimmedPrompt = customPrompt.trim();
  if (trimmedPrompt) {
    lines.push(trimmedPrompt);
  } else {
    lines.push('以下の数学解法辞典エントリーについて、内容の確認とアドバイスをお願いします。');
  }
  lines.push('');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【対象の解法辞典エントリー】');
  lines.push(`解法テーマ名: ${theme.title || theme.themeTitle || '（無題の解法）'}`);
  const themeTags = Array.isArray(theme.categories) && theme.categories.length > 0
    ? theme.categories
    : (theme.category ? parseProblemFields(theme.category) : []);
  if (themeTags.length > 0) {
    lines.push(`分野・カテゴリ: ${themeTags.join(', ')}`);
  }
  lines.push('');
  lines.push('【解法定石・手順本文】');
  lines.push(theme.content ? theme.content.trim() : '（本文なし）');
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');

  if (includeMathRule) {
    lines.push('');
    lines.push('※数式表示アプリ（KaTeX）で確認するため、文中の文字・数式は $...$、主要な独立式は $$...$$、等号を揃える複数行の変形は \\begin{aligned} ... \\end{aligned} で記述してください。');
  }

  return lines.join('\n');
}

// ============================================================================
// 添削（15・20分メモ）への質問用テンプレート＆プロンプト生成
// ============================================================================

export interface CorrectionQuestionTemplate {
  id: string;
  badge: string;
  label: string;
  description: string;
  defaultQuestion: string;
}

/** セクション（問題ごと）の添削への質問テンプレ */
export const CORRECTION_SECTION_QUESTION_TEMPLATES: CorrectionQuestionTemplate[] = [
  {
    id: 'improve_detail',
    badge: '🎯 改善点の具体化',
    label: '🎯「この改善点を具体的にどう直せばいい？（書き換え例つき）」',
    description: '指摘された改善点を、自分のメモの書き換え例に落とし込む',
    defaultQuestion: '添削で指摘された改善点について、私のメモのどの部分を、具体的にどう書き換えればよいか、書き換え例つきで教えてください。',
  },
  {
    id: 'model_plan',
    badge: '📐 模範設計図の解説',
    label: '📐「模範設計図の手順をかみ砕いて解説して」',
    description: '理想の思考プロセスの各手順が、なぜその順序・着眼になるのか',
    defaultQuestion: '添削の模範設計図（理想の思考プロセス）の各手順について、なぜその順序・着眼になるのかをかみ砕いて解説してください。',
  },
  {
    id: 'why_bad',
    badge: '🔍 自分のメモの弱点',
    label: '🔍「自分のメモのどこがどう悪い？（行ごとに指摘）」',
    description: '思考の抜け・飛躍・危険な省略を書き起こしから具体的に洗い出す',
    defaultQuestion: '私のメモの書き起こしについて、思考の抜け・飛躍・危険な省略がどこにあるか、具体的に指摘してください。',
  },
  {
    id: 'next_time',
    badge: '⚡ 次回への転用',
    label: '⚡「次に同じタイプで使えるチェックリストにして」',
    description: '本番の短時間で教訓を再現するための着眼チェックリスト化',
    defaultQuestion: '次に同じタイプの問題に出会ったとき、本番の短時間でこの教訓を再現するためのチェックリスト（着眼の順序）を作ってください。',
  },
];

/** レコード全体（全体講評など）への質問テンプレ */
export const CORRECTION_RECORD_QUESTION_TEMPLATES: CorrectionQuestionTemplate[] = [
  {
    id: 'habit',
    badge: '🧭 自分の癖・傾向',
    label: '🧭「自分のメモの書き方の癖・傾向は？」',
    description: '添削全体を通して見える、よくやる抜けや偏りを洗い出す',
    defaultQuestion: '今回の添削全体を通して、私のメモの書き方・思考の癖や傾向（よくやる抜け、偏り）があれば指摘してください。',
  },
  {
    id: 'priority',
    badge: '🎯 優先して直すこと',
    label: '🎯「一番優先して直すべきことは？」',
    description: '改善点の中で得点への影響が最も大きいものと、その理由',
    defaultQuestion: '指摘された改善点の中で、得点への影響が最も大きいものはどれですか。優先順位とその理由を教えてください。',
  },
  {
    id: 'drill',
    badge: '🏋️ 弱点を潰す練習',
    label: '🏋️「この弱点を潰す練習方法は？」',
    description: '日常の演習に取り入れる具体的なドリルの提案',
    defaultQuestion: '今回の弱点を潰すために、日常の演習で取り入れるべき具体的な練習方法（ドリル）を提案してください。',
  },
];

/** 数式フォーマットの厳格ルール（全プロンプト共通の末尾ブロック） */
function correctionMathFormatLines(): string[] {
  return [
    '━━━━━━━━━━━━━━━━━━━━━━━━',
    '【最重要：数式表記と出力フォーマットの厳格ルール（解説アプリで数式をハッキリ美しく表示するため）】',
    '当アプリの数式ビューア（KaTeX）で数式をハッキリ綺麗に表示するため、以下の数式フォーマットを必ず厳守してください：',
    '1. 【すべての数式・変数は半角ドル記号で囲む】: 文中の文字・変数・数字・式は、必ず半角ドル記号 $...$ で囲んでください（例: $x > 0$, $\\alpha, \\beta$）。プレーンテキストの数式は厳禁です。',
    '2. 【重要式や計算ステップは独立行のブロック数式 $$ ... $$ を使用】: 重要な定理式、主たる変形、結論は独立行で $$ ... $$ で囲んでください。',
    '3. 【LaTeX記法の統一】: 分数は \\frac{a}{b}、根号は \\sqrt{...}、ベクトルは \\vec{v} または \\overrightarrow{AB}、極限は \\lim_{x \\to a}、積分は \\int_{a}^{b} を使用してください。',
    '4. 【見出しと箇条書き】: Markdown見出し（### ）と箇条書きで構造化してください。コードブロック（```）で全体を囲むのは禁止です。',
  ];
}

export interface GenerateCorrectionSectionAiPromptOptions {
  problem?: MathProblem | null;
  section: CorrectionSection;
  overallText?: string;
  question: string;
  templateBadge?: string;
  /** 添削本文・書き起こしから範囲選択した引用（疑問箇所）。見つかれば本文中にマーカーを差し込む */
  quote?: string;
  /** 複数の引用。指定時は quote より優先 */
  quotes?: string[];
}

/**
 * 添削セクション（問題ごと）への質問プロンプト:
 * 問題文＋自分のメモ書き起こし＋受けた添削を同梱して外部AIへ送る
 */
export function generateCorrectionSectionAiPrompt(options: GenerateCorrectionSectionAiPromptOptions): string {
  const { problem, section, overallText, question, templateBadge } = options;
  const lines: string[] = [];

  // 引用（疑問箇所）があれば、1件ずつ添削本文→書き起こしの順に探してマーカーを差し込む
  const quotes = normalizeQuotes(options.quotes, options.quote);
  // 本番セットではメモ評価（memo フィールド）と採点（body）を両方同梱する
  let bodyText = section.body && section.body.trim() ? section.body.trim() : '';
  let transcriptionText = section.transcription && section.transcription.trim() ? section.transcription.trim() : '';
  if (section.memoBody || section.memoTranscription) {
    const memoBody = section.memoBody?.trim() || '';
    const memoTranscription = section.memoTranscription?.trim() || '';
    bodyText = [memoBody ? `【メモ評価】\n${memoBody}` : '', bodyText ? `【採点】\n${bodyText}` : '']
      .filter(Boolean)
      .join('\n\n');
    transcriptionText = [
      memoTranscription ? `【メモ】\n${memoTranscription}` : '',
      transcriptionText ? `【答案】\n${transcriptionText}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
  }
  for (const quote of quotes) {
    const inBody = bodyText ? markQuoteInText(bodyText, quote) : null;
    if (inBody && inBody.isFound) {
      bodyText = inBody.markedFullText;
    } else if (transcriptionText) {
      const inTranscription = markQuoteInText(transcriptionText, quote);
      if (inTranscription.isFound) {
        transcriptionText = inTranscription.markedFullText;
      }
    }
  }

  lines.push('【大学入試数学：15・20分メモ添削への追加質問】');
  lines.push('私は難関大の二次試験対策として、制限時間（15・20分）で「思考メモ」を書く演習をしています。先にAIからメモの添削を受けました。その添削内容について、追加で質問させてください。');
  lines.push('');

  if (problem) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('【問題】');
    lines.push(`タイトル: ${problem.title || '（無題）'}`);
    const problemText = extractEffectiveProblemText(problem) || problem.problemText || '';
    if (problemText.trim()) {
      lines.push(problemText.trim());
    }
    lines.push('');
  }

  if (transcriptionText) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('【自分のメモ（手書きの書き起こし）】');
    lines.push(transcriptionText);
    lines.push('');
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【受けた添削】');
  lines.push(bodyText || '（添削本文なし）');
  lines.push('');

  if (overallText && overallText.trim()) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('【全体講評】');
    lines.push(overallText.trim());
    lines.push('');
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの質問】');
  if (templateBadge) {
    lines.push(`【質問テーマ: ${templateBadge}】`);
  }
  if (quotes.length > 0) {
    lines.push('【疑問箇所（引用）】');
    lines.push(...formatPromptQuoteLines(quotes));
    lines.push('');
  }
  lines.push(question.trim() || 'この添削について、改善点の具体化と次回への活かし方を教えてください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの回答リクエスト】');
  lines.push('1. 【質問への直接の回答】: まず質問に正面から答えてください。');
  lines.push('2. 【書き換え例・具体例】: 私のメモや考え方に即した具体例（書き換え例、手順の実演）を必ず添えてください。');
  lines.push('3. 【次回への一般化】: 次に同じタイプの問題に出会ったときに再現できる形（着眼の順序やチェック項目）に一般化してください。');
  lines.push('');

  lines.push(...correctionMathFormatLines());
  return lines.join('\n');
}

export interface GenerateCorrectionRecordAiPromptOptions {
  record: CorrectionRecord;
  problems: MathProblem[];
  question: string;
  templateBadge?: string;
  /** 添削本文・書き起こし・全体講評から範囲選択した引用（疑問箇所） */
  quote?: string;
  /** 複数の引用。指定時は quote より優先 */
  quotes?: string[];
}

/**
 * 添削レコード全体への質問プロンプト:
 * 全セクション（書き起こし＋添削）＋全体講評を同梱して外部AIへ送る
 */
export function generateCorrectionRecordAiPrompt(options: GenerateCorrectionRecordAiPromptOptions): string {
  const { record, problems, question, templateBadge } = options;
  const titleById = new Map(problems.map((p) => [p.id, p.title || '（無題）']));
  const lines: string[] = [];

  // 引用（疑問箇所）があれば、1件ずつ各セクション・全体講評の中から最初に見つかった場所へマーカーを差し込む
  const quotes = normalizeQuotes(options.quotes, options.quote);
  const markedQuoteIdx = new Set<number>();
  const markIfFound = (text: string): string => {
    if (quotes.length === 0 || !text) return text;
    let result = text;
    quotes.forEach((quote, qi) => {
      if (markedQuoteIdx.has(qi)) return;
      const marked = markQuoteInText(result, quote);
      if (marked.isFound) {
        markedQuoteIdx.add(qi);
        result = marked.markedFullText;
      }
    });
    return result;
  };

  lines.push('【大学入試数学：15・20分メモ添削（全体）への追加質問】');
  lines.push('私は難関大の二次試験対策として、制限時間（15・20分）で「思考メモ」を書く演習をしています。先にAIから複数問まとめて添削を受けました。その添削全体について、追加で質問させてください。');
  lines.push('');

  record.sections.forEach((section, idx) => {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    const title = section.problemId ? titleById.get(section.problemId) : undefined;
    lines.push(`【第${idx + 1}問${title ? `: ${title}` : ''}】`);
    if (section.memoTranscription && section.memoTranscription.trim()) {
      lines.push('--- 自分のメモ（書き起こし） ---');
      lines.push(markIfFound(section.memoTranscription.trim()));
    }
    if (section.memoBody && section.memoBody.trim()) {
      lines.push('--- メモ評価 ---');
      lines.push(markIfFound(section.memoBody.trim()));
    }
    if (section.transcription && section.transcription.trim()) {
      lines.push(section.memoTranscription ? '--- 答案（書き起こし） ---' : '--- 自分のメモ（書き起こし） ---');
      lines.push(markIfFound(section.transcription.trim()));
    }
    lines.push(section.memoBody ? '--- 採点 ---' : '--- 受けた添削 ---');
    lines.push(section.body && section.body.trim() ? markIfFound(section.body.trim()) : '（添削本文なし）');
    lines.push('');
  });

  if (record.memoOverallText && record.memoOverallText.trim()) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('【メモ評価のまとめ】');
    lines.push(markIfFound(record.memoOverallText.trim()));
    lines.push('');
  }

  if (record.overallText && record.overallText.trim()) {
    lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
    lines.push('【全体講評】');
    lines.push(markIfFound(record.overallText.trim()));
    lines.push('');
  }

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの質問】');
  if (templateBadge) {
    lines.push(`【質問テーマ: ${templateBadge}】`);
  }
  if (quotes.length > 0) {
    lines.push('【疑問箇所（引用）】');
    lines.push(...formatPromptQuoteLines(quotes));
    lines.push('');
  }
  lines.push(question.trim() || '今回の添削全体を通して、私の癖や優先して直すべきことを教えてください。');
  lines.push('');

  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━');
  lines.push('【AIへの回答リクエスト】');
  lines.push('1. 【質問への直接の回答】: まず質問に正面から答えてください。');
  lines.push('2. 【根拠は具体的に】: どの問題のメモのどの部分からそう言えるのか、具体的に引用しながら答えてください。');
  lines.push('3. 【行動への落とし込み】: 次回の演習から実践できる具体的な行動・練習に落とし込んでください。');
  lines.push('');

  lines.push(...correctionMathFormatLines());
  return lines.join('\n');
}
