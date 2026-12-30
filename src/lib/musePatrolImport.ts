/**
 * 巡回 Muse の一括取り込み（v123）。
 * 巡回が用意した JSON テキストを検証し、取り込める項目とエラーの一覧に変換する純関数。
 * 実際の追加は MuseNoteTab が既存の追加関数（フォームと同じもの）で行う。
 */
import type { MusePatrolCommentRelated } from './musePatrol';

export interface PatrolImportContext {
  recordIds: Set<string>;
  /** recordId -> その記録に含まれる problemId の集合 */
  recordProblemIds: Map<string, Set<string>>;
  problemIds: Set<string>;
  problemTitleById: Map<string, string>;
  /** problemId -> 分野（field）。おすすめの分野偏り警告用（任意・v127〜） */
  problemFieldById?: Map<string, string>;
}

export interface PatrolImportComment {
  recordId: string;
  body: string;
  problemId?: string;
  related?: MusePatrolCommentRelated[];
}

export interface PatrolImportRecommendation {
  problemId: string;
  problemTitle: string;
  displayTitle?: string;
  reason: string;
  kind: 'weakness' | 'similar';
  related: Array<{ problemId: string; problemTitle: string; note: string }>;
}

export interface PatrolImportPlan {
  recordComments: PatrolImportComment[];
  problemNotes: Array<{ problemId: string; body: string; explanationSectionTitle?: string; explanationQuote?: string }>;
  diaryEntries: string[];
  patternsText?: string;
  recommendations?: PatrolImportRecommendation[];
  instructionsText?: string;
  errors: string[];
  /** 警告（取り込みは妨げない。v127〜: おすすめの分野偏りなど） */
  warnings: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isNonEmptyStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export function emptyImportPlan(errors: string[] = []): PatrolImportPlan {
  return { recordComments: [], problemNotes: [], diaryEntries: [], errors, warnings: [] };
}

export function importPlanCount(plan: PatrolImportPlan): number {
  return (
    plan.recordComments.length +
    plan.problemNotes.length +
    plan.diaryEntries.length +
    (plan.patternsText !== undefined ? 1 : 0) +
    (plan.recommendations !== undefined ? 1 : 0) +
    (plan.instructionsText !== undefined ? 1 : 0)
  );
}

export function parsePatrolImport(text: string, ctx: PatrolImportContext): PatrolImportPlan {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return emptyImportPlan(['テキストが JSON として読めませんでした。']);
  }
  if (!isObj(root)) {
    return emptyImportPlan(['取り込みテキストは JSON のオブジェクトである必要があります。']);
  }
  const plan = emptyImportPlan();
  const knownKeys = new Set(['recordComments', 'problemNotes', 'diary', 'entries', 'patternsText', 'recommendations', 'instructionsText']);
  for (const k of Object.keys(root)) {
    if (!knownKeys.has(k)) plan.errors.push(`知らない項目「${k}」は無視しました。`);
  }

  // ---- 記録への講評 ----
  if (root.recordComments !== undefined) {
    if (!Array.isArray(root.recordComments)) {
      plan.errors.push('recordComments は配列で書いてください。');
    } else {
      root.recordComments.forEach((raw, i) => {
        const label = `recordComments[${i}]`;
        if (!isObj(raw)) { plan.errors.push(`${label}: 形が違います。`); return; }
        const { recordId, body, problemId, related } = raw;
        if (!isNonEmptyStr(recordId) || !ctx.recordIds.has(recordId)) {
          plan.errors.push(`${label}: recordId「${String(recordId)}」の記録が見つかりません。`); return;
        }
        if (!isNonEmptyStr(body)) { plan.errors.push(`${label}: body が空です。`); return; }
        let pid: string | undefined;
        if (problemId !== undefined && problemId !== null && problemId !== '') {
          if (typeof problemId !== 'string' || !ctx.recordProblemIds.get(recordId)?.has(problemId)) {
            plan.errors.push(`${label}: problemId「${String(problemId)}」はその記録に含まれていません。`); return;
          }
          pid = problemId;
        }
        let rel: MusePatrolCommentRelated[] | undefined;
        if (related !== undefined) {
          if (!Array.isArray(related)) { plan.errors.push(`${label}: related は配列で書いてください。`); return; }
          rel = [];
          for (const r of related) {
            if (!isObj(r) || !isNonEmptyStr(r.recordId) || !ctx.recordIds.has(r.recordId)) {
              plan.errors.push(`${label}: related の recordId が見つかりません。`); return;
            }
            const entry: MusePatrolCommentRelated = { recordId: r.recordId };
            if (r.problemId !== undefined && r.problemId !== null && r.problemId !== '') {
              if (typeof r.problemId !== 'string' || !ctx.recordProblemIds.get(r.recordId)?.has(r.problemId)) {
                plan.errors.push(`${label}: related の problemId「${String(r.problemId)}」はその記録に含まれていません。`); return;
              }
              entry.problemId = r.problemId;
              entry.problemTitle = ctx.problemTitleById.get(r.problemId) || '';
            }
            if (typeof r.note === 'string' && r.note.trim()) entry.note = r.note.trim();
            rel.push(entry);
          }
          if (rel.length === 0) rel = undefined;
        }
        plan.recordComments.push({ recordId, body, ...(pid ? { problemId: pid } : {}), ...(rel ? { related: rel } : {}) });
      });
    }
  }

  // ---- ミス記録への書き込み ----
  if (root.problemNotes !== undefined) {
    if (!Array.isArray(root.problemNotes)) {
      plan.errors.push('problemNotes は配列で書いてください。');
    } else {
      root.problemNotes.forEach((raw, i) => {
        const label = `problemNotes[${i}]`;
        if (!isObj(raw)) { plan.errors.push(`${label}: 形が違います。`); return; }
        if (!isNonEmptyStr(raw.problemId) || !ctx.problemIds.has(raw.problemId)) {
          plan.errors.push(`${label}: problemId「${String(raw.problemId)}」の問題が見つかりません。`); return;
        }
        if (!isNonEmptyStr(raw.body)) { plan.errors.push(`${label}: body が空です。`); return; }
        plan.problemNotes.push({
          problemId: raw.problemId,
          body: raw.body,
          ...(isNonEmptyStr(raw.explanationSectionTitle)
            ? { explanationSectionTitle: raw.explanationSectionTitle }
            : {}),
          ...(isNonEmptyStr(raw.explanationQuote)
            ? { explanationQuote: raw.explanationQuote }
            : {}),
        });
      });
    }
  }

  // ---- 日記エントリ（diary: 文字列 or 配列 / entries: 配列） ----
  const diaryRaw = root.diary !== undefined ? root.diary : root.entries;
  if (diaryRaw !== undefined) {
    const list = typeof diaryRaw === 'string' ? [diaryRaw] : Array.isArray(diaryRaw) ? diaryRaw : null;
    if (!list) {
      plan.errors.push('diary は文字列か文字列の配列で書いてください。');
    } else {
      list.forEach((b, i) => {
        if (isNonEmptyStr(b)) plan.diaryEntries.push(b);
        else plan.errors.push(`diary[${i}]: 本文が空です。`);
      });
    }
  }

  // ---- パターン一覧の差し替え ----
  if (root.patternsText !== undefined) {
    if (isNonEmptyStr(root.patternsText)) plan.patternsText = root.patternsText;
    else plan.errors.push('patternsText が空か文字列ではありません（空では差し替えません）。');
  }

  // ---- 巡回手順書（内蔵版）の差し替え ----
  if (root.instructionsText !== undefined) {
    if (isNonEmptyStr(root.instructionsText)) plan.instructionsText = root.instructionsText;
    else plan.errors.push('instructionsText が空か文字列ではありません（空では差し替えません）。');
  }

  // ---- おすすめの差し替え（全部そろった時だけ取り込む） ----
  if (root.recommendations !== undefined) {
    if (!Array.isArray(root.recommendations)) {
      plan.errors.push('recommendations は配列で書いてください。');
    } else if (root.recommendations.length === 0) {
      plan.errors.push('recommendations が空です（空では差し替えません）。');
    } else if (root.recommendations.length > 5) {
      plan.errors.push(`recommendations は最大5件です（${root.recommendations.length}件ありました）。おすすめは差し替えません。`);
    } else {
      const recs: PatrolImportRecommendation[] = [];
      let bad = false;
      const seenRecIds = new Set<string>();
      root.recommendations.forEach((raw, i) => {
        const label = `recommendations[${i}]`;
        if (bad) return;
        if (!isObj(raw)) { plan.errors.push(`${label}: 形が違います。おすすめは差し替えません。`); bad = true; return; }
        if (!isNonEmptyStr(raw.problemId) || !ctx.problemIds.has(raw.problemId)) {
          plan.errors.push(`${label}: problemId「${String(raw.problemId)}」の問題が見つかりません。おすすめは差し替えません。`); bad = true; return;
        }
        if (seenRecIds.has(raw.problemId)) {
          plan.errors.push(`${label}: problemId「${String(raw.problemId)}」が重複しています。おすすめは差し替えません。`); bad = true; return;
        }
        seenRecIds.add(raw.problemId);
        if (!isNonEmptyStr(raw.reason)) { plan.errors.push(`${label}: reason が空です。おすすめは差し替えません。`); bad = true; return; }
        const kind = raw.kind === 'similar' ? 'similar' : 'weakness';
        const related: PatrolImportRecommendation['related'] = [];
        if (raw.related !== undefined) {
          if (!Array.isArray(raw.related)) { plan.errors.push(`${label}: related は配列で書いてください。おすすめは差し替えません。`); bad = true; return; }
          for (const r of raw.related) {
            if (!isObj(r) || !isNonEmptyStr(r.problemId) || !ctx.problemIds.has(r.problemId)) {
              plan.errors.push(`${label}: related の problemId が見つかりません。おすすめは差し替えません。`); bad = true; return;
            }
            related.push({
              problemId: r.problemId,
              problemTitle: ctx.problemTitleById.get(r.problemId) || '',
              note: typeof r.note === 'string' ? r.note : '',
            });
          }
        }
        recs.push({
          problemId: raw.problemId,
          problemTitle: ctx.problemTitleById.get(raw.problemId) || '',
          ...(isNonEmptyStr(raw.displayTitle) ? { displayTitle: raw.displayTitle.trim() } : {}),
          reason: raw.reason,
          kind,
          related,
        });
      });
      if (!bad) {
        plan.recommendations = recs;
        // 分野の偏りは警告（取り込みは妨げない。同じ分野は2問までが目安）
        if (ctx.problemFieldById) {
          const fieldCounts = new Map<string, number>();
          for (const r of recs) {
            const f = ctx.problemFieldById.get(r.problemId) || '';
            if (f) fieldCounts.set(f, (fieldCounts.get(f) || 0) + 1);
          }
          for (const [f, n] of fieldCounts) {
            if (n >= 3) {
              plan.warnings.push(`おすすめの中で分野「${f}」が${n}問あります（同じ分野は2問までが目安です）。`);
            }
          }
        }
      }
    }
  }

  return plan;
}
