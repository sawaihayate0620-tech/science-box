/**
 * 付箋メモ（v211〜）
 *
 * 解説を読みながら、分からなかった箇所を文字選択して引用カードとして
 * 問題ごとの付箋メモ（右から展開する引き出し）に残す記録。
 * 「助けを呼ぶ」を押したメモは依頼中になり、巡回のMuseが問題文・解説・
 * 引用・本人の疑問を読んで、返信の形で噛み砕いて答える
 * （返信は muse_patrol.json の sideMemoReplies にメモID付きで入る）。
 *
 * 気づきメモ（問題ごとの自由メモ）・選択式ミス記録（間違えた箇所）とは
 * 役割を分ける。保存は localStorage（Dexie 移行対象）、端末間共有は
 * side_memos.json。マージは記録IDの和集合＋updatedAt 新しい方、
 * 削除は deleted_ids.json の墓標で伝播する（selectedMistakes と同じ形）。
 */

export type SideMemoKind = 'wakaranai' | 'gimon' | 'kizuki';

export const SIDE_MEMO_KIND_LABELS: Record<SideMemoKind, string> = {
  wakaranai: '分からない',
  gimon: '疑問',
  kizuki: '気づき',
};

export interface SideMemo {
  id: string;
  /** 紐づく問題のID */
  problemId: string;
  /** 引用元の章（見出し。無ければ null） */
  sectionTitle: string | null;
  /** 解説セクションの通し番号（0始まり） */
  sectionIndex: number;
  /** 選択した引用文（Markdown + LaTeX の原文） */
  quoteText: string;
  /**
   * 引用元（v212〜）。'chat' は保存された質疑応答ノートからの引用。
   * 無い（undefined）ものは解説本文からの引用（v211 以前の既存データ互換）。
   * 巡回が文脈を取り違えないための印。
   */
  source?: 'chat';
  /**
   * 引用箇所の前後の文脈（v213〜、位置特定用）。選択時に引用の直前・直後の
   * 表示テキストを少しだけ残し、再描画時に同じ引用文が複数あっても
   * どの位置かを見分ける。無い既存データは引用文だけで探す。
   */
  anchorBefore?: string;
  anchorAfter?: string;
  /** 本人の一言メモ・疑問（空でもよい） */
  comment: string;
  kind: SideMemoKind;
  /** 「助けを呼ぶ」を押した日時 ISO。未依頼は null */
  helpRequestedAt: string | null;
  /**
   * 助け依頼を取り消した日時 ISO（v213〜）。依頼時刻より新しければ未依頼。
   * 単に helpRequestedAt を null に戻すとマージで復活するため、取り消しの
   * 事実自体を時刻で残し、依頼・取り消しとも新しい方を採る。
   */
  helpCancelledAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export const SIDE_MEMOS_STORAGE_KEY = 'science_side_memos';

import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';

let memoSeq = 0;

export function createSideMemoId(at: string = new Date().toISOString()): string {
  memoSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `side_${Date.parse(at).toString(36)}_${rand}_${memoSeq.toString(36)}`;
}

/** 新しい順（createdAt 降順、同刻はID順） */
export function sortSideMemos(records: SideMemo[]): SideMemo[] {
  return [...records].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

export function sanitizeSideMemos(raw: unknown): SideMemo[] {
  if (!Array.isArray(raw)) return [];
  const out: SideMemo[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<SideMemo>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
    const quoteText = typeof r.quoteText === 'string' ? r.quoteText.trim() : '';
    if (!problemId || !quoteText) continue;
    seen.add(r.id);
    const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
    const updatedAt = validIso(r.updatedAt) || createdAt;
    const sectionTitleRaw = typeof r.sectionTitle === 'string' ? r.sectionTitle.trim() : '';
    out.push({
      id: r.id,
      problemId,
      sectionTitle: sectionTitleRaw ? sectionTitleRaw : null,
      sectionIndex:
        typeof r.sectionIndex === 'number' && Number.isFinite(r.sectionIndex) && r.sectionIndex >= 0
          ? Math.floor(r.sectionIndex)
          : 0,
      quoteText,
      ...(r.source === 'chat' ? { source: 'chat' as const } : {}),
      ...(typeof r.anchorBefore === 'string' && r.anchorBefore
        ? { anchorBefore: r.anchorBefore.slice(-120) }
        : {}),
      ...(typeof r.anchorAfter === 'string' && r.anchorAfter
        ? { anchorAfter: r.anchorAfter.slice(0, 120) }
        : {}),
      comment: typeof r.comment === 'string' ? r.comment : '',
      kind: r.kind === 'gimon' || r.kind === 'kizuki' ? r.kind : 'wakaranai',
      helpRequestedAt: validIso(r.helpRequestedAt),
      helpCancelledAt: validIso(r.helpCancelledAt),
      createdAt,
      updatedAt,
    });
  }
  return sortSideMemos(out);
}

/**
 * 端末間マージ: ID の和集合、同一IDは updatedAt が新しい方。
 * ただし helpRequestedAt は「依頼した事実」を消さないよう、
 * 片方にだけあればそちらを残す（古い端末の編集で依頼が消えないため）。
 */
export function mergeSideMemos(
  local: SideMemo[],
  cloud: SideMemo[],
  deletedIds?: Set<string>
): SideMemo[] {
  const byId = new Map<string, SideMemo>();
  for (const r of [...(cloud || []), ...(local || [])]) {
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    const prev = byId.get(r.id);
    if (!prev) {
      byId.set(r.id, r);
      continue;
    }
    const winner = (r.updatedAt || '') >= (prev.updatedAt || '') ? r : prev;
    // 依頼・取り消しはどちらも「起きた事実」として新しい方を残す。
    // 取り消しが依頼より新しければ未依頼、再依頼が取り消しより新しければ依頼中。
    const later = (a?: string | null, b?: string | null) =>
      !a ? b || null : !b ? a : a >= b ? a : b;
    const helpRequestedAt = later(prev.helpRequestedAt, r.helpRequestedAt);
    const helpCancelledAt = later(prev.helpCancelledAt, r.helpCancelledAt);
    byId.set(r.id, { ...winner, helpRequestedAt, helpCancelledAt });
  }
  const deleted = deletedIds || new Set<string>();
  return sortSideMemos(Array.from(byId.values()).filter((r) => !deleted.has(r.id)));
}

export function loadSideMemos(): SideMemo[] {
  void ensureDexieCollectionMigration(SIDE_MEMOS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(SIDE_MEMOS_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeSideMemos(JSON.parse(cached));
    } catch {
      /* fall back to legacy below */
    }
  }
  try {
    const raw = localStorage.getItem(SIDE_MEMOS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSideMemos(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveSideMemos(records: SideMemo[]): void {
  persistDexieCollection(SIDE_MEMOS_STORAGE_KEY, JSON.stringify(records), countArrayJson);
}

/**
 * 助け依頼が未回答か。依頼時刻より新しい返信があれば回答済み。
 * replies はそのメモへの返信の createdAt 一覧。
 */
export function isSideMemoHelpPending(
  memo: Pick<SideMemo, 'helpRequestedAt' | 'helpCancelledAt'>,
  replyCreatedAts: string[]
): boolean {
  if (!memo.helpRequestedAt) return false;
  if (memo.helpCancelledAt && memo.helpCancelledAt >= memo.helpRequestedAt) return false;
  return !replyCreatedAts.some((at) => at > (memo.helpRequestedAt as string));
}

/** 助け依頼が取り消し済みか（依頼より新しい取り消しがある） */
export function isSideMemoHelpCancelled(
  memo: Pick<SideMemo, 'helpRequestedAt' | 'helpCancelledAt'>
): boolean {
  return !!(
    memo.helpRequestedAt &&
    memo.helpCancelledAt &&
    memo.helpCancelledAt >= memo.helpRequestedAt
  );
}

/**
 * 位置特定のための正規化（v213〜）。
 * 引用文は Markdown＋LaTeX 原文、描画済み本文は表示テキストなので、
 * 記号・空白・Markdown の飾りを落として文字と数字だけ比べる。
 * 例: 「$x^2$ の値」→「x2の値」。描画側も同じ正規化を通す
 * （KaTeX の注釈テキストには TeX 原文が入っているため一致する）。
 */
export function normalizeForAnchor(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[^0-9a-z぀-ヿ㐀-鿿豈-﫿]/g, '');
}

const normalizeCharCache = new Map<string, string>();

/**
 * normalizeForAnchor の1文字版（本文索引を文字ごとに作る時の高速化用）。
 * よく出る文字（英数字・かな・漢字）は範囲判定だけで返し、それ以外は
 * normalizeForAnchor そのものを通して覚えるので、結果は常に一致する
 * （句読点などは繰り返し出るためキャッシュが効く）。
 */
export function normalizeForAnchorChar(ch: string): string {
  const code = ch.charCodeAt(0);
  if (
    (code >= 48 && code <= 57) || // 0-9
    (code >= 97 && code <= 122) || // a-z
    (code >= 0x3040 && code <= 0x30ff) || // ぀-ヿ
    (code >= 0x3400 && code <= 0x9fff) || // 㐀-鿿
    (code >= 0xf900 && code <= 0xfaff) // 豈-﫿
  ) {
    return ch;
  }
  if (code >= 65 && code <= 90) return ch.toLowerCase(); // A-Z
  let cached = normalizeCharCache.get(ch);
  if (cached === undefined) {
    cached = normalizeForAnchor(ch);
    normalizeCharCache.set(ch, cached);
  }
  return cached;
}

/**
 * 付箋メモの位置特定結果が変わりうる要素だけの署名。
 * コメント・種類・依頼状態・更新時刻の変更では位置・ハイライトは
 * 変わらない（バーの表示は React の再描画で追随する）ため含めない。
 * 未読はハイライトの濃さに効くので含める。
 * 署名が同じ間は全文索引の再構築・包み直しをせず、位置だけ測り直す。
 */
export function sideMemoLocateKey(
  problemId: string,
  memos: Pick<SideMemo, 'id' | 'quoteText' | 'anchorBefore' | 'anchorAfter' | 'source' | 'createdAt'>[],
  unreadIds: ReadonlySet<string>
): string {
  return JSON.stringify([
    problemId,
    memos.map((m) => [
      m.id,
      m.quoteText,
      m.anchorBefore || '',
      m.anchorAfter || '',
      m.source || '',
      m.createdAt,
      unreadIds.has(m.id) ? 1 : 0,
    ]),
  ]);
}

/**
 * 正規化済み本文の中から引用の位置を探す（v213〜）。
 * 引用全文で見つからなければ前半・後半の断片で探し、
 * 複数候補がある時は前後の文脈（anchorBefore/After）で見分ける。
 * 返り値は正規化済み本文中の開始・終了位置。見つからなければ null。
 */
export function findAnchorRange(
  normalizedBody: string,
  quoteText: string,
  anchorBefore?: string,
  anchorAfter?: string
): { start: number; end: number } | null {
  const quote = normalizeForAnchor(quoteText);
  if (!normalizedBody || quote.length < 2) return null;
  const before = normalizeForAnchor(anchorBefore || '');
  const after = normalizeForAnchor(anchorAfter || '');

  const candidatesFor = (needle: string): number[] => {
    const out: number[] = [];
    let from = 0;
    while (out.length < 50) {
      const idx = normalizedBody.indexOf(needle, from);
      if (idx < 0) break;
      out.push(idx);
      from = idx + 1;
    }
    return out;
  };

  const pick = (needle: string): { start: number; end: number } | null => {
    const hits = candidatesFor(needle);
    if (hits.length === 0) return null;
    if (hits.length === 1) return { start: hits[0], end: hits[0] + needle.length };
    let best = hits[0];
    let bestScore = -1;
    for (const hit of hits) {
      let score = 0;
      if (before) {
        const tail = before.slice(-24);
        const windowBefore = normalizedBody.slice(Math.max(0, hit - tail.length), hit);
        if (windowBefore.endsWith(tail)) score += 2;
        else if (tail && windowBefore.includes(tail.slice(-8))) score += 1;
      }
      if (after) {
        const head = after.slice(0, 24);
        const windowAfter = normalizedBody.slice(hit + needle.length, hit + needle.length + head.length);
        if (windowAfter.startsWith(head)) score += 2;
        else if (head && windowAfter.includes(head.slice(0, 8))) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = hit;
      }
    }
    return { start: best, end: best + needle.length };
  };

  const full = pick(quote);
  if (full) return full;
  // 全文が一致しない（数式の描画差など）場合は断片で探す。
  // 数式が複数散らばると半分の断片にも描画差が入るため、短い断片まで段階的に試す（v217〜）
  const fragLens = Array.from(
    new Set([
      Math.max(8, Math.floor(quote.length / 2)),
      Math.max(8, Math.floor(quote.length / 3)),
      16,
      12,
      8,
    ])
  )
    .filter((len) => len < quote.length)
    .sort((a, b) => b - a);
  for (const fragLen of fragLens) {
    const headHit = pick(quote.slice(0, fragLen));
    if (headHit) return { start: headHit.start, end: Math.min(normalizedBody.length, headHit.start + quote.length) };
    const tailHit = pick(quote.slice(-fragLen));
    if (tailHit) return { start: Math.max(0, tailHit.end - quote.length), end: tailHit.end };
  }
  // 前後の文脈で挟んで探す: 引用の直前・直後の文が分かれば、その間が引用の位置
  if (before.length >= 6 && after.length >= 6) {
    const beforeTail = before.slice(-16);
    const afterHead = after.slice(0, 16);
    for (const bHit of candidatesFor(beforeTail)) {
      const gapStart = bHit + beforeTail.length;
      const aIdx = normalizedBody.indexOf(afterHead, gapStart);
      if (aIdx >= gapStart && aIdx - gapStart <= quote.length + 80) {
        return { start: gapStart, end: Math.max(gapStart + 1, aIdx) };
      }
    }
  }
  // 引用の真ん中の断片でも探す（v218〜）。
  // 引用の前半・後半の両方に数式の描画差（描画済み文字で保存された数式など）が
  // 入ると頭尾の断片は外れるが、間の日本語部分は本文と一致することが多い。
  // 長い断片から、引用全体をずらしながら試す。
  for (const fragLen of [24, 16, 12, 10, 8]) {
    if (fragLen >= quote.length) continue;
    const step = Math.max(4, Math.floor(fragLen / 2));
    for (let offset = step; offset + fragLen <= quote.length; offset += step) {
      const frag = quote.slice(offset, offset + fragLen);
      // 数式記号だけの断片は別の場所に当たりやすいので、日本語を含む断片だけ使う
      const jpCount = (frag.match(/[぀-ヿ㐀-鿿]/g) || []).length;
      if (jpCount < Math.min(6, fragLen - 2)) continue;
      const hit = pick(frag);
      if (hit) {
        const start = Math.max(0, hit.start - offset);
        return { start, end: Math.min(normalizedBody.length, start + quote.length) };
      }
    }
  }
  return null;
}
