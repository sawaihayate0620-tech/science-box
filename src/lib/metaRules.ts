/**
 * メタ解法ルール文の分割器（読み取り専用・元テキストは変更しない）
 *
 * 1つの問題の metaSolutionRule には複数のルールが3形式で混在している:
 * (A) ラベル+単独括弧: 「ルール1：【合図】を見たら $\to$ 行動テキスト…」
 * (B) ペア形式: 【合図】を見たら $\to$ 【行動そのもの】（行動側も【】で囲まれる）
 * (C) 『』形式: 「ルール1：『合図』を見たら $\to$ 行動…」（【】が一切無い）
 *
 * ここでは (出典問題 × ルール) を単位として扱えるよう、ルール文を
 * ルール単位に分割し、それぞれの合図・行動・表示用スライスを返す。
 * パースできない場合は全文を1ルールとして返し、内容を欠落させない。
 */

export interface ParsedMetaRule {
  index: number; // 出典テキスト内での順序（0始まり）
  label?: string; // 'ルール1' など（元文にラベルがある場合）
  trigger: string; // 合図の見出し（整形済み）
  action: string; // 行動の見出し（整形済み。抽出できなければ空）
  text: string; // 表示用：元テキストのこのルール分のスライス
}

const BRACKET_OPEN = String.fromCharCode(0x3010); // 【
const BRACKET_CLOSE = String.fromCharCode(0x3011); // 】

// ---------------------------------------------------------------------------
// 整形（decisionClient の既存クリーナーと同じ方針）
// ---------------------------------------------------------------------------

function cleanActionText(raw: string): string {
  return raw
    .replace(/\*\*/g, '')
    .replace(/^[\s$「『]+/, '')
    .replace(/[」』\s]+$/, '')
    .slice(0, 90)
    .trim();
}

function cleanTriggerText(raw: string): string {
  return raw
    .trim()
    .replace(/^ルール\s*[0-9０-９]+\s*[：:]\s*/, '')
    .replace(/(を|は)?(見たら|見たとき|のとき|とき)$/, '')
    .replace(/^[「『]+/, '')
    .replace(/[」』]+$/, '')
    .trim();
}

function normalizeDigits(s: string): string {
  return s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

/** 見出し由来の括弧（ルール本体ではないもの）かどうか */
function isHeadingBracket(content: string): boolean {
  return content.includes('抽象化メタ解法');
}

interface BracketMatch {
  content: string;
  start: number; // 【 の位置
  end: number; // 】 の直後
}

function findBrackets(text: string): BracketMatch[] {
  const re = new RegExp(`${BRACKET_OPEN}([^${BRACKET_CLOSE}]+)${BRACKET_CLOSE}`, 'g');
  const out: BracketMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    out.push({ content: m[1] || '', start: m.index, end: m.index + m[0].length });
  }
  return out;
}

const ARROW_RE = /\$\\to\$|\\to|\$\to\$|→|->|⇒/;

/** 2つの括弧の間が「矢印だけ」なら、後者は前のルールの行動括弧（ペア形式） */
function isActionBracketGap(gap: string): boolean {
  return /^[\s*]*(?:(?:を|は)?(?:見たら|見たとき|のとき|とき))?[\s*]*(?:\$\\to\$|\\to|\$\to\$|→|->|⇒)[\s*]*$/.test(gap);
}

// ---------------------------------------------------------------------------
// セグメント開始位置の検出
// ---------------------------------------------------------------------------

interface SegmentStart {
  pos: number; // スライス開始位置（行頭に寄せる）
  label?: string;
}

/** その位置を含む行の先頭。ただし前のセグメント開始以下になる場合は元の位置 */
function lineStartOf(text: string, idx: number, minPos: number): number {
  const ls = text.lastIndexOf('\n', Math.max(0, idx - 1)) + 1;
  return ls > minPos ? ls : idx;
}

/** ルールN： ラベルによる分割（見出し位置にあるラベルを出現順に採用し、2件以上で有効） */
function labelSegments(text: string): SegmentStart[] | null {
  const re = /ルール\s*([0-9０-９]+)\s*[：:]/g;
  const starts: SegmentStart[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const num = parseInt(normalizeDigits(m[1]), 10);
    if (!Number.isFinite(num)) continue;
    // ラベルが行頭の見出し位置にある場合だけルール開始とみなす
    // （本文中の引用「…はルール1：…」で誤分割しないため）
    const ls = text.lastIndexOf('\n', Math.max(0, m.index - 1)) + 1;
    const prefix = text.slice(ls, m.index);
    if (!/^[\s\-*・>]*\**【?\s*$/.test(prefix)) continue;
    const prevStart = starts.length > 0 ? starts[starts.length - 1].pos : -1;
    starts.push({ pos: lineStartOf(text, m.index, prevStart), label: `ルール${num}` });
  }
  return starts.length >= 2 ? starts : null;
}

/** 【】トリガーによる分割（ペア形式の行動括弧はトリガーに数えない） */
function bracketSegments(text: string): SegmentStart[] | null {
  const brackets = findBrackets(text).filter((b) => !isHeadingBracket(b.content));
  if (brackets.length === 0) return null;
  // 定石テンプレート形式: 【状況・問題文のトリガー】が見出し括弧になる
  const markers = brackets.filter((b) => b.content.includes('状況・問題文のトリガー'));
  if (markers.length > 0) {
    return markers.map((b, i) => ({
      pos: lineStartOf(text, b.start, i > 0 ? markers[i - 1].start : -1),
    }));
  }
  const starts: SegmentStart[] = [];
  let prevEnd = -1;
  for (const b of brackets) {
    if (prevEnd >= 0 && isActionBracketGap(text.slice(prevEnd, b.start))) {
      // 直前のトリガーに対する行動括弧 → 同じルールに属する
      prevEnd = b.end;
      continue;
    }
    const prevStart = starts.length > 0 ? starts[starts.length - 1].pos : -1;
    starts.push({ pos: lineStartOf(text, b.start, prevStart) });
    prevEnd = b.end;
  }
  return starts.length > 0 ? starts : null;
}

/** 『合図』を見たら による分割（【】が無い形式C用） */
function kagiSegments(text: string): SegmentStart[] | null {
  const re = /『[^』]+』\s*(?:を|は)?見たら/g;
  const starts: SegmentStart[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const prevStart = starts.length > 0 ? starts[starts.length - 1].pos : -1;
    starts.push({ pos: lineStartOf(text, m.index, prevStart) });
  }
  return starts.length > 0 ? starts : null;
}

// ---------------------------------------------------------------------------
// 旧形式（大原則・テクニック）: 「1. **「標語」** 本文…」の番号付き見出しによる分割
// ---------------------------------------------------------------------------

function numberedSegments(text: string): SegmentStart[] | null {
  const re = /(?:^|\n)([ \t]*(?:\d{1,2}|[０-９]{1,2})[.．、][ \t]*\*\*)/g;
  const starts: SegmentStart[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const pos = m.index + (text[m.index] === '\n' ? 1 : 0);
    const prevStart = starts.length > 0 ? starts[starts.length - 1].pos : -1;
    if (pos <= prevStart) continue;
    starts.push({ pos });
  }
  return starts.length >= 2 ? starts : null;
}

// ---------------------------------------------------------------------------
// 1セグメントから合図・行動を取り出す
// ---------------------------------------------------------------------------

function extractTriggerAction(
  slice: string
): { trigger: string; action: string; label?: string } {
  // 旧形式の番号付き標語: 「1. **「標語」** 本文…」/「1. 「標語」 本文…」
  const numBold = /^\s*(?:\d{1,2}|[０-９]{1,2})[.．、]\s*\*\*([^*]+)\*\*/.exec(slice);
  const numQuote = numBold
    ? null
    : /^\s*(?:\d{1,2}|[０-９]{1,2})[.．、]\s*[「『]([^」』]+)[」』]/.exec(slice);
  const slogan = numBold?.[1] ?? numQuote?.[1];
  if (
    slogan &&
    slogan.trim().length >= 4 &&
    !slogan.includes('状況・問題文のトリガー') &&
    !slogan.includes('取るべき定石') &&
    !slogan.trim().startsWith('【')
  ) {
    return { trigger: cleanTriggerText(slogan).slice(0, 110), action: '', label: undefined };
  }
  const brackets = findBrackets(slice).filter((b) => !isHeadingBracket(b.content));
  // 定石テンプレート形式: 見出し括弧の後続テキストが合図・行動そのもの
  const trigMarker = brackets.find((b) => b.content.includes('状況・問題文のトリガー'));
  if (trigMarker) {
    const actMarker = brackets.find(
      (b) => b.content.includes('取るべき定石') && b.start > trigMarker.start
    );
    const trigEnd = actMarker ? actMarker.start : slice.length;
    const trigRaw = slice
      .slice(trigMarker.end, trigEnd)
      .split('\n')[0]
      .replace(/^[：:\s*]+/, '')
      .replace(/[*\s]+$/, '');
    let tplAction = '';
    if (actMarker) {
      const actRaw = slice
        .slice(actMarker.end)
        .split('\n')[0]
        .replace(/^[：:\s*]+/, '');
      if (actRaw.trim()) tplAction = cleanActionText(actRaw);
    }
    return { trigger: cleanTriggerText(trigRaw), action: tplAction, label: undefined };
  }
  const kagi = /『([^』]+)』/.exec(slice);

  let triggerRaw: string | null = null;
  let triggerEnd = -1;
  let label: string | undefined;

  const firstBracket = brackets.length > 0 ? brackets[0] : null;
  if (kagi && (!firstBracket || kagi.index < firstBracket.start)) {
    triggerRaw = kagi[1];
    triggerEnd = kagi.index + kagi[0].length;
  } else if (firstBracket) {
    triggerRaw = firstBracket.content;
    triggerEnd = firstBracket.end;
    const lm = /^ルール\s*([0-9０-９]+)\s*[：:]/.exec(firstBracket.content.trim());
    if (lm) label = `ルール${parseInt(normalizeDigits(lm[1]), 10)}`;
  }

  if (triggerRaw === null) {
    // 括弧見出しが無いセグメント: 先頭の意味のある行を見出しにする
    const line = slice
      .split('\n')
      .map((s) => s.replace(/^[\s#*・>\-0-9.、:：]+/, '').trim())
      .find((s) => s.length >= 8);
    return { trigger: line ? line.slice(0, 110) : slice.trim().slice(0, 110), action: '', label };
  }

  const trigger = cleanTriggerText(triggerRaw);

  // 行動: トリガーの後ろにある最初の矢印の先
  let action = '';
  const rest = slice.slice(triggerEnd);
  const am = ARROW_RE.exec(rest);
  if (am) {
    const after = rest.slice(am.index + am[0].length);
    const stripped = after.replace(/^[\s*]+/, '');
    if (stripped.startsWith(BRACKET_OPEN)) {
      const close = stripped.indexOf(BRACKET_CLOSE);
      if (close > 0) action = cleanActionText(stripped.slice(1, close));
    } else {
      const firstLine = stripped.split('\n')[0] || '';
      if (firstLine.trim()) action = cleanActionText(firstLine);
    }
  }
  return { trigger, action, label };
}

// ---------------------------------------------------------------------------
// 本体
// ---------------------------------------------------------------------------

const splitCache = new Map<string, ParsedMetaRule[]>();

/**
 * メタ解法ルール文をルール単位に分割する（読み取り専用）。
 * どの形式でもパースできなければ全文を1ルールとして返す。
 */
export function splitMetaSolutionRules(ruleText: string): ParsedMetaRule[] {
  const text = ruleText || '';
  if (!text.trim()) return [];
  const cached = splitCache.get(text);
  if (cached) return cached;

  const starts = labelSegments(text) ?? bracketSegments(text) ?? kagiSegments(text) ?? numberedSegments(text);

  let result: ParsedMetaRule[];
  if (!starts || starts.length === 0) {
    const { trigger, action } = extractTriggerAction(text);
    result = [{ index: 0, trigger, action, text: text.trim() }];
  } else {
    result = starts.map((seg, i) => {
      const end = i + 1 < starts.length ? starts[i + 1].pos : text.length;
      let slice = text.slice(seg.pos, end).trim();
      if (i === 0 && seg.pos > 0) {
        const preamble = text.slice(0, seg.pos).trim();
        if (preamble) slice = `${preamble}\n${slice}`;
      }
      const { trigger, action, label } = extractTriggerAction(slice);
      return {
        index: i,
        label: seg.label ?? label,
        trigger,
        action,
        text: slice,
      };
    });
  }

  splitCache.set(text, result);
  return result;
}
