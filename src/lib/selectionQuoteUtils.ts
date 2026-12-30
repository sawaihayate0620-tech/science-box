/**
 * Selection Quote Utility for extracting clean Markdown + LaTeX from DOM selections.
 * Accurately reconstructs mathematical expressions ($...$ and $$...$$) using data-latex attributes
 * and KaTeX annotations, preserving paragraph structure and complex multi-line display blocks.
 */

/**
 * Normalizes Markdown text while strictly preserving multi-line display math blocks ($$...$$)
 * and cleaning up spaces around inline math markers ($...$).
 */
export function cleanMarkdownWithMath(raw: string): string {
  if (!raw) return '';

  // Split by display math blocks ($$...$$) to protect LaTeX internals
  const mathBlockRegex = /(\$\$[\s\S]+?\$\$)/g;
  const segments = raw.split(mathBlockRegex);

  const cleanedSegments = segments.map((seg) => {
    if (seg.startsWith('$$') && seg.endsWith('$$') && seg.length >= 4) {
      // Display math block: preserve linebreaks (\begin{aligned}, \\, etc.)
      const innerFormula = seg.slice(2, -2).trim();
      return `\n\n$$\n${innerFormula}\n$$\n\n`;
    } else {
      // Normal markdown text: clean spaces and linebreaks, clean spaces hugging dollar signs
      return seg
        .replace(/\r\n/g, '\n')
        .replace(/[ \t]+/g, ' ')
        .replace(/\$ +/g, '$')
        .replace(/ +\$/g, '$');
    }
  });

  const joined = cleanedSegments
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return normalizeQuoteLines(joined.split('\n')).join('\n');
}

/**
 * 引用抽出で壊れた箇条書き行を直す。
 * 描画側のリストは「マーカーだけの span ＋ 本文の div」で出来ており、素朴に
 * テキスト化すると マーカーだけの行 / 二重マーカー行 / 本文だけの行 に割れる。
 * ここでは (1) 行頭の二重マーカーを1つに畳み、番号マーカーを優先し、
 * (2) マーカーだけの行は次の本文行と合体させ、(3) 末尾に浮いたマーカー行は捨てる。
 * 意図的な本文（単独マーカー＋本文が同じ行にあるもの）には触れない。
 */
function fixInlineMarker(line: string): string {
  let out = line;
  // 「・ 1. 本文」→「1. 本文」（番号が本物のマーカー）
  out = out.replace(/^(\s*)[・•·]\s+(\d+\.)\s*/, '$1$2 ');
  // 「・ • 本文」「• • 本文」「・ ・ 本文」→「・ 本文」
  out = out.replace(/^(\s*)[・•·]\s+[・•·]\s+/, '$1・ ');
  // 先頭の「• 」はアプリの箇条書き記法「・ 」に寄せる（描画側は • を箇条書きと認識しない）
  out = out.replace(/^(\s*)•\s+/, '$1・ ');
  return out;
}

function parseMarkerOnly(line: string): { number?: string } | null {
  const t = line.trim();
  if (/^[・•·]$/.test(t)) return {};
  if (/^[・•·]\s+[・•·]$/.test(t)) return {};
  const withNum = t.match(/^[・•·]\s+(\d+\.)$/);
  if (withNum) return { number: withNum[1] };
  if (/^\d+\.$/.test(t)) return { number: t };
  return null;
}

export function normalizeQuoteLines(input: string[]): string[] {
  const lines = input.map((l) => fixInlineMarker(l.replace(/\s+$/, '')));
  const out: string[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const markerOnly = parseMarkerOnly(line);
    if (markerOnly) {
      let j = i + 1;
      while (j < lines.length && lines[j].trim() === '') j++;
      if (j >= lines.length) {
        // 末尾に浮いたマーカーだけの行は捨てる
        i = j;
        continue;
      }
      const nextTrim = lines[j].trim();
      const nextStartsMarker =
        /^[・•·]/.test(nextTrim) || /^\d+\.\s/.test(nextTrim) || /^[-*]\s/.test(nextTrim);
      if (nextStartsMarker) {
        // 次の行に既にマーカーがあるなら、浮いたマーカー行は捨てて次の行へ
        i = j;
        continue;
      }
      const marker = markerOnly.number ? markerOnly.number : '・';
      const indent = (line.match(/^\s*/) || [''])[0];
      out.push(`${indent}${marker} ${nextTrim}`);
      i = j + 1;
      continue;
    }
    out.push(line);
    i++;
  }
  return out;
}

/**
 * 既に崩れて保存された引用（> ブロック）を持つテキストを修復する。
 * > ブロックの中だけを対象に normalizeQuoteLines を適用し、
 * 壊れパターンが無ければ元のテキストをそのまま返す（無変更）。
 */
export function repairBrokenQuoteText(text: string): string {
  if (!text || !text.includes('>')) return text;
  const lines = text.split('\n');
  const out: string[] = [];
  let i = 0;
  let changed = false;
  while (i < lines.length) {
    if (/^\s*>/.test(lines[i])) {
      const inner: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        inner.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      const fixed = normalizeQuoteLines(inner);
      if (fixed.join('\n') !== inner.join('\n')) changed = true;
      out.push(...fixed.map((l) => (l.trim() === '' ? '>' : `> ${l}`)));
    } else {
      out.push(lines[i]);
      i++;
    }
  }
  return changed ? out.join('\n') : text;
}

/**
 * 描画側リスト（li）の直下にあるマーカー span を探し、正規化したマーカーを返す。
 * 番号マーカー（例: 1.）はそのまま、箇条書き記号（・/•）はアプリ記法の「・」に寄せる。
 * マーカー span が無い通常の li では null（呼び出し側で既定の「・」を使う）。
 */
function getListMarkerInfo(li: Element): { marker: string; span: Element } | null {
  for (const child of Array.from(li.children)) {
    if (child.tagName !== 'SPAN') continue;
    const t = (child.textContent || '').trim();
    if (/^\d+\.$/.test(t)) return { marker: t, span: child };
    if (/^[・•·]$/.test(t)) return { marker: '・', span: child };
  }
  return null;
}

/**
 * Traverses and converts cloned DOM fragment into pristine Markdown,
 * substituting KaTeX rendered nodes directly with their original LaTeX representation ($...$ or $$...$$).
 */
export function extractMarkdownFromClonedRange(container: HTMLElement): string {
  // 1. 選択範囲内に含まれる [data-latex] 要素を探し、それぞれ前後の文章を崩さず $式$ または $$式$$ に置換
  const mathElements = container.querySelectorAll('[data-latex]');
  mathElements.forEach((el) => {
    const raw = el.getAttribute('data-latex') || '';
    const isDisplay =
      el.getAttribute('data-display') === 'true' ||
      el.classList.contains('katex-display') ||
      el.closest('.katex-display') !== null;
    let formula = raw;
    try {
      formula = decodeURIComponent(raw);
    } catch (_) {}
    formula = formula.trim();

    // インライン数式なら $式$、別行立てなら $$式$$
    const replacement = isDisplay ? `\n\n$$\n${formula}\n$$\n\n` : `$${formula}$`;
    el.replaceWith(document.createTextNode(replacement));
  });

  // 2. KaTeXのannotation要素からのフォールバック（data-latexがない場合）
  const katexEls = container.querySelectorAll('.katex');
  katexEls.forEach((el) => {
    const annotation = el.querySelector('annotation');
    if (annotation && annotation.textContent) {
      const tex = annotation.textContent.trim();
      const isDisplay = el.closest('.katex-display') !== null;
      const replacement = isDisplay ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`;
      el.replaceWith(document.createTextNode(replacement));
    }
  });

  // 3. 残った KaTeX 内部要素（.katex-mathml等）を安全に削除
  const leftoverMath = container.querySelectorAll('.katex, .katex-mathml, .katex-html');
  leftoverMath.forEach((el) => el.remove());

  // 4. ブロック要素の改行・リストマーカーの構造化
  container.querySelectorAll('br').forEach((br) => {
    br.replaceWith(document.createTextNode('\n'));
  });

  container.querySelectorAll('li').forEach((li) => {
    // 描画側リストはマーカー span を別要素で持つため、そのままテキスト化すると
    // マーカーが二重になる。マーカー span を取り除き、正規化したマーカーを1つだけ付ける。
    const info = getListMarkerInfo(li);
    if (info) info.span.remove();
    li.prepend(document.createTextNode(`\n${info ? info.marker : '・'} `));
  });

  container.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    heading.prepend(document.createTextNode('\n\n### '));
    heading.append(document.createTextNode('\n\n'));
  });

  container.querySelectorAll('blockquote').forEach((bq) => {
    bq.prepend(document.createTextNode('\n\n> '));
    bq.append(document.createTextNode('\n\n'));
  });

  container.querySelectorAll('p').forEach((p) => {
    p.append(document.createTextNode('\n\n'));
  });

  // 5. テキスト全体を取得（日本語文章と $数式$ が自然に並んだテキストになる）
  const resultText = container.textContent || '';

  return cleanMarkdownWithMath(resultText);
}

/**
 * Formats multi-paragraph Markdown text (including multi-line LaTeX blocks)
 * into standard Markdown blockquote format (> ...), ensuring paragraph structure is preserved.
 */
export function formatAsMarkdownQuote(text: string): string {
  if (!text || text.trim().length === 0) return '';
  const rawLines = text.trim().split('\n');
  // 既に > が付いている場合は剥がしてから整え直す（二重引用と崩れの両方を防ぐ）
  const inner = rawLines.some((l) => /^\s*>/.test(l))
    ? rawLines.map((l) => l.replace(/^\s*>\s?/, ''))
    : rawLines;
  const normalized = normalizeQuoteLines(inner);
  return normalized
    .map((line) => {
      const trimmed = line.trim();
      return trimmed.length === 0 ? '>' : `> ${line}`;
    })
    .join('\n');
}

/**
 * Finds the [data-latex] math wrapper containing a node, if any.
 * A formula is atomic for quoting: partial selections inside it expand to the whole formula.
 */
function findMathWrapper(node: Node | null): HTMLElement | null {
  let el: Element | null =
    node == null ? null : node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  while (el) {
    if (el instanceof HTMLElement && el.hasAttribute('data-latex')) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function decodeLatex(el: HTMLElement): string {
  const raw = el.getAttribute('data-latex') || '';
  let formula = raw;
  try {
    formula = decodeURIComponent(raw);
  } catch (_) {}
  return formula.trim();
}

function isDisplayMathEl(el: HTMLElement): boolean {
  return (
    el.getAttribute('data-display') === 'true' ||
    el.classList.contains('katex-display') ||
    el.closest('.katex-display') !== null
  );
}

const QUOTE_BLOCK_TAGS = new Set([
  'P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'PRE', 'SECTION', 'ARTICLE', 'UL', 'OL', 'TABLE', 'TR',
]);

/**
 * Extracts Markdown from a live Range by walking the real DOM in document order
 * and intersecting each text node with the range.
 *
 * This intentionally avoids Range.cloneContents(): WebKit's fragment cloning of
 * ranges that start/end inside KaTeX subtrees drops leading content (the start of
 * the quote went missing on iPad/Safari), while per-node intersection behaves the
 * same across engines. Formulas ([data-latex]) are emitted once, atomically.
 */
export function extractMarkdownFromRange(inputRange: Range): string {
  const range = inputRange.cloneRange();

  // Expand boundaries that fall inside a formula to the formula's edges,
  // so a quote never starts or ends mid-formula.
  const startWrapper = findMathWrapper(range.startContainer);
  if (
    startWrapper &&
    (range.startContainer !== startWrapper || range.startOffset > 0) &&
    startWrapper.contains(range.startContainer)
  ) {
    try {
      range.setStartBefore(startWrapper);
    } catch (_) {}
  }
  const endWrapper = findMathWrapper(range.endContainer);
  if (
    endWrapper &&
    (range.endContainer !== endWrapper || range.endOffset < endWrapper.childNodes.length) &&
    endWrapper.contains(range.endContainer)
  ) {
    try {
      range.setEndAfter(endWrapper);
    } catch (_) {}
  }

  let rootEl: Element | null =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;
  if (!rootEl) return '';

  const pieces: string[] = [];
  const emittedMath = new Set<Element>();

  const emitMath = (el: HTMLElement) => {
    if (emittedMath.has(el)) return;
    emittedMath.add(el);
    const formula = decodeLatex(el);
    if (!formula) return;
    pieces.push(isDisplayMathEl(el) ? `\n\n$$\n${formula}\n$$\n\n` : `$${formula}$`);
  };

  const textSegment = (node: Text): string | null => {
    let intersects = false;
    try {
      intersects = range.intersectsNode(node);
    } catch (_) {
      intersects = true;
    }
    if (!intersects) return null;
    let start = 0;
    let end = node.data.length;
    if (range.startContainer === node) start = range.startOffset;
    if (range.endContainer === node) end = range.endOffset;
    if (end <= start) return null;
    return node.data.slice(start, end);
  };

  const walk = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const seg = textSegment(node as Text);
      if (seg) pieces.push(seg);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;

    // Whole formula: emit once and never descend into KaTeX internals.
    if (el.hasAttribute('data-latex')) {
      let intersects = false;
      try {
        intersects = range.intersectsNode(el);
      } catch (_) {
        intersects = true;
      }
      if (intersects) emitMath(el);
      return;
    }

    // KaTeX rendered without a data-latex wrapper (e.g. MathContainer):
    // recover the source from its annotation, then skip the subtree.
    if (el.classList.contains('katex')) {
      let intersects = false;
      try {
        intersects = range.intersectsNode(el);
      } catch (_) {
        intersects = true;
      }
      if (intersects) {
        const annotation = el.querySelector('annotation');
        const tex = annotation?.textContent?.trim();
        if (tex) {
          const isDisplay = el.closest('.katex-display') !== null;
          pieces.push(isDisplay ? `\n\n$$\n${tex}\n$$\n\n` : `$${tex}$`);
        }
      }
      return;
    }
    // Screen-reader-only MathML duplicates visible glyphs; never quote it raw.
    if (el.classList.contains('katex-mathml')) {
      return;
    }

    if (el.tagName === 'BR') {
      pieces.push('\n');
      return;
    }

    // リスト項目: 描画側は「マーカー span ＋ 本文 div」で出来ている。
    // マーカー span を本文として拾うと二重マーカーになり、本文 div を
    // ブロックとして扱うとマーカーと本文が別行に割れる。ここで一体として処理する。
    if (el.tagName === 'LI') {
      const info = getListMarkerInfo(el);
      pieces.push('\n\n');
      pieces.push(`${info ? info.marker : '・'} `);
      node.childNodes.forEach((child) => {
        if (info && child === info.span) return;
        walk(child);
      });
      pieces.push('\n\n');
      return;
    }

    // li 直下の本文 div はブロック扱いしない（マーカーと同じ行に本文を続ける）
    const isBlock =
      QUOTE_BLOCK_TAGS.has(el.tagName) &&
      !(el.tagName === 'DIV' && el.parentElement?.tagName === 'LI');
    if (isBlock) pieces.push('\n\n');
    if (/^H[1-6]$/.test(el.tagName)) pieces.push('### ');

    node.childNodes.forEach((child) => walk(child));

    if (isBlock) pieces.push('\n\n');
  };

  if (rootEl instanceof HTMLElement && rootEl.hasAttribute('data-latex')) {
    emitMath(rootEl);
  } else {
    walk(rootEl);
  }

  return cleanMarkdownWithMath(pieces.join(''));
}

export function getSelectedMarkdownWithMath(containerSelector?: string): { text: string; rect: DOMRect | null; problemId: string | null } {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
    return { text: '', rect: null, problemId: null };
  }

  const range = selection.getRangeAt(0);

  // Identify associated problem ID from surrounding container
  let associatedProblemId: string | null = null;
  let targetElement: Element | null = null;
  let node: Node | null = range.commonAncestorContainer;
  if (node.nodeType !== Node.ELEMENT_NODE) {
    node = node.parentElement;
  }
  if (node) {
    targetElement = node as Element;
    const cardEl = targetElement.closest('[data-problem-id]');
    if (cardEl) {
      associatedProblemId = cardEl.getAttribute('data-problem-id');
    }
  }

  if (containerSelector) {
    if (!targetElement || !targetElement.closest(containerSelector)) {
      return { text: '', rect: null, problemId: null };
    }
  }

  const rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    return { text: '', rect: null, problemId: null };
  }

  // Primary path: walk the live DOM (WebKit-safe). Fall back to the legacy
  // clone-based extraction only if the walk unexpectedly yields nothing.
  let cleaned = '';
  try {
    cleaned = extractMarkdownFromRange(range);
  } catch (_) {
    cleaned = '';
  }
  if (!cleaned) {
    const container = document.createElement('div');
    container.appendChild(range.cloneContents());
    cleaned = extractMarkdownFromClonedRange(container);
  }

  return { text: cleaned, rect, problemId: associatedProblemId };
}

/**
 * Robust clipboard copy helper with fallback for iframe sandboxes.
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) {
    console.warn('navigator.clipboard failed, using fallback:', err);
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const successful = document.execCommand('copy');
    document.body.removeChild(textarea);
    return successful;
  } catch (err) {
    console.error('Fallback copy error:', err);
    return false;
  }
}
