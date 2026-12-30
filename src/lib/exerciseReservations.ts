/**
 * 演習の予約ボックス（2026-11-28 ユーザー設計・v140）。
 *
 * 問題を見たその場で「次にどうするか」を決めるための置き場所。
 * メモ演習用と実戦演習（本番セット）用で別々のボックスを持つ。
 * - 予約は演習へ勝手には入らない。演習タブのボックスから、本人が
 *   やりたい時に「セットに入れる」で取りに行く（抽選を先にやりたい
 *   回を邪魔しないため。本人の訂正でこの形になった）。
 * - 同じ問題を同じボックスへは2回入れない（呼び出し側でも弾く）。
 * - 保存は localStorage、端末間共有は同期ファイル
 *   exercise_reservations.json（ドキュメント1つ）。
 * - マージは記録IDによる和集合（同じIDは updatedAt が新しい方）、
 *   削除はドキュメント内の墓標（deletedItemIds）で伝播する。
 *   ownReview.ts と同じ自己完結型のドキュメント形式に揃えてある。
 */

import { notifySaveFailure } from './saveNotice';

export type ReservationKind = 'memo' | 'exam' | 'single';

export interface ExerciseReservationItem {
  id: string;
  /** 紐づく問題のID */
  problemId: string;
  /** どちらのボックスか（memo=メモ演習 / exam=実戦演習） */
  kind: ReservationKind;
  /** 入れた日時 ISO */
  createdAt: string;
  /** 最終更新日時 ISO */
  updatedAt: string;
  /**
   * 優先順位（v334・本人決定「順位は押す順番で決めたい」）。
   * 1が最優先。未設定は順位なしで、順位付きの後ろに並ぶ。
   * 順位を付けた時に updatedAt を進めるので、古い版の端末が
   * 順位なしの同じ予約を送ってきてもマージで順位が消えない。
   */
  priority?: number;
}

export interface ExerciseReservationDoc {
  versionId: string;
  updatedAt: string;
  items: ExerciseReservationItem[];
  deletedItemIds: string[];
}

export const EXERCISE_RESERVATIONS_STORAGE_KEY = 'science_exercise_reservations';

let itemSeq = 0;

/** IDを作る（端末・時刻・乱数・連番で一意化） */
export function createReservationId(prefix: string, at: string = new Date().toISOString()): string {
  itemSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.parse(at).toString(36)}_${rand}_${itemSeq.toString(36)}`;
}

export function createEmptyReservationDoc(now: string = new Date().toISOString()): ExerciseReservationDoc {
  return { versionId: createReservationId('rsv', now), updatedAt: now, items: [], deletedItemIds: [] };
}

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

/**
 * 並び順（v334）: 順位付きが1番から順に先、順位なしはその後ろに
 * 今までの順（createdAt 降順、同刻はID順）で並ぶ。
 * 順位が重なった場合（別端末で同時に付けた等）は新しい更新を先にする。
 */
export function sortReservationItems(items: ExerciseReservationItem[]): ExerciseReservationItem[] {
  return [...items].sort((a, b) => {
    const pa = typeof a.priority === 'number' && a.priority >= 1 ? a.priority : null;
    const pb = typeof b.priority === 'number' && b.priority >= 1 ? b.priority : null;
    if (pa !== null && pb !== null && pa !== pb) return pa - pb;
    if (pa !== null && pb === null) return -1;
    if (pa === null && pb !== null) return 1;
    if (pa !== null && pb !== null && a.updatedAt !== b.updatedAt) {
      return a.updatedAt > b.updatedAt ? -1 : 1;
    }
    return a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id);
  });
}

/**
 * 押した順番（orderedItemIds）で順位を付け直す（v334）。
 * 並びに入っていない予約は順位なしに戻る。順位が変わった予約だけ
 * updatedAt を進める（古い版の端末とのマージで順位を守るため）。
 */
export function applyReservationPriorities(
  items: ExerciseReservationItem[],
  kind: ReservationKind,
  orderedItemIds: string[],
  now: string
): ExerciseReservationItem[] {
  const rankById = new Map<string, number>();
  orderedItemIds.forEach((id, i) => {
    if (!rankById.has(id)) rankById.set(id, i + 1);
  });
  const next = items.map((it) => {
    if (it.kind !== kind) return it;
    const priority = rankById.get(it.id);
    if (priority === it.priority) return it;
    const updated = { ...it, updatedAt: now };
    if (priority === undefined) delete updated.priority;
    else updated.priority = priority;
    return updated;
  });
  return sortReservationItems(next);
}

function sanitizeItem(item: unknown): ExerciseReservationItem | null {
  if (!item || typeof item !== 'object') return null;
  const r = item as Partial<ExerciseReservationItem>;
  if (typeof r.id !== 'string' || !r.id) return null;
  const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
  if (!problemId) return null;
  if (r.kind !== 'memo' && r.kind !== 'exam' && r.kind !== 'single') return null;
  const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
  const priority =
    typeof r.priority === 'number' && Number.isFinite(r.priority) && r.priority >= 1
      ? Math.floor(r.priority)
      : undefined;
  return {
    id: r.id,
    problemId,
    kind: r.kind,
    createdAt,
    updatedAt: validIso(r.updatedAt) || createdAt,
    ...(priority !== undefined ? { priority } : {}),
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

/** 壊れた・型の合わない内容を落として ExerciseReservationDoc に整える */
export function sanitizeReservationDoc(raw: unknown): ExerciseReservationDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<ExerciseReservationDoc>;
  const items: ExerciseReservationItem[] = [];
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
    versionId: typeof d.versionId === 'string' && d.versionId ? d.versionId : createReservationId('rsv'),
    updatedAt: validIso(d.updatedAt) || new Date(0).toISOString(),
    items: sortReservationItems(items.filter((it) => !deleted.has(it.id))),
    deletedItemIds,
  };
}

/**
 * 端末間マージ: 記録IDによる和集合。同一IDは updatedAt が新しい方を採用。
 * 墓標は両側の和集合で、該当アイテムは除外。
 * 和集合の結果、同じ問題が同じボックスに複数残った場合は一番新しい
 * 1件だけを残し、残りは墓標に回す（端末ごとに別IDで入れた場合の後始末）。
 */
export function mergeReservationDocs(
  local: ExerciseReservationDoc | null,
  cloud: ExerciseReservationDoc | null
): ExerciseReservationDoc | null {
  if (!local && !cloud) return null;
  if (!local) return sanitizeReservationDoc(cloud);
  if (!cloud) return sanitizeReservationDoc(local);
  const byId = new Map<string, ExerciseReservationItem>();
  for (const it of [...(cloud.items || []), ...(local.items || [])]) {
    const prev = byId.get(it.id);
    if (!prev || (it.updatedAt || '') >= (prev.updatedAt || '')) byId.set(it.id, it);
  }
  const deletedItemIds = Array.from(
    new Set([...(local.deletedItemIds || []), ...(cloud.deletedItemIds || [])])
  );
  const deleted = new Set(deletedItemIds);
  const merged = Array.from(byId.values()).filter((it) => !deleted.has(it.id));
  // 同じ問題×同じボックスの重複は新しい1件だけ残す
  const byKey = new Map<string, ExerciseReservationItem>();
  for (const it of sortReservationItems(merged)) {
    const key = `${it.kind}:${it.problemId}`;
    if (!byKey.has(key)) byKey.set(key, it);
    else deletedItemIds.push(it.id);
  }
  const newer = (cloud.updatedAt || '') > (local.updatedAt || '') ? cloud : local;
  return {
    versionId: newer.versionId,
    updatedAt: newer.updatedAt,
    items: sortReservationItems(Array.from(byKey.values())),
    deletedItemIds: Array.from(new Set(deletedItemIds)),
  };
}

export function loadReservations(): ExerciseReservationDoc | null {
  try {
    const raw = localStorage.getItem(EXERCISE_RESERVATIONS_STORAGE_KEY);
    if (!raw) return null;
    return sanitizeReservationDoc(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveReservations(doc: ExerciseReservationDoc | null): void {
  try {
    if (doc) localStorage.setItem(EXERCISE_RESERVATIONS_STORAGE_KEY, JSON.stringify(doc));
    else localStorage.removeItem(EXERCISE_RESERVATIONS_STORAGE_KEY);
  } catch {
    // v289: 無言にせず保存失敗を通知する
    notifySaveFailure('演習予約の保存', async () => {
      try {
        if (doc) localStorage.setItem(EXERCISE_RESERVATIONS_STORAGE_KEY, JSON.stringify(doc));
        else localStorage.removeItem(EXERCISE_RESERVATIONS_STORAGE_KEY);
        return true;
      } catch {
        return false;
      }
    });
  }
}


/**
 * 同期ファイル分割（v357）: 古い版は kind='single' を落とすため、
 * 単問予約は別ファイルに分ける。墓標は両ファイルに同じものを入れる。
 */
export function splitReservationDocForSync(doc: ExerciseReservationDoc | null): {
  main: ExerciseReservationDoc | null;
  single: ExerciseReservationDoc | null;
} {
  if (!doc) return { main: null, single: null };
  const clean = sanitizeReservationDoc(doc);
  if (!clean) return { main: null, single: null };
  return {
    main: { ...clean, items: clean.items.filter((it) => it.kind !== 'single') },
    single: { ...clean, items: clean.items.filter((it) => it.kind === 'single') },
  };
}

export function combineReservationDocsFromSync(
  main: ExerciseReservationDoc | null,
  single: ExerciseReservationDoc | null
): ExerciseReservationDoc | null {
  if (!main && !single) return null;
  if (!single) return sanitizeReservationDoc(main);
  if (!main) return sanitizeReservationDoc(single);
  return mergeReservationDocs(main, single);
}
