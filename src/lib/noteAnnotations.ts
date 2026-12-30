/**
 * 経験則ノートのコメントと箇条書きグループ紐付け（v321〜）の純粋関数。
 *
 * 保存先はノート自体（cross_notes.json の各ノートの noteComments /
 * bulletGroupLinks）。本文（content）は書き換えない。
 *
 * アンカーの考え方:
 * - コメントは選択した表示テキスト（quoteText）＋前後の文脈で位置を探す。
 * - グループ紐付けはグループ頭の行の原文（anchorText）＋前後のグループ頭で探す。
 * - 本文を書き換えて原文が消えたら、似た行・断片へ寄せる（fuzzy）。
 *   それでも見つからなければ「行き先不明」として画面下に残し、消さない。
 * - 削除は deletedAt を付けた記録を残す。端末間マージは ID の和集合で
 *   updatedAt が新しい方を採るので、古い版の端末が送ってきても
 *   コメント・紐付けは消えず、削除も復活しない。
 */
import type {
  CrossProblemNote,
  NoteBulletGroupLink,
  NoteComment,
  NoteCommentResolution,
  NoteProposalChangeRecord,
} from '../types';
import { normalizeForAnchor } from './sideMemos';

let seq = 0;
function newId(prefix: string): string {
  seq += 1;
  const rand = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${Date.now().toString(36)}_${rand}_${seq.toString(36)}`;
}
export function createNoteCommentId(): string {
  return newId('ncom');
}
export function createBulletGroupLinkId(): string {
  return newId('glink');
}

/** 決定的なID（提案の再適用で重複しないため） */
export function bulletGroupLinkIdForProposal(
  proposalId: string,
  anchorText: string,
  problemId: string
): string {
  let h = 5381;
  const s = `${anchorText}\n${problemId}`;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return `glink_prop_${proposalId}_${h.toString(36)}`;
}

// ---------------------------------------------------------------------------
// 箇条書きグループの分割
// ---------------------------------------------------------------------------

export interface NoteBlock {
  kind: 'group' | 'other';
  /** このブロックの原文行（表示は RenderMarkdown にそのまま渡す） */
  lines: string[];
  /** グループ頭の行の原文（kind='group' の時） */
  headText?: string;
  /** 前のグループ頭の行（見分け用） */
  prevHeadText?: string;
  /** 次のグループ頭の行（見分け用） */
  nextHeadText?: string;
  /** ブロックの通し番号（React key 用） */
  index: number;
}

const BULLET_RE = /^(\s*)(・|[-*+]\s+|\d+[.)]\s+)(.*)$/;

function indentWidth(line: string): number {
  let w = 0;
  for (const ch of line) {
    if (ch === ' ') w += 1;
    else if (ch === '\t') w += 4;
    else if (ch === '　') w += 2;
    else break;
  }
  return w;
}

interface LineInfo {
  raw: string;
  isBullet: boolean;
  isFinger: boolean;
  indent: number;
  text: string;
}

function lineInfo(raw: string): LineInfo {
  const m = raw.match(BULLET_RE);
  if (!m) return { raw, isBullet: false, isFinger: false, indent: indentWidth(raw), text: raw.trim() };
  const text = (m[3] || '').trim();
  return {
    raw,
    isBullet: true,
    isFinger: text.startsWith('👆'),
    indent: indentWidth(raw),
    text,
  };
}

/**
 * 本文を「箇条書きグループ」と「その他」に分ける。
 * グループ = 頭の箇条書き行（👆でない最上位の行）＋その下に続く
 * 👆行・入れ子の箇条書き・字下げされた続き行。
 * マイルールの「・頭 / ・👆理由」と、チートシートの「- 頭 /   - 👆理由」の
 * 両方を同じ形で扱う。見出し・普通の段落・空行でグループは終わる。
 */
export function parseNoteBlocks(content: string): NoteBlock[] {
  const lines = (content || '').split('\n');
  const blocks: NoteBlock[] = [];
  let other: string[] = [];
  const flushOther = () => {
    // 前後の空行だけの塊は落とす（表示の余白はブロック側で付ける）
    while (other.length > 0 && other[0].trim() === '') other.shift();
    while (other.length > 0 && other[other.length - 1].trim() === '') other.pop();
    if (other.length > 0) blocks.push({ kind: 'other', lines: other, index: blocks.length });
    other = [];
  };

  let i = 0;
  while (i < lines.length) {
    const info = lineInfo(lines[i]);
    const isGroupHead = info.isBullet && !info.isFinger && info.indent < 2;
    if (!isGroupHead) {
      other.push(lines[i]);
      i += 1;
      continue;
    }
    flushOther();
    const groupLines = [lines[i]];
    const headIndent = info.indent;
    i += 1;
    while (i < lines.length) {
      const next = lineInfo(lines[i]);
      if (lines[i].trim() === '') break;
      if (next.isFinger) {
        groupLines.push(lines[i]);
        i += 1;
        continue;
      }
      // 入れ子の箇条書き・字下げされた続き行はグループの一部
      if (next.indent > headIndent) {
        groupLines.push(lines[i]);
        i += 1;
        continue;
      }
      break;
    }
    blocks.push({
      kind: 'group',
      lines: groupLines,
      headText: lines[i - groupLines.length].trim(),
      index: blocks.length,
    });
  }
  flushOther();

  const groups = blocks.filter((b) => b.kind === 'group');
  groups.forEach((g, idx) => {
    g.prevHeadText = idx > 0 ? groups[idx - 1].headText : undefined;
    g.nextHeadText = idx < groups.length - 1 ? groups[idx + 1].headText : undefined;
  });
  blocks.forEach((b, idx) => {
    b.index = idx;
  });
  return blocks;
}

// ---------------------------------------------------------------------------
// 見出しの見分け（表示だけ。v350〜）
// ---------------------------------------------------------------------------

/**
 * 番号付きの短い見出し行かどうか（例: 「1. 発火シグナル」「4. 初手に書く1行」）。
 * 分析ノートの番号付き対策行（「1. 解く前にメモ：…」のように説明が続く行）や
 * 普通の番号付き文を誤判定しないよう、短くて句読点・矢印・述語終わりが無い
 * 行だけを見出し候補にする。parseNoteBlocks の意味は変えない（表示層だけ）。
 */
export function numberedSectionHeadingText(line: string): string | null {
  const m = /^\s*(\d{1,2})[.．、)]\s*(\S.*)$/.exec(line || '');
  if (!m) return null;
  const text = m[2].trim();
  if (text.length === 0 || text.length > 18) return null;
  if (/[：:。、，,→=＝$]/.test(text)) return null;
  if (/(する|した|して|である|ます|です|ない|れる|られる|たい|しよう)$/.test(text)) {
    return null;
  }
  return `${m[1]}. ${text}`;
}

/** Markdown見出し行（## 考察 等）の表示テキスト。見出しでなければ null */
export function markdownHeadingText(line: string): string | null {
  const m = /^\s{0,3}#{1,6}\s+(\S.*)$/.exec(line || '');
  return m ? m[1].trim() : null;
}

/**
 * ブロック単位で「節の見出し」として大きく出すものを決める（v350〜）。
 * - Markdown見出しだけの行を含む other ブロックは行単位で扱う（呼び出し側）
 * - 番号付き見出しは、単独行のグループで、同じノート内に候補が2つ以上ある
 *   時だけ見出しにする（番号付き手順1行だけの誤判定を避ける）
 * 戻り値は block.index -> 見出し表示テキスト。
 */
export function sectionHeadingBlocks(blocks: NoteBlock[]): Map<number, string> {
  const candidates = new Map<number, string>();
  for (const block of blocks) {
    if (block.kind !== 'group' || block.lines.length !== 1) continue;
    const heading = numberedSectionHeadingText(block.lines[0]);
    if (heading) candidates.set(block.index, heading);
  }
  return candidates.size >= 2 ? candidates : new Map();
}

// ---------------------------------------------------------------------------
// アンカー照合（本文書き換えへの追随）
// ---------------------------------------------------------------------------

/** 文字バイグラムの Dice 係数（0〜1） */
export function textSimilarity(a: string, b: string): number {
  const na = normalizeForAnchor(a);
  const nb = normalizeForAnchor(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.length < 2 || nb.length < 2) return na === nb ? 1 : 0;
  const grams = (s: string) => {
    const set = new Map<string, number>();
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2);
      set.set(g, (set.get(g) || 0) + 1);
    }
    return set;
  };
  const ga = grams(na);
  const gb = grams(nb);
  let hit = 0;
  ga.forEach((count, g) => {
    hit += Math.min(count, gb.get(g) || 0);
  });
  return (2 * hit) / (na.length - 1 + (nb.length - 1));
}

function contextScore(
  block: NoteBlock,
  anchorBefore?: string,
  anchorAfter?: string
): number {
  let score = 0;
  if (anchorBefore && block.prevHeadText) {
    if (normalizeForAnchor(block.prevHeadText) === normalizeForAnchor(anchorBefore)) score += 2;
    else if (textSimilarity(block.prevHeadText, anchorBefore) >= 0.7) score += 1;
  }
  if (anchorAfter && block.nextHeadText) {
    if (normalizeForAnchor(block.nextHeadText) === normalizeForAnchor(anchorAfter)) score += 2;
    else if (textSimilarity(block.nextHeadText, anchorAfter) >= 0.7) score += 1;
  }
  return score;
}

/**
 * グループ紐付けの行き先グループを探す。
 * 1) 頭の行が完全一致（複数あれば前後の文脈で見分ける）
 * 2) 書き換えで変わった場合は、似た頭の行（類似度0.55以上で最良）へ寄せる
 * 見つからなければ null（画面では行き先不明として残す）。
 */
export function findGroupBlockForLink(
  blocks: NoteBlock[],
  link: Pick<NoteBulletGroupLink, 'anchorText' | 'anchorBefore' | 'anchorAfter'>
): NoteBlock | null {
  const groups = blocks.filter((b) => b.kind === 'group');
  const target = normalizeForAnchor(link.anchorText || '');
  if (!target || groups.length === 0) return null;
  const exact = groups.filter((g) => normalizeForAnchor(g.headText || '') === target);
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) {
    let best = exact[0];
    let bestScore = -1;
    for (const g of exact) {
      const s = contextScore(g, link.anchorBefore, link.anchorAfter);
      if (s > bestScore) {
        bestScore = s;
        best = g;
      }
    }
    return best;
  }
  let best: NoteBlock | null = null;
  let bestScore = 0;
  let secondScore = 0;
  for (const g of groups) {
    const sim = textSimilarity(g.headText || '', link.anchorText || '');
    const score = sim + contextScore(g, link.anchorBefore, link.anchorAfter) * 0.05;
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      best = g;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }
  // 似ていない、または候補が拮抗して決められない時は寄せない（誤った行に付けない）
  if (!best || bestScore < 0.55) return null;
  if (bestScore - secondScore < 0.05 && secondScore >= 0.55) return null;
  return best;
}

/**
 * コメントの行き先ブロックを探す。引用文がブロック原文に含まれればそこ。
 * 書き換えで引用文が消えたら、断片（先頭・末尾）や前後の文脈で探し、
 * それでも無ければ null（行き先不明として残す）。
 */
export function findBlockForComment(
  blocks: NoteBlock[],
  comment: Pick<NoteComment, 'quoteText' | 'anchorBefore' | 'anchorAfter'>
): NoteBlock | null {
  const quote = normalizeForAnchor(comment.quoteText || '');
  if (quote.length < 2) return null;
  const blockTexts = blocks.map((b) => normalizeForAnchor(b.lines.join('\n')));
  const exactIdx = blockTexts.findIndex((t) => t.includes(quote));
  if (exactIdx >= 0) return blocks[exactIdx];
  // 断片で探す（数式の描画差・部分書き換え対策）
  for (const fragLen of [16, 12, 8]) {
    if (fragLen >= quote.length) continue;
    const head = quote.slice(0, fragLen);
    const tail = quote.slice(-fragLen);
    const hi = blockTexts.findIndex((t) => t.includes(head));
    if (hi >= 0) return blocks[hi];
    const ti = blockTexts.findIndex((t) => t.includes(tail));
    if (ti >= 0) return blocks[ti];
  }
  // 前後の文脈が同じブロックにあればそこ
  const before = normalizeForAnchor(comment.anchorBefore || '').slice(-16);
  const after = normalizeForAnchor(comment.anchorAfter || '').slice(0, 16);
  if (before.length >= 6 && after.length >= 6) {
    const idx = blockTexts.findIndex((t) => t.includes(before) && t.includes(after));
    if (idx >= 0) return blocks[idx];
  }
  return null;
}

// ---------------------------------------------------------------------------
// 整形・マージ・集計
// ---------------------------------------------------------------------------

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

export const RESOLUTION_CHANGED_LINE_LIMIT = 8;
export const RESOLUTION_LINK_CHANGE_LIMIT = 8;
export const NOTE_PROPOSAL_CHANGE_LIMIT = 20;

function sanitizeChangedLines(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const lines = raw
    .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
    .slice(0, RESOLUTION_CHANGED_LINE_LIMIT)
    .map((l) => l.slice(0, 200));
  return lines.length > 0 ? lines : undefined;
}

function sanitizeLinkChanges(
  raw: unknown
): { anchorText: string; problemIds: string[] }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: { anchorText: string; problemIds: string[] }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const anchorText = typeof r.anchorText === 'string' ? r.anchorText.slice(0, 200) : '';
    const problemIds = Array.isArray(r.problemIds)
      ? r.problemIds.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 20)
      : [];
    if (anchorText && problemIds.length > 0) out.push({ anchorText, problemIds });
    if (out.length >= RESOLUTION_LINK_CHANGE_LIMIT) break;
  }
  return out.length > 0 ? out : undefined;
}

/** コメントへの対応記録を安全な形に整える（v349〜） */
export function sanitizeNoteCommentResolution(
  raw: unknown
): NoteCommentResolution | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const at = validIso(r.at);
  if (!at) return undefined;
  const changedLines = sanitizeChangedLines(r.changedLines);
  const linkChanges = sanitizeLinkChanges(r.linkChanges);
  return {
    at,
    proposer: typeof r.proposer === 'string' ? r.proposer.slice(0, 60) : '',
    reason: typeof r.reason === 'string' ? r.reason.slice(0, 500) : '',
    summary: typeof r.summary === 'string' ? r.summary.slice(0, 300) : '',
    ...(typeof r.proposalId === 'string' && r.proposalId ? { proposalId: r.proposalId } : {}),
    ...(r.manual === true ? { manual: true } : {}),
    ...(changedLines ? { changedLines } : {}),
    ...(typeof r.changedLineCount === 'number' && r.changedLineCount > 0
      ? { changedLineCount: Math.floor(r.changedLineCount) }
      : {}),
    ...(linkChanges ? { linkChanges } : {}),
  };
}

/** ノートへの提案反映記録を安全な形に整える（v349〜。直近20件） */
export function sanitizeNoteProposalChanges(
  raw: unknown
): NoteProposalChangeRecord[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, NoteProposalChangeRecord>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const proposalId = typeof r.proposalId === 'string' ? r.proposalId : '';
    const at = validIso(r.at);
    if (!proposalId || !at) continue;
    const changedLines = sanitizeChangedLines(r.changedLines);
    const linkChanges = sanitizeLinkChanges(r.linkChanges);
    byId.set(proposalId, {
      proposalId,
      at,
      proposer: typeof r.proposer === 'string' ? r.proposer.slice(0, 60) : '',
      reason: typeof r.reason === 'string' ? r.reason.slice(0, 500) : '',
      summary: typeof r.summary === 'string' ? r.summary.slice(0, 300) : '',
      ...(changedLines ? { changedLines } : {}),
      ...(typeof r.changedLineCount === 'number' && r.changedLineCount > 0
        ? { changedLineCount: Math.floor(r.changedLineCount) }
        : {}),
      ...(linkChanges ? { linkChanges } : {}),
    });
  }
  return Array.from(byId.values())
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    .slice(-NOTE_PROPOSAL_CHANGE_LIMIT);
}

/** 提案反映記録を提案IDの和集合で合体する（v349〜） */
export function mergeNoteProposalChanges(
  a: NoteProposalChangeRecord[] | undefined,
  b: NoteProposalChangeRecord[] | undefined
): NoteProposalChangeRecord[] {
  return sanitizeNoteProposalChanges([...(a || []), ...(b || [])]);
}

/** 提案反映記録を1件足す（同じ提案は置き換え、直近20件。v349〜） */
export function appendNoteProposalChange(
  list: NoteProposalChangeRecord[] | undefined,
  record: NoteProposalChangeRecord
): NoteProposalChangeRecord[] {
  return sanitizeNoteProposalChanges([...(list || []), record]);
}

/** 本人が自分で対応済みにした時の記録（v349〜） */
export function manualNoteCommentResolution(at: string): NoteCommentResolution {
  return { at, proposer: '', reason: '', summary: '自分で対応済みにした', manual: true };
}

export function sanitizeNoteComments(raw: unknown): NoteComment[] {
  if (!Array.isArray(raw)) return [];
  const out: NoteComment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<NoteComment>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const scope = r.scope === 'note' ? 'note' : undefined;
    const quoteText = typeof r.quoteText === 'string' ? r.quoteText.trim() : '';
    // ノート自体へのコメント（scope:'note'）は引用文が空でよい
    if (!quoteText && scope !== 'note') continue;
    seen.add(r.id);
    const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
    out.push({
      id: r.id,
      ...(scope ? { scope } : {}),
      quoteText: scope === 'note' ? '' : quoteText.slice(0, 500),
      ...(scope !== 'note' && typeof r.anchorBefore === 'string' && r.anchorBefore
        ? { anchorBefore: r.anchorBefore.slice(-160) }
        : {}),
      ...(scope !== 'note' && typeof r.anchorAfter === 'string' && r.anchorAfter
        ? { anchorAfter: r.anchorAfter.slice(0, 160) }
        : {}),
      text: typeof r.text === 'string' ? r.text.slice(0, 1000) : '',
      status: r.status === 'resolved' ? 'resolved' : 'open',
      createdAt,
      updatedAt: validIso(r.updatedAt) || createdAt,
      deletedAt: validIso(r.deletedAt),
      ...(sanitizeNoteCommentResolution(r.resolution)
        ? { resolution: sanitizeNoteCommentResolution(r.resolution) }
        : {}),
    });
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

export function sanitizeBulletGroupLinks(raw: unknown): NoteBulletGroupLink[] {
  if (!Array.isArray(raw)) return [];
  const out: NoteBulletGroupLink[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<NoteBulletGroupLink>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const anchorText = typeof r.anchorText === 'string' ? r.anchorText.trim() : '';
    const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
    if (!anchorText || !problemId) continue;
    seen.add(r.id);
    const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
    out.push({
      id: r.id,
      anchorText: anchorText.slice(0, 500),
      ...(typeof r.anchorBefore === 'string' && r.anchorBefore
        ? { anchorBefore: r.anchorBefore.slice(0, 300) }
        : {}),
      ...(typeof r.anchorAfter === 'string' && r.anchorAfter
        ? { anchorAfter: r.anchorAfter.slice(0, 300) }
        : {}),
      problemId,
      ...(r.addedBy === 'muse' || r.addedBy === 'user' ? { addedBy: r.addedBy } : {}),
      createdAt,
      updatedAt: validIso(r.updatedAt) || createdAt,
      deletedAt: validIso(r.deletedAt),
    });
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
}

/** IDの和集合マージ。同一IDは updatedAt が新しい方（削除・対応済みもこれで伝播） */
export function mergeNoteComments(
  a: NoteComment[] | undefined,
  b: NoteComment[] | undefined
): NoteComment[] {
  const byId = new Map<string, NoteComment>();
  for (const r of [...sanitizeNoteComments(a), ...sanitizeNoteComments(b)]) {
    const prev = byId.get(r.id);
    if (!prev || (r.updatedAt || '') >= (prev.updatedAt || '')) {
      // 対応の記録は、古い版の端末が送ってきても消えないように引き継ぐ（v349〜）
      byId.set(r.id, !r.resolution && prev?.resolution ? { ...r, resolution: prev.resolution } : r);
    } else if (!prev.resolution && r.resolution) {
      byId.set(r.id, { ...prev, resolution: r.resolution });
    }
  }
  return Array.from(byId.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );
}

export function mergeBulletGroupLinks(
  a: NoteBulletGroupLink[] | undefined,
  b: NoteBulletGroupLink[] | undefined
): NoteBulletGroupLink[] {
  const byId = new Map<string, NoteBulletGroupLink>();
  for (const r of [...sanitizeBulletGroupLinks(a), ...sanitizeBulletGroupLinks(b)]) {
    const prev = byId.get(r.id);
    if (!prev || (r.updatedAt || '') >= (prev.updatedAt || '')) byId.set(r.id, r);
  }
  return Array.from(byId.values()).sort((x, y) =>
    x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0
  );
}

export function activeNoteComments(note: Pick<CrossProblemNote, 'noteComments'>): NoteComment[] {
  return sanitizeNoteComments(note.noteComments).filter((c) => !c.deletedAt);
}

export function isWholeNoteComment(comment: Pick<NoteComment, 'scope'>): boolean {
  return comment.scope === 'note';
}

export function activeWholeNoteComments(
  note: Pick<CrossProblemNote, 'noteComments'>
): NoteComment[] {
  return activeNoteComments(note).filter(isWholeNoteComment);
}

export function openNoteCommentCount(note: Pick<CrossProblemNote, 'noteComments'>): number {
  return activeNoteComments(note).filter((c) => c.status === 'open').length;
}

export function activeBulletGroupLinks(
  note: Pick<CrossProblemNote, 'bulletGroupLinks'>
): NoteBulletGroupLink[] {
  return sanitizeBulletGroupLinks(note.bulletGroupLinks).filter((l) => !l.deletedAt);
}

// ---------------------------------------------------------------------------
// 提案（noteProposals）からのグループ紐付け適用
// ---------------------------------------------------------------------------

export interface GroupProblemLinkChange {
  /** グループ頭の行の原文（そのまま、または箇条書き記号なしでもよい） */
  anchorText: string;
  problemIds: string[];
}

export function sanitizeGroupProblemLinkChanges(raw: unknown): GroupProblemLinkChange[] {
  if (!Array.isArray(raw)) return [];
  const out: GroupProblemLinkChange[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const anchorText = typeof r.anchorText === 'string' ? r.anchorText.trim() : '';
    const problemIds = Array.isArray(r.problemIds)
      ? Array.from(
          new Set(r.problemIds.filter((x): x is string => typeof x === 'string' && x.length > 0))
        )
      : [];
    if (!anchorText || problemIds.length === 0) continue;
    out.push({ anchorText: anchorText.slice(0, 500), problemIds });
  }
  return out;
}

/** 提案のグループ紐付けの行き先が本文にあるか（無ければ競合扱いにするため） */
export function groupLinkChangesResolvable(
  content: string,
  changes: GroupProblemLinkChange[] | undefined
): boolean {
  if (!changes || changes.length === 0) return true;
  const blocks = parseNoteBlocks(content || '');
  return changes.every(
    (ch) => findGroupBlockForLink(blocks, { anchorText: ch.anchorText }) !== null
  );
}

/**
 * グループ紐付けの追加・削除を既存記録へ反映する。
 * 追加は行き先グループの頭の行をアンカーとして記録する（提案側の表記ゆれを吸収）。
 * 削除は該当グループの問題紐付けに deletedAt を付ける。冪等。
 */
export function applyGroupProblemLinkChanges(
  existing: NoteBulletGroupLink[] | undefined,
  content: string,
  add: GroupProblemLinkChange[] | undefined,
  remove: GroupProblemLinkChange[] | undefined,
  options: { now?: string; proposalId?: string } = {}
): NoteBulletGroupLink[] {
  const now = options.now || new Date().toISOString();
  const blocks = parseNoteBlocks(content || '');
  let links = sanitizeBulletGroupLinks(existing);

  for (const ch of remove || []) {
    const block = findGroupBlockForLink(blocks, { anchorText: ch.anchorText });
    if (!block) continue;
    const removeSet = new Set(ch.problemIds);
    links = links.map((l) => {
      if (l.deletedAt || !removeSet.has(l.problemId)) return l;
      const target = findGroupBlockForLink(blocks, l);
      if (target && target.index === block.index) {
        return { ...l, deletedAt: now, updatedAt: now };
      }
      return l;
    });
  }

  for (const ch of add || []) {
    const block = findGroupBlockForLink(blocks, { anchorText: ch.anchorText });
    if (!block || !block.headText) continue;
    for (const problemId of ch.problemIds) {
      const already = links.some(
        (l) =>
          !l.deletedAt &&
          l.problemId === problemId &&
          findGroupBlockForLink(blocks, l)?.index === block.index
      );
      if (already) continue;
      const id = options.proposalId
        ? bulletGroupLinkIdForProposal(options.proposalId, block.headText, problemId)
        : createBulletGroupLinkId();
      const prevDeleted = links.find((l) => l.id === id);
      const record: NoteBulletGroupLink = {
        id,
        anchorText: block.headText,
        ...(block.prevHeadText ? { anchorBefore: block.prevHeadText } : {}),
        ...(block.nextHeadText ? { anchorAfter: block.nextHeadText } : {}),
        problemId,
        addedBy: 'muse',
        createdAt: prevDeleted?.createdAt || now,
        updatedAt: now,
        deletedAt: null,
      };
      links = prevDeleted
        ? links.map((l) => (l.id === id ? record : l))
        : [...links, record];
    }
  }
  return links;
}
