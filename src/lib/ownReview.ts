/**
 * 自分の復習リスト（2026-11-27 ユーザー設計・v116）。
 *
 * 「今日の復習」には巡回 Muse のおすすめ5問とは別に、本人が
 * 「これは復習したい」と思った問題を自分で入れられる場所が要る。
 * - 1件 = 問題 + 「なぜこれを復習するか」（本人の言葉）。リストでは
 *   この理由がタイトルとして大きく出て、問題名は下に小さく出る。
 * - 期限も自己評価も付けない（旧・復習機能の機械的な管理は復活させない）。
 * - 「やった」かどうかはおすすめと同じく記録から自動で出す（本人が押す印は無い）。
 *   v224〜: やった項目は完了扱いで一覧から外れ、下の「完了 N件」に畳まれる。
 *   本人が未完了に戻した時は reopenedAt を記録し、それ以前の記録では
 *   完了に戻らない（戻した後に解いた記録が付けば再び完了になる）。
 * - 外すのは本人だけ（削除ボタン）。巡回のおすすめとは混ぜない。
 *
 * 保存は localStorage、端末間共有は Gist の own_review.json（ドキュメント1つ）。
 * マージは記録IDによる和集合（同じIDは updatedAt が新しい方）、
 * 削除はドキュメント内の墓標（deletedItemIds）で伝播する。
 * stuckMemos.ts と同じ自己完結型のドキュメント形式に揃えてある。
 */

import { notifySaveFailure } from './saveNotice';

import type { MuseReviewProposal } from './musePatrol';

export interface OwnReviewItem {
  id: string;
  /** 紐づく問題のID */
  problemId: string;
  /** なぜこれを復習するか（本人の言葉。リストのタイトルになる） */
  reason: string;
  /** 入れた日時 ISO */
  createdAt: string;
  /** 最終更新日時 ISO（理由の編集で更新される） */
  updatedAt: string;
  /** 完了から未完了に戻した日時 ISO（v224〜。任意項目なので旧データはそのまま読める） */
  reopenedAt?: string;
}

export interface OwnReviewDoc {
  versionId: string;
  updatedAt: string;
  items: OwnReviewItem[];
  deletedItemIds: string[];
}

export const OWN_REVIEW_STORAGE_KEY = 'science_own_review';

let itemSeq = 0;

/** IDを作る（端末・時刻・乱数・連番で一意化） */
export function createOwnReviewId(prefix: string, at: string = new Date().toISOString()): string {
  itemSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.parse(at).toString(36)}_${rand}_${itemSeq.toString(36)}`;
}

export function createEmptyOwnReviewDoc(now: string = new Date().toISOString()): OwnReviewDoc {
  return { versionId: createOwnReviewId('orv', now), updatedAt: now, items: [], deletedItemIds: [] };
}

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

/** 新しい順（createdAt 降順、同刻はID順）に並べる */
export function sortOwnReviewItems(items: OwnReviewItem[]): OwnReviewItem[] {
  return [...items].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

function sanitizeItem(item: unknown): OwnReviewItem | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Partial<OwnReviewItem>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
  const reason = typeof r.reason === 'string' ? r.reason.trim() : '';
  // 理由は任意（v140〜：「次にどうする？」窓から理由なしでも入れられる。
  // 理由が空の時はリストでは問題タイトルが見出しになる）
  if (!problemId) return null;
  const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
  const reopenedAt = validIso(r.reopenedAt);
  return {
    id: r.id,
    problemId,
    reason,
    createdAt,
    updatedAt: validIso(r.updatedAt) || createdAt,
    ...(reopenedAt ? { reopenedAt } : {}),
  };
}

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v === 'string' && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

/** 壊れた・型の合わない内容を落として OwnReviewDoc に整える */
export function sanitizeOwnReviewDoc(raw: unknown): OwnReviewDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<OwnReviewDoc>;
  const items: OwnReviewItem[] = [];
  const seen = new Set<string>();
  if (Array.isArray(d.items)) {
    for (const item of d.items) {
      const it = sanitizeItem(item);
      if (it && !seen.has(it.id)) {
        seen.add(it.id);
        items.push(it);
      }
    }
  }
  const deletedItemIds = sanitizeIdList(d.deletedItemIds);
  const deleted = new Set(deletedItemIds);
  return {
    versionId: typeof d.versionId === 'string' && d.versionId ? d.versionId : createOwnReviewId('orv'),
    updatedAt: validIso(d.updatedAt) || new Date(0).toISOString(),
    items: sortOwnReviewItems(items.filter((it) => !deleted.has(it.id))),
    deletedItemIds,
  };
}

/**
 * 端末間マージ: 記録IDによる和集合。同一IDは updatedAt が新しい方を採用
 * （理由編集の伝播。同刻なら手元優先）。墓標は両側の和集合で、該当アイテムは除外。
 */
export function mergeOwnReviewDocs(
  local: OwnReviewDoc | null,
  cloud: OwnReviewDoc | null
): OwnReviewDoc | null {
  if (!local && !cloud) return null;
  if (!local) return sanitizeOwnReviewDoc(cloud);
  if (!cloud) return sanitizeOwnReviewDoc(local);
  const byId = new Map<string, OwnReviewItem>();
  for (const it of [...(cloud.items || []), ...(local.items || [])]) {
    const prev = byId.get(it.id);
    if (!prev || (it.updatedAt || '') >= (prev.updatedAt || '')) byId.set(it.id, it);
  }
  const deletedItemIds = Array.from(
    new Set([...(local.deletedItemIds || []), ...(cloud.deletedItemIds || [])])
  );
  const deleted = new Set(deletedItemIds);
  const newer = (cloud.updatedAt || '') > (local.updatedAt || '') ? cloud : local;
  return {
    versionId: newer.versionId,
    updatedAt: newer.updatedAt,
    items: sortOwnReviewItems(Array.from(byId.values()).filter((it) => !deleted.has(it.id))),
    deletedItemIds,
  };
}

export function loadOwnReview(): OwnReviewDoc | null {
  try {
    const raw = localStorage.getItem(OWN_REVIEW_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeOwnReviewDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveOwnReview(doc: OwnReviewDoc | null): void {
  try {
    if (doc) localStorage.setItem(OWN_REVIEW_STORAGE_KEY, JSON.stringify(doc));
    else localStorage.removeItem(OWN_REVIEW_STORAGE_KEY);
  } catch {
    // v289: 無言にせず保存失敗を通知する
    notifySaveFailure('自分の復習の保存', async () => {
      try {
        if (doc) localStorage.setItem(OWN_REVIEW_STORAGE_KEY, JSON.stringify(doc));
        else localStorage.removeItem(OWN_REVIEW_STORAGE_KEY);
        return true;
      } catch {
        return false;
      }
    });
  }
}

/** 「やった」判定に使う記録の最小形（musePatrol の RecommendationDoneRecordLike と同形） */
export interface OwnReviewDoneRecordLike {
  id: string;
  createdAt: string;
  kind: 'memo-exercise' | 'single' | 'exam-set';
  problemIds: string[];
}

export interface OwnReviewDoneInfo {
  recordId: string;
  dateLabel: string;
  kindLabel: string;
}

/**
 * 自分の復習リストの「やった」を記録から自動判定する（おすすめと同じ決まり）。
 * リストに入れた日時以降の記録にその問題が含まれていれば「やった」。
 * 本人が未完了に戻した項目（reopenedAt あり）は、戻した日時より後の
 * 記録だけを数える（戻す前の記録で完了に戻らない）。
 * 複数あれば一番古い（最初にやった）記録を返す。無ければ null。
 */
export function findOwnReviewDone(
  item: OwnReviewItem,
  records: OwnReviewDoneRecordLike[]
): OwnReviewDoneInfo | null {
  const matches = records
    .filter((r) => r.problemIds.includes(item.problemId))
    .filter((r) => r.createdAt >= item.createdAt)
    .filter((r) => !item.reopenedAt || r.createdAt > item.reopenedAt)
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
  const first = matches[0];
  if (!first) return null;
  const d = new Date(first.createdAt);
  const dateLabel = Number.isNaN(d.getTime())
    ? first.createdAt
    : d.toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' });
  const kindLabel =
    first.kind === 'exam-set' ? '本番セット' : first.kind === 'single' ? '1問演習' : '設計図演習';
  return { recordId: first.id, dateLabel, kindLabel };
}

/** 復習リスト提案から作る復習アイテムのID（提案IDから決定的に作る） */
export function reviewProposalItemId(proposalId: string): string {
  return `ori_${proposalId}`;
}

export interface ApplyReviewProposalsResult {
  /** 適用後のドキュメント（変更が無ければ入力そのまま） */
  doc: OwnReviewDoc;
  /** 今回追加した問題ID（提案の並び順） */
  addedProblemIds: string[];
  /** ドキュメントが変わったか（追加 or 提案の消費記録） */
  changed: boolean;
}

/**
 * 復習リスト提案（muse_patrol.json の reviewProposals）を復習リストへ
 * 自動追加する純関数（v222〜）。
 * - 実在する問題（validProblemIds にある）だけ追加する。無い問題の
 *   提案は無視する（後から問題が入れば次回に拾えるよう消費しない）。
 * - 既にリストにある問題は重複させない。その場合は提案アイテムIDを
 *   墓標に記録して提案を消費する（本人が元の項目を外しても、
 *   提案から勝手に戻らないようにするため）。
 * - 本人が一度外した提案アイテムは墓標があるので再追加しない。
 * - 追加した項目の createdAt は適用時刻から提案順に1秒ずつ遡らせ、
 *   リスト表示（新しい順）で提案の並び順どおりに並ぶようにする。
 */
export function applyReviewProposals(
  doc: OwnReviewDoc,
  proposals: MuseReviewProposal[],
  validProblemIds: Set<string>,
  now: string = new Date().toISOString()
): ApplyReviewProposalsResult {
  const base = sanitizeOwnReviewDoc(doc) ?? createEmptyOwnReviewDoc(now);
  const items = [...base.items];
  const itemIds = new Set(items.map((it) => it.id));
  const problemIdsInList = new Set(items.map((it) => it.problemId));
  const deletedItemIds = [...base.deletedItemIds];
  const deleted = new Set(deletedItemIds);
  const addedProblemIds: string[] = [];
  let changed = false;
  const nowMs = Date.parse(now) || Date.now();

  proposals.forEach((proposal, index) => {
    const proposalId = (proposal.id || '').trim();
    const problemId = (proposal.problemId || '').trim();
    const reason = (proposal.reason || '').trim().slice(0, 200);
    if (!proposalId || !problemId || !reason) return;
    const itemId = reviewProposalItemId(proposalId);
    if (deleted.has(itemId) || itemIds.has(itemId)) return;
    if (!validProblemIds.has(problemId)) return;
    if (problemIdsInList.has(problemId)) {
      // 既にある問題は重複させず、提案だけ消費する（墓標で再追加を防ぐ）
      deletedItemIds.push(itemId);
      deleted.add(itemId);
      changed = true;
      return;
    }
    const at = new Date(nowMs - index * 1000).toISOString();
    items.push({ id: itemId, problemId, reason, createdAt: at, updatedAt: at });
    itemIds.add(itemId);
    problemIdsInList.add(problemId);
    addedProblemIds.push(problemId);
    changed = true;
  });

  if (!changed) return { doc, addedProblemIds, changed: false };
  return {
    doc: {
      ...base,
      updatedAt: now,
      items: sortOwnReviewItems(items),
      deletedItemIds,
    },
    addedProblemIds,
    changed: true,
  };
}
