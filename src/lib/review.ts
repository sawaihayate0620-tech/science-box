import type { MathProblem, ReviewState, SolutionTheme } from '../types';

// 「今日の復習」: 間隔反復キューの計算ロジック（UI非依存の純関数群）
// 対象: masteryStatus='failed' の問題（自動）+ 手動登録された問題 + お気に入り（復習重点）
// （定石カードはユーザーの指示で復習対象から除外 2026-11-13）
// 評価: まだダメ→明日 / あやしい→3日後 / 覚えた→7→14→30→60→90日

export type ReviewRating = 'again' | 'hard' | 'good';

export interface ReviewQueueItem {
  kind: 'problem' | 'theme';
  id: string;
  isNew: boolean; // reviewState をまだ持たない新規アイテム
  dueAt: string | null; // 既期アイテムの期限（'YYYY-MM-DD'）
  problem?: MathProblem;
  theme?: SolutionTheme;
}

export interface ReviewQueueInfo {
  queue: ReviewQueueItem[]; // 今日やる分（期限到来分 + 新規は上限まで）
  doneTodayCount: number; // 今日すでに復習した件数
  totalToday: number; // 今日の分 合計（進捗バー用）
  upcomingCount: number; // 明日以降に予定されている件数
}

export const REVIEW_INTERVALS_DAYS = [7, 14, 30, 60, 90];
export const NEW_ITEMS_PER_DAY = 10;

// 1日に出す「新規」の上限（ユーザーが 5 / 10 / 20 から選べる設定）
// localStorage に保存し、Gist の ui_settings.json にも載せて端末間で共有する
// （タブ並び順と同じ更新時刻で競合解決する。App.tsx / githubGistSync.ts 参照）
export const REVIEW_NEW_LIMIT_OPTIONS = [5, 10, 20] as const;
export const REVIEW_NEW_LIMIT_STORAGE_KEY = 'science_review_new_limit';

export function sanitizeReviewNewLimit(raw: unknown): number {
  return typeof raw === 'number' && (REVIEW_NEW_LIMIT_OPTIONS as readonly number[]).includes(raw)
    ? raw
    : NEW_ITEMS_PER_DAY;
}

export function loadReviewNewLimit(): number {
  try {
    const raw = localStorage.getItem(REVIEW_NEW_LIMIT_STORAGE_KEY);
    if (!raw) return NEW_ITEMS_PER_DAY;
    return sanitizeReviewNewLimit(JSON.parse(raw));
  } catch {
    return NEW_ITEMS_PER_DAY;
  }
}

export function saveReviewNewLimit(limit: number): void {
  try {
    localStorage.setItem(REVIEW_NEW_LIMIT_STORAGE_KEY, JSON.stringify(sanitizeReviewNewLimit(limit)));
  } catch {
    /* storage unavailable */
  }
}

export function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function todayStr(): string {
  return toLocalDateStr(new Date());
}

export function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + days);
  return toLocalDateStr(dt);
}

/** 手動で復習キューに登録するときの初期状態（今日が期限） */
export function initialReviewState(): ReviewState {
  return { stage: 0, dueAt: todayStr(), lastReviewedAt: '', reviewCount: 0 };
}

export function isReviewedToday(rs?: ReviewState): boolean {
  if (!rs || !rs.lastReviewedAt) return false;
  const t = new Date(rs.lastReviewedAt);
  if (isNaN(t.getTime())) return false;
  return toLocalDateStr(t) === todayStr();
}

/** 「覚えた」を押したときに次に伸びる間隔（日数）。表示ラベル用 */
export function nextGoodIntervalDays(rs?: ReviewState): number {
  const stage = rs?.stage ?? 0;
  const nextStage = Math.min(stage + 1, REVIEW_INTERVALS_DAYS.length);
  return REVIEW_INTERVALS_DAYS[nextStage - 1];
}

/** 評価を適用して次のスケジュールを返す */
export function applyRating(prev: ReviewState | undefined, rating: ReviewRating): ReviewState {
  const today = todayStr();
  const now = new Date().toISOString();
  const stage = prev?.stage ?? 0;
  const reviewCount = (prev?.reviewCount ?? 0) + 1;
  if (rating === 'again') {
    return { stage: 0, dueAt: addDays(today, 1), lastReviewedAt: now, reviewCount };
  }
  if (rating === 'hard') {
    return { stage, dueAt: addDays(today, 3), lastReviewedAt: now, reviewCount };
  }
  const nextStage = Math.min(stage + 1, REVIEW_INTERVALS_DAYS.length);
  return {
    stage: nextStage,
    dueAt: addDays(today, REVIEW_INTERVALS_DAYS[nextStage - 1]),
    lastReviewedAt: now,
    reviewCount,
  };
}

function problemMastery(p: MathProblem): string {
  return p.masteryStatus ?? (p.isWeak ? 'failed' : 'unattempted');
}

/** 復習対象かどうか（問題: 要復習 or 手動登録済み or お気に入り（復習重点））
 *  ただし「復習から外す」（reviewExcluded）が付いた問題は、どの由来でも対象に
 *  入らない（お気に入り由来でも翌日以降に自動で戻らない）。「復習に追加」で
 *  フラグが解除されれば、通常の判定に戻る。 */
export function isReviewCandidateProblem(p: MathProblem): boolean {
  if (p.reviewExcluded) return false;
  return problemMastery(p) === 'failed' || !!p.reviewState || !!p.isFavorite;
}

/** 評価せずに「明日へ」先送りしたときの次の状態（段階・回数はそのまま、期限だけ明日） */
export function postponeReviewState(prev: ReviewState | undefined): ReviewState {
  const tomorrow = addDays(todayStr(), 1);
  if (!prev) {
    return { stage: 0, dueAt: tomorrow, lastReviewedAt: '', reviewCount: 0 };
  }
  return { ...prev, dueAt: tomorrow };
}

/** 「今日やる」で前倒ししたときの次の状態（期限だけ今日に書き換え） */
export function pullForwardReviewState(prev: ReviewState): ReviewState {
  return { ...prev, dueAt: todayStr() };
}

/** 「明日以降の予定」一覧用: 期限が明日以降の対象問題を期限の近い順に返す */
export function buildUpcomingReviewItems(problems: MathProblem[]): ReviewQueueItem[] {
  const today = todayStr();
  const items: ReviewQueueItem[] = [];
  for (const p of problems) {
    if (!isReviewCandidateProblem(p)) continue;
    const rs = p.reviewState;
    if (!rs || rs.dueAt <= today) continue;
    items.push({ kind: 'problem', id: p.id, isNew: false, dueAt: rs.dueAt, problem: p });
  }
  items.sort(
    (a, b) =>
      (a.dueAt || '').localeCompare(b.dueAt || '') ||
      (a.problem!.createdAt || '').localeCompare(b.problem!.createdAt || '')
  );
  return items;
}

// themes 引数は呼び出し側の互換のため残すが、定石カードは復習対象に含めない
export function buildReviewQueue(
  problems: MathProblem[],
  themes: SolutionTheme[],
  newLimit: number = NEW_ITEMS_PER_DAY
): ReviewQueueInfo {
  void themes;
  const today = todayStr();
  const due: ReviewQueueItem[] = [];
  const fresh: ReviewQueueItem[] = [];
  let doneTodayCount = 0;
  let upcomingCount = 0;

  const consider = (item: ReviewQueueItem, rs: ReviewState | undefined) => {
    if (isReviewedToday(rs)) {
      doneTodayCount++;
      // 今日復習したアイテムも、次回分は「明日以降の予定」に数える
      if (rs && rs.dueAt > today) upcomingCount++;
      return;
    }
    if (!rs) {
      fresh.push(item);
      return;
    }
    if (rs.dueAt <= today) {
      due.push(item);
    } else {
      upcomingCount++;
    }
  };

  for (const p of problems) {
    if (!isReviewCandidateProblem(p)) continue;
    consider({ kind: 'problem', id: p.id, isNew: !p.reviewState, dueAt: p.reviewState?.dueAt ?? null, problem: p }, p.reviewState);
  }

  due.sort((a, b) => (a.dueAt || '').localeCompare(b.dueAt || ''));
  fresh.sort((a, b) => (a.problem!.createdAt || '').localeCompare(b.problem!.createdAt || ''));

  const queue = [...due, ...fresh.slice(0, Math.max(0, newLimit))];
  return { queue, doneTodayCount, totalToday: queue.length + doneTodayCount, upcomingCount };
}
