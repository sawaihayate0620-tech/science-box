import type { MathProblem } from '../types';
import type { MistakeRecord } from './mistakeRecords';
import { groupSelectedMistakesByProblem, type SelectedMistake } from './selectedMistakes';
import { parseProblemFields } from './tagUtils';

/**
 * 「ミスの棚」: ミス記録のある問題の一覧。
 *
 * アプリは詰まり度のような判定・採点をしない。ここでやるのは、
 * ユーザー自身のミスの記録（解説から選んだ段落／実戦ミスを取り込んだ）
 * がある問題を集めて並べることだけ。
 * 並びは「最後にミス記録が付いた日時」の新しい順。
 * 気づきメモは棚の条件にも書き出し材料にも入れない（2026-11-21 ユーザー
 * 決定：メモだけの問題が多く棚が膨らむため。気づきメモ機能自体は不変）。
 * 外部AIへの質問（疑問）・要復習も棚の条件に入れない（2026-11-23 ユーザー
 * 決定：棚はミス記録と実戦ミスだけにする）。ただし書き出し材料には、
 * 棚に載った問題の「疑問」の質問は今まで通り含める（材料側は不変）。
 * 質問・要復習の機能自体も不変で、棚でだけ使わない。
 */

export interface ShelfBadges {
  /** 選択式ミス記録の件数 */
  selectedCount: number;
  /** 実戦ミス記録（取り込み式）の件数 */
  importedCount: number;
}

export interface ShelfEntry {
  problem: MathProblem;
  badges: ShelfBadges;
  /** 最後に記録が付いた日時 ISO（記録の新しい順の並び用。無ければ ''） */
  latestAt: string;
}

export interface UserQuestion {
  text: string;
  questionType?: 'doubt' | 'alternative_solution' | 'my_alternative_solution' | 'general';
}

/** 外部AIへの質問ログのうち、ユーザー発言だけを種別付きで返す */
export function userQuestions(p: MathProblem): UserQuestion[] {
  return (p.chatHistory || [])
    .filter((m) => m && m.role === 'user' && typeof m.text === 'string' && m.text.trim())
    .map((m) => ({ text: m.text.trim(), questionType: m.questionType }));
}

/** 外部AIへの質問ログのうち、ユーザー発言の本文だけを返す */
export function userQuestionTexts(p: MathProblem): string[] {
  return userQuestions(p).map((q) => q.text);
}

/**
 * その質問が「疑問」かどうか。「分からなかった」ことを示すのは疑問だけで、
 * 別解リクエスト・自分の別解検証はミスの証拠ではないので、材料にも
 * 棚の条件にも入れない。questionType が保存されていない古い質問は、
 * 本文に別解系の目印が含まれていればその種別とみなして除外し、
 * それ以外は疑問として扱う（問題チャットの作成時の既定が doubt のため）。
 */
export function isDoubtQuestion(q: UserQuestion): boolean {
  if (q.questionType) return q.questionType === 'doubt';
  if (q.text.includes('【別解リクエスト】')) return false;
  if (q.text.includes('【自分の別解検証】')) return false;
  return true;
}

/** 外部AIへの質問ログのうち、「疑問」のユーザー発言だけを返す */
export function userDoubtQuestions(p: MathProblem): UserQuestion[] {
  return userQuestions(p).filter(isDoubtQuestion);
}

/**
 * 棚を作る。条件は次のどれか1つでも当てはまること:
 * - 選択式ミス記録がある
 * - 実戦ミス記録が紐づいている
 * （気づきメモ・疑問の質問・要復習だけでは棚に載らない）
 */
export function buildMistakeShelf(
  problems: MathProblem[],
  selectedMistakes: SelectedMistake[],
  mistakeRecords: MistakeRecord[]
): ShelfEntry[] {
  const selectedByProblem = groupSelectedMistakesByProblem(selectedMistakes || []);
  const importedByProblem = new Map<string, MistakeRecord[]>();
  for (const r of mistakeRecords || []) {
    if (!r.problemId) continue;
    const arr = importedByProblem.get(r.problemId);
    if (arr) arr.push(r);
    else importedByProblem.set(r.problemId, [r]);
  }

  const entries: ShelfEntry[] = [];
  for (const p of problems || []) {
    const selected = selectedByProblem.get(p.id) || [];
    const imported = importedByProblem.get(p.id) || [];
    if (selected.length === 0 && imported.length === 0) {
      continue;
    }
    const candidates: string[] = [
      ...selected.map((r) => r.createdAt),
      ...imported.map((r) => r.createdAt),
    ].filter(Boolean);
    const latestAt = candidates.length > 0 ? candidates.sort()[candidates.length - 1] : '';
    entries.push({
      problem: p,
      badges: {
        selectedCount: selected.length,
        importedCount: imported.length,
      },
      latestAt,
    });
  }
  // 記録の新しい順（latestAt 降順）。同刻・日時なしはタイトル順で安定させる
  return entries.sort((a, b) => {
    if (a.latestAt !== b.latestAt) return a.latestAt > b.latestAt ? -1 : 1;
    return (a.problem.title || '').localeCompare(b.problem.title || '');
  });
}

export interface ShelfFilter {
  university?: string;
  fields?: string[];
}

/** 棚の絞り込み（書き出し対象の選択に使う） */
export function filterShelfEntries(entries: ShelfEntry[], filter: ShelfFilter): ShelfEntry[] {
  const fields = (filter.fields || []).filter(Boolean);
  return (entries || []).filter((e) => {
    if (filter.university && e.problem.university !== filter.university) return false;
    if (fields.length > 0) {
      const own = parseProblemFields(e.problem.field);
      if (!fields.some((f) => own.includes(f))) return false;
    }
    return true;
  });
}

/** Museのミス記録として数える書き込みの最小形（巡回ドキュメント側の型に依存しない） */
export interface MuseMistakeNoteLike {
  createdAt: string;
  author: string;
  body?: string;
}

/**
 * ミス記録タブの1行（v355）。
 * 君の記録（選択式・実戦・自分で書いたメモ）と Muse の記録は件数も中身も分け、
 * Muse の記録だけがある問題も一覧に出す。Muse の記録は君の記録の有無には数えない。
 */
export interface IntegratedMistakeEntry<Note extends MuseMistakeNoteLike> extends ShelfEntry {
  memos: import('./stuckMemos').StuckMemo[];
  museNotes: Note[];
  ownCount: number;
  museCount: number;
}

export type MistakeRecordListFilter = 'all' | 'own-none' | 'own' | 'muse';

export function buildIntegratedMistakeEntries<Note extends MuseMistakeNoteLike>(
  problems: MathProblem[],
  shelf: ShelfEntry[],
  stuckMemos: import('./stuckMemos').StuckMemo[],
  museNotesByProblem: Record<string, Note[]> | undefined
): IntegratedMistakeEntry<Note>[] {
  const problemById = new Map((problems || []).map((p) => [p.id, p]));
  const memosByProblem = new Map<string, import('./stuckMemos').StuckMemo[]>();
  for (const memo of stuckMemos || []) {
    const arr = memosByProblem.get(memo.problemId);
    if (arr) arr.push(memo);
    else memosByProblem.set(memo.problemId, [memo]);
  }

  const byId = new Map<string, IntegratedMistakeEntry<Note>>();
  const ensure = (problem: MathProblem): IntegratedMistakeEntry<Note> => {
    const existing = byId.get(problem.id);
    if (existing) return existing;
    const entry: IntegratedMistakeEntry<Note> = {
      problem,
      badges: { selectedCount: 0, importedCount: 0 },
      latestAt: '',
      memos: [...(memosByProblem.get(problem.id) ?? [])].sort((a, b) =>
        a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
      ),
      museNotes: [...(museNotesByProblem?.[problem.id] ?? [])]
        .filter((note) => note.author === 'muse')
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)),
      ownCount: 0,
      museCount: 0,
    };
    byId.set(problem.id, entry);
    return entry;
  };

  for (const shelfEntry of shelf || []) {
    const entry = ensure(shelfEntry.problem);
    entry.badges = shelfEntry.badges;
    entry.latestAt = shelfEntry.latestAt;
  }
  for (const problemId of memosByProblem.keys()) {
    const problem = problemById.get(problemId);
    if (problem) ensure(problem);
  }
  for (const problemId of Object.keys(museNotesByProblem ?? {})) {
    const problem = problemById.get(problemId);
    if (problem) ensure(problem);
  }

  const entries = Array.from(byId.values()).filter(
    (entry) =>
      entry.badges.selectedCount + entry.badges.importedCount + entry.memos.length + entry.museNotes.length > 0
  );
  for (const entry of entries) {
    entry.ownCount = entry.badges.selectedCount + entry.badges.importedCount + entry.memos.length;
    entry.museCount = entry.museNotes.length;
    const latestCandidates = [
      entry.latestAt,
      entry.memos[0]?.createdAt ?? '',
      entry.museNotes[0]?.createdAt ?? '',
    ].filter(Boolean);
    entry.latestAt = latestCandidates.length > 0 ? latestCandidates.sort()[latestCandidates.length - 1] : '';
  }
  return entries.sort((a, b) => {
    if (a.latestAt !== b.latestAt) return a.latestAt > b.latestAt ? -1 : 1;
    return (a.problem.title || '').localeCompare(b.problem.title || '');
  });
}

/** Museのミス記録の1行目（一覧タイトル用）。見出し記号や引用記号は外す。 */
export function museMistakeHeadline(body: string | undefined): string {
  if (!body) return '';
  for (const raw of body.split('\n')) {
    const line = raw.trim().replace(/^#{1,6}\s+/, '').replace(/^>\s*/, '').trim();
    if (line) return line.replace(/^\*\*(.*)\*\*$/, '$1').trim();
  }
  return '';
}

export function filterMistakeRecordEntries<Note extends MuseMistakeNoteLike>(
  entries: IntegratedMistakeEntry<Note>[],
  filter: MistakeRecordListFilter
): IntegratedMistakeEntry<Note>[] {
  if (filter === 'own-none') return entries.filter((entry) => entry.ownCount === 0);
  if (filter === 'own') return entries.filter((entry) => entry.ownCount > 0);
  if (filter === 'muse') return entries.filter((entry) => entry.museCount > 0);
  return entries;
}
