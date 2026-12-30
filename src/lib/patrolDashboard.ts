/**
 * 巡回ダッシュボード＋おすすめ候補ボードの純粋関数（2026-11-27 v126、Issues #13/#19）。
 *
 * - ダッシュボード: 見た印より新しい記録を古い順に並べる材料を導出するだけ（保存しない）。
 *   読み終えチェックだけは端末ローカル（localStorage）に置き、同期しない。
 *   キーには見た印（watermark）を含め、見た印が進んだら古いチェックは自動で無効になる。
 * - おすすめ候補ボード: 解いた問題の集合と、分野ごとの件数集計。
 */

export interface PatrolDashboardRecordLike {
  id: string;
  createdAt: string;
  kind: 'memo-exercise' | 'single' | 'exam-set';
  problemIds: string[];
}

export interface PatrolDashboardRow {
  record: PatrolDashboardRecordLike;
  /** 重複を除いた問題ID（記録の並び順を維持） */
  problemIds: string[];
  /** ミス記録（選択式＋実戦）がある問題の数 */
  mistakeProblemCount: number;
  /** 詰まりメモがある問題の数 */
  stuckProblemCount: number;
  /** その記録に講評が付いているか（= 自動でチェック済み） */
  hasComment: boolean;
}

/** 見た印より新しい記録を古い順に（countUnseenRecords と同じ境界: createdAt > lastSeen） */
export function getUnseenRecordsOldestFirst<T extends PatrolDashboardRecordLike>(
  records: T[],
  lastSeenRecordAt: string | null | undefined
): T[] {
  const seenAt = lastSeenRecordAt || null;
  const unseen = seenAt
    ? records.filter((r) => (r.createdAt || '') > seenAt)
    : [...records];
  return unseen.sort((a, b) =>
    (a.createdAt || '') < (b.createdAt || '') ? -1 : (a.createdAt || '') > (b.createdAt || '') ? 1 : 0
  );
}

export function buildPatrolDashboardRows(
  records: PatrolDashboardRecordLike[],
  lastSeenRecordAt: string | null | undefined,
  mistakeProblemIds: Set<string>,
  stuckMemoProblemIds: Set<string>,
  commentedRecordIds: Set<string>
): PatrolDashboardRow[] {
  return getUnseenRecordsOldestFirst(records, lastSeenRecordAt).map((record) => {
    const problemIds = Array.from(new Set((record.problemIds || []).filter(Boolean)));
    return {
      record,
      problemIds,
      mistakeProblemCount: problemIds.filter((id) => mistakeProblemIds.has(id)).length,
      stuckProblemCount: problemIds.filter((id) => stuckMemoProblemIds.has(id)).length,
      hasComment: commentedRecordIds.has(record.id),
    };
  });
}

/** 解いた記録がある問題IDの集合（保管庫＋本番保管庫の全記録から） */
export function buildSolvedProblemIds(records: PatrolDashboardRecordLike[]): Set<string> {
  const set = new Set<string>();
  for (const r of records) {
    for (const id of r.problemIds || []) if (id) set.add(id);
  }
  return set;
}

// ---------------------------------------------------------------------------
// 読み終えチェック（端末ローカルのみ・同期しない）
// ---------------------------------------------------------------------------

export const PATROL_DASHBOARD_CHECKS_KEY = 'science_muse_patrol_dashboard_checks';

interface DashboardChecksStored {
  watermark: string;
  ids: string[];
}

export function loadDashboardCheckedIds(watermark: string | null | undefined): Set<string> {
  try {
    const raw = localStorage.getItem(PATROL_DASHBOARD_CHECKS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as DashboardChecksStored;
    if (!parsed || parsed.watermark !== (watermark || '')) return new Set();
    return new Set(Array.isArray(parsed.ids) ? parsed.ids : []);
  } catch {
    return new Set();
  }
}

export function saveDashboardCheckedIds(
  watermark: string | null | undefined,
  ids: Set<string>
): void {
  try {
    const stored: DashboardChecksStored = { watermark: watermark || '', ids: Array.from(ids) };
    localStorage.setItem(PATROL_DASHBOARD_CHECKS_KEY, JSON.stringify(stored));
  } catch {
    /* storage unavailable */
  }
}

// ---------------------------------------------------------------------------
// おすすめ候補ボード: 分野ごとの件数
// ---------------------------------------------------------------------------

export interface RecommendationFieldCounts {
  /** [分野, 件数]（件数の多い順、同数は名前順） */
  counts: Array<{ field: string; count: number }>;
  /** 3問以上になっている分野 */
  overFields: string[];
}

export function countRecommendationFields(
  draft: Array<{ problemId: string }>,
  fieldByProblemId: Map<string, string>
): RecommendationFieldCounts {
  const map = new Map<string, number>();
  for (const r of draft) {
    const field = (fieldByProblemId.get(r.problemId) || '').trim() || '（分野なし）';
    map.set(field, (map.get(field) || 0) + 1);
  }
  const counts = Array.from(map.entries())
    .map(([field, count]) => ({ field, count }))
    .sort((a, b) => b.count - a.count || (a.field < b.field ? -1 : 1));
  return { counts, overFields: counts.filter((c) => c.count >= 3).map((c) => c.field) };
}
