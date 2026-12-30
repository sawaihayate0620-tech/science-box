/**
 * 問題の印系・気づきメモの切り分け（v237、通信量削減）。
 *
 * お気に入り等の小さい印が問題レコードの中にあると、印を1つ変えるだけで
 * 25問分の part ファイル（約650KB）が送り直しになる。そこで同期ファイルの
 * 組み立て時に印系と気づきメモを problem_marks.json へ切り分け、part 側
 * からは取り除く。画面・端末内保存では従来通り問題レコードの中に持つので、
 * 見た目と操作は変わらない。
 *
 * 合体は項目ごとに「最後に変えた時刻」（marksUpdatedAt）が新しい方を採用
 * する。解除（お気に入りを外す等）も値そのものとして伝わる。時刻が無い
 * 旧データは問題の updatedAt をその項目の時刻として扱う。
 */
import type { MathProblem, ProblemMarkField } from '../types';

export const PROBLEM_MARK_FIELDS: ProblemMarkField[] = [
  'isFavorite',
  'isWeak',
  'reviewExcluded',
  'masteryStatus',
  'folderIds',
  'insightMemo',
];

export interface ProblemMarksEntry {
  isFavorite?: boolean;
  isWeak?: boolean;
  reviewExcluded?: boolean;
  masteryStatus?: string;
  folderId?: string | null;
  folderIds?: string[];
  insightMemo?: string;
  memoUpdatedAt?: string;
  /** 項目ごとの最終変更時刻。無い項目は問題の updatedAt で代用する */
  stamps?: Partial<Record<ProblemMarkField, string>>;
}

export interface ProblemMarksDoc {
  version: 1;
  marks: Record<string, ProblemMarksEntry>;
}

const isIso = (v: unknown): v is string =>
  typeof v === 'string' && v.length > 0 && !isNaN(Date.parse(v));

/** 項目の最終変更時刻。記録が無ければ問題の updatedAt → createdAt で代用する */
export function markFieldTimestamp(
  problem: Partial<MathProblem>,
  field: ProblemMarkField
): string {
  const stamp = problem.marksUpdatedAt?.[field];
  if (isIso(stamp)) return stamp;
  if (field === 'insightMemo' && isIso(problem.memoUpdatedAt)) return problem.memoUpdatedAt;
  if (isIso(problem.updatedAt)) return problem.updatedAt;
  if (isIso(problem.createdAt)) return problem.createdAt;
  return '';
}

/** 印を変えた時に項目ごとの時刻を刻む（問題の updatedAt は進めない） */
export function stampProblemMarks<T extends Partial<MathProblem>>(
  problem: T,
  fields: ProblemMarkField[],
  now: string
): T {
  const marksUpdatedAt = { ...(problem.marksUpdatedAt || {}) };
  for (const f of fields) marksUpdatedAt[f] = now;
  return { ...problem, marksUpdatedAt };
}

function hasNonDefaultMarks(p: MathProblem): boolean {
  return Boolean(
    p.isFavorite ||
      p.isWeak ||
      p.reviewExcluded ||
      (p.masteryStatus && p.masteryStatus !== 'unattempted') ||
      (p.folderIds && p.folderIds.length > 0) ||
      p.folderId ||
      (p.insightMemo && p.insightMemo.trim().length > 0)
  );
}

/**
 * 1問分の印エントリを取り出す（載せる必要がなければ null）。
 * 同期ファイル組み立てのキャッシュ（v291）が問題単位で使い回す。
 */
export function extractProblemMarkEntry(p: MathProblem): ProblemMarksEntry | null {
  if (!p?.id) return null;
  const stamps: Partial<Record<ProblemMarkField, string>> = {};
  for (const f of PROBLEM_MARK_FIELDS) {
    const s = p.marksUpdatedAt?.[f];
    if (isIso(s)) stamps[f] = s;
  }
  if (!hasNonDefaultMarks(p) && Object.keys(stamps).length === 0) return null;
  // 旧データ（時刻記録なし）の移行: 既定値でない項目にだけ問題の
  // updatedAt を時刻として刻む。既定値の項目まで刻むと、本文編集で
  // 進んだ updatedAt が他端末の印変更を巻き戻してしまう
  if (Object.keys(stamps).length === 0) {
    const fallback = markFieldTimestamp(p, 'isFavorite');
    if (fallback) {
      if (p.isFavorite) stamps.isFavorite = fallback;
      if (p.isWeak) stamps.isWeak = fallback;
      if (p.reviewExcluded) stamps.reviewExcluded = fallback;
      if (p.masteryStatus && p.masteryStatus !== 'unattempted') stamps.masteryStatus = fallback;
      if ((p.folderIds && p.folderIds.length > 0) || p.folderId) stamps.folderIds = fallback;
      if (p.insightMemo && p.insightMemo.trim().length > 0) {
        stamps.insightMemo = isIso(p.memoUpdatedAt) ? p.memoUpdatedAt : fallback;
      }
    }
  }
  return {
    isFavorite: Boolean(p.isFavorite),
    isWeak: Boolean(p.isWeak),
    reviewExcluded: p.reviewExcluded ? true : undefined,
    masteryStatus: p.masteryStatus || (p.isWeak ? 'failed' : 'unattempted'),
    folderId: p.folderId ?? null,
    folderIds: Array.isArray(p.folderIds) ? [...p.folderIds] : [],
    insightMemo: p.insightMemo || undefined,
    memoUpdatedAt: isIso(p.memoUpdatedAt) ? p.memoUpdatedAt : undefined,
    stamps,
  };
}

/**
 * 問題一覧から印ドキュメントを取り出す。
 * 既定値だけ・時刻記録なしの問題は載せない（ファイルが小さいままになる）。
 * 解除を伝える必要がある問題は時刻記録があるので載る。
 */
export function extractProblemMarks(problems: MathProblem[]): ProblemMarksDoc {
  const marks: Record<string, ProblemMarksEntry> = {};
  for (const p of problems) {
    const entry = extractProblemMarkEntry(p);
    if (entry && p?.id) marks[p.id] = entry;
  }
  return { version: 1, marks };
}

/** part ファイルへ書く形: 印系・気づきメモ・時刻記録を取り除く */
export function stripProblemMarks(p: MathProblem): MathProblem {
  const {
    isFavorite: _fav,
    isWeak: _weak,
    reviewExcluded: _excluded,
    masteryStatus: _mastery,
    folderId: _folderId,
    folderIds: _folderIds,
    insightMemo: _memo,
    memoUpdatedAt: _memoAt,
    marksUpdatedAt: _stamps,
    ...rest
  } = p as MathProblem & Record<string, unknown>;
  return rest as unknown as MathProblem;
}

export function sanitizeProblemMarksDoc(raw: unknown): ProblemMarksDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const doc = raw as { marks?: unknown };
  if (!doc.marks || typeof doc.marks !== 'object' || Array.isArray(doc.marks)) return null;
  const marks: Record<string, ProblemMarksEntry> = {};
  for (const [id, entryRaw] of Object.entries(doc.marks as Record<string, unknown>)) {
    if (!entryRaw || typeof entryRaw !== 'object') continue;
    const e = entryRaw as Record<string, unknown>;
    const stamps: Partial<Record<ProblemMarkField, string>> = {};
    if (e.stamps && typeof e.stamps === 'object') {
      for (const f of PROBLEM_MARK_FIELDS) {
        const s = (e.stamps as Record<string, unknown>)[f];
        if (isIso(s)) stamps[f] = s;
      }
    }
    marks[id] = {
      isFavorite: typeof e.isFavorite === 'boolean' ? e.isFavorite : undefined,
      isWeak: typeof e.isWeak === 'boolean' ? e.isWeak : undefined,
      reviewExcluded: e.reviewExcluded === true ? true : undefined,
      masteryStatus: typeof e.masteryStatus === 'string' ? e.masteryStatus : undefined,
      folderId: typeof e.folderId === 'string' ? e.folderId : null,
      folderIds: Array.isArray(e.folderIds)
        ? e.folderIds.filter((x): x is string => typeof x === 'string')
        : [],
      insightMemo: typeof e.insightMemo === 'string' ? e.insightMemo : undefined,
      memoUpdatedAt: isIso(e.memoUpdatedAt) ? e.memoUpdatedAt : undefined,
      stamps,
    };
  }
  return { version: 1, marks };
}

/**
 * 受信した問題へ印ドキュメントを適用する。
 * - 印ファイルが無い旧データ: 問題レコード内の印をそのまま使う
 * - part 内に印が埋まっている（旧コード端末が書いた）場合は、問題の
 *   updatedAt が印の時刻より新しい時だけ埋め込み側を採用する
 *   （旧端末での印変更を取りこぼさないため）
 */
export function applyProblemMarks(
  problems: MathProblem[],
  doc: ProblemMarksDoc | null
): MathProblem[] {
  if (!doc) return problems;
  return problems.map((p) => {
    const entry = doc.marks[p.id];
    if (!entry) {
      // 印ファイルに載っていない問題は既定値（part 内に埋まっていればそれ）
      return {
        ...p,
        isFavorite: Boolean(p.isFavorite),
        isWeak: Boolean(p.isWeak),
        masteryStatus: p.masteryStatus || (p.isWeak ? 'failed' : 'unattempted'),
        folderId: p.folderId ?? (p.folderIds?.[0] ?? null),
        folderIds: p.folderIds || [],
      };
    }
    const embeddedAt = isIso(p.updatedAt) ? p.updatedAt : '';
    const pick = <T,>(field: ProblemMarkField, embedded: T, fromEntry: T): T => {
      const stamp = entry.stamps?.[field] || '';
      const hasEmbedded = embedded !== undefined;
      if (hasEmbedded && embeddedAt > stamp) return embedded;
      return fromEntry;
    };
    const folderIds = pick('folderIds', p.folderIds, entry.folderIds || []);
    const insightMemo = pick('insightMemo', p.insightMemo, entry.insightMemo);
    const stamps: Partial<Record<ProblemMarkField, string>> = { ...(entry.stamps || {}) };
    // 埋め込み側が勝った項目は、その時刻を記録して次回の合体を安定させる
    for (const f of PROBLEM_MARK_FIELDS) {
      if (embeddedAt > (stamps[f] || '')) {
        const embeddedValue =
          f === 'folderIds' ? p.folderIds : (p as unknown as Record<string, unknown>)[f];
        if (embeddedValue !== undefined) stamps[f] = embeddedAt;
      }
    }
    return {
      ...p,
      isFavorite: pick('isFavorite', p.isFavorite, Boolean(entry.isFavorite)),
      isWeak: pick('isWeak', p.isWeak, Boolean(entry.isWeak)),
      reviewExcluded: pick('reviewExcluded', p.reviewExcluded, entry.reviewExcluded),
      masteryStatus: pick(
        'masteryStatus',
        p.masteryStatus,
        (entry.masteryStatus as MathProblem['masteryStatus']) || 'unattempted'
      ),
      folderId: folderIds[0] ?? entry.folderId ?? null,
      folderIds,
      insightMemo,
      memoUpdatedAt:
        insightMemo === entry.insightMemo ? entry.memoUpdatedAt : p.memoUpdatedAt,
      marksUpdatedAt: stamps,
    };
  });
}

/**
 * 同じ問題の印を項目ごとに合体する（新しい時刻が勝ち、同刻はクラウド側）。
 * フォルダだけは、両側とも時刻記録が無い旧データ同士では従来通り和集合に
 * して、移行期に割当が消えないようにする。
 */
export function mergeProblemMarks(
  local: MathProblem,
  cloud: MathProblem
): Pick<
  MathProblem,
  | 'isFavorite'
  | 'isWeak'
  | 'reviewExcluded'
  | 'masteryStatus'
  | 'folderId'
  | 'folderIds'
  | 'insightMemo'
  | 'memoUpdatedAt'
  | 'marksUpdatedAt'
> {
  const hasStamp = (p: MathProblem, field: ProblemMarkField): boolean =>
    isIso(p.marksUpdatedAt?.[field]) ||
    (field === 'insightMemo' && isIso(p.memoUpdatedAt));
  const winner = (field: ProblemMarkField): 'local' | 'cloud' => {
    // 時刻記録のある側を優先する。記録の無い側の updatedAt は本文編集で
    // 進んでいるだけのことがあり、印の新しさを表さない
    const ls = hasStamp(local, field);
    const cs = hasStamp(cloud, field);
    if (ls !== cs) return ls ? 'local' : 'cloud';
    return markFieldTimestamp(local, field) > markFieldTimestamp(cloud, field)
      ? 'local'
      : 'cloud';
  };
  const pick = <T,>(field: ProblemMarkField, lv: T, cv: T): T =>
    winner(field) === 'local' ? lv : cv;

  const stamps: Partial<Record<ProblemMarkField, string>> = {};
  for (const f of PROBLEM_MARK_FIELDS) {
    const lt = local.marksUpdatedAt?.[f];
    const ct = cloud.marksUpdatedAt?.[f];
    const best = isIso(lt) && isIso(ct) ? (lt > ct ? lt : ct) : isIso(lt) ? lt : ct;
    if (isIso(best)) stamps[f] = best;
  }

  let folderIds: string[];
  if (!local.marksUpdatedAt?.folderIds && !cloud.marksUpdatedAt?.folderIds) {
    folderIds = Array.from(
      new Set([...(cloud.folderIds || []), ...(local.folderIds || [])])
    );
  } else {
    folderIds = [...(pick('folderIds', local.folderIds, cloud.folderIds) || [])];
  }

  const memoWinner = winner('insightMemo');
  return {
    isFavorite: pick('isFavorite', local.isFavorite, cloud.isFavorite),
    isWeak: pick('isWeak', local.isWeak, cloud.isWeak),
    reviewExcluded: pick('reviewExcluded', local.reviewExcluded, cloud.reviewExcluded),
    masteryStatus: pick('masteryStatus', local.masteryStatus, cloud.masteryStatus),
    folderId: folderIds[0] ?? pick('folderIds', local.folderId, cloud.folderId) ?? null,
    folderIds,
    insightMemo: memoWinner === 'local' ? local.insightMemo : cloud.insightMemo,
    memoUpdatedAt: memoWinner === 'local' ? local.memoUpdatedAt : cloud.memoUpdatedAt,
    marksUpdatedAt: Object.keys(stamps).length > 0 ? stamps : undefined,
  };
}

/**
 * 同じ問題の印エントリ同士を項目ごとに合体する（v274、分割移行用）。
 * 旧1ファイル形式と分割形式が両方ある時（旧版端末が旧形式を送ってきた等）に、
 * 項目ごとの時刻が新しい方を残して印やメモが消えたり戻ったりしないようにする。
 * 時刻記録のある側を優先し、同刻は b 側（後から読んだ方）を残す。
 */
export function mergeProblemMarksEntries(
  a: ProblemMarksEntry,
  b: ProblemMarksEntry
): ProblemMarksEntry {
  const winner = (field: ProblemMarkField): ProblemMarksEntry => {
    const as = a.stamps?.[field];
    const bs = b.stamps?.[field];
    if (isIso(as) !== isIso(bs)) return isIso(as) ? a : b;
    return (bs || '') >= (as || '') ? b : a;
  };
  const stamps: Partial<Record<ProblemMarkField, string>> = {};
  for (const f of PROBLEM_MARK_FIELDS) {
    const as = a.stamps?.[f];
    const bs = b.stamps?.[f];
    const best = isIso(as) && isIso(bs) ? (as > bs ? as : bs) : isIso(as) ? as : bs;
    if (isIso(best)) stamps[f] = best;
  }
  const folderWinner = winner('folderIds');
  const folderIds =
    !a.stamps?.folderIds && !b.stamps?.folderIds
      ? Array.from(new Set([...(a.folderIds || []), ...(b.folderIds || [])]))
      : [...(folderWinner.folderIds || [])];
  const memoWinner = winner('insightMemo');
  return {
    isFavorite: winner('isFavorite').isFavorite,
    isWeak: winner('isWeak').isWeak,
    reviewExcluded: winner('reviewExcluded').reviewExcluded,
    masteryStatus: winner('masteryStatus').masteryStatus,
    folderId: folderIds[0] ?? folderWinner.folderId ?? null,
    folderIds,
    insightMemo: memoWinner.insightMemo,
    memoUpdatedAt: memoWinner.memoUpdatedAt,
    stamps,
  };
}

/** 複数の印ドキュメント（旧1ファイル＋分割ファイル等）を1つに合体する */
export function mergeProblemMarksDocs(
  docs: (ProblemMarksDoc | null | undefined)[]
): ProblemMarksDoc | null {
  let merged: ProblemMarksDoc | null = null;
  for (const doc of docs) {
    if (!doc) continue;
    if (!merged) {
      merged = { version: 1, marks: { ...doc.marks } };
      continue;
    }
    for (const [id, entry] of Object.entries(doc.marks)) {
      const prev = merged.marks[id];
      merged.marks[id] = prev ? mergeProblemMarksEntries(prev, entry) : entry;
    }
  }
  return merged;
}

/** 署名計算用の印トークン（印だけ変えても未同期として検出できるように） */
export function problemMarksSignatureToken(problems: MathProblem[]): string {
  return problems
    .map((p) => {
      const stamps = p.marksUpdatedAt || {};
      return [
        p.id,
        p.isFavorite ? 1 : 0,
        p.isWeak ? 1 : 0,
        p.reviewExcluded ? 1 : 0,
        p.masteryStatus || '',
        (p.folderIds || []).join(','),
        (p.insightMemo || '').length,
        p.memoUpdatedAt || '',
        PROBLEM_MARK_FIELDS.map((f) => stamps[f] || '').join(','),
      ].join(':');
    })
    .sort()
    .join(';');
}
