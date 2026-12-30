/**
 * 詰まりどころメモ（解いていて「どこで・どう詰まったか」を本人が書く記録）
 *
 * 2026-11-26 のユーザーの設計による。「今日の復習」の作り替えに合わせ、
 * 復習に入る問題には「出来なかった」という結果だけでなく、詰まった場所の
 * メモが付くようにするための記録。アプリは判定・採点をせず、保持と表示、
 * そして巡回 Muse が読む材料として渡すだけ。
 *
 * 入口は2つ:
 * - exercise: 演習（メモ演習・本番セット）で解いていて詰まった時に、その場で書く
 * - manual: 問題を開いて「詰まりどころを書く」から書く
 *
 * 保存は localStorage、端末間共有は Gist の stuck_memos.json（ドキュメント1つ）。
 * マージは記録IDによる和集合（同じIDは updatedAt が新しい方を採用）、
 * 削除はドキュメント内の墓標（deletedMemoIds）で伝播する。
 * musePatrol.ts と同じ自己完結型のドキュメント形式に揃えてある。
 */

import { notifySaveFailure } from './saveNotice';

export type StuckMemoSource = 'exercise' | 'manual';

export interface StuckMemo {
  id: string;
  /** 紐づく問題のID */
  problemId: string;
  /** どこで・どう詰まったか（本人の言葉） */
  text: string;
  /** 書いた入口 */
  source: StuckMemoSource;
  /** 記録日時 ISO */
  createdAt: string;
  /** 最終更新日時 ISO（本文編集で更新される） */
  updatedAt: string;
}

export interface StuckMemoDoc {
  versionId: string;
  updatedAt: string;
  memos: StuckMemo[];
  deletedMemoIds: string[];
}

export const STUCK_MEMOS_STORAGE_KEY = 'science_stuck_memos';

let memoSeq = 0;

/** IDを作る（端末・時刻・乱数・連番で一意化）。prefix で用途を分ける */
export function createStuckMemoId(prefix: string, at: string = new Date().toISOString()): string {
  memoSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.parse(at).toString(36)}_${rand}_${memoSeq.toString(36)}`;
}

export function createEmptyStuckMemoDoc(now: string = new Date().toISOString()): StuckMemoDoc {
  return { versionId: createStuckMemoId('smv', now), updatedAt: now, memos: [], deletedMemoIds: [] };
}

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

/** 新しい順（createdAt 降順、同刻はID順）に並べる */
export function sortStuckMemos(memos: StuckMemo[]): StuckMemo[] {
  return [...memos].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

function sanitizeMemo(item: unknown): StuckMemo | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Partial<StuckMemo>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
  const text = typeof r.text === 'string' ? r.text.trim() : '';
  // 問題と本文が無いメモは意味を持たないので捨てる
  if (!problemId || !text) return null;
  const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
  return {
    id: r.id,
    problemId,
    text,
    source: r.source === 'exercise' ? 'exercise' : 'manual',
    createdAt,
    updatedAt: validIso(r.updatedAt) || createdAt,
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

/** 壊れた・型の合わない内容を落として StuckMemoDoc に整える（null は空ドキュメント扱い） */
export function sanitizeStuckMemoDoc(raw: unknown): StuckMemoDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<StuckMemoDoc>;
  const memos: StuckMemo[] = [];
  const seen = new Set<string>();
  if (Array.isArray(d.memos)) {
    for (const item of d.memos) {
      const m = sanitizeMemo(item);
      if (m && !seen.has(m.id)) {
        seen.add(m.id);
        memos.push(m);
      }
    }
  }
  const deletedMemoIds = sanitizeIdList(d.deletedMemoIds);
  const deleted = new Set(deletedMemoIds);
  return {
    versionId: typeof d.versionId === 'string' && d.versionId ? d.versionId : createStuckMemoId('smv'),
    updatedAt: validIso(d.updatedAt) || new Date(0).toISOString(),
    memos: sortStuckMemos(memos.filter((m) => !deleted.has(m.id))),
    deletedMemoIds,
  };
}

/**
 * 端末間マージ: 記録IDによる和集合。同一IDは updatedAt が新しい方を採用
 * （本文編集の伝播。同刻なら手元優先）。墓標は両側の和集合で、該当メモは除外。
 */
export function mergeStuckMemoDocs(
  local: StuckMemoDoc | null,
  cloud: StuckMemoDoc | null
): StuckMemoDoc | null {
  if (!local && !cloud) return null;
  if (!local) return sanitizeStuckMemoDoc(cloud);
  if (!cloud) return sanitizeStuckMemoDoc(local);
  const byId = new Map<string, StuckMemo>();
  for (const m of [...(cloud.memos || []), ...(local.memos || [])]) {
    const prev = byId.get(m.id);
    if (!prev || (m.updatedAt || '') >= (prev.updatedAt || '')) byId.set(m.id, m);
  }
  const deletedMemoIds = Array.from(
    new Set([...(local.deletedMemoIds || []), ...(cloud.deletedMemoIds || [])])
  );
  const deleted = new Set(deletedMemoIds);
  const newer = (cloud.updatedAt || '') > (local.updatedAt || '') ? cloud : local;
  return {
    versionId: newer.versionId,
    updatedAt: newer.updatedAt,
    memos: sortStuckMemos(Array.from(byId.values()).filter((m) => !deleted.has(m.id))),
    deletedMemoIds,
  };
}

export function loadStuckMemos(): StuckMemoDoc | null {
  try {
    const raw = localStorage.getItem(STUCK_MEMOS_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeStuckMemoDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveStuckMemos(doc: StuckMemoDoc | null): void {
  try {
    if (doc) localStorage.setItem(STUCK_MEMOS_STORAGE_KEY, JSON.stringify(doc));
    else localStorage.removeItem(STUCK_MEMOS_STORAGE_KEY);
  } catch {
    // v289: 無言にせず保存失敗を通知する
    notifySaveFailure('詰まりメモの保存', async () => {
      try {
        if (doc) localStorage.setItem(STUCK_MEMOS_STORAGE_KEY, JSON.stringify(doc));
        else localStorage.removeItem(STUCK_MEMOS_STORAGE_KEY);
        return true;
      } catch {
        return false;
      }
    });
  }
}

/** 問題IDごとに詰まりどころメモをまとめる（各問題の中は新しい順） */
export function groupStuckMemosByProblem(doc: StuckMemoDoc | null): Map<string, StuckMemo[]> {
  const map = new Map<string, StuckMemo[]>();
  for (const m of doc?.memos || []) {
    const arr = map.get(m.problemId);
    if (arr) arr.push(m);
    else map.set(m.problemId, [m]);
  }
  return map;
}

/** 入口の表示ラベル */
export function stuckMemoSourceLabel(source: StuckMemoSource): string {
  return source === 'exercise' ? '演習で記録' : 'あとから追加';
}
