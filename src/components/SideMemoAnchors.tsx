import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { NotebookPen } from 'lucide-react';
import SideMemoCard from './SideMemoCard';
import {
  findAnchorRange,
  isSideMemoHelpPending,
  normalizeForAnchorChar,
  sideMemoLocateKey,
  SIDE_MEMO_KIND_LABELS,
  type SideMemo,
} from '../lib/sideMemos';
import type { MuseSideMemoReply } from '../lib/musePatrol';
import { sideMemoTickFrac } from '../lib/sideMemoTick';

interface SideMemoAnchorsProps {
  problemId: string;
  memos: SideMemo[];
  repliesByMemoId: Map<string, MuseSideMemoReply[]>;
  /** 受信箱の既読基準（inboxSeenAt.sideMemo）。これより新しい返信が未読 */
  seenAt: string;
  expandedId: string | null;
  onExpand: (id: string | null) => void;
  /** 一覧が開いている間は印・目盛りを隠す（差し込みバーは残す。v220〜） */
  hideChrome?: boolean;
  onUpdateMemo: (id: string, patch: Partial<Pick<SideMemo, 'comment' | 'kind' | 'quoteText'>>) => void;
  onRequestHelp: (id: string) => void;
  /** 外部AIに今聞く（v253〜） */
  onAskExternal?: (memo: SideMemo) => void;
  onCancelHelp?: (id: string) => void;
  onDeleteMemo: (id: string) => void;
  onReselect: (id: string) => void;
  /** 一覧の「位置へ」からの引用位置ジャンプ要求 */
  focusRequest?: { id: string; nonce: number } | null;
}

interface AnchorPos {
  memoId: string;
  /** 引用段落の上端（画面座標） */
  blockTop: number;
  /** 引用段落の右端（画面座標） */
  blockRight: number;
  /** ページ全体に対する位置 0〜1（右端の目盛り用） */
  docFrac: number;
  /** 引用文のページ座標での上端（カードを同じ高さに置くため） */
  docTop: number;
  /** 同じ段落に複数ある時のずらし順 */
  stackIndex: number;
}

/**
 * 差し込み位置（v221〜）。引用を含む文の句点「。」の直後。
 * - text: そのテキストノードの offset の位置で割って差し込む
 * - before: parent の中の before の直前に差し込む（before が null なら末尾）
 * null の場合は段落（ブロック）の直後（文末が段落末尾・見出し等）。
 */
type InsertionPoint =
  | { kind: 'text'; node: Text; offset: number }
  | { kind: 'before'; parent: Node; before: Node | null };

interface LocatedMemo {
  range: Range;
  block: Element;
  insert: InsertionPoint | null;
}

/**
 * 索引の文字ごとの元位置。数式は要素そのものを覚え、範囲を作る時に
 * 親の中の位置へ換算する（ハイライトspanや差し込みバーが前に入っても
 * ずれにくい）。地の文はテキストノードと offset。
 */
type IndexEntry =
  | { kind: 'text'; node: Text; offset: number }
  | { kind: 'math'; el: Element };

interface TextIndex {
  normalized: string;
  entries: IndexEntry[];
}

const KATEX_HTML_RE = /(^|\s)katex-html(\s|$)/;
const KATEX_MATHML_RE = /(^|\s)katex-mathml(\s|$)/;
const KATEX_RE = /(^|\s)katex(\s|$)/;

function hasClassToken(el: Element, token: string, re: RegExp): boolean {
  return typeof el.className === 'string' && el.className.includes(token) && re.test(el.className);
}

/** 祖先をたどって条件に合う要素があるか（MathML要素でも確実に動くよう手でたどる） */
function hasAncestorWhere(el: Element | null, pred: (el: Element) => boolean): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (pred(cur)) return true;
    cur = cur.parentElement;
  }
  return false;
}

/** 数式ラッパーの TeX原文（URLエンコード済み）の復号結果を要素ごとに覚える */
const texByElement = new WeakMap<Element, string>();

function texOfMathElement(el: Element): string {
  let tex = texByElement.get(el);
  if (tex === undefined) {
    try {
      tex = decodeURIComponent(el.getAttribute('data-latex') || '');
    } catch {
      tex = el.getAttribute('data-latex') || '';
    }
    texByElement.set(el, tex);
  }
  return tex;
}

/**
 * 描画済み本文の正規化テキストと、文字ごとの元位置対応を作る。
 *
 * 数式は KaTeX を output:'html' で描画しているため、MathML も TeX原文注釈
 * （annotation）も DOM に無い（v219で実測）。引用文は選択時に TeX原文へ
 * 復元されるので、本文側も数式ラッパーの data-latex 属性（URLエンコード済み
 * TeX原文）を1回分拾わないと、数式が丸ごと落ちて引用文と一致しない。
 * 短い引用（例「（すべての$t$で成り立つ」）は断片照合でも救えず、
 * 印・ハイライト・目盛り・「位置へ」が全部働かなくなっていた。
 * 数式の文字の位置は数式要素全体の前後に紐づける。
 *
 * 走査は手動DFSで、数式ラッパー（data-latex）・katex-html・差し込み済み
 * 付箋メモ・script/style の中身は枝ごと飛ばす。以前は TreeWalker の
 * FILTER_SKIP で数式の中の表示用グリフ要素（長い解説では十数万要素）を
 * 全部たどって祖先判定を繰り返していたため、索引1回で約1秒かかっていた
 * （実データ形状の合成DOM計測: 旧1,128ms → 新12ms、正規化結果は同一）。
 */
function buildTextIndex(container: Element): TextIndex {
  const parts: string[] = [];
  const entries: IndexEntry[] = [];
  const pushText = (text: string, entryFor: (i: number) => IndexEntry) => {
    for (let i = 0; i < text.length; i++) {
      const n = normalizeForAnchorChar(text[i]);
      if (!n) continue;
      parts.push(n);
      entries.push(entryFor(i));
    }
  };
  const walk = (
    node: Node,
    inMathml: boolean,
    inAnnotation: boolean,
    katexEl: Element | null
  ): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === Node.TEXT_NODE) {
        // MathML の中は TeX原文注釈だけ拾い、読み上げ用の数式本体は除く。
        // data-latex ラッパーの中は枝ごと飛ばすので注釈の二重拾いは起きない
        if (inMathml && !inAnnotation) continue;
        const textNode = child as Text;
        if (inAnnotation && katexEl) {
          const entry: IndexEntry = { kind: 'math', el: katexEl };
          pushText(textNode.data, () => entry);
        } else {
          pushText(textNode.data, (i) => ({ kind: 'text', node: textNode, offset: i }));
        }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      // 差し込み表示中の付箋メモの中身（引用カード等）は本文ではない
      if (el.hasAttribute('data-side-memo-inline')) continue;
      if (el.hasAttribute('data-latex')) {
        const tex = texOfMathElement(el);
        if (tex) {
          const entry: IndexEntry = { kind: 'math', el };
          pushText(tex, () => entry);
        }
        continue;
      }
      const localName = el.localName;
      if (localName === 'script' || localName === 'style') continue;
      if (hasClassToken(el, 'katex-html', KATEX_HTML_RE)) continue;
      walk(
        el,
        inMathml || hasClassToken(el, 'katex-mathml', KATEX_MATHML_RE),
        inAnnotation || localName === 'annotation',
        hasClassToken(el, 'katex', KATEX_RE) ? el : katexEl
      );
    }
  };
  walk(container, false, false, null);
  return { normalized: parts.join(''), entries };
}

/**
 * コンテナごとの本文索引キャッシュ。
 * 「解説の中で探す」のジャンプや一覧の「位置へ」可否判定が、呼ぶたびに
 * 全文索引を作り直さないためのもの。無効化は SideMemoAnchors の
 * コンテナ監視（本文の外部変更）と、自分の差し込み・包み直しの直後に行う。
 * キャッシュが古いまま使われても、範囲が作れない場合は作り直して再試行する
 * （locateInContainer の 'invalid' 経路）。
 */
const textIndexCache = new WeakMap<Element, TextIndex>();

function getTextIndex(container: Element): TextIndex {
  let index = textIndexCache.get(container);
  if (!index) {
    index = buildTextIndex(container);
    textIndexCache.set(container, index);
  }
  return index;
}

function invalidateTextIndex(container: Element): void {
  textIndexCache.delete(container);
}

/** 索引の位置を Range の境界点へ換算する。元ノードが消えていれば null */
function entryBoundary(
  entry: IndexEntry,
  side: 'start' | 'end'
): { node: Node; offset: number } | null {
  if (entry.kind === 'text') {
    const offset = side === 'start' ? entry.offset : entry.offset + 1;
    if (!entry.node.isConnected || offset > entry.node.length) return null;
    return { node: entry.node, offset };
  }
  const parent = entry.el.parentNode;
  if (!parent || !entry.el.isConnected) return null;
  const idx = Array.prototype.indexOf.call(parent.childNodes, entry.el);
  if (idx < 0) return null;
  return { node: parent, offset: side === 'start' ? idx : idx + 1 };
}

const SENTENCE_END_CHARS = '。！？!?';
const SENTENCE_CLOSERS = '」』）】〕〉》”’';
/** 改行の直前がこれらなら文は次の行へ続いているとみなし、句点まで探す */
const LINE_CONTINUATION_CHARS = '、，はがをにでともへ';

/**
 * 引用を含む文の終わり（句点「。」の直後）を、ブロック内の生テキストから探す（v221〜）。
 * v220 までは段落の直後に差し込んでいたため、複数文を含む段落では
 * ハイライト文から数行離れた場所にバーが出ていた（本人スクショで判明）。
 * 句点が無い文（箇条書き・数式行等）はその行の直後、それも無ければ
 * ブロック直後（null）を返す。DOM は書き換えない（配置側で割る）。
 */
function sentenceInsertionPoint(block: Element, range: Range): InsertionPoint | null {
  if (/^H[1-6]$/.test(block.tagName) || block.tagName === 'PRE') return null;

  // ブロック内の「地の文」テキストノードと数式要素を順に集める。
  // 差し込み済みメモの中身・数式の表示用グリフ・入れ子の箇条書きは除く。
  type Segment = { node: Text; start: number } | { math: Element };
  const segments: Segment[] = [];
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        if (el !== block && (el.tagName === 'UL' || el.tagName === 'OL'))
          return NodeFilter.FILTER_REJECT;
        if (hasAncestorWhere(el, (a) => a.hasAttribute('data-side-memo-inline')))
          return NodeFilter.FILTER_REJECT;
        if (el.hasAttribute('data-latex')) return NodeFilter.FILTER_ACCEPT;
        if (hasAncestorWhere(el, (a) => a.hasAttribute('data-latex')))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        hasAncestorWhere(
          parent,
          (a) =>
            a.hasAttribute('data-side-memo-inline') ||
            a.hasAttribute('data-latex') ||
            a.classList?.contains('katex-html') ||
            a.localName === 'script' ||
            a.localName === 'style'
        )
      )
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      // 引用の終わりより後にある数式だけ数える（引用の中・前の数式は文末探しと無関係）
      if (range.comparePoint(current, 0) === 1) {
        segments.push({ math: current as Element });
      }
      continue;
    }
    const textNode = current as Text;
    if (textNode === range.endContainer) {
      // 引用の終わりから先だけが文末探しの対象
      if (range.endOffset <= textNode.length) {
        segments.push({ node: textNode, start: range.endOffset });
      }
      continue;
    }
    // 引用の終わりより後で始まるテキストだけ対象にする。
    // 引用を含むテキストの先頭から読むと、引用より前の改行を
    // 「文の終わり」と誤認してバーを文の前に置いてしまう
    // （以前は頻繁な再計算の2回目で直っていたが、再計算を絞ると残る）
    if (range.comparePoint(textNode, 0) === 1) {
      segments.push({ node: textNode, start: 0 });
    }
  }

  const toInsertion = (node: Text, offset: number): InsertionPoint | null => {
    if (offset >= node.length) {
      // 文末がテキストノードの終わり。インライン要素の末尾なら外へ出る
      let parent: Node | null = node.parentNode;
      let before: Node | null = node.nextSibling;
      while (
        parent &&
        parent !== block &&
        !before &&
        parent.nodeType === Node.ELEMENT_NODE &&
        /^(STRONG|EM|SPAN|CODE|A|B|I|U|SMALL|SUB|SUP)$/.test((parent as Element).tagName)
      ) {
        before = parent.nextSibling;
        parent = parent.parentNode;
      }
      if (!parent) return null;
      return { kind: 'before', parent, before };
    }
    return { kind: 'text', node, offset };
  };

  let firstNewline: { node: Text; offset: number; charBefore: string } | null = null;
  let scanned = 0;
  for (const seg of segments) {
    if ('math' in seg) {
      scanned += 8;
      continue;
    }
    const { node, start } = seg;
    const text = node.data;
    for (let i = start; i < text.length; i++) {
      scanned += 1;
      if (scanned > 600) break;
      const ch = text[i];
      if (SENTENCE_END_CHARS.includes(ch)) {
        // 改行を挟んでいて、前の行が文の終わりらしい形なら行の直後を採る
        if (
          firstNewline &&
          !LINE_CONTINUATION_CHARS.includes(firstNewline.charBefore)
        ) {
          return toInsertion(firstNewline.node, firstNewline.offset);
        }
        // 句点の直後。閉じ括弧と直後の改行も文側に含める
        let end = i + 1;
        while (end < text.length && SENTENCE_CLOSERS.includes(text[end])) end += 1;
        if (end < text.length && text[end] === '\n') end += 1;
        return toInsertion(node, end);
      }
      if (ch === '\n' && !firstNewline) {
        let charBefore = '';
        for (let j = i - 1; j >= 0; j--) {
          if (!/\s/.test(text[j])) {
            charBefore = text[j];
            break;
          }
        }
        firstNewline = { node, offset: i + 1, charBefore };
      }
    }
    if (scanned > 600) break;
  }
  // 句点が無い文はその行の直後
  if (firstNewline) return toInsertion(firstNewline.node, firstNewline.offset);
  return null;
}

interface LocateOptions {
  /** 差し込み位置まで求めるか（可否判定・検索ジャンプでは不要で、その分速い） */
  needInsert?: boolean;
  /** 見えているコンテナを呼び出し側で先に集めた場合（メモごとの再走査を避ける） */
  containers?: { explanation: Element[]; chat: Element[] };
  /**
   * 呼び出し側で共有する索引置き場。渡された場合はモジュールキャッシュを
   * 使わず、コンテナごとに1回だけ作ってここへ入れる（全文再特定用。
   * ハイライトを外した直後のDOMで作る必要があるため）。
   */
  indexCache?: Map<Element, TextIndex>;
}

/**
 * コンテナ内で引用位置を探す。見つからなければ null。
 * キャッシュした索引の元ノードが消えていて範囲が作れない場合は
 * 'invalid' を返し、呼び出し側が索引を作り直して再試行する。
 */
function locateInContainer(
  container: Element,
  quoteText: string,
  anchorBefore: string | undefined,
  anchorAfter: string | undefined,
  options: LocateOptions
): LocatedMemo | 'invalid' | null {
  let index: TextIndex;
  if (options.indexCache) {
    const cached = options.indexCache.get(container);
    if (cached) {
      index = cached;
    } else {
      index = buildTextIndex(container);
      options.indexCache.set(container, index);
    }
  } else {
    index = getTextIndex(container);
  }
  const { normalized, entries } = index;
  const found = findAnchorRange(normalized, quoteText, anchorBefore, anchorAfter);
  if (!found || found.start >= entries.length) return null;
  const endIdx = Math.min(found.end - 1, entries.length - 1);
  const start = entryBoundary(entries[found.start], 'start');
  const end = entryBoundary(entries[endIdx], 'end');
  if (!start || !end) return 'invalid';
  const range = document.createRange();
  try {
    range.setStart(start.node, start.offset);
    range.setEnd(end.node, end.offset);
  } catch {
    return 'invalid';
  }
  const startEl =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  const block =
    startEl?.closest('p, li, h1, h2, h3, h4, h5, h6, blockquote, td, th, pre') || container;
  return {
    range,
    block,
    insert: options.needInsert ? sentenceInsertionPoint(block, range) : null,
  };
}

function locateWithRetry(
  container: Element,
  quoteText: string,
  anchorBefore: string | undefined,
  anchorAfter: string | undefined,
  options: LocateOptions
): LocatedMemo | null {
  const hit = locateInContainer(container, quoteText, anchorBefore, anchorAfter, options);
  if (hit !== 'invalid') return hit;
  // 古いキャッシュ索引だった。作り直して1回だけ再試行する
  invalidateTextIndex(container);
  const retry = locateInContainer(container, quoteText, anchorBefore, anchorAfter, options);
  return retry === 'invalid' ? null : retry;
}

/**
 * 引用ハイライト（v267〜）: 引用範囲の地の文と数式を span で包んで背景色を付ける。
 * CSS Highlight API は v259 で小範囲に割っても iOS 実機では数式部分にしか
 * 色が付かなかった（本人スクショ再発）ため、方式自体を替えた。
 * 包んだ span は data-side-memo-hl="<memoId>"。全文再特定のたびに全部
 * 外してから包み直すので、二重包みは起きない。未読は濃い色のクラスを付ける。
 */
function unwrapAllHighlights(): void {
  for (const span of Array.from(document.querySelectorAll('[data-side-memo-hl]'))) {
    const parent = span.parentNode;
    if (!parent) continue;
    while (span.firstChild) parent.insertBefore(span.firstChild, span);
    span.remove();
    parent.normalize();
  }
}

function wrapRangeHighlight(range: Range, memoId: string, unread: boolean): void {
  const root =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as Element)
      : range.commonAncestorContainer.parentElement;
  if (!root) return;
  type Segment = { node: Text; start: number; end: number } | { math: Element };
  const segments: Segment[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as Element;
        if (hasAncestorWhere(el, (a) => a.hasAttribute('data-side-memo-inline')))
          return NodeFilter.FILTER_REJECT;
        // 数式ラッパーは要素まるごと包む（中身は二重に拾わない）
        if (el.hasAttribute('data-latex')) return NodeFilter.FILTER_ACCEPT;
        if (hasAncestorWhere(el, (a) => a.hasAttribute('data-latex')))
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (
        hasAncestorWhere(
          parent,
          (a) =>
            a.hasAttribute('data-side-memo-inline') ||
            a.hasAttribute('data-latex') ||
            a.localName === 'script' ||
            a.localName === 'style'
        )
      )
        return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (!range.intersectsNode(current)) continue;
    if (current.nodeType === Node.ELEMENT_NODE) {
      segments.push({ math: current as Element });
    } else {
      const text = current as Text;
      const start = text === range.startContainer ? range.startOffset : 0;
      const end = text === range.endContainer ? range.endOffset : text.length;
      if (end <= start) continue;
      segments.push({ node: text, start, end });
    }
  }
  const makeSpan = () => {
    const span = document.createElement('span');
    span.setAttribute('data-side-memo-hl', memoId);
    span.className = unread ? 'side-memo-quote-hl side-memo-quote-hl-unread' : 'side-memo-quote-hl';
    return span;
  };
  // 後ろから包むと、テキスト分割が前の区間のノード・offset を壊さない
  for (const seg of [...segments].reverse()) {
    try {
      if ('math' in seg) {
        const parent = seg.math.parentNode;
        if (!parent) continue;
        const span = makeSpan();
        parent.insertBefore(span, seg.math);
        span.appendChild(seg.math);
      } else {
        let node = seg.node;
        if (seg.end < node.length) node.splitText(seg.end);
        if (seg.start > 0) node = node.splitText(seg.start);
        const parent = node.parentNode;
        if (!parent) continue;
        const span = makeSpan();
        parent.insertBefore(span, node);
        span.appendChild(node);
      }
    } catch {
      /* 包めない区間は飛ばす（バーと目盛りは残る） */
    }
  }
}

function visibleContainers(selector: string): Element[] {
  return Array.from(document.querySelectorAll(selector)).filter((el) => {
    const rect = el.getBoundingClientRect();
    return rect.height > 0 && rect.width > 0;
  });
}

/** その問題の、見えている解説・質疑応答コンテナ */
function visibleProblemContainers(problemId: string): {
  explanation: Element[];
  chat: Element[];
} {
  return {
    explanation: visibleContainers(
      `[data-explanation-body][data-problem-id="${CSS.escape(problemId)}"]`
    ),
    chat: visibleContainers(`[data-chat-quote][data-problem-id="${CSS.escape(problemId)}"]`),
  };
}

function locateMemo(
  problemId: string,
  memo: SideMemo,
  options: LocateOptions
): LocatedMemo | null {
  const containers = options.containers ?? visibleProblemContainers(problemId);
  const order =
    memo.source === 'chat'
      ? [containers.chat, containers.explanation]
      : [containers.explanation, containers.chat];
  for (const list of order) {
    for (const container of list) {
      const hit = locateWithRetry(
        container,
        memo.quoteText,
        memo.anchorBefore,
        memo.anchorAfter,
        options
      );
      if (hit) return hit;
    }
  }
  // 引用文を特定できないメモに印は付けない（v218〜）。
  // 章見出しの横に印を付ける代用は本人が明示的に拒否したため行わない。
  // 特定できないメモは一覧からのみ開ける。
  return null;
}

/** 一覧の「位置へ」を押せるか（引用文の位置を特定できるか）の判定（v219〜） */
export function isSideMemoLocatable(problemId: string, memo: SideMemo): boolean {
  return !!locateMemo(problemId, memo, { needInsert: false });
}

/**
 * 解説の中の検索（v241〜）が、一致箇所の文へ移動するために使う位置特定。
 * 付箋メモの「位置へ」と同じ本文索引（数式は data-latex のTeX原文を1回分拾う）と
 * 照合（findAnchorRange）を使う。索引はコンテナごとにキャッシュされるので、
 * 次へ／前への連続ジャンプで全文を作り直さない。見つからなければ null。
 */
export function locateQuoteInExplanation(
  problemId: string,
  quoteText: string,
  anchorBefore?: string,
  anchorAfter?: string
): { range: Range; block: Element } | null {
  const sel = `[data-explanation-body][data-problem-id="${CSS.escape(problemId)}"]`;
  for (const container of visibleContainers(sel)) {
    const hit = locateWithRetry(container, quoteText, anchorBefore, anchorAfter, {
      needInsert: false,
    });
    if (hit) return { range: hit.range, block: hit.block };
  }
  return null;
}

/**
 * 特定した文の位置へ移動する（v241〜、解説の中の検索用）。
 * 移動の仕方は付箋メモの「位置へ」・章移動と同じ: scrollMarginTop 84px＋
 * scrollIntoView smooth、文が段落の下の方なら文の位置まで寄せ、
 * 着いた段落を影で一瞬光らせる。
 */
/**
 * v270: 章の content-visibility 化で、ジャンプ先の章が描画された時に
 * 推定高さと実高さの差だけ着地位置がずれることがある。少し待って
 * 測り直し、文が画面外に残っていたらその場で寄せ直す。
 */
function correctScrollIfRangeOffscreen(range: Range): void {
  window.setTimeout(() => {
    try {
      const rect = range.getBoundingClientRect();
      if (rect.top < 0 || rect.top > window.innerHeight * 0.75) {
        window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - 84) });
      }
    } catch { /* noop */ }
  }, 550);
}

export function scrollRangeIntoView(range: Range, block: Element): void {
  requestAnimationFrame(() => {
    try {
      const blockEl = block as HTMLElement;
      blockEl.style.scrollMarginTop = '84px';
      const rangeRect = range.getBoundingClientRect();
      const blockRect = block.getBoundingClientRect();
      if (rangeRect.top - blockRect.top > window.innerHeight * 0.5) {
        window.scrollTo({
          top: Math.max(0, rangeRect.top + window.scrollY - 84),
          behavior: 'smooth',
        });
      } else {
        block.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      correctScrollIfRangeOffscreen(range);
      const prevShadow = blockEl.style.boxShadow;
      const prevTransition = blockEl.style.transition;
      blockEl.style.transition = 'box-shadow 0.3s ease';
      blockEl.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
      window.setTimeout(() => {
        blockEl.style.boxShadow = prevShadow;
        blockEl.style.transition = prevTransition;
      }, 1600);
    } catch {
      /* noop */
    }
  });
}

/** 全文再特定で確定したメモ1件分の置き場。位置だけの更新はここを測り直す */
interface LocatedItem {
  memoId: string;
  block: Element;
  range: Range;
  placeholder: HTMLElement;
  stackIndex: number;
}

const CONTAINER_SELECTOR = '[data-explanation-body], [data-chat-quote]';

/**
 * 付箋メモの差し込み表示（v220〜）。
 * 横列方式はスマホで解説が細くなり開閉で位置もずれるため廃止し、
 * 選択した文の句点「。」の直後にメモを差し込む形にした（v221〜。v220 の段落直後は複数文段落で文から離れた）:
 * - 解説の幅は常に全幅。開閉でずれるのはメモより下の文章だけ
 * - デフォルトは折りたたみ。横長の1行バー（種類＋一言の冒頭＋開くボタン）だけ出す
 * - 引用文に薄いハイライト（spanで包んで背景色。v267〜）
 * - 文の横の印は v256 で廃止（差し込みバーと重複）。右端の目盛りは維持し、
 *   画面全高に対して文の位置の割合で置く（スクロールバーと対応させる）
 * - 未読返信の印だけ濃い色で小さく点滅する
 * 質疑応答ノート引用は、質疑応答が表示されている時だけその文の直後に差し込む。
 * 表示されていない時は一覧からのみ開ける。
 *
 * 再計算の振り分け:
 * - 全文再特定（索引構築＋位置特定＋ハイライト包み直し）は、メモの引用・
 *   未読状態が変わった時、解説・質疑応答コンテナが現れた／消えた時、
 *   特定済みの文を含む本文が書き換わった時、まだ特定できていないメモが
 *   ある状態で本文が増えた時（段階描画で後から章が来る場合）だけ。
 * - それ以外（文字サイズ・行間変更、リサイズ、バーの開閉、本文の増減で
 *   位置だけずれた場合）は、確定済みの範囲を測り直して目盛りだけ追随させる。
 * - コンテナの外のDOM変化（検索結果・パネル・トースト等）では何もしない。
 *   以前は body 全体を見張って無関係な変化でも全文再特定していたため、
 *   長い解説では検索入力や文字サイズ変更のたびに約1秒固まっていた。
 * - スクロールでは再計算しない（v267〜。目盛りは文書割合、バーは本文の流れの中）。
 */
export default function SideMemoAnchors({
  problemId,
  memos,
  repliesByMemoId,
  seenAt,
  expandedId,
  onExpand,
  hideChrome = false,
  onUpdateMemo,
  onRequestHelp,
  onAskExternal,
  onCancelHelp,
  onDeleteMemo,
  onReselect,
  focusRequest,
}: SideMemoAnchorsProps) {
  const [anchors, setAnchors] = useState<AnchorPos[]>([]);
  // 差し込み先のプレースホルダ要素（文の直後に挿入した div）。メモIDごと
  const [placeholders, setPlaceholders] = useState<Record<string, HTMLElement>>({});
  // 開いているメモ（デフォルトは全部折りたたみ）
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const blocksRef = useRef(new Map<string, Element>());
  const rangesRef = useRef(new Map<string, Range>());
  const placeholdersRef = useRef(new Map<string, HTMLElement>());
  const signatureRef = useRef('');
  const locatedRef = useRef<{
    key: string;
    items: LocatedItem[];
    unlocatedCount: number;
    /** 全文再特定の時点で見えていたコンテナ。表示が切り替わったら決め直す */
    visibleContainers: Element[];
  } | null>(null);
  const scheduleRef = useRef<{
    full: () => void;
    position: () => void;
    check: () => void;
  } | null>(null);

  const memoState = useMemo(() => {
    const map = new Map<string, { unread: boolean; pending: boolean }>();
    for (const memo of memos) {
      const replies = repliesByMemoId.get(memo.id) || [];
      map.set(memo.id, {
        unread: !!seenAt && replies.some((r) => r.createdAt > seenAt),
        pending: isSideMemoHelpPending(memo, replies.map((r) => r.createdAt)),
      });
    }
    return map;
  }, [memos, repliesByMemoId, seenAt]);

  // 位置特定結果が変わりうる要素だけの署名。コメント編集・種類変更・
  // 依頼状態の変化では変わらないので、その場合は再特定しない
  const locateKey = useMemo(() => {
    const unreadIds = new Set<string>();
    for (const [id, state] of memoState) {
      if (state.unread) unreadIds.add(id);
    }
    return sideMemoLocateKey(problemId, memos, unreadIds);
  }, [problemId, memos, memoState]);

  const latestRef = useRef({ problemId, memos, memoState, locateKey });
  latestRef.current = { problemId, memos, memoState, locateKey };

  // 追加直後・「位置へ」等で指定されたメモは開く
  useEffect(() => {
    if (expandedId) {
      setOpenIds((prev) => (prev.has(expandedId) ? prev : new Set([...prev, expandedId])));
    }
  }, [expandedId]);

  // 監視と再計算の本体。部品が生きている間ずっと1組だけ張る
  // （以前は memos の identity が変わるたびに張り直し、後始末で
  // ハイライトを外して全文再特定していた）
  useEffect(() => {
    let fullRaf = 0;
    let positionRaf = 0;
    let fullQueued = false;
    let positionQueued = false;
    const knownContainers = new Set<Element>();

    const schedulePosition = () => {
      if (positionQueued || fullQueued) return;
      positionQueued = true;
      positionRaf = requestAnimationFrame(() => {
        positionQueued = false;
        positionUpdate();
      });
    };
    const scheduleFull = () => {
      if (fullQueued) return;
      if (positionQueued) {
        cancelAnimationFrame(positionRaf);
        positionQueued = false;
      }
      fullQueued = true;
      fullRaf = requestAnimationFrame(() => {
        fullQueued = false;
        fullRecompute();
      });
    };
    const scheduleCheck = () => {
      if (!locatedRef.current || locatedRef.current.key !== latestRef.current.locateKey) {
        scheduleFull();
      } else {
        schedulePosition();
      }
    };
    scheduleRef.current = { full: scheduleFull, position: schedulePosition, check: scheduleCheck };

    /** 確定済みアイテムの位置を測って目盛りへ反映する。隠れていれば false */
    const measureAndSetAnchors = (items: LocatedItem[]): boolean => {
      const docHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body?.scrollHeight || 0,
        1
      );
      const next: AnchorPos[] = [];
      for (const item of items) {
        const rect = item.block.getBoundingClientRect();
        if (rect.height === 0) return false;
        const rangeRect = item.range.getBoundingClientRect();
        const sentenceTop = rangeRect.height > 0 ? rangeRect.top : rect.top;
        next.push({
          memoId: item.memoId,
          blockTop: Math.round(sentenceTop),
          blockRight: Math.round(rect.right),
          // 点はジャンプ時につまみ中心が来る位置に置く（lib/sideMemoTick.ts）
          docFrac: sideMemoTickFrac(sentenceTop + window.scrollY, docHeight, window.innerHeight),
          docTop: Math.round(sentenceTop + window.scrollY),
          stackIndex: item.stackIndex,
        });
      }
      const sig = JSON.stringify(
        next.map((a) => [a.memoId, Math.round(a.docFrac * 100000), a.docTop, a.stackIndex])
      );
      if (sig !== signatureRef.current) {
        signatureRef.current = sig;
        setAnchors(next);
      }
      return true;
    };

    /** 位置だけの更新。索引構築もハイライトの包み直しもしない */
    const positionUpdate = () => {
      const located = locatedRef.current;
      if (!located) return;
      if (located.key !== latestRef.current.locateKey) {
        scheduleFull();
        return;
      }
      if (latestRef.current.memos.length === 0) return;
      // コンテナの表示・非表示が切り替わっていたら置き場を決め直す
      // （DOMの追加・削除を伴わない表示切り替えはここで拾う）
      const containers = visibleProblemContainers(latestRef.current.problemId);
      const visibleNow = [...containers.explanation, ...containers.chat];
      if (
        visibleNow.length !== located.visibleContainers.length ||
        visibleNow.some((c) => !located.visibleContainers.includes(c))
      ) {
        scheduleFull();
        return;
      }
      if (located.items.length === 0) return;
      for (const item of located.items) {
        if (!item.block.isConnected || !item.placeholder.isConnected) {
          scheduleFull();
          return;
        }
      }
      if (!measureAndSetAnchors(located.items)) {
        // コンテナが隠れた（質疑応答の拡大表示を閉じた等）。置き場を決め直す
        scheduleFull();
      }
    };

    const containerObserver = new MutationObserver((mutations) => {
      const located = locatedRef.current;
      const hasUnlocated =
        !located ||
        located.unlocatedCount > 0 ||
        located.key !== latestRef.current.locateKey;
      let decision: 'none' | 'position' | 'full' = 'none';
      for (const mutation of mutations) {
        const targetEl =
          mutation.target.nodeType === Node.ELEMENT_NODE
            ? (mutation.target as Element)
            : mutation.target.parentElement;
        if (!targetEl) continue;
        // 自分の差し込みバー・カード・ハイライトの中の変化は本文ではない
        if (
          hasAncestorWhere(
            targetEl,
            (a) => a.hasAttribute('data-side-memo-inline') || a.hasAttribute('data-side-memo-hl')
          )
        )
          continue;
        // 本文が変わったので、このコンテナの索引キャッシュは捨てる
        // （検索ジャンプが古い索引で当たらないように）
        for (const container of knownContainers) {
          if (container === targetEl || container.contains(mutation.target)) {
            invalidateTextIndex(container);
          }
        }
        // 章コピーボタン等のラベル変化は引用位置に影響しない
        if (hasAncestorWhere(targetEl, (a) => a.localName === 'button')) continue;
        let relevant = mutation.type === 'characterData';
        if (!relevant) {
          const changed = [...mutation.addedNodes, ...mutation.removedNodes];
          relevant = changed.some(
            (node) =>
              node.nodeType !== Node.ELEMENT_NODE ||
              (!(node as Element).hasAttribute('data-side-memo-inline') &&
                !(node as Element).hasAttribute('data-side-memo-hl'))
          );
        }
        if (!relevant) continue;
        // 特定済みの文を含む段落が書き換わった／消えたら決め直す
        const affectsLocated =
          !!located &&
          located.items.some(
            (item) =>
              item.block === targetEl ||
              item.block.contains(mutation.target) ||
              Array.from(mutation.removedNodes).some(
                (node) =>
                  node.nodeType === Node.ELEMENT_NODE &&
                  (node === item.block ||
                    (node as Element).contains(item.block) ||
                    node === item.placeholder ||
                    (node as Element).contains(item.placeholder))
              )
          );
        if (affectsLocated || hasUnlocated) {
          // hasUnlocated: 段階描画で後から章が増えた時に付くようにする。
          // 全件特定済みなら本文が増えても位置だけ測り直せば足りる
          decision = 'full';
          break;
        }
        decision = 'position';
      }
      if (decision === 'full') scheduleFull();
      else if (decision === 'position') schedulePosition();
    });

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            // 文字サイズ・行間変更、バーの開閉、章の追加などで高さが
            // 変わったら目盛りだけ追随させる（索引は作り直さない）
            schedulePosition();
          })
        : null;

    const observeContainer = (container: Element) => {
      containerObserver.observe(container, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      resizeObserver?.observe(container);
    };

    /** 今ある解説・質疑応答コンテナに合わせて監視対象をそろえる */
    const refreshContainers = () => {
      const current = Array.from(document.querySelectorAll(CONTAINER_SELECTOR));
      let removedAny = false;
      for (const container of Array.from(knownContainers)) {
        if (!current.includes(container)) {
          knownContainers.delete(container);
          resizeObserver?.unobserve(container);
          removedAny = true;
        }
      }
      if (removedAny) {
        // MutationObserver は対象を個別に外せないので張り直す
        containerObserver.disconnect();
        for (const container of knownContainers) observeContainer(container);
      }
      for (const container of current) {
        if (!knownContainers.has(container)) {
          knownContainers.add(container);
          observeContainer(container);
        }
      }
    };

    // コンテナ自体の出現・消滅だけを body 全体で見張る。
    // それ以外の無関係なDOM変化（検索結果・パネル・トースト等）は無視する
    const bodyObserver = new MutationObserver((mutations) => {
      let containerSetChanged = false;
      for (const mutation of mutations) {
        const targetEl =
          mutation.target.nodeType === Node.ELEMENT_NODE
            ? (mutation.target as Element)
            : mutation.target.parentElement;
        if (!targetEl) continue;
        if (
          hasAncestorWhere(
            targetEl,
            (a) =>
              a.hasAttribute('data-side-memo-inline') || a.hasAttribute('data-side-memo-anchors')
          )
        )
          continue;
        let insideKnown = false;
        for (const container of knownContainers) {
          if (container === targetEl || container.contains(mutation.target)) {
            insideKnown = true;
            break;
          }
        }
        if (insideKnown) continue;
        for (const node of Array.from(mutation.addedNodes)) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const el = node as Element;
          if (
            el.hasAttribute('data-side-memo-inline') ||
            el.hasAttribute('data-side-memo-hl') ||
            el.hasAttribute('data-side-memo-anchors')
          ) {
            continue;
          }
          const appeared = el.matches(CONTAINER_SELECTOR)
            ? [el, ...Array.from(el.querySelectorAll(CONTAINER_SELECTOR))]
            : Array.from(el.querySelectorAll(CONTAINER_SELECTOR));
          if (
            appeared.some(
              (c) =>
                !knownContainers.has(c) &&
                c.getAttribute('data-problem-id') === latestRef.current.problemId
            )
          ) {
            containerSetChanged = true;
          }
        }
        for (const node of Array.from(mutation.removedNodes)) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          for (const container of knownContainers) {
            if (node === container || (node as Element).contains(container)) {
              containerSetChanged = true;
            }
          }
        }
        if (containerSetChanged) break;
      }
      if (containerSetChanged) {
        refreshContainers();
        scheduleFull();
      }
    });

    /** 全文再特定。索引はコンテナごとに1回作ってメモ間で共有する */
    const fullRecompute = () => {
      const { problemId: currentProblemId, memos: currentMemos, memoState: currentState, locateKey: currentKey } =
        latestRef.current;
      refreshContainers();
      // 自分が置くプレースホルダ・ハイライトspan・テキスト分割で
      // 再特定が連鎖しないよう、計算中は本文の見張りを止める。
      // 同期実行中は外部のDOM変更も割り込まないので取りこぼしはない
      containerObserver.disconnect();
      try {
        // 前回のハイライトspanを全部外してから位置特定する（包み直しの二重化防止）
        unwrapAllHighlights();
        // 自分の置き換えで索引キャッシュは古くなるので捨てる
        for (const container of knownContainers) invalidateTextIndex(container);

        if (currentMemos.length === 0) {
          for (const el of placeholdersRef.current.values()) el.remove();
          placeholdersRef.current.clear();
          blocksRef.current = new Map();
          rangesRef.current = new Map();
          locatedRef.current = {
            key: currentKey,
            items: [],
            unlocatedCount: 0,
            visibleContainers: [],
          };
          signatureRef.current = '[]';
          setAnchors([]);
          setPlaceholders({});
          return;
        }

        const containers = visibleProblemContainers(currentProblemId);
        const indexCache = new Map<Element, TextIndex>();
        const blocks = new Map<string, Element>();
        const rangesByMemo = new Map<string, Range>();
        const perBlockCount = new Map<Element, number>();
        const located: {
          memo: SideMemo;
          hit: LocatedMemo;
          stackIndex: number;
        }[] = [];

        for (const memo of currentMemos) {
          const hit = locateMemo(currentProblemId, memo, {
            needInsert: true,
            indexCache,
            containers,
          });
          if (!hit) continue;
          blocks.set(memo.id, hit.block);
          rangesByMemo.set(memo.id, hit.range);
          const stackIndex = perBlockCount.get(hit.block) || 0;
          perBlockCount.set(hit.block, stackIndex + 1);
          located.push({ memo, hit, stackIndex });
        }
        blocksRef.current = blocks;
        rangesRef.current = rangesByMemo;

        // 差し込み先プレースホルダを文の句点の直後に置く（同じ文に複数ある時は積む）
        const locatedIds = new Set(located.map((l) => l.memo.id));
        let placeholdersChanged = false;
        for (const [id, el] of Array.from(placeholdersRef.current.entries())) {
          if (!locatedIds.has(id)) {
            el.remove();
            placeholdersRef.current.delete(id);
            placeholdersChanged = true;
          }
        }
        // 差し込み位置の文書順に並べる。同じ文（同じ差し込み位置）は作った順に積む
        const insertionRange = (hit: LocatedMemo): Range => {
          const r = document.createRange();
          try {
            if (!hit.insert) r.setStartAfter(hit.block);
            else if (hit.insert.kind === 'text')
              r.setStart(hit.insert.node, Math.min(hit.insert.offset, hit.insert.node.length));
            else if (hit.insert.before) r.setStartBefore(hit.insert.before);
            else r.setStart(hit.insert.parent, hit.insert.parent.childNodes.length);
          } catch {
            r.setStartAfter(hit.block);
          }
          r.collapse(true);
          return r;
        };
        const sorted = [...located].sort((a, b) => {
          const cmp = insertionRange(a.hit).compareBoundaryPoints(
            Range.START_TO_START,
            insertionRange(b.hit)
          );
          if (cmp !== 0) return cmp;
          return a.memo.createdAt < b.memo.createdAt
            ? -1
            : a.memo.createdAt > b.memo.createdAt
              ? 1
              : 0;
        });
        const lastAfterBlock = new Map<Element, Element>();
        for (const { memo, hit } of sorted) {
          let el = placeholdersRef.current.get(memo.id);
          if (!el) {
            el = document.createElement('div');
            el.setAttribute('data-side-memo-inline', memo.id);
            el.setAttribute('data-testid', `side-memo-inline-${memo.id}`);
            el.className = 'no-print';
            placeholdersRef.current.set(memo.id, el);
            placeholdersChanged = true;
          }
          if (!hit.insert) {
            // 文末が段落末尾・見出し等は段落の直後（同じ段落に複数ある時は文の順に積む）
            const after = lastAfterBlock.get(hit.block) || hit.block;
            if (el.previousElementSibling !== after || el.parentElement !== after.parentElement) {
              after.after(el);
              placeholdersChanged = true;
            }
            lastAfterBlock.set(hit.block, el);
            continue;
          }
          // 文の句点の直後へ差し込む（v221〜）。テキストノードを割って入れる。
          let parent: Node | null;
          let before: Node | null;
          if (hit.insert.kind === 'text' && hit.insert.offset < hit.insert.node.length) {
            const rest = hit.insert.node.splitText(hit.insert.offset);
            parent = rest.parentNode;
            before = rest;
          } else if (hit.insert.kind === 'text') {
            parent = hit.insert.node.parentNode;
            before = hit.insert.node.nextSibling;
          } else {
            parent = hit.insert.parent;
            before = hit.insert.before;
          }
          if (!parent) continue;
          // 同じ文に複数ある時は、既に置かれた付箋メモの後ろに積む
          while (
            before &&
            before !== el &&
            before.nodeType === Node.ELEMENT_NODE &&
            (before as Element).hasAttribute('data-side-memo-inline')
          ) {
            before = before.nextSibling;
          }
          if (before === el && el.parentNode === parent) continue;
          if (el.parentNode === parent && el.nextSibling === before) continue;
          parent.insertBefore(el, before);
          placeholdersChanged = true;
        }
        if (placeholdersChanged) {
          setPlaceholders(Object.fromEntries(placeholdersRef.current.entries()));
        }

        // ハイライト: 引用範囲を span で包んで背景色（v267〜。CSS Highlight API は廃止）
        for (const { memo, hit } of located) {
          wrapRangeHighlight(hit.range, memo.id, !!currentState.get(memo.id)?.unread);
        }

        const items: LocatedItem[] = [];
        for (const { memo, hit, stackIndex } of located) {
          const placeholder = placeholdersRef.current.get(memo.id);
          if (!placeholder) continue;
          items.push({
            memoId: memo.id,
            block: hit.block,
            range: hit.range,
            placeholder,
            stackIndex,
          });
        }
        locatedRef.current = {
          key: currentKey,
          items,
          unlocatedCount: currentMemos.length - located.length,
          visibleContainers: [...containers.explanation, ...containers.chat],
        };
        measureAndSetAnchors(items);
      } finally {
        for (const container of knownContainers) observeContainer(container);
      }
      // バーの描画で下の文がずれる分を、次フレームの位置だけ更新で直す
      // （以前の settle timers 120/400/1200ms の全文再計算の置き換え。
      // その後の高さ変化は ResizeObserver が拾う）
      schedulePosition();
    };

    refreshContainers();
    scheduleFull();
    // スクロールでは再計算しない（v267。目盛りは文書割合、バーは本文の流れの中）
    window.addEventListener('resize', schedulePosition);
    window.visualViewport?.addEventListener('resize', schedulePosition);
    resizeObserver?.observe(document.body);
    bodyObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      cancelAnimationFrame(fullRaf);
      cancelAnimationFrame(positionRaf);
      window.removeEventListener('resize', schedulePosition);
      window.visualViewport?.removeEventListener('resize', schedulePosition);
      resizeObserver?.disconnect();
      containerObserver.disconnect();
      bodyObserver.disconnect();
      scheduleRef.current = null;
      locatedRef.current = null;
      unwrapAllHighlights();
      for (const el of placeholdersRef.current.values()) el.remove();
      placeholdersRef.current.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 引用・未読・問題が変わったら全文再特定、それ以外は位置だけ
  useEffect(() => {
    scheduleRef.current?.check();
  }, [locateKey]);

  const toggleOpen = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        if (expandedId === id) onExpand(null);
      } else {
        next.add(id);
        onExpand(id);
      }
      return next;
    });
  };

  const openMemo = (id: string) => {
    setOpenIds((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    onExpand(id);
  };

  /**
   * メモがある位置へ移動する。移動の仕方は浮きハンバーガー（SectionJumpNav）の
   * 章移動に寄せる: scrollMarginTop を付けて scrollIntoView({smooth, block:'start'}) し、
   * 着いた場所を影で一瞬光らせる。文が段落の下の方にある時は文の位置まで寄せる。
   */
  const scrollToMemo = (memoId: string): boolean => {
    const block = blocksRef.current.get(memoId) as HTMLElement | undefined;
    const range = rangesRef.current.get(memoId);
    if (!block && !range) return false;
    requestAnimationFrame(() => {
      try {
        if (block) block.style.scrollMarginTop = '84px';
        const rangeRect = range?.getBoundingClientRect();
        const blockRect = block?.getBoundingClientRect();
        if (
          rangeRect &&
          blockRect &&
          rangeRect.top - blockRect.top > window.innerHeight * 0.5
        ) {
          window.scrollTo({
            top: Math.max(0, rangeRect.top + window.scrollY - 84),
            behavior: 'smooth',
          });
        } else if (block) {
          block.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else if (rangeRect) {
          window.scrollTo({
            top: Math.max(0, rangeRect.top + window.scrollY - 84),
            behavior: 'smooth',
          });
        }
      } catch {
        /* noop */
      }
      if (range) correctScrollIfRangeOffscreen(range);
      const target = placeholdersRef.current.get(memoId) || block;
      if (target) {
        const el = target as HTMLElement;
        const prevShadow = el.style.boxShadow;
        const prevTransition = el.style.transition;
        el.style.transition = 'box-shadow 0.3s ease';
        el.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
        window.setTimeout(() => {
          el.style.boxShadow = prevShadow;
          el.style.transition = prevTransition;
        }, 1600);
      }
    });
    return true;
  };

  // 一覧の「位置へ」等からのジャンプ要求。一覧が閉じた直後は位置特定が
  // まだ済んでいないことがあるため、見つかるまで少しの間試し続ける
  useEffect(() => {
    if (!focusRequest) return;
    openMemo(focusRequest.id);
    scheduleRef.current?.check();
    let tries = 0;
    const tryScroll = () => {
      tries += 1;
      const done = scrollToMemo(focusRequest.id);
      if (done || tries >= 20) window.clearInterval(timer);
    };
    const timer = window.setInterval(tryScroll, 150);
    const first = window.setTimeout(tryScroll, 60);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(first);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);

  if (memos.length === 0) return null;

  const jumpTo = (memoId: string) => {
    // 目盛りの点タップ: メモがある位置へ飛んで、そこで差し込みを開く
    openMemo(memoId);
    scrollToMemo(memoId);
  };

  return (
    <>
      {/* 文の直後への差し込み（1行バー＋開いた時の中身） */}
      {anchors.map((a) => {
        const memo = memos.find((m) => m.id === a.memoId);
        const placeholder = placeholders[a.memoId];
        if (!memo || !placeholder) return null;
        const state = memoState.get(memo.id);
        const open = openIds.has(memo.id);
        const preview = (memo.comment || memo.quoteText || '').replace(/\s+/g, ' ').trim();
        return createPortal(
          <div className="my-2 font-normal" data-testid={`side-memo-inline-bar-${memo.id}`}>
            <div
              className={`flex items-center gap-2 rounded-full border pl-3.5 pr-1.5 py-1.5 ${
                state?.unread
                  ? 'border-rose-300 bg-rose-50'
                  : 'border-orange-300 bg-orange-50'
              }`}
            >
              <NotebookPen
                className={`w-3.5 h-3.5 shrink-0 ${state?.unread ? 'text-rose-600' : 'text-orange-600'}`}
              />
              <span className="flex-1 min-w-0 truncate text-[13px] text-slate-700">
                <span className="font-black">{SIDE_MEMO_KIND_LABELS[memo.kind]}</span>
                {preview ? `：${preview}` : ''}
              </span>
              {state?.pending && (
                <span className="shrink-0 text-[10px] font-black bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded-full">
                  依頼中
                </span>
              )}
              {state?.unread && (
                <span className="shrink-0 w-2 h-2 rounded-full bg-rose-600 animate-pulse" aria-label="未読の返信あり" />
              )}
              <button
                type="button"
                onClick={() => toggleOpen(memo.id)}
                className="shrink-0 px-3 py-1 rounded-full bg-orange-700 hover:bg-orange-800 text-white text-[12px] font-black cursor-pointer active:scale-95"
                aria-expanded={open}
                aria-label={open ? '付箋メモを閉じる' : '付箋メモを開く'}
                data-testid={`side-memo-inline-toggle-${memo.id}`}
              >
                {open ? '閉じる' : '開く'}
              </button>
            </div>
            {open && (
              <div className="mt-1.5" data-testid="side-memo-popover" data-memo-id={memo.id}>
                <SideMemoCard
                  memo={memo}
                  replies={repliesByMemoId.get(memo.id) || []}
                  highlighted
                  onUpdateMemo={onUpdateMemo}
                  onRequestHelp={onRequestHelp}
                  onAskExternal={onAskExternal}
                  onCancelHelp={onCancelHelp}
                  onDeleteMemo={onDeleteMemo}
                  onReselect={onReselect}
                  repliesUnread={!!state?.unread}
                />
              </div>
            )}
          </div>,
          placeholder,
          memo.id
        );
      })}

      {createPortal(
        <div data-side-memo-anchors="" className="no-print">
          {/* 右端の目盛り */}
          {!hideChrome && anchors.length > 0 && (
            <div
              className="fixed right-0.5 w-3.5 z-40 pointer-events-none"
              style={{
                // iOSのスクロールバーのつまみは safe-area の内側を動く。
                // 点の置き場も同じ範囲にしないと、ホーム画面起動時に
                // 点がつまみより上へずれる（v268。実機スクショで計測）
                top: 'env(safe-area-inset-top, 0px)',
                bottom: 'env(safe-area-inset-bottom, 0px)',
              }}
              data-testid="side-memo-ticks"
              aria-label="付箋メモの位置"
            >
              {anchors.map((a) => {
                const state = memoState.get(a.memoId);
                return (
                  <button
                    key={a.memoId}
                    type="button"
                    onClick={() => jumpTo(a.memoId)}
                    className={`absolute right-0.5 w-2.5 h-2.5 rounded-full border border-white shadow cursor-pointer active:scale-90 pointer-events-auto ${
                      state?.unread
                        ? 'bg-rose-600 animate-pulse'
                        : state?.pending
                          ? 'bg-amber-500'
                          : 'bg-teal-600'
                    }`}
                    style={{ top: `calc(${(a.docFrac * 100).toFixed(2)}% - 5px)` }}
                    aria-label="付箋メモの位置へ移動"
                    data-testid={`side-memo-tick-${a.memoId}`}
                  />
                );
              })}
            </div>
          )}
        </div>,
        document.body
      )}
    </>
  );
}
