import React, { useEffect, useRef, useState, useMemo, memo } from 'react';
import katex from 'katex';
// @ts-ignore
import renderMathInElement from 'katex/dist/contrib/auto-render.mjs';
import { Quote } from 'lucide-react';
import { normalizeQuoteLines } from './selectionQuoteUtils';
import { sanitizeSvgFigure } from './svgFigure';

/**
 * A wrapper component that enforces KaTeX's automatic mathematical rendering (renderMathInElement)
 * on all of its child elements. It intercepts and guarantees that any LaTeX formula starting
 * with $ or $$ is properly converted to a beautifully formatted element in the browser.
 */
export const MathContainer = memo(function MathContainer({ 
  children, 
  className 
}: { 
  children: React.ReactNode; 
  className?: string 
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (containerRef.current) {
      // Fast check: if the container already has KaTeX elements or has no raw math delimiters, skip expensive scan
      const textContent = containerRef.current.textContent || '';
      if (
        !textContent.includes('$') &&
        !textContent.includes('\\(') &&
        !textContent.includes('\\[') &&
        !textContent.includes('\\begin') &&
        !textContent.includes('\\left')
      ) {
        return;
      }
      try {
        renderMathInElement(containerRef.current, {
          delimiters: [
            { left: '$$', right: '$$', display: true },
            { left: '$', right: '$', display: false },
            { left: '\\(', right: '\\)', display: false },
            { left: '\\[', right: '\\]', display: true },
          ],
          output: 'html',
          throwOnError: false,
          errorColor: '#475569',
          ignoredClasses: ['katex', 'katex-html', 'katex-display', 'katex-formula-wrapper'],
        });
      } catch (err) {
        console.error('KaTeX auto-render error on container:', err);
      }
    }
  }, [children]);

  return (
    <div ref={containerRef} className={className}>
      {children}
    </div>
  );
});

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// Quick hash helper for long strings to avoid storing huge markdown text as map keys
function fastStringHash(str: string): string {
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c64e6d ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${str.length}_${(h1 >>> 0).toString(36)}_${(h2 >>> 0).toString(36)}`;
}

const KATEX_CACHE_MAX_SIZE = 10000;
const katexHtmlCache = new Map<string, string>();

/**
 * Renders mathematical LaTeX string to raw HTML cleanly using KaTeX with memory cache.
 * Wraps output with data-latex attribute for precise LaTeX extraction upon selection.
 * @param formula Math expression
 * @param displayMode If true, renders centered display block; if false, standard inline
 */
/** KaTeX で厳密に描画を試み、パースエラーなら null を返す */
function tryRenderKatex(formula: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(formula, {
      displayMode,
      output: 'html',
      throwOnError: true,
      errorColor: '#475569',
    });
  } catch {
    return null;
  }
}

function countUnescapedChar(s: string, ch: string): number {
  let count = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === ch && s[i - 1] !== '\\') count++;
  }
  return count;
}

/**
 * AI 生成の解説にありがちな「あと少しで正しい」数式の修復候補を作る。
 * 元データ側の誤り（\left( を通常の ) で閉じる、\mathrm{ の閉じ } 欠落、
 * \begin{aligned} の \end 欠落など）を、表示時にだけ直すためのもの。
 * 内容を変えない範囲の機械的修復に限る。
 */
function buildFormulaRepairs(formula: string): string[] {
  const candidates: string[] = [];
  const push = (cand: string) => {
    if (cand !== formula && !candidates.includes(cand)) candidates.push(cand);
  };

  // JSON化け制御文字が残っている場合（正規化を通らない経路で来た数式）:
  // \f / \b / \v は KaTeX が必ずエラーにするため、コマンド形に戻したものを
  // 最優先で試す。タブは数式内では空白として描けてしまう（エラーにならない）
  // ため、ここでは触らない（本文側の正規化で数式範囲内だけ復元する）。
  if (/[\f\b\v]/.test(formula)) {
    push(
      formula
        .replace(/\f/g, '\\f')
        // 注: 正規表現の \b は文字クラス外では単語境界を意味するため、
        // バックスペースの置換は [\b] と書く必要がある
        .replace(/[\b]/g, '\\b')
        .replace(/\v/g, '\\v')
    );
  }

  // \left / \right の対応が崩れている場合: トークンを落として括弧文字だけ残す
  // （\left. / \right. は不可視区切りなので丸ごと落とす）
  const stripLeftRight = (f: string): string =>
    f.replace(/\\(?:left|right)\./g, '').replace(/\\left/g, '').replace(/\\right/g, '');
  const leftCount = (formula.match(/\\left/g) || []).length;
  const rightCount = (formula.match(/\\right/g) || []).length;
  if (leftCount !== rightCount) {
    push(stripLeftRight(formula));
  }

  // 閉じ } が足りない場合: 末尾に補う
  const appendBraces = (f: string): string => {
    const open = countUnescapedChar(f, '{');
    const close = countUnescapedChar(f, '}');
    return open > close ? f + '}'.repeat(open - close) : f;
  };
  push(appendBraces(formula));

  // \begin{env} に対応する \end{env} が無い場合: 末尾に補う
  const closeEnvs = (f: string): string => {
    const stack: string[] = [];
    const re = /\\(begin|end)\{([a-zA-Z]+\*?)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(f)) !== null) {
      if (m[1] === 'begin') {
        stack.push(m[2]);
      } else {
        const idx = stack.lastIndexOf(m[2]);
        if (idx !== -1) stack.splice(idx, 1);
      }
    }
    if (stack.length === 0) return f;
    return f + stack.reverse().map((env) => `\\end{${env}}`).join('');
  };
  push(closeEnvs(formula));

  // 複合（\left 落とし + } 補完 + \end 補完）
  push(closeEnvs(appendBraces(stripLeftRight(formula))));

  return candidates;
}

export function renderMathHTML(formula: string, displayMode = false): string {
  const cacheKey = `${displayMode ? 'D' : 'I'}:${formula}`;
  const cached = katexHtmlCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  try {
    // まず厳密に描画し、失敗したら機械的修復候補を順に試す
    let html = tryRenderKatex(formula, displayMode);
    let usedFormula = formula;
    if (html === null) {
      for (const candidate of buildFormulaRepairs(formula)) {
        html = tryRenderKatex(candidate, displayMode);
        if (html !== null) {
          usedFormula = candidate;
          break;
        }
      }
    }

    if (html === null) {
      html = katex.renderToString(formula, {
        displayMode,
        output: 'html',
        throwOnError: false,
        errorColor: '#475569',
      });

      // Fail-safe: If KaTeX failed to parse and outputted error span,
      // and the formula contains Japanese characters or Markdown structural symbols (#, *),
      // immediately fallback to clean escaped plain text so sentences/callouts are never broken into red walls of text.
      if (html.includes('katex-error') && /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff#*]/.test(formula)) {
        return `<span class="${displayMode ? 'block my-2 text-center text-slate-800 font-sans' : 'inline text-slate-800 font-sans'} whitespace-pre-wrap">${escapeHtml(formula)}</span>`;
      }
    }

    // inline要素として data-latex を保持（URLエンコードで特殊文字を保護）
    const wrapperClass = displayMode
      ? 'katex-display-wrapper katex-formula-wrapper block my-2 overflow-x-auto text-center'
      : 'katex-inline-wrapper katex-formula-wrapper inline';
    const result = `<span class="${wrapperClass}" data-latex="${encodeURIComponent(usedFormula)}" data-display="${displayMode}">${html}</span>`;

    // Evict oldest entry if size exceeds maximum
    if (katexHtmlCache.size >= KATEX_CACHE_MAX_SIZE) {
      const firstKey = katexHtmlCache.keys().next().value;
      if (firstKey) katexHtmlCache.delete(firstKey);
    }
    katexHtmlCache.set(cacheKey, result);

    return result;
  } catch (err) {
    console.error('KaTeX rendering error for formula:', formula, err);
    return `<span class="inline text-slate-800 font-sans">${escapeHtml(formula)}</span>`;
  }
}

const NORMALIZE_CACHE_MAX_SIZE = 1000;
const normalizeCache = new Map<string, string>();

export const LATEX_MATH_ENVIRONMENTS =
  'cases|dcases|rcases|drcases|aligned|alignedat|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|array|equation\\*?|gather\\*?|align\\*?|split|alignat\\*?';

/**
 * Normalizes varied LaTeX delimiters generated by various external AIs (ChatGPT, Claude, Gemini, etc.)
 * into standard $$ ... $$ (display) and $ ... $ (inline) formats that KaTeX reliably renders.
 * Handles systems of equations (\begin{cases}, \left\{ ... \right., \begin{array}), matrices, and alignments.
 */
/**
 * JSON エスケープ事故で化けた制御文字を LaTeX コマンドへ復元する。
 * AI 生成テキストが JSON を経由する過程で、\frac の「\f」がフォームフィード、
 * \beta の「\b」がバックスペース、\to / \text / \theta 等の「\t」がタブに
 * 化けて保存されていることがある（実データで確認済み）。そのままだと KaTeX が
 * エラーになるか、コマンドが無言で消えて文字化けする。
 * - フォームフィード / バックスペース / 垂直タブは通常の文章では使われないため、
 *   フェンス内（コード・図解）を除き常にコマンド形へ戻す。
 * - タブはインデント等にも使われうるため、数式範囲内（$$...$$ / $...$ /
 *   \[...\] / \(...\)）でのみコマンド形へ戻す。
 */
function repairEscapedControlChars(text: string): string {
  // フェンス（```...```）内は図解・コードなので触らない
  const fenceParts = text.split(/(```[\s\S]*?(?:```|$))/g);
  return fenceParts
    .map((part, idx) => {
      if (idx % 2 === 1) return part; // フェンス本体
      return repairControlCharsInSegment(part);
    })
    .join('');
}

function repairControlCharsInSegment(segment: string): string {
  let out = '';
  let i = 0;
  let inDisplay = false; // $$...$$ または \[...\]
  let inInline = false; // $...$ または \(...\)
  const n = segment.length;
  while (i < n) {
    const ch = segment[i];
    const next = segment[i + 1] || '';
    if (!inDisplay && !inInline) {
      if (ch === '$' && next === '$') {
        inDisplay = true;
        out += '$$';
        i += 2;
        continue;
      }
      if (ch === '\\' && next === '[') {
        inDisplay = true;
        out += '\\[';
        i += 2;
        continue;
      }
      if (ch === '\\' && next === '(') {
        inInline = true;
        out += '\\(';
        i += 2;
        continue;
      }
      if (ch === '$') {
        inInline = true;
        out += ch;
        i++;
        continue;
      }
    } else if (inDisplay) {
      if (ch === '$' && next === '$') {
        inDisplay = false;
        out += '$$';
        i += 2;
        continue;
      }
      if (ch === '\\' && next === ']') {
        inDisplay = false;
        out += '\\]';
        i += 2;
        continue;
      }
    } else if (inInline) {
      if (ch === '$' || (ch === '\\' && next === ')')) {
        inInline = false;
        out += ch === '$' ? ch : '\\)';
        i += ch === '$' ? 1 : 2;
        continue;
      }
      if (ch === '\n') {
        // インライン数式は行を跨がない（レンダラの前提に合わせる）
        inInline = false;
      }
    }
    if (ch === '\r') {
      // \r で始まるコマンド（\right, \rho, \rangle 等）の先頭が CR に化けたもの。
      // 後続が既知のコマンド断片なら \r に復元し、それ以外の CR は
      // 数式内では空白、地の文では改行として処理する（単独 CR のままでは
      // 後段の改行変換で数式が分断され、生の LaTeX が露出するため）。
      const rest = segment.slice(i + 1, i + 9);
      if (
        /^(ight|angle|brace|ceil|floor)/.test(rest) ||
        ((inDisplay || inInline) && rest.startsWith('ho'))
      ) {
        out += '\\r';
      } else if (inDisplay || inInline) {
        out += ' ';
      } else {
        out += '\n';
      }
      i++;
      continue;
    }
    if (ch === '\f') {
      out += '\\f';
      i++;
      continue;
    }
    if (ch === '\b') {
      out += '\\b';
      i++;
      continue;
    }
    if (ch === '\v') {
      out += '\\v';
      i++;
      continue;
    }
    if (ch === '\t' && (inDisplay || inInline)) {
      out += '\\t';
      i++;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

const MATH_ENV_NAMES =
  'aligned|cases|dcases|rcases|drcases|matrix|pmatrix|bmatrix|Bmatrix|vmatrix|Vmatrix|array|equation\\*?|gather\\*?';
const NAKED_ENV_RE = new RegExp(
  `\\\\begin\\{(${MATH_ENV_NAMES})\\}[\\s\\S]*?\\\\end\\{\\1\\}`,
  'g'
);

interface MathSegment {
  text: string;
  isMath: boolean;
}

/**
 * テキストを数式範囲（$$...$$ と $...$）とそれ以外に分割する。
 * $$ は行を跨いでよい。$ は同一行内で閉じるものだけを数式とみなし、
 * 閉じない $ は地の文として扱う（レンダラの前提に合わせる）。
 */
function splitMathSegments(text: string): MathSegment[] {
  const segments: MathSegment[] = [];
  let buf = '';
  let i = 0;
  const n = text.length;
  const flush = (isMath: boolean) => {
    if (buf) {
      segments.push({ text: buf, isMath });
      buf = '';
    }
  };
  while (i < n) {
    if (text[i] === '$' && text[i + 1] === '$') {
      const close = text.indexOf('$$', i + 2);
      flush(false);
      if (close === -1) {
        segments.push({ text: text.slice(i), isMath: true });
        buf = '';
        i = n;
        break;
      }
      segments.push({ text: text.slice(i, close + 2), isMath: true });
      i = close + 2;
      continue;
    }
    if (text[i] === '$') {
      const lineEnd = text.indexOf('\n', i + 1);
      const close = text.indexOf('$', i + 1);
      if (close !== -1 && (lineEnd === -1 || close < lineEnd)) {
        flush(false);
        segments.push({ text: text.slice(i, close + 1), isMath: true });
        i = close + 1;
        continue;
      }
      buf += text[i];
      i++;
      continue;
    }
    buf += text[i];
    i++;
  }
  flush(false);
  return segments;
}

/**
 * $ / $$ で囲まれていない裸の \begin{env}...\end{env} ブロックを $$ で包む。
 * 以前は正規表現の前後1文字しか見ておらず、$$...$$ や $...$ の「中にある」
 * 環境（例: $$f(x) = \begin{cases}...$$ や 行中の $\begin{pmatrix}$）まで
 * 包んでしまい、区切りが増えて数式が崩壊する事故があった。そのため
 * 数式範囲を先に分割し、地の文の範囲にだけ適用する。開始と終了の環境名が
 * 一致するものだけを対象にする。
 */
function wrapNakedMathEnvironments(text: string): string {
  const segments = splitMathSegments(text);
  return segments
    .map((seg) => {
      if (seg.isMath) return seg.text;
      return seg.text.replace(NAKED_ENV_RE, (whole) => `\n$$\n${whole.trim()}\n$$\n`);
    })
    .join('');
}

const JP_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;

/**
 * 引用行（> $$...）で始まった表示数式ブロックの継続行に、抜け落ちた
 * "> " を補う。対象は「> の行で $$ + \begin{env} が開き、閉じ $$ が
 * 非引用行にある」場合だけに限る。途中に日本語の文章行・空行・見出しが
 * 来たら、数式の継続ではないと判断して補完を諦める（誤爆防止）。
 */
function repairQuoteMathContinuation(text: string): string {
  if (!text.includes('>')) return text;
  const lines = text.split('\n');
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!/^>\s/.test(line)) continue;
    const afterDollars = line.slice(line.indexOf('$$') + 2);
    if (!line.includes('$$') || !afterDollars.includes('\\begin{')) continue;
    // 同じ行で閉じている場合は対象外
    if (afterDollars.includes('$$')) continue;
    // 閉じ $$ を探しながら、非引用の数式行に > を補う
    const toPrefix: number[] = [];
    let closed = false;
    for (let j = i + 1; j < Math.min(lines.length, i + 60); j++) {
      const next = lines[j];
      if (next.includes('$$')) {
        if (!/^>\s/.test(next)) toPrefix.push(j);
        closed = true;
        break;
      }
      if (/^>\s/.test(next)) continue; // 引用行はそのまま（閉じはまだ先）
      if (next.trim() === '' || next.trim().startsWith('#') || next.trim().startsWith('|')) break;
      if (JP_CHAR_RE.test(next)) break; // 文章行は数式の継続ではない
      toPrefix.push(j);
    }
    if (closed && toPrefix.length > 0) {
      for (const j of toPrefix) {
        lines[j] = '> ' + lines[j];
      }
      changed = true;
    }
  }
  return changed ? lines.join('\n') : text;
}

export function normalizeMathDelimiters(text: string): string {
  if (!text) return '';
  const hashKey = fastStringHash(text);
  const cached = normalizeCache.get(hashKey);
  if (cached !== undefined) return cached;

  let normalized = text;

  // 0. 改行コードを \n に統一（\r が行末に残ると行判定を誤るため）
  // CRLF は LF に統一する。単独の CR は \right 等の化けの可能性があるため、
  // ここでは変換せず repairEscapedControlChars に判断させる。
  normalized = normalized.replace(/\r\n/g, '\n');

  // 1. Convert full-width dollar signs to half-width
  normalized = normalized.replace(/＄/g, '$');

  // 1.2. 引用（> ）の中で始まった $$ ブロックの継続行に > が付いていない
  // 原稿を直す。AI 生成の解説では、引用の途中で数式ブロックに入ると
  // 継続行の > が抜け落ちることがあり、そのままだと引用が途中で切れて
  // 数式の本体が地の文として崩れる。閉じ $$ までの数式行に > を補う。
  normalized = repairQuoteMathContinuation(normalized);

  // 1.5. JSON エスケープ事故で化けた制御文字（\f / \b / \v / 数式内の \t）を復元
  normalized = repairEscapedControlChars(normalized);

  // 2. Normalize escaped double backslashes (e.g. from JSON imports: \\begin{cases} -> \begin{cases})
  normalized = normalized.replace(/\\\\begin\{/g, '\\begin{');
  normalized = normalized.replace(/\\\\end\{/g, '\\end{');

  // 3. Convert LaTeX display math \[ ... \] to $$ ... $$
  normalized = normalized.replace(/\\\[([\s\S]*?)\\\]/g, (_match, formula) => {
    return `\n$$\n${formula.trim()}\n$$\n`;
  });

  // 4. Convert LaTeX inline math \( ... \) to $ ... $
  normalized = normalized.replace(/\\\(([\s\S]*?)\\\)/g, (_match, formula) => {
    return `$${formula.trim()}$`;
  });

  // 5. Wrap naked \begin{...}...\end{...} blocks not already enclosed in $ or $$
  normalized = wrapNakedMathEnvironments(normalized);

  if (normalizeCache.size >= NORMALIZE_CACHE_MAX_SIZE) {
    const firstKey = normalizeCache.keys().next().value;
    if (firstKey) normalizeCache.delete(firstKey);
  }
  normalizeCache.set(hashKey, normalized);

  return normalized;
}

const JP_LETTER_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/;
const JP_PUNCT_CHARS = new Set(['、', '。', '・', '：', '；', '！', '？', '「', '」', '『', '』', '（', '）', '【', '】', '〈', '〉', '《', '》', '〜', '…', '‥']);

/**
 * 地の文の強調記号を掃除する。
 * - **...** は太字として中身だけ残す（対応しない ** も記号として落とす）
 * - *...* は中身に日本語を含む場合だけイタリック記法とみなして記号を落とす。
 *   2*3 のような掛け算や (*) のような記号の * は、そのまま残す。
 */
export function cleanProseText(part: string): string {
  // 強調の開きは「行頭・空白・日本語の句読点の直後」、閉じは「空白・句読点・行末」の
  // 場合だけ記法とみなす（2*3 の * や (*) の * を強調の開きと誤認しないため）
  const openSide = '(?<=^|[\\s、。・：；！？「」『』（）【】])';
  const closeSide = '(?=$|[\\s、。・：；！？「」『』（）【】])';
  return part
    .replace(new RegExp(`${openSide}\\*\\*([^*]+)\\*\\*${closeSide}`, 'g'), '$1')
    .replace(
      new RegExp(
        `${openSide}\\*([^*]*[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff][^*]*)\\*${closeSide}`,
        'g'
      ),
      '$1'
    )
    .replace(/\*\*/g, '');
}

/**
 * $...$ の中に地の文（日本語）が紛れ込んだ数式を、数式ランと地の文ランに分割する。
 * \text{...} / \mbox{...} の中身は数式側として扱う。AI 生成の解説では
 * 「$x^2 を導き、\frac{1}{2}$ を使う」のように1つの $ 対の中に文章が
 * 混ざることが多く、そのままだと KaTeX が失敗して生の LaTeX が露出するため。
 */
function splitProseMathRuns(formula: string): { type: 'math' | 'prose'; text: string }[] {
  type Atom = { text: string; kind: 'math' | 'prose' | 'flex' };
  const atoms: Atom[] = [];
  let i = 0;
  while (i < formula.length) {
    const textCmd = formula.slice(i).match(/^\\(?:text|mbox|fbox|boxed|mathrm|mathbf|mathit|mathsf|operatorname)\{/);
    if (textCmd) {
      let depth = 0;
      let j = i + textCmd[0].length - 1; // '{' の位置
      for (; j < formula.length; j++) {
        if (formula[j] === '{') depth++;
        else if (formula[j] === '}') {
          depth--;
          if (depth === 0) {
            j++;
            break;
          }
        }
      }
      atoms.push({ text: formula.slice(i, j), kind: 'math' });
      i = j;
      continue;
    }
    const ch = formula[i];
    if (JP_LETTER_RE.test(ch)) atoms.push({ text: ch, kind: 'prose' });
    else if (JP_PUNCT_CHARS.has(ch)) atoms.push({ text: ch, kind: 'flex' });
    else atoms.push({ text: ch, kind: 'math' });
    i++;
  }
  // 句読点などの flex は、前後どちらかの地の文ランに寄せる
  const kinds = atoms.map((a, idx) => {
    if (a.kind !== 'flex') return a.kind;
    for (let k = idx - 1; k >= 0; k--) {
      if (atoms[k].kind === 'prose') return 'prose';
      if (atoms[k].kind === 'math') break;
    }
    for (let k = idx + 1; k < atoms.length; k++) {
      if (atoms[k].kind === 'prose') return 'prose';
      if (atoms[k].kind === 'math') break;
    }
    return 'math';
  });
  const runs: { type: 'math' | 'prose'; text: string }[] = [];
  atoms.forEach((a, idx) => {
    const kind = kinds[idx] as 'math' | 'prose';
    const last = runs[runs.length - 1];
    if (last && last.type === kind) last.text += a.text;
    else runs.push({ type: kind, text: a.text });
  });
  return runs;
}

/** 地の文が混ざった数式を、数式ランは KaTeX・地の文ランはテキストで混ぜて描く */
function renderMixedFormula(formula: string, keyPrefix: string): React.ReactNode {
  const runs = splitProseMathRuns(formula);
  return (
    <span key={keyPrefix} className="inline">
      {runs.map((run, ri) => {
        if (run.type === 'prose') {
          return <span key={ri}>{cleanProseText(run.text)}</span>;
        }
        if (!run.text.trim() || /^[\s{}()\[\]]+$/.test(run.text)) {
          // 括弧・ブレースだけの断片（例: \sqrt{[ (し) ]} の末尾 ") ]}"）は
          // 数式として描くと必ずエラーになるため、文字として表示する
          return <span key={ri}>{run.text}</span>;
        }
        return (
          <span
            key={ri}
            className="inline text-slate-950 font-medium px-0.5"
            dangerouslySetInnerHTML={{ __html: renderMathHTML(run.text, false) }}
          />
        );
      })}
    </span>
  );
}

/**
 * Formats line text to replace inline LaTeX ($math$), math environments, and `code` with math prioritized first.
 * Cleans bold symbols (**) from plain text sections.
 */
export function renderBoldAndMathInline(text: string, searchTokens?: string[]): React.ReactNode[] {
  if (!text) return [];

  // Match display math ($$...$$), inline math ($...$), and inline code (`...`)
  // $$...$ （開始だけ $$ で閉じが単独 $ の誤記パターン）もインライン数式として拾う
  const inlineMathOrCodeRegex = /(\$\$[\s\S]+?\$\$|\$\$[^$\n]+\$|\$[^$\n]+\$|`[^`]+`)/g;
  const parts = text.split(inlineMathOrCodeRegex);

  return parts.map((part, index) => {
    if (!part) return null;

    // 1. Display LaTeX Math ($$...$$)
    if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
      const formula = part.slice(2, -2).trim();
      if (isProseContaminated(formula)) {
        return renderMixedFormula(formula, `math-mixed-${index}`);
      }
      const html = renderMathHTML(formula, true);
      return (
        <span
          key={`math-disp-${index}`}
          className="my-2 block text-center text-slate-950 font-semibold px-1 overflow-x-auto"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // 2a. 誤記パターン（$$...$ : 開始だけ $$ で閉じが単独 $）はインライン数式として描く。
    // 先頭の余分な $ を地の文に残さず、式本体だけを KaTeX 化する。
    if (part.startsWith('$$') && part.endsWith('$') && !part.endsWith('$$') && part.length >= 4) {
      const typoFormula = part.slice(2, -1).trim();
      if (typoFormula) {
        if (isProseContaminated(typoFormula)) {
          return renderMixedFormula(typoFormula, `math-mixed-${index}`);
        }
        const html = renderMathHTML(typoFormula, false);
        return (
          <span
            key={`math-${index}`}
            className="inline text-slate-950 font-medium px-0.5"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      }
    }

    // 2. Inline LaTeX Math ($...$) — always render inline, never inject display: block elements
    if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
      const formula = part.slice(1, -1);
      if (isProseContaminated(formula)) {
        return renderMixedFormula(formula, `math-mixed-${index}`);
      }
      const html = renderMathHTML(formula, false);
      return (
        <span
          key={`math-${index}`}
          className="inline text-slate-950 font-medium px-0.5"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }

    // 3. Inline Code (`...`)
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={`code-${index}`}
          className="font-mono bg-slate-100 text-slate-800 px-1 py-0.5 rounded text-[0.85em] mx-0.5 font-sans"
        >
          {part.slice(1, -1)}
        </code>
      );
    }

    // 5. Plain Text String — clean raw markdown symbols
    const cleanedText = cleanProseText(part);
    if (!searchTokens || !searchTokens.length) {
      return cleanedText;
    }

    const validTokens = searchTokens.filter(t => t.trim().length > 0);
    if (!validTokens.length) {
      return cleanedText;
    }

    const escaped = validTokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const pattern = new RegExp(`(${escaped})`, 'gi');
    const subParts = cleanedText.split(pattern);

    return (
      <span key={`text-wrap-${index}`}>
        {subParts.map((sub, sIdx) => {
          const isMatch = validTokens.some(t => t.toLowerCase() === sub.normalize('NFKC').toLowerCase());
          return isMatch ? (
            <mark key={sIdx} className="bg-amber-200 text-amber-950 font-bold px-0.5 rounded">
              {sub}
            </mark>
          ) : (
            <span key={sIdx}>{sub}</span>
          );
        })}
      </span>
    );
  });
}

interface MarkdownSection {
  header: string | null;
  lines: string[];
}

const MATH_TEXT_CMD_STRIP_RE = /\\(?:text|mbox|fbox|boxed|mathrm|mathbf|mathit|mathsf|operatorname)\{[^}]*\}/g;

/**
 * ディスプレイ数式ブロックへの「地の文混入」判定。
 * \text{...} / \mbox{...} の中身は正規の数式内テキストなので除外し、それ以外の
 * 日本語や $ が混ざっていたら数式ではなく地の文とみなす。
 * AI 生成テキストには $$...$（閉じ $ が単独）の誤記や、閉じ $$ の欠落があり、
 * そういう行をディスプレイ数式の開始と誤認すると、後続の地の文や次の数式まで
 * 飲み込んで「生の LaTeX がそのまま表示される」崩れになるため、その防止に使う。
 */
function isProseContaminated(fragment: string): boolean {
  const stripped = fragment.replace(MATH_TEXT_CMD_STRIP_RE, '');
  return stripped.includes('$') || /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(stripped);
}

/**
 * Extracts a complete LaTeX display math block starting at startIndex.
 * Supports $$...$$ (including trailing characters after closing $$), \begin{env}...\end{env}, and \left\{...\right.
 * Strictly avoids eating markdown headings, lists, or unclosed content to protect document text.
 */
function extractMathBlock(
  lines: string[],
  startIndex: number
): { formula: string; endIndex: number; trailingText?: string } | null {
  const firstLine = lines[startIndex];
  const trimmedFirst = firstLine.trim();

  // Helper: Detect markdown structural breaks that should NEVER be swallowed into a math formula
  const isMarkdownBreak = (text: string): boolean => {
    // ただし行頭がリスト記号でも、LaTeXコマンドを含む行は数式の継続行とみなす
    // （例: aligned の本体が "- L \log(...)" とマイナスから始まるケース。
    //   数式ブロックの走査中に限れば、\ を含む行は箇条書きより数式である
    //   可能性が圧倒的に高い）
    if (/^(-\s|\*\s)/.test(text) && text.includes('\\')) {
      return false;
    }
    return (
      text.startsWith('## ') ||
      text.startsWith('### ') ||
      text.startsWith('#### ') ||
      text === '---' ||
      text.startsWith('> ') ||
      /^(・|-\s|\*\s|\d+\.\s)/.test(text)
    );
  };

  // Case 1: Starts with $$
  if (trimmedFirst.startsWith('$$')) {
    const restFirst = trimmedFirst.slice(2);
    const closingIdxInFirst = restFirst.indexOf('$$');

    // 1a. Single-line display math (has closing $$ on the same line, with or without trailing text like $$x = 1$$！)
    if (closingIdxInFirst !== -1) {
      const formula = restFirst.slice(0, closingIdxInFirst).trim();
      const trailing = restFirst.slice(closingIdxInFirst + 2).trim();
      return {
        formula,
        endIndex: startIndex,
        trailingText: trailing.length > 0 ? trailing : undefined,
      };
    }

    // 1a'. 開始行自体に地の文が混ざっている場合（例: $$\beta$ と $w$ が… のような
    // 閉じ $ の誤記、または $$ の直後に文章が続く行）はディスプレイ数式ではない
    if (isProseContaminated(restFirst)) {
      return null;
    }

    // 1b. Multi-line display math block
    const formulaLines: string[] = [];
    const afterOpening = restFirst.trim();
    if (afterOpening.length > 0) formulaLines.push(afterOpening);

    let i = startIndex + 1;
    const maxLookahead = Math.min(lines.length, startIndex + 60);
    while (i < maxLookahead) {
      const line = lines[i];
      const trimmed = line.trim();

      // 見出し・リスト等の構造行が途中に来たら、そこまでの数式行だけでブロックを
      // 確定する（全体を段落に落として後続の $$ 対に飲み込ませるより、
      // 数式と見出しがそれぞれ表示される方が読みやすい）
      if (isMarkdownBreak(trimmed)) {
        if (formulaLines.length > 0) {
          return { formula: formulaLines.join('\n'), endIndex: i - 1 };
        }
        return null;
      }

      const closingIdx = trimmed.indexOf('$$');
      if (closingIdx !== -1) {
        const beforeClosing = trimmed.slice(0, closingIdx).trim();
        const afterClosing = trimmed.slice(closingIdx + 2).trim();
        // 閉じ行の数式側に地の文が混ざっていたら、ここは式の終わりではない
        if (isProseContaminated(beforeClosing)) {
          break;
        }
        if (beforeClosing.length > 0) formulaLines.push(beforeClosing);
        return {
          formula: formulaLines.join('\n'),
          endIndex: i,
          trailingText: afterClosing.length > 0 ? afterClosing : undefined,
        };
      }

      // 地の文が来たら飲み込まず、そこまでに集まった数式行だけで確定する
      if (isProseContaminated(line)) {
        break;
      }
      formulaLines.push(line);
      i++;
    }
    // 閉じ $$ が見つからなかった場合でも、集まった行がすべて数式らしい場合のみ
    // ディスプレイ数式として扱う（地の文しか集まらなかったら通常の段落に任せる）
    if (formulaLines.length > 0) {
      return {
        formula: formulaLines.join('\n'),
        endIndex: i - 1,
      };
    }
    return null;
  }

  // Case 2: Starts with \begin{env} (e.g. \begin{cases}, \begin{aligned})
  const beginMatch = trimmedFirst.match(/^\\begin\{([^}]+)\}/);
  if (beginMatch) {
    const envName = beginMatch[1];
    const endToken = `\\end{${envName}}`;
    const firstEndIdx = trimmedFirst.indexOf(endToken);
    if (firstEndIdx !== -1) {
      const formula = trimmedFirst.slice(0, firstEndIdx + endToken.length);
      const trailing = trimmedFirst.slice(firstEndIdx + endToken.length).trim();
      return {
        formula,
        endIndex: startIndex,
        trailingText: trailing.length > 0 ? trailing : undefined,
      };
    }

    const formulaLines: string[] = [trimmedFirst];
    let i = startIndex + 1;
    const maxLookahead = Math.min(lines.length, startIndex + 60);
    while (i < maxLookahead) {
      const line = lines[i];
      const trimmed = line.trim();
      if (isMarkdownBreak(trimmed)) {
        // 内容行が1行以上集まっていれば、そこまでの部分環境として確定する
        // （\end の欠落は renderMathHTML 側の修復で補う）
        if (formulaLines.length > 1) {
          return { formula: formulaLines.join('\n'), endIndex: i - 1 };
        }
        return null;
      }
      const endIdx = line.indexOf(endToken);
      if (endIdx !== -1) {
        formulaLines.push(line.slice(0, endIdx + endToken.length));
        const trailing = line.slice(endIdx + endToken.length).trim();
        return {
          formula: formulaLines.join('\n'),
          endIndex: i,
          trailingText: trailing.length > 0 ? trailing : undefined,
        };
      }
      formulaLines.push(line);
      i++;
    }
    return null;
  }

  // Case 3: Starts with \left\{
  if (trimmedFirst.startsWith('\\left\\{')) {
    const formulaLines: string[] = [trimmedFirst];
    if (trimmedFirst.includes('\\right.') || trimmedFirst.includes('\\right\\}')) {
      return { formula: trimmedFirst, endIndex: startIndex };
    }

    let i = startIndex + 1;
    const maxLookahead = Math.min(lines.length, startIndex + 40);
    while (i < maxLookahead) {
      const line = lines[i];
      const trimmed = line.trim();
      if (isMarkdownBreak(trimmed)) {
        return null;
      }
      formulaLines.push(line);
      if (line.includes('\\right.') || line.includes('\\right\\}')) {
        return { formula: formulaLines.join('\n'), endIndex: i };
      }
      i++;
    }
    return null;
  }

  return null;
}

/**
 * 表の1行をセルに分割する。数式（$...$ / $$...$$）の中にある | （絶対値など）
 * では分割しない。素朴に split('|') すると $|\vec{a}|$ のようなセルが
 * バラバラになり、生の LaTeX が露出するため。
 */
function splitTableRowCells(row: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inMath = false;
  for (let i = 0; i < row.length; i++) {
    const ch = row[i];
    if (ch === '$') {
      if (row[i + 1] === '$') {
        current += '$$';
        inMath = !inMath;
        i++;
        continue;
      }
      inMath = !inMath;
      current += ch;
      continue;
    }
    if (ch === '|' && !inMath) {
      cells.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current);
  return cells.slice(1, -1).map((cell) => cell.trim());
}

/**
 * Custom renderer for markdown lines matching section headers (### 1., ### 3.).
 * Supports multi-line LaTeX math blocks, standard Markdown blockquotes (> ...),
 * lists, and paragraph structure preservation.
 */
export function renderSectionLines(
  lines: string[],
  options: { isInsideQuote?: boolean } = {}
): React.ReactNode[] {
  const renderedElements: React.ReactNode[] = [];
  const { isInsideQuote = false } = options;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 1. Skip empty lines
    if (trimmed.length === 0) {
      i++;
      continue;
    }

    // 1.5. Fenced Code Block (``` ... ```) - Critical for code, Mermaid, ASCII diagrams & flowcharts
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      const lang = trimmed.slice(3).trim();
      const codeStartIndex = i;
      i++;
      while (i < lines.length) {
        const cur = lines[i];
        if (cur.trim().startsWith('```')) {
          i++;
          break;
        }
        codeLines.push(cur);
        i++;
      }
      const codeText = codeLines.join('\n');
      // ```svg ブロックは図として描画する（許可タグだけに安全化。描けない形はコード表示へ落とす）
      if (lang.toLowerCase() === 'svg') {
        const svgHtml = sanitizeSvgFigure(codeText);
        if (svgHtml) {
          renderedElements.push(
            <div
              key={`svg-figure-${codeStartIndex}`}
              data-testid="svg-figure"
              className="my-3.5 mx-auto w-full max-w-[560px] rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-5 shadow-2xs overflow-hidden"
              dangerouslySetInnerHTML={{ __html: svgHtml }}
            />
          );
          continue;
        }
      }
      const isDiagramLang = ['mermaid', 'diagram', 'flowchart', 'ascii', 'chart'].includes(lang.toLowerCase());
      // 罫線・矢印を多く含むフェンスブロックは「決定木・図解」として扱い、
      // ダークなコード表示ではなく明るい図解スタイル＋大きめフォントで読ませる
      const diagramLineCount = codeLines.filter((l) => /[┌┐└┘├┤┬┴┼─━│┃▼▲]/.test(l)).length;
      const looksLikeDiagram = diagramLineCount >= 2;
      const isDiagram = isDiagramLang || looksLikeDiagram;
      renderedElements.push(
        <div
          key={`code-block-${codeStartIndex}`}
          className={`my-3.5 rounded-2xl border ${
            isDiagram ? 'border-indigo-200 bg-indigo-50/40 text-slate-900' : 'border-slate-800 bg-slate-950 text-slate-100'
          } p-3.5 sm:p-5 shadow-2xs overflow-x-auto custom-scrollbar`}
        >
          {(lang || looksLikeDiagram) && (
            <div className={`text-[10px] font-mono font-bold mb-2 uppercase tracking-wider select-none ${
              isDiagram ? 'text-indigo-700' : 'text-slate-500'
            }`}>
              {isDiagramLang ? `🗺️ ${lang}` : looksLikeDiagram ? '🗺️ 決定木・図解' : lang}
            </div>
          )}
          <pre className="font-mono text-[13px] sm:text-[15px] leading-[1.8] whitespace-pre select-text min-w-max">
            {isDiagram ? renderDiagramLines(codeLines) : <code>{codeText}</code>}
          </pre>
        </div>
      );
      continue;
    }

    // 1.6. Unfenced ASCII Diagram / Flowchart Detection
    // Checks for box-drawing characters (┌, ┐, └, ┘, │, ─, etc.) or tree/flow arrows (├──, [A] ──> [B])
    const isBoxCharLine = (str: string) => /[┌┐└┘├┤┬┴┼─━│┃┏┓┗┛╭╮╯╰═║╔╗╚╝]/.test(str);
    const isTreeOrArrowLine = (str: string) =>
      /^(├──|└──|\|--|\\--)/.test(str.trim()) ||
      /(\[.*?\]|\(.*?\))\s*(──>|-->|->|==>|→|⇒)\s*(\[.*?\]|\(.*?\))/.test(str) ||
      /^\s*[│┃|]\s*$/.test(str) ||
      /^\s*[▼▲↓↑]\s*$/.test(str) ||
      /^\s*[│┃|]\s*[▼▲↓↑]\s*$/.test(str);

    if (isBoxCharLine(line) || isTreeOrArrowLine(line)) {
      // Lookahead: Confirm it forms a contiguous diagram block of at least 2 lines or a clear diagram box
      const diagramLines: string[] = [line];
      let j = i + 1;
      while (j < lines.length) {
        const nextLine = lines[j];
        const nextTrimmed = nextLine.trim();
        if (nextTrimmed.length === 0) {
          // Allow single blank line inside diagram
          if (j + 1 < lines.length && (isBoxCharLine(lines[j + 1]) || isTreeOrArrowLine(lines[j + 1]))) {
            diagramLines.push(nextLine);
            j++;
            continue;
          }
          break;
        }
        if (
          nextTrimmed.startsWith('## ') ||
          nextTrimmed.startsWith('### ') ||
          nextTrimmed.startsWith('#### ') ||
          nextTrimmed.startsWith('$$') ||
          nextTrimmed.startsWith('```') ||
          nextTrimmed === '---'
        ) {
          break;
        }
        if (isBoxCharLine(nextLine) || isTreeOrArrowLine(nextLine) || /^\s+/.test(nextLine)) {
          diagramLines.push(nextLine);
          j++;
        } else {
          break;
        }
      }

      if (diagramLines.length >= 2 || (isBoxCharLine(line) && line.includes('─'))) {
        renderedElements.push(
          <div
            key={`diagram-${i}`}
            className="my-3.5 overflow-x-auto rounded-2xl border border-slate-300/80 bg-slate-50/95 p-3.5 sm:p-5 shadow-2xs custom-scrollbar"
          >
            <div className="text-[11px] font-extrabold text-slate-600 mb-2 flex items-center gap-1.5 select-none border-b border-slate-200/80 pb-1.5">
              <span>🗺️ 見取り図・思考フローチャート</span>
              <span className="text-[10px] text-slate-500 font-normal">（横スクロール可能・拡大縮小なしで表示）</span>
            </div>
            <pre className="font-mono text-[13px] sm:text-[15px] leading-[1.8] text-slate-900 whitespace-pre select-text min-w-max">
              {renderDiagramLines(diagramLines)}
            </pre>
          </div>
        );
        i = j;
        continue;
      }
    }

    // 1.7. Markdown Table (| ... |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length >= 2) {
      const tableLines: string[] = [];
      const tableStartIndex = i;
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (curTrim.startsWith('|') && curTrim.endsWith('|')) {
          tableLines.push(curTrim);
          i++;
        } else {
          break;
        }
      }

      if (tableLines.length >= 2) {
        const rows = tableLines.map((row) => splitTableRowCells(row));
        const headerRow = rows[0];
        const isSeparator = (r: string[]) => r.every((c) => /^:?-+:?$/.test(c));
        const bodyRows = rows.slice(1).filter((r) => !isSeparator(r));

        renderedElements.push(
          <div key={`table-${tableStartIndex}`} className="my-3.5 overflow-x-auto rounded-xl border border-slate-200 shadow-2xs custom-scrollbar">
            <table className="min-w-full divide-y divide-slate-200 text-xs sm:text-sm font-sans">
              <thead className="bg-slate-50">
                <tr>
                  {headerRow.map((h, hIdx) => (
                    <th key={hIdx} className="px-3.5 py-2 text-left font-extrabold text-slate-800">
                      {renderBoldAndMathInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {bodyRows.map((bRow, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/60">
                    {bRow.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3.5 py-2 text-slate-700 whitespace-nowrap">
                        {renderBoldAndMathInline(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }
    }

    // 2. Blockquote lines (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      const quoteStartIndex = i;
      while (i < lines.length) {
        const cur = lines[i];
        const curTrim = cur.trim();
        if (curTrim.startsWith('>')) {
          quoteLines.push(cur);
          i++;
        } else if (curTrim === '' && i + 1 < lines.length && lines[i + 1].trim().startsWith('>')) {
          quoteLines.push('>');
          i++;
        } else {
          break;
        }
      }

      // Strip leading > prefix
      const rawInnerLines = quoteLines.map((q) => {
        const t = q.trim();
        if (t === '>') return '';
        const match = q.match(/^\s*>\s?(.*)$/);
        return match ? match[1] : q;
      });
      // 抽出時に箇条書きが割れて保存された引用も、表示時に直す
      const innerLines = normalizeQuoteLines(rawInnerLines);

      renderedElements.push(
        <blockquote
          key={`quote-${quoteStartIndex}`}
          className="md-quote-box border-l-4 border-indigo-500/80 bg-indigo-50/40 rounded-r-xl p-3.5 sm:p-4 my-3 text-slate-800 space-y-2.5 shadow-2xs font-sans"
        >
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700/80 flex items-center gap-1.5 mb-1 select-none">
            <Quote className="w-3 h-3 text-indigo-600 shrink-0" />
            <span>引用・着眼ポイント</span>
          </div>
          <div className="space-y-1.5">
            {renderSectionLines(innerLines, { isInsideQuote: true })}
          </div>
        </blockquote>
      );
      continue;
    }

    // 3. LaTeX Display Math Block ($$, \begin{...}, \left\{)
    if (
      trimmed.startsWith('$$') ||
      trimmed.startsWith('\\begin{') ||
      trimmed.startsWith('\\left\\{')
    ) {
      const mathBlock = extractMathBlock(lines, i);
      if (!mathBlock && trimmed === '$$') {
        // 対応する閉じが無く数式として成立しなかった単独の $$ 行は、
        // 生の「$$」として表示せず読み飛ばす
        i++;
        continue;
      }
      if (mathBlock) {
        const { formula, endIndex, trailingText } = mathBlock;
        const html = renderMathHTML(formula, true);
        const cardStyle = isInsideQuote
          ? 'bg-white/95 border border-indigo-200/90 text-slate-950'
          : 'bg-slate-50/90 border border-slate-300/80 text-slate-950';

        renderedElements.push(
          <div
            key={`math-block-${i}`}
            className={`my-3.5 p-3.5 sm:p-5 ${cardStyle} rounded-2xl flex items-center justify-center overflow-x-auto shadow-2xs font-sans text-sm sm:text-base leading-normal`}
          >
            <span dangerouslySetInnerHTML={{ __html: html }} />
            {trailingText && (
              <span className="ml-1 text-slate-800 font-sans shrink-0">
                {renderBoldAndMathInline(trailingText)}
              </span>
            )}
          </div>
        );
        i = Math.max(i + 1, endIndex + 1);
        continue;
      }
    }

    // 4. Horizontal rule
    if (trimmed === '---') {
      renderedElements.push(<hr key={`hr-${i}`} className="my-4 border-slate-200" />);
      i++;
      continue;
    }

    // 5. Headings
    if (trimmed.startsWith('## ')) {
      const content = trimmed.slice(2).trim();
      renderedElements.push(
        <h3
          key={`h2-${i}`}
          className="text-base md:text-lg font-extrabold text-blue-900 mt-5 mb-2.5 font-sans"
        >
          {renderBoldAndMathInline(content)}
        </h3>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('### ')) {
      const content = trimmed.slice(3).trim();
      renderedElements.push(
        <h4
          key={`h3-${i}`}
          className="text-sm md:text-base font-bold text-slate-800 mt-4 mb-2 font-sans"
        >
          <span className="w-1.5 h-3.5 rounded-full bg-blue-600 inline-block align-middle mr-1.5" />
          {renderBoldAndMathInline(content)}
        </h4>
      );
      i++;
      continue;
    }

    if (trimmed.startsWith('#### ')) {
      const content = trimmed.slice(4).trim();
      const isWarning =
        content.includes('悪手') ||
        content.includes('警告') ||
        content.includes('詰み') ||
        content.includes('注意') ||
        content.includes('トラップ');
      renderedElements.push(
        <h5
          key={`h4-${i}`}
          className={`text-sm md:text-base font-extrabold mt-3.5 mb-1.5 font-sans ${
            isWarning ? 'text-rose-700' : 'text-slate-800'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${isWarning ? 'bg-rose-500' : 'bg-blue-600'} inline-block align-middle mr-1.5`}
          />
          {renderBoldAndMathInline(content)}
        </h5>
      );
      i++;
      continue;
    }

    // 6. List items（インデントによる入れ子表示に対応）
    if (
      trimmed.startsWith('・') ||
      trimmed.startsWith('- ') ||
      trimmed.startsWith('* ') ||
      /^\d+\.\s/.test(trimmed)
    ) {
      interface RawListItem {
        marker: string;
        text: string;
        idx: number;
        level: number;
      }
      const rawItems: RawListItem[] = [];
      while (i < lines.length) {
        const rawLine = lines[i];
        const cur = rawLine.trim();
        const isBullet = cur.startsWith('・') || cur.startsWith('- ') || cur.startsWith('* ');
        const numMatch = !isBullet ? cur.match(/^(\d+\.)\s*(.*)$/) : null;
        if (!isBullet && !numMatch) break;
        // インデント幅から階層レベルを算出（半角スペース2つ=1レベル / タブ=4幅 / 全角スペース=2幅）
        let width = 0;
        for (const ch of rawLine) {
          if (ch === ' ') width += 1;
          else if (ch === '\t') width += 4;
          else if (ch === '　') width += 2;
          else break;
        }
        const level = Math.min(5, Math.floor(width / 2));
        if (isBullet) {
          const clean = cur.replace(/^(・|-\s|\*\s)/, '');
          rawItems.push({ marker: cur.startsWith('・') ? '・' : '• ', text: clean, idx: i, level });
        } else if (numMatch) {
          rawItems.push({ marker: numMatch[1], text: numMatch[2], idx: i, level });
        }
        i++;
      }

      if (rawItems.length > 0) {
        // 先頭項目をレベル0として正規化し、ツリー構造に組み立てる
        const base = rawItems[0].level;
        interface ListNode extends RawListItem {
          children: ListNode[];
        }
        const roots: ListNode[] = [];
        const stack: ListNode[] = [];
        for (const item of rawItems) {
          const node: ListNode = { ...item, level: Math.max(0, item.level - base), children: [] };
          while (stack.length > 0 && stack[stack.length - 1].level >= node.level) stack.pop();
          if (stack.length === 0) roots.push(node);
          else stack[stack.length - 1].children.push(node);
          stack.push(node);
        }
        const renderNodes = (nodes: ListNode[], depth: number): React.ReactNode => (
          <ul
            key={`list-${nodes[0].idx}`}
            className={
              depth === 0
                ? 'my-2 space-y-1.5'
                : 'md-nested-list mt-1.5 space-y-1.5 ml-1.5 sm:ml-5 border-l border-slate-200/90 pl-1.5 sm:pl-3'
            }
          >
            {nodes.map((item) => (
              <li
                key={`li-${item.idx}`}
                className={`${depth === 0 ? 'ml-0 sm:ml-4 ' : ''}pl-1 text-slate-700 leading-relaxed list-none flex items-start gap-1.5 font-sans`}
              >
                <span className="text-blue-600 font-extrabold flex-shrink-0 select-none">
                  {item.marker}
                </span>
                <div className="flex-1">
                  {renderBoldAndMathInline(item.text)}
                  {item.children.length > 0 && renderNodes(item.children, depth + 1)}
                </div>
              </li>
            ))}
          </ul>
        );
        renderedElements.push(
          <React.Fragment key={`listwrap-${rawItems[0].idx}`}>{renderNodes(roots, 0)}</React.Fragment>
        );
        continue;
      }
    }

    // 7. Regular paragraph lines: group contiguous lines together to preserve paragraphs
    const paraLines: string[] = [];
    const paraStartIndex = i;
    while (i < lines.length) {
      const cur = lines[i];
      const curTrim = cur.trim();
      if (curTrim.length === 0) {
        break;
      }
      // Only break before a new line if i > paraStartIndex;
      // if i === paraStartIndex, we MUST consume at least this line to guarantee forward progress and prevent infinite loops!
      if (
        i > paraStartIndex &&
        (curTrim.startsWith('>') ||
          curTrim.startsWith('$$') ||
          curTrim.startsWith('\\begin{') ||
          curTrim.startsWith('\\left\\{') ||
          curTrim.startsWith('```') ||
          curTrim.startsWith('## ') ||
          curTrim.startsWith('### ') ||
          curTrim.startsWith('#### ') ||
          curTrim.startsWith('・') ||
          curTrim.startsWith('- ') ||
          curTrim.startsWith('* ') ||
          /^\d+\.\s/.test(curTrim) ||
          curTrim === '---')
      ) {
        break;
      }
      paraLines.push(curTrim);
      i++;
    }

    if (paraLines.length > 0) {
      const paraText = paraLines.join('\n');
      renderedElements.push(
        <p
          key={`para-${paraStartIndex}`}
          className="text-slate-700 leading-relaxed whitespace-pre-wrap my-1.5 first:mt-0 last:mb-0 w-full overflow-x-auto font-sans"
        >
          {renderBoldAndMathInline(paraText)}
        </p>
      );
    }
  }

  return renderedElements;
}

const MARKDOWN_CACHE_MAX_SIZE = 500;
const markdownRenderCache = new Map<string, React.ReactNode>();

/** 図解ブロック専用：行単位で $...$ を KaTeX 化して描画する（罫線の並びは保持） */
export function renderDiagramLines(lines: string[]): React.ReactNode {
  return lines.map((line, idx) => (
    <React.Fragment key={idx}>
      {idx > 0 ? '\n' : null}
      {renderBoldAndMathInline(line)}
    </React.Fragment>
  ));
}

export interface RenderMarkdownProps {
  text: string;
  className?: string;
  /**
   * If true, enables progressive rendering for long explanation text.
   * Immediately renders the first 3 sections, then mounts remaining sections
   * incrementally via requestIdleCallback/setTimeout or IntersectionObserver.
   */
  progressive?: boolean;
}

/**
 * Lazy-mounted section component for progressive mode.
 * Mounts when approaching viewport or after idle timeout, with an estimated height placeholder.
 */
const LazyMarkdownSection: React.FC<{
  section: MarkdownSection;
  sidx: number;
  renderSectionContent: (section: MarkdownSection, sidx: number) => React.ReactNode;
}> = memo(({ section, sidx, renderSectionContent }) => {
  const [isRendered, setIsRendered] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isRendered) return;

    // Use IntersectionObserver with generous margin (400px) so content is ready before scroll arrives
    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined' && containerRef.current) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[0]?.isIntersecting) {
            setIsRendered(true);
            observer?.disconnect();
          }
        },
        { rootMargin: '400px 0px 400px 0px' }
      );
      observer.observe(containerRef.current);
    }

    // Fallback: incremental background idle mount so even if not scrolled, everything settles smoothly
    const idleCallback = (window as any).requestIdleCallback || ((cb: () => void) => setTimeout(cb, 100 + sidx * 50));
    const idleHandle = idleCallback(() => {
      setIsRendered(true);
      observer?.disconnect();
    });

    return () => {
      observer?.disconnect();
      if ((window as any).cancelIdleCallback) {
        (window as any).cancelIdleCallback(idleHandle);
      } else {
        clearTimeout(idleHandle);
      }
    };
  }, [isRendered, sidx]);

  if (isRendered) {
    return <>{renderSectionContent(section, sidx)}</>;
  }

  // Placeholder with estimated height to minimize layout shifts
  const estimatedHeight = Math.min(600, Math.max(120, section.lines.length * 24));
  return (
    <div
      ref={containerRef}
      style={{ minHeight: `${estimatedHeight}px` }}
      className="my-3 rounded-xl border border-dashed border-slate-200/80 bg-slate-50/40 p-4 animate-pulse flex items-center justify-center text-xs text-slate-500 font-sans"
    >
      <span className="flex items-center gap-1.5 font-bold">
        <span className="w-2 h-2 rounded-full bg-slate-300 animate-ping inline-block" />
        <span>セクション描画準備中...</span>
      </span>
    </div>
  );
});

/**
 * Universal markdown renderer with full KaTeX math-rendering support.
 * Splits text into sections on "### " headers. Wraps "問題の再掲 (1.)" in a bg-blue box
 * and "突破口 (3.)" in a bg-amber box with vertical accent lines and p-4 padding.
 * Results are cached in memory for instant 0ms retrieval on problem switches.
 */
export const RenderMarkdown = memo(function RenderMarkdown({ 
  text, 
  className,
  progressive = false,
}: RenderMarkdownProps) {
  if (!text) return null;

  // Use fast hash key instead of retaining full text in memory
  const hashKey = `${className || ''}:${progressive ? 'P' : 'S'}:${fastStringHash(text)}`;
  const cached = markdownRenderCache.get(hashKey);
  if (cached !== undefined) {
    return cached;
  }

  // Pre-normalize LaTeX math delimiters (e.g. \[...\] to $$...$$, \(...\) to $...$)
  const normalizedText = normalizeMathDelimiters(text);

  // Split lines into sections by "### "
  const lines = normalizedText.split('\n');
  const sections: MarkdownSection[] = [];
  let currentSection: MarkdownSection = { header: null, lines: [] };

  lines.forEach((line) => {
    if (line.trim().startsWith('### ')) {
      if (currentSection.header !== null || currentSection.lines.length > 0) {
        sections.push(currentSection);
      }
      currentSection = { header: line.trim(), lines: [] };
    } else {
      currentSection.lines.push(line);
    }
  });
  if (currentSection.header !== null || currentSection.lines.length > 0) {
    sections.push(currentSection);
  }

  const renderSectionContent = (section: MarkdownSection, sidx: number) => {
    const isProblemReproduction =
      section.header?.includes('1.') ||
      section.header?.includes('問題の再掲') ||
      section.header?.includes('問題文');

    const isBreakthrough =
      section.header?.includes('2.') ||
      section.header?.includes('突破口') ||
      section.header?.includes('着眼点') ||
      section.header?.includes('💡');

    const isMonologue =
      section.header?.includes('3.') ||
      section.header?.includes('独り言') ||
      section.header?.includes('賢い人はどう考えるか') ||
      section.header?.includes('徹底解説') ||
      section.header?.includes('思考プロセス') ||
      section.header?.includes('🗣️');

    // 1. 問題の再掲 block: bg-blue-50/50, border-l-4 border-blue-600, p-4
    if (isProblemReproduction) {
      return (
        <div 
          key={sidx} 
          className="md-section-box bg-blue-50/50 border-l-4 border-blue-600 px-3 py-4 sm:p-4 rounded-r-xl border-y border-r border-blue-100/30 my-4 space-y-2 shadow-sm"
        >
          {section.header && (
            <h4 className="text-sm md:text-base font-extrabold text-blue-900 pb-1 border-b border-blue-100/60 font-sans uppercase tracking-wider">
              {renderBoldAndMathInline(section.header.replace(/^###\s*/, ''))}
            </h4>
          )}
          <div className="space-y-1">
            {renderSectionLines(section.lines)}
          </div>
        </div>
      );
    }

    // 2. 突破口ポイント & 独り言つき徹底解説 block: bg-amber-50/70, border-l-4 border-amber-500, p-4
    if (isBreakthrough || isMonologue) {
      return (
        <div 
          key={sidx} 
          className="md-section-box bg-amber-50/70 border-l-4 border-amber-500 px-3 py-4 sm:p-4 rounded-r-xl border-y border-r border-amber-100/30 my-4 space-y-2 shadow-sm"
        >
          {section.header && (
            <h4 className="text-sm md:text-base font-extrabold text-amber-900 pb-1 border-b border-amber-200/60 font-sans uppercase tracking-wider">
              {renderBoldAndMathInline(section.header.replace(/^###\s*/, ''))}
            </h4>
          )}
          <div className="space-y-1">
            {renderSectionLines(section.lines)}
          </div>
        </div>
      );
    }

    // Normal sections
    return (
      <div key={sidx} className={sidx === 0 && !section.header ? "mb-2.5 first:mt-0" : "my-3"}>
        {section.header && (
          <h4 className="text-base md:text-lg font-bold text-slate-900 mt-5 mb-2.5 border-b border-blue-50 pb-1 font-sans">
            <span className="w-1 px-1 h-4 rounded bg-blue-600 inline-block align-middle mr-2"></span>
            {renderBoldAndMathInline(section.header.replace(/^###\s*/, ''))}
          </h4>
        )}
        <div className="space-y-1">
          {renderSectionLines(section.lines)}
        </div>
      </div>
    );
  };

  const renderedSections = sections.map((section, sidx) => {
    // In progressive mode: first 3 sections (sidx < 3) render immediately.
    // Remaining sections are lazy-rendered via LazyMarkdownSection.
    if (progressive && sidx >= 3) {
      return (
        <LazyMarkdownSection
          key={`lazy-sec-${sidx}`}
          section={section}
          sidx={sidx}
          renderSectionContent={renderSectionContent}
        />
      );
    }

    return renderSectionContent(section, sidx);
  });

  const result = (
    <div className={`${className || "space-y-2 font-sans md:leading-relaxed text-sm md:text-base text-slate-800 w-full"}`}>
      {renderedSections}
    </div>
  );

  // Evict oldest if cache limit reached
  if (markdownRenderCache.size >= MARKDOWN_CACHE_MAX_SIZE) {
    const firstKey = markdownRenderCache.keys().next().value;
    if (firstKey) markdownRenderCache.delete(firstKey);
  }
  markdownRenderCache.set(hashKey, result);

  return result;
});
