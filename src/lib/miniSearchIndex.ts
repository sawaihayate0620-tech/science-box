import MiniSearch from 'minisearch';
import type { MathProblem } from '../types';
import { extractEffectiveProblemText } from './problemUtils';

/**
 * MiniSearch による検索の補助インデックス。
 *
 * 役割は既存の3段構え検索（ProblemList の tokenMatchTier）の置き換えではなく、
 * その後ろに付く「4段目」:
 *   1 = そのまま一致 / 2 = 略称・「する」落としで一致 / 3 = 2文字の片の近い一致
 *   4 = MiniSearch のみが拾った一致（このモジュール）
 * 日本語は単語の区切りがないため、そのままでは MiniSearch の既定の割り方が
 * 文全体を1語にしてしまう。そこで割り方はブラウザ内蔵の Intl.Segmenter
 * （日本語・word単位）に任せる。辞書ファイルは配らない。
 * Intl.Segmenter が使えない環境では、空白・句読点で割り＋2文字の片を足す
 * 方式に落とし、検索自体は従来方式だけで動き続ける（呼び出し側で例外を握る）。
 *
 * インデックスに入れる範囲は既存検索の対象に合わせるが、解説全文
 * （analysisResult）だけは入れない。理由: 1,706問分の解説全文を割り直すと
 * 端末側の構築時間とメモリが重いことと、解説全文のそのまま一致は既存の
 * 1〜3段目が既に担っているため。4段目は「語の区切り・表記のゆれ・軽い
 * タイポで 1〜3段目が拾い切れないもの」を拾う補助に徹する。
 */

export const SUPPLEMENT_TIER = 4;

export const MINI_SEARCH_FIELDS = [
  'title',
  'university',
  'field',
  'problemText',
  'breakthrough',
  'strategy',
  'meta',
  'memo',
  'chat',
] as const;

export type MiniSearchField = (typeof MINI_SEARCH_FIELDS)[number];

interface SearchDoc {
  id: string;
  title: string;
  university: string;
  field: string;
  problemText: string;
  breakthrough: string;
  strategy: string;
  meta: string;
  memo: string;
  chat: string;
}

function normalizeText(str?: string | null): string {
  if (!str) return '';
  return str.normalize('NFKC').toLowerCase();
}

// 検索語として意味を持たない短い断片（助詞・補助動詞など）。
// AND 結合の検索でこれらが必須になると、言い回しの違いだけで落ちてしまう。
const STOP_SEGMENTS = new Set([
  'する', 'いる', 'ある', 'なる', 'れる', 'られる', 'たい', 'です', 'ます',
  'こと', 'もの', 'ため', 'よう', 'とき',
]);

function isDroppableSegment(seg: string): boolean {
  if (STOP_SEGMENTS.has(seg)) return true;
  // ひらがな1文字はほぼ助詞・助動詞の一部なので落とす（漢字1文字は残す）
  if (seg.length === 1 && /^\p{Script=Hiragana}$/u.test(seg)) return true;
  return false;
}

let cachedSegmenter: Intl.Segmenter | null | undefined;

function getSegmenter(): Intl.Segmenter | null {
  if (cachedSegmenter !== undefined) return cachedSegmenter;
  try {
    cachedSegmenter =
      typeof Intl !== 'undefined' && typeof (Intl as any).Segmenter === 'function'
        ? new Intl.Segmenter('ja', { granularity: 'word' })
        : null;
  } catch {
    cachedSegmenter = null;
  }
  return cachedSegmenter;
}

/**
 * 日本語テキストを検索用の語に割る。
 * forceFallback はテスト用（Segmenter が無い環境の再現）。
 */
export function tokenizeJapanese(
  text?: string | null,
  opts?: { forceFallback?: boolean }
): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const segmenter = opts?.forceFallback ? null : getSegmenter();
  const out: string[] = [];
  if (segmenter) {
    for (const part of segmenter.segment(norm)) {
      if (!part.isWordLike) continue;
      const seg = part.segment.trim();
      if (!seg || isDroppableSegment(seg)) continue;
      out.push(seg);
    }
    return out;
  }
  // フォールバック: 空白・句読点で割り、長い塊には2文字の片も足す
  for (const chunk of norm.split(/[\s、。,.:：;；!?！？・「」『』（）()[\]{}"'/\\|]+/)) {
    const c = chunk.trim();
    if (!c || isDroppableSegment(c)) continue;
    out.push(c);
    if (c.length >= 3) {
      for (let i = 0; i + 2 <= c.length; i++) out.push(c.slice(i, i + 2));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// インデックスの構築と使い回し
// ---------------------------------------------------------------------------

/**
 * 索引に入れる1問分の文書を作る。
 * 同じ文章を2回割らないための重複除去（v285）:
 * - 問題文と解説第1章からの抽出はほぼ同じ文章。一方が他方を含むなら長い方だけ。
 * - 突破口が戦略・突破口の文章にそのまま含まれている問題が約1/3ある
 *   （実データ1,787問中659問・約95万字）。解説範囲の検索は
 *   breakthrough＋strategy＋meta をまとめて見るので、strategy 側で
 *   同じ語に当たる。突破口欄を空にしても当たる問題の集合は変わらない
 *   （スコアの付き方は変わるが、補助ヒットは段の集合としてしか使われない）。
 */
export function buildMiniSearchDoc(p: MathProblem): SearchDoc {
  const rawProblemText = (p.problemText || '').trim();
  const effective = extractEffectiveProblemText(p).trim();
  const problemText =
    !rawProblemText ? effective
    : !effective ? rawProblemText
    : effective.includes(rawProblemText) ? effective
    : rawProblemText.includes(effective) ? rawProblemText
    : `${rawProblemText} ${effective}`;
  const breakthrough = p.breakthroughPoint || '';
  const strategy = p.strategyAndBreakthrough || '';
  return {
    id: p.id,
    title: p.title || '',
    university: p.university || '',
    field: p.field || '',
    problemText,
    breakthrough:
      breakthrough.trim() && strategy.includes(breakthrough.trim()) ? '' : breakthrough,
    strategy,
    meta: p.metaSolutionRule || '',
    memo: p.insightMemo || '',
    chat: (p.chatHistory || []).map((c) => c.text || '').filter(Boolean).join(' '),
  };
}

const buildDoc = buildMiniSearchDoc;

let fingerprintCacheFor: MathProblem[] | null = null;
let fingerprintCacheValue = '';

/** 問題集合の指紋。テキストが変われば（updatedAt が変わらなくても）変わる。 */
export function problemsFingerprint(problems: MathProblem[]): string {
  // 同じ配列への再計算を避ける（検索のたびに全問分を連結していた）。
  // 問題が変われば配列自体が作り直される前提で、参照が同じなら中身も同じ。
  if (fingerprintCacheFor === problems) return fingerprintCacheValue;
  const fp = problems
    .map((p) => {
      const len =
        (p.title?.length || 0) +
        (p.university?.length || 0) +
        (p.field?.length || 0) +
        (p.problemText?.length || 0) +
        (p.breakthroughPoint?.length || 0) +
        (p.strategyAndBreakthrough?.length || 0) +
        (p.metaSolutionRule?.length || 0) +
        // メモは同文字数の書き換えでも指紋が変わるよう本文そのものを含める（v291）
        (p.insightMemo?.length || 0) +
        (p.chatHistory?.length || 0);
      return `${p.id}:${p.updatedAt || p.createdAt || ''}:${len}:${p.insightMemo || ''}`;
    })
    .join('|');
  fingerprintCacheFor = problems;
  fingerprintCacheValue = fp;
  return fp;
}

/**
 * タイポ許容の度合い。MiniSearch の割合指定は「割合×語長を四捨五入」なので、
 * 0.3 を一律にかけると2文字語でも1文字違い（面積と内積など、意味が全く
 * 違う語同士）が当たってしまう。2文字以下はタイポ許容なし、3文字以上は
 * 割合 0.2（おおむね1文字違いまで）に抑える。
 */
export function fuzzyForTerm(term: string): boolean | number {
  if (term.length <= 2) return false;
  return 0.2;
}

let cachedIndex: MiniSearch<SearchDoc> | null = null;
/** 索引に入っている問題（参照と文書）。差分更新の判定に使う（v291）。 */
let indexedDocs = new Map<string, { ref: MathProblem; doc: SearchDoc }>();
let buildCount = 0;

/** テスト・計測用: インデックスを実際に作り直した回数（差分更新は数えない）。 */
export function getMiniSearchBuildCount(): number {
  return buildCount;
}

function createEmptyIndex(): MiniSearch<SearchDoc> {
  return new MiniSearch<SearchDoc>({
    fields: [...MINI_SEARCH_FIELDS],
    storeFields: [],
    tokenize: (text) => tokenizeJapanese(text),
    processTerm: (term) => normalizeText(term).trim() || null,
    searchOptions: {
      prefix: true,
      fuzzy: fuzzyForTerm,
      combineWith: 'AND',
    },
  });
}

function docsEqual(a: SearchDoc, b: SearchDoc): boolean {
  return MINI_SEARCH_FIELDS.every((f) => a[f] === b[f]);
}

/**
 * 完成済み索引へ差分だけを反映する（v291）。
 * 変わった問題の判定はオブジェクト同一性: 状態更新は変更した問題だけ
 * 新しいオブジェクトになるので、同じ参照＝索引対象テキストも同じ。
 * 同文字数のメモ編集でも参照が変わるため必ず反映される。
 * 印付けだけの変更は文書が同じなので置き換え自体を省く。
 */
function applyIndexDiff(problems: MathProblem[]): void {
  if (!cachedIndex) return;
  const seen = new Set<string>();
  for (const p of problems) {
    if (!p?.id || seen.has(p.id)) continue;
    seen.add(p.id);
    const prev = indexedDocs.get(p.id);
    if (prev && prev.ref === p) continue;
    const doc = buildDoc(p);
    if (prev && docsEqual(prev.doc, doc)) {
      indexedDocs.set(p.id, { ref: p, doc: prev.doc });
      continue;
    }
    if (prev) cachedIndex.replace(doc);
    else cachedIndex.add(doc);
    indexedDocs.set(p.id, { ref: p, doc });
  }
  for (const id of [...indexedDocs.keys()]) {
    if (!seen.has(id)) {
      cachedIndex.discard(id);
      indexedDocs.delete(id);
    }
  }
}

/** 参照が変わった問題の数（差分更新で済むか全再構築かの判定用）。 */
function countChangedRefs(problems: MathProblem[]): number {
  let changed = 0;
  const seen = new Set<string>();
  for (const p of problems) {
    if (!p?.id || seen.has(p.id)) continue;
    seen.add(p.id);
    const prev = indexedDocs.get(p.id);
    if (!prev || prev.ref !== p) changed++;
  }
  for (const id of indexedDocs.keys()) {
    if (!seen.has(id)) changed++;
  }
  return changed;
}

export function getProblemMiniSearch(problems: MathProblem[]): MiniSearch<SearchDoc> {
  if (cachedIndex) {
    applyIndexDiff(problems);
    return cachedIndex;
  }
  const index = createEmptyIndex();
  const docs = new Map<string, { ref: MathProblem; doc: SearchDoc }>();
  for (const p of problems) {
    if (!p?.id || docs.has(p.id)) continue;
    const doc = buildDoc(p);
    index.add(doc);
    docs.set(p.id, { ref: p, doc });
  }
  cachedIndex = index;
  indexedDocs = docs;
  buildCount++;
  return index;
}

// ---------------------------------------------------------------------------
// 非同期構築（v270、区切りは v285 で細分化、差分更新は v291）
// 全問題を一括で割ると初回検索で数秒固まるため、一覧を開いた後に
// 少しずつ作る。完成するまでは補助ヒットを出さず（部分結果は出さない）、
// 完成したら購読者へ知らせて検索結果へ足し直してもらう。
// 一度完成した後は、印付け・メモ編集などの小さな変更は差分更新で即反映し、
// 受信・合体のような全入れ替えだけ非同期で作り直す。その間も古い索引で
// 検索し続けられるので「一致なし→突然出現」にはならない（v291）。
//
// v285 の実測（実データ1,787問）: 40問区切りだと1区切りが250〜550ms
// かかり、開いてから約20秒間固まりが連打されていた。1問の索引化は
// 数msなので、1問ごとに時間を見て上限8msで区切れば、1回の固まりは
// 「8ms＋1問分」に収まる。文書作り（buildDoc）も区切りの中で1問ずつ
// 行い、開始時に全問分を一括で作らない。
// ---------------------------------------------------------------------------

/** これ以下の問題数なら同期構築でも固まらないので、そのまま作る。 */
export const MINI_SEARCH_SYNC_BUILD_LIMIT = 200;

/** 変わった問題がこれ以下なら差分更新を同期で行う（1問数ms）。 */
export const MINI_SEARCH_DIFF_SYNC_LIMIT = 100;

/** 1区切りで使う時間の上限（ms）。1問ごとに確認するので超え方は1問分まで。 */
export const MINI_SEARCH_SLICE_BUDGET_MS = 8;

/** 一覧を開いた直後のスクロールと競合しないよう、構築開始を遅らせる時間。 */
export const MINI_SEARCH_START_DELAY_MS = 1000;

let building = false;
/** 構築の世代。新しい構築・差分更新が来たら古い構築を捨てる。 */
let buildingGeneration = 0;
/** 開始待ちの構築を今すぐ始めるための入口（検索が来たら前倒しする）。 */
let expediteBuilding: (() => void) | null = null;
let readyVersion = 0;
const readyListeners = new Set<() => void>();

/** 索引を構築中か（画面が「一致なし」と誤表示しないための判定、v291）。 */
export function isMiniSearchBuilding(): boolean {
  return building;
}

/** 索引が完成したときに呼ばれる購読。戻り値は解除関数。 */
export function subscribeMiniSearchReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => { readyListeners.delete(listener); };
}

/** 完成のたびに増える版数。画面側の再計算の合図に使う。 */
export function getMiniSearchReadyVersion(): number {
  return readyVersion;
}

function notifyReady(): void {
  readyVersion++;
  for (const listener of [...readyListeners]) {
    try { listener(); } catch { /* 購読側の失敗で構築を止めない */ }
  }
}

const nowMs = (): number =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

function startAsyncBuild(problems: MathProblem[], urgent: boolean): void {
  const generation = ++buildingGeneration;
  building = true;
  const index = createEmptyIndex();
  const docs = new Map<string, { ref: MathProblem; doc: SearchDoc }>();
  let cursor = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const step = () => {
    timer = null;
    if (generation !== buildingGeneration) return; // 新しい構築・差分に置き換わった
    const startedAt = nowMs();
    // 1問ごとに時間を見る。最低1問は進める（巨大な1問でも止まらない）。
    do {
      const p = problems[cursor];
      cursor++;
      if (!p?.id || docs.has(p.id)) continue;
      const doc = buildDoc(p);
      index.add(doc);
      docs.set(p.id, { ref: p, doc });
    } while (
      cursor < problems.length &&
      nowMs() - startedAt < MINI_SEARCH_SLICE_BUDGET_MS
    );
    if (cursor < problems.length) {
      // 次の区切りはタイマーへ譲り、スクロール等の描画を挟ませる
      timer = setTimeout(step, 0);
      return;
    }
    building = false;
    expediteBuilding = null;
    cachedIndex = index;
    indexedDocs = docs;
    buildCount++;
    notifyReady();
  };
  expediteBuilding = () => {
    if (timer === null) return; // 既に区切り実行中か、開始済み
    clearTimeout(timer);
    timer = setTimeout(step, 0);
  };
  timer = setTimeout(step, urgent ? 0 : MINI_SEARCH_START_DELAY_MS);
}

/**
 * 索引が無ければ少しずつ作り始める。使える索引があれば true。
 * 完成済み索引がある場合、小さな変更は差分更新で即反映して true、
 * 全入れ替え級の変更は古い索引を使いながら裏で作り直して true を返す
 * （検索は止めない。完成時に購読者へ知らせる）。
 * 通常は開始を少し遅らせて一覧を開いた直後の操作と競合させない。
 * 検索から呼ばれたとき（urgent）は遅らせず、開始待ちなら前倒しする。
 */
export function ensureProblemMiniSearchAsync(
  problems: MathProblem[],
  opts?: { urgent?: boolean }
): boolean {
  if (cachedIndex) {
    if (countChangedRefs(problems) <= MINI_SEARCH_DIFF_SYNC_LIMIT) {
      // 差分で追いつける。進行中の作り直しがあれば捨てる
      buildingGeneration++;
      building = false;
      expediteBuilding = null;
      applyIndexDiff(problems);
      return true;
    }
    if (!building) startAsyncBuild(problems, !!opts?.urgent);
    else if (opts?.urgent) expediteBuilding?.();
    return true;
  }
  if (building) {
    if (opts?.urgent) expediteBuilding?.();
    return false;
  }
  if (problems.length <= MINI_SEARCH_SYNC_BUILD_LIMIT) {
    getProblemMiniSearch(problems);
    return true;
  }
  startAsyncBuild(problems, !!opts?.urgent);
  return false;
}

/** 使える索引を返す。初回構築中だけ null（部分結果は出さない）。 */
function getReadyIndexOrStartBuild(problems: MathProblem[]): MiniSearch<SearchDoc> | null {
  if (cachedIndex) {
    ensureProblemMiniSearchAsync(problems, { urgent: true });
    return cachedIndex;
  }
  if (problems.length <= MINI_SEARCH_SYNC_BUILD_LIMIT) {
    return getProblemMiniSearch(problems);
  }
  // 検索が実際に来たので、開始待ちなら前倒しして作る
  ensureProblemMiniSearchAsync(problems, { urgent: true });
  return null;
}

// ---------------------------------------------------------------------------
// 補助検索
// ---------------------------------------------------------------------------

/**
 * 既存の段で拾えなかった問題を MiniSearch で探す。
 * rawTokens はスペース区切りの検索語（正規化前でもよい）。
 * 戻り値は problemId -> MiniSearch のスコア（大きいほど合っている）。
 */
export function searchMiniSearchSupplement(
  problems: MathProblem[],
  rawTokens: string[],
  fields?: MiniSearchField[]
): Map<string, number> {
  const terms: string[] = [];
  for (const t of rawTokens) {
    for (const seg of tokenizeJapanese(t)) {
      if (!terms.includes(seg)) terms.push(seg);
    }
  }
  const out = new Map<string, number>();
  if (terms.length === 0 || problems.length === 0) return out;
  const index = getReadyIndexOrStartBuild(problems);
  if (!index) return out; // 構築中: 1〜3段目の結果だけ先に出し、完成時に足し直す
  const results = index.search({
    combineWith: 'AND',
    prefix: true,
    fuzzy: fuzzyForTerm,
    ...(fields && fields.length > 0 ? { fields: [...fields] } : {}),
    boost: { title: 3, university: 2, field: 2, breakthrough: 2 },
    queries: terms,
  });
  for (const r of results) {
    out.set(String(r.id), r.score);
  }
  return out;
}

/**
 * 補助検索のヒットを段の表へ統合する。
 * 既に段が付いている問題は絶対に上書きしない（完全一致が最優先の約束）。
 * 戻り値は新しく4段目として足した件数。
 */
export function mergeSupplementIntoTierMap(
  tierMap: Map<string, number>,
  supplement: Map<string, number>
): number {
  let added = 0;
  for (const id of supplement.keys()) {
    if (!tierMap.has(id)) {
      tierMap.set(id, SUPPLEMENT_TIER);
      added++;
    }
  }
  return added;
}
