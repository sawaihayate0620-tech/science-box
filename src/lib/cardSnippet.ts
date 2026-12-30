/**
* 問題カードのプレビュー用スニペット生成（v247）。
*
* 以前は「先頭から140字（LaTeXソースの文字数）」で切っていたため、
* 早い位置に長い数式が来ると、その数式の手前で止まって1行で終わる
* カードと、文章が多くて3行出るカードが混在していた。
* 今は数式を見た目の長さ（描画後のおおよその文字数）で数え、
* 予算に収まらない長い数式は「…」で飛ばして続きの文章を出すことで、
* どのカードもだいたい同じ行数まで埋まるようにする。
*
* 保証（従来通り）:
* - 先頭の見出し（### 1. 問題の再掲 等）は落とす
* - 別行立ての数式（$$...$$, \[...\], \(...\), \begin{...}）はインラインに畳む
* - 数式を途中で切らない。閉じていない $ を出さない
* - 短い問題文はそのまま返す
*/

const snippetCache = new Map<string, string>();
const SNIPPET_CACHE_MAX = 1000;

/** これより見た目が長い数式は、プレビューには入れず飛ばす */
const MAX_FORMULA_VISIBLE = 56;
/** 飛ばした結果これ未満しか残らなければ、数式込みで作り直す */
const MIN_PREVIEW_VISIBLE = 40;

/** 平文の見た目の長さ（全角=1、半角=0.6） */
function textVisibleLength(text: string): number {
  let total = 0;
  for (const ch of text) {
    total += ch.charCodeAt(0) < 128 ? 0.6 : 1;
  }
  return total;
}

/**
* 数式トークン（$...$）の見た目の長さの概算。
* コマンド名や波括弧は描画されないので数えず、残った記号・文字を
* 半角相当（0.65）で数える。\frac{1}{2} は「12」→2、\sin は3、
* \alpha は1、\overrightarrow{\mathrm{AB}} は「AB」→2 のような具合。
*/
export function estimateMathVisibleLength(formula: string): number {
  let inner =
    formula.startsWith('$') && formula.endsWith('$') && formula.length >= 2
      ? formula.slice(1, -1)
      : formula;
  inner = inner.replace(/\\begin\{[^}]*\}|\\end\{[^}]*\}/g, '');
  const rowBreaks = (inner.match(/\\\\/g) || []).length;
  inner = inner.replace(/\\\\/g, ' ').replace(/&/g, ' ');
  // \mathrm{AB} や \frac{1} のような「コマンド{中身}」は中身だけ残す（入れ子は内側から）
  let prev = '';
  while (prev !== inner) {
    prev = inner;
    inner = inner.replace(/\\[a-zA-Z]+\{([^{}]*)\}/g, '$1');
  }
  // そのまま文字として描かれる関数名は名前の長さで数える
  inner = inner.replace(/\\(sin|cos|tan|log|lim|max|min|exp|det|gcd)/g, '$1');
  // 残りのコマンド（\alpha, \leq, \to 等）は記号1つ分
  inner = inner.replace(/\\[a-zA-Z]+/g, 'x');
  inner = inner.replace(/\\./g, 'x');
  inner = inner.replace(/[{}\^_\s]/g, '');
  if (!inner) return 0;
  let total = 0;
  for (const ch of inner) {
    total += ch.charCodeAt(0) < 128 ? 0.65 : 1;
  }
  return Math.max(1, Math.ceil(total) + rowBreaks * 18);
}

/** スニペット全体の見た目の長さ（テスト・計測用） */
export function snippetVisibleLength(snippet: string): number {
  const parts = snippet.split(/(\$[^$]+\$)/g);
  let total = 0;
  for (const part of parts) {
    if (!part) continue;
    if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
      total += estimateMathVisibleLength(part);
    } else {
      total += textVisibleLength(part);
    }
  }
  return Math.round(total);
}

export function getSafeMathSnippet(rawText?: string | null, maxLen = 140): string {
  if (!rawText) return '';
  const cacheKey = `${maxLen}::${rawText}`;
  const cached = snippetCache.get(cacheKey);
  if (cached !== undefined) return cached;

  // 1. 先頭の見出し・装飾を落とす
  let text = rawText
    .replace(/^(\s*#{1,6}\s*(?:(?:\d+\.?)?\s*(?:問題(?:の再掲|文)?|問\d*|【問題】|例題\d*)[^\n]*|\d+\.?)[^\n]*\n*)+/i, '')
    .replace(/^\s*#{1,6}\s+[^\n]*\n+/g, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/^\s*---\s*$/gm, '')
    .trim();

  if (!text) {
    text = rawText.trim();
  }

  // 2. 別行立ての数式をインラインに畳む
  text = text.replace(/＄/g, '$');
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`);
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`);
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`);
  text = text.replace(
    /(?<!\$)\s*(\\begin\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array|equation\*?|gather\*?)\}[\s\S]*?\\end\{(?:aligned|cases|matrix|pmatrix|bmatrix|vmatrix|array|equation\*?|gather\*?)\})\s*(?!\$)/g,
    (_m, envBlock) => `$${envBlock.replace(/\s+/g, ' ').trim()}$`
  );
  text = text.replace(/\r?\n+/g, ' ').replace(/\s+/g, ' ').trim();

  // 3. 見た目の長さで予算配分する。数式は途中で切らない。
  const parts = text.split(/(\$[^$]+\$)/g).filter((p) => p.length > 0);
  const partVisible = parts.map((part) =>
    part.startsWith('$') && part.endsWith('$') && part.length >= 2
      ? estimateMathVisibleLength(part)
      : textVisibleLength(part)
  );
  const totalVisible = partVisible.reduce((a, b) => a + b, 0);

  let result: string;
  if (totalVisible <= maxLen) {
    // 短い問題文（数式のソースが長くても見た目が短い場合を含む）はそのまま
    result = text;
  } else {
    result = buildSnippet(parts, partVisible, maxLen, false);
    if (snippetVisibleLength(result) < MIN_PREVIEW_VISIBLE) {
      // 数式ばかりで飛ばすと何も残らない問題は、数式込みで作り直す
      // （行数はカード側の line-clamp が抑える）
      result = buildSnippet(parts, partVisible, maxLen, true);
    }
  }

  // 4. 閉じていない $ を直す（数式トークン単位で入れる/飛ばすので通常は起きない。
  // 元文に単独の $ がある場合の保険）
  const dollarCount = (result.match(/\$/g) || []).length;
  if (dollarCount % 2 !== 0) {
    if (result.endsWith('…')) {
      result = result.slice(0, -1) + '$…';
    } else {
      result += '$';
    }
  }
  result = result.replace(/\$\$/g, '').replace(/……+/g, '…');

  if (snippetCache.size >= SNIPPET_CACHE_MAX) {
    const firstKey = snippetCache.keys().next().value;
    if (firstKey) snippetCache.delete(firstKey);
  }
  snippetCache.set(cacheKey, result);

  return result;
}

/**
* 予算（見た目の長さ）まで部品を詰める。
* includeLongFormulas=false: 収まらない数式は「…」で飛ばして続きを出す。
* ただし残り予算が小さい所で中くらいの数式に当たったら、そこで終える
* （末尾で飛ばして少しだけ足すより自然なため）。
* includeLongFormulas=true: 数式も順に入れる（数式ばかりの問題用）。
*/
function buildSnippet(
  parts: string[],
  partVisible: number[],
  maxLen: number,
  includeLongFormulas: boolean
): string {
  let accumulated = '';
  let used = 0;
  let truncated = false;

  const appendEllipsis = () => {
    if (!accumulated.endsWith('…')) {
      accumulated = accumulated.trimEnd() + '…';
      used += 1;
    }
  };

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    const visible = partVisible[i];
    const isMath = part.startsWith('$') && part.endsWith('$') && part.length >= 2;
    const remaining = maxLen - used;

    if (isMath) {
      if (!includeLongFormulas && visible > MAX_FORMULA_VISIBLE) {
        // 予算に収まっても、1つで何行も取る数式は飛ばして続きを出す
        appendEllipsis();
        truncated = true;
        continue;
      } else if (used + visible <= maxLen || includeLongFormulas) {
        accumulated += part;
        used += visible;
        if (used >= maxLen) {
          if (parts.slice(i + 1).some((p) => p.trim().length > 0)) truncated = true;
          break;
        }
      } else if (visible > MAX_FORMULA_VISIBLE || remaining >= 24) {
        // 長すぎて入らない数式は飛ばして、続きの文章で埋める
        appendEllipsis();
        truncated = true;
        continue;
      } else {
        truncated = true;
        break;
      }
    } else {
      if (visible <= remaining) {
        accumulated += part;
        used += visible;
      } else {
        // 平文は見た目の予算分だけ切る
        let slice = '';
        let sliceVisible = 0;
        for (const ch of part) {
          const w = ch.charCodeAt(0) < 128 ? 0.6 : 1;
          if (sliceVisible + w > remaining) break;
          slice += ch;
          sliceVisible += w;
        }
        accumulated += slice.trimEnd();
        used += sliceVisible;
        truncated = true;
        break;
      }
    }
  }

  if (truncated) appendEllipsis();
  return accumulated.trim();
}
