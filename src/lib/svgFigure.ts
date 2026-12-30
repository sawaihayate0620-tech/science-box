/**
 * 解説Markdown内の ```svg フェンスブロックを図として描画するための
 * 安全化（サニタイズ）。許可した図形タグと属性だけを組み立て直し、
 * script・イベントハンドラ・外部参照などは落とす。
 * ルートが <svg> 1つでないものは null を返し、呼び出し側は
 * 従来のコードブロック表示に落とす。
 */

const ALLOWED_TAGS = new Set([
  'svg',
  'g',
  'defs',
  'clippath',
  'marker',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'path',
  'text',
  'tspan',
]);

const ALLOWED_ATTRS = new Set([
  'viewbox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'transform',
  'fill',
  'stroke',
  'stroke-width',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'font-size',
  'font-family',
  'font-weight',
  'text-anchor',
  'dominant-baseline',
  'clip-path',
  'marker-start',
  'marker-mid',
  'marker-end',
  'markerwidth',
  'markerheight',
  'markerunits',
  'refx',
  'refy',
  'orient',
  'id',
  'role',
  'aria-label',
]);

const MAX_SVG_LENGTH = 200_000;

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, '&quot;');
}

function isSafeAttrValue(name: string, value: string): boolean {
  const v = value.trim();
  if (/[<>"'`]/.test(v)) return false;
  if (/javascript:|data:|expression\s*\(/i.test(v)) return false;
  if (name === 'clip-path' || name.startsWith('marker-')) {
    // 自文書内の参照だけ許可（外部URLの矢印・クリップは落とす）
    return /^url\(#[A-Za-z][\w-]*\)$/.test(v);
  }
  if (/url\s*\(/i.test(v)) return false;
  if (name === 'id') return /^[A-Za-z][\w-]*$/.test(v);
  return true;
}

interface ParsedTag {
  closing: boolean;
  selfClosing: boolean;
  name: string;
  attrs: Array<[string, string]>;
  raw: string;
}

function parseTag(raw: string): ParsedTag | null {
  const m = raw.match(/^<\s*(\/?)\s*([A-Za-z][\w:-]*)([\s\S]*?)(\/?)\s*>$/);
  if (!m) return null;
  const [, slash, name, attrText, selfSlash] = m;
  const attrs: Array<[string, string]> = [];
  const attrRe = /([A-Za-z_:][\w:.-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let am: RegExpExecArray | null;
  while ((am = attrRe.exec(attrText)) !== null) {
    const value = am[2] ?? am[3] ?? am[4] ?? '';
    attrs.push([am[1], value]);
  }
  return {
    closing: slash === '/',
    selfClosing: selfSlash === '/',
    name: name.toLowerCase(),
    attrs,
    raw,
  };
}

/**
 * ```svg ブロックの中身を安全なSVG文字列へ変換する。
 * 図として描けない形（svgルートが無い・複数ある・大きすぎる）は null。
 */
export function sanitizeSvgFigure(codeText: string): string | null {
  const source = codeText.trim();
  if (!source || source.length > MAX_SVG_LENGTH) return null;

  const tokens = source.match(/<[^>]*>|[^<]+/g);
  if (!tokens) return null;

  let out = '';
  let depth = 0;
  let rootSeen = false;
  let rootClosed = false;
  // 許可外タグの中身（script等）を捨てるための深さ
  let skipDepth = 0;

  for (const token of tokens) {
    if (!token.startsWith('<')) {
      if (skipDepth === 0 && depth > 0) {
        out += escapeText(decodeEntities(token));
      }
      continue;
    }
    // コメント・宣言・処理命令は落とす
    if (/^<!|^<\?/.test(token)) continue;

    const tag = parseTag(token);
    if (!tag) continue;

    if (skipDepth > 0) {
      if (!tag.closing && !tag.selfClosing) skipDepth++;
      else if (tag.closing) skipDepth--;
      continue;
    }

    if (!ALLOWED_TAGS.has(tag.name)) {
      if (!tag.closing && !tag.selfClosing) skipDepth = 1;
      continue;
    }

    if (tag.name === 'svg' && !tag.closing) {
      if (rootSeen) return null; // ルートは1つだけ
      rootSeen = true;
    }
    if (depth === 0 && tag.name !== 'svg') {
      // ルートの外にある図形タグは図にならない
      continue;
    }

    if (tag.closing) {
      if (depth === 0) continue;
      depth--;
      out += `</${tag.name === 'clippath' ? 'clipPath' : tag.name}>`;
      if (tag.name === 'svg' && depth === 0) rootClosed = true;
      continue;
    }

    const keptAttrs: string[] = [];
    for (const [rawName, rawValue] of tag.attrs) {
      const name = rawName.toLowerCase();
      if (!ALLOWED_ATTRS.has(name)) continue;
      const value = decodeEntities(rawValue);
      if (!isSafeAttrValue(name, value)) continue;
      const outName =
        name === 'viewbox'
          ? 'viewBox'
          : name === 'markerwidth'
            ? 'markerWidth'
            : name === 'markerheight'
              ? 'markerHeight'
              : name === 'markerunits'
                ? 'markerUnits'
                : name === 'refx'
                  ? 'refX'
                  : name === 'refy'
                    ? 'refY'
                    : name;
      keptAttrs.push(`${outName}="${escapeAttr(value)}"`);
    }
    if (tag.name === 'svg') {
      // カード幅いっぱいに伸ばし、高さは viewBox の比率で決める。
      // 縦長の図でも画面を超えないよう高さに上限を付け、比率は保つ（余白は左右に寄る）
      keptAttrs.push('style="width:100%;height:auto;max-height:75dvh;display:block"');
      keptAttrs.push('role="img"');
    }
    const outTagName = tag.name === 'clippath' ? 'clipPath' : tag.name;
    const attrText = keptAttrs.length > 0 ? ` ${keptAttrs.join(' ')}` : '';
    if (tag.selfClosing) {
      out += `<${outTagName}${attrText}/>`;
      if (tag.name === 'svg') rootClosed = true;
    } else {
      out += `<${outTagName}${attrText}>`;
      depth++;
    }
  }

  if (!rootSeen || !rootClosed || depth !== 0) return null;
  return out;
}
