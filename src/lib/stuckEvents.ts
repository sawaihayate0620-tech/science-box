import type { ReviewRating } from './review';
import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';


/**
 * 「詰まり」イベント履歴（詰まりどころの可視化の材料）
 *
 * いつ・どの問題で詰まったかを残すための小さなイベントログ。
 * - クイズ履歴: 初手クイズの自己判定（想起できた／出なかった）
 * - 復習履歴: 「今日の復習」の評価（again / hard / good）
 *
 * 保存は localStorage、端末間共有は Gist の stuck_events.json。
 * マージはイベントIDによる和集合（イベントは不変なので衝突しない）。
 * 肥大化防止: 直近 STUCK_EVENTS_MAX 件まで + STUCK_EVENTS_MAX_AGE_DAYS 日より
 * 古いものは間引く（pruneStuckEvents）。
 */

export type StuckEventKind = 'quiz' | 'review';
export type QuizRecallResult = 'recalled' | 'missed';
export type StuckEventResult = QuizRecallResult | ReviewRating;

export interface StuckEvent {
  id: string;
  problemId: string;
  kind: StuckEventKind;
  result: StuckEventResult;
  at: string; // ISO 日時
}

export const STUCK_EVENTS_STORAGE_KEY = 'science_stuck_events';
/** 保持する履歴の上限（件数）。これを超えたら古いものから間引く */
export const STUCK_EVENTS_MAX = 3000;
/** 保持する履歴の上限（日数）。これより古いものは間引く */
export const STUCK_EVENTS_MAX_AGE_DAYS = 730;

const QUIZ_RESULTS: readonly string[] = ['recalled', 'missed'];
const REVIEW_RESULTS: readonly string[] = ['again', 'hard', 'good'];

let eventSeq = 0;

/** イベントを1件作る（IDは端末・時刻・乱数・連番で一意化） */
export function createStuckEvent(
  kind: StuckEventKind,
  problemId: string,
  result: StuckEventResult,
  at: string = new Date().toISOString()
): StuckEvent {
  eventSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return {
    id: `sev_${Date.parse(at).toString(36)}_${rand}_${eventSeq.toString(36)}`,
    problemId,
    kind,
    result,
    at,
  };
}

/** 壊れた・型の合わないエントリを落として StuckEvent[] に整える */
export function sanitizeStuckEvents(raw: unknown): StuckEvent[] {
  if (!Array.isArray(raw)) return [];
  const out: StuckEvent[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<StuckEvent>;
    if (typeof e.id !== 'string' || !e.id) continue;
    if (typeof e.problemId !== 'string' || !e.problemId) continue;
    if (e.kind !== 'quiz' && e.kind !== 'review') continue;
    if (typeof e.result !== 'string') continue;
    if (e.kind === 'quiz' && !QUIZ_RESULTS.includes(e.result)) continue;
    if (e.kind === 'review' && !REVIEW_RESULTS.includes(e.result)) continue;
    if (typeof e.at !== 'string' || isNaN(Date.parse(e.at))) continue;
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    out.push({ id: e.id, problemId: e.problemId, kind: e.kind, result: e.result as StuckEventResult, at: e.at });
  }
  return out;
}

/**
 * 間引き: 古い順に並べ、保持期間より古いものを落とし、
 * 上限件数を超えたら古いものから落とす。返り値は時刻の昇順。
 */
export function pruneStuckEvents(events: StuckEvent[], now: Date = new Date()): StuckEvent[] {
  const sorted = [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id.localeCompare(b.id)));
  const cutoff = now.getTime() - STUCK_EVENTS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const fresh = sorted.filter((e) => Date.parse(e.at) >= cutoff);
  return fresh.length > STUCK_EVENTS_MAX ? fresh.slice(fresh.length - STUCK_EVENTS_MAX) : fresh;
}

/** 端末間マージ: イベントIDによる和集合（重複しない）。結果は間引き済み・時刻昇順 */
export function mergeStuckEvents(local: StuckEvent[], cloud: StuckEvent[]): StuckEvent[] {
  const byId = new Map<string, StuckEvent>();
  for (const e of [...(local || []), ...(cloud || [])]) {
    if (e && typeof e.id === 'string' && !byId.has(e.id)) byId.set(e.id, e);
  }
  return pruneStuckEvents(Array.from(byId.values()));
}

export function loadStuckEvents(): StuckEvent[] {
  // v94〜: Dexie への段階移行（読みは新→旧、旧データは消さない。詳細は dexieCollection.ts）
  void ensureDexieCollectionMigration(STUCK_EVENTS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(STUCK_EVENTS_STORAGE_KEY);
  if (cached !== null) {
    try {
      return pruneStuckEvents(sanitizeStuckEvents(JSON.parse(cached)));
    } catch {
      /* fall back to legacy below */
    }
  }
  try {
    const raw = localStorage.getItem(STUCK_EVENTS_STORAGE_KEY);
    if (!raw) return [];
    return pruneStuckEvents(sanitizeStuckEvents(JSON.parse(raw)));
  } catch {
    return [];
  }
}

export function saveStuckEvents(events: StuckEvent[]): void {
  persistDexieCollection(STUCK_EVENTS_STORAGE_KEY, JSON.stringify(events), countArrayJson);
}
