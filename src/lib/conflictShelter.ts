/**
 * 競合退避箱（v401）: 両端末で同じ問題を同時に編集して負けた側の編集を、
 * 提案箱で見て「この編集に戻す／捨てる」を選べるようにするための純粋関数。
 * 退避された編集（loser）は問題レコード全体のJSON。
 */
import type { MathProblem } from '../types';

export interface SyncConflictItem {
  id: number;
  created_at: string;
  kind: string;
  record_id: string;
  loser_body: string | null;
  winner_body: string | null;
}

export function parseConflictProblem(raw: string | null): MathProblem | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'string') return parsed as MathProblem;
  } catch {
    /* 読めない退避は表示だけに留める */
  }
  return null;
}

export function conflictTitle(item: SyncConflictItem): string {
  const loser = parseConflictProblem(item.loser_body);
  return loser?.title || item.record_id;
}

/** 問題レコードの退避か（ノート類の退避は表示・保管のみで戻す操作は無い） */
export function isProblemConflict(item: SyncConflictItem): boolean {
  return item.kind === 'problem';
}

const FIELD_LABELS: Record<string, string> = {
  title: 'タイトル',
  problemText: '問題文',
  explanation: '解説',
  university: '出典',
  field: '分野',
  folderId: 'フォルダ',
  folderIds: 'フォルダ',
  memo: 'メモ',
  breakthrough: '突破口',
  status: '習得状況',
  mistakeRecords: 'ミス記録',
  practiceRecords: '演習記録',
  correctionRecords: '添削記録',
  sideMemos: '付箋メモ',
  chatMessages: 'チャット',
  tags: 'タグ',
};

/** 退避された編集と今残っている側で、どの項目が違うかの一覧。 */
export function conflictChangedFields(item: SyncConflictItem): string[] {
  const loser = parseConflictProblem(item.loser_body) as unknown as Record<string, unknown> | null;
  const winner = parseConflictProblem(item.winner_body) as unknown as Record<string, unknown> | null;
  if (!loser) return [];
  if (!winner) return ['問題全体'];
  const keys = new Set([...Object.keys(loser), ...Object.keys(winner)]);
  const labels: string[] = [];
  for (const key of keys) {
    if (key === 'id' || key === 'updatedAt' || key === 'marksUpdatedAt') continue;
    if (JSON.stringify(loser[key]) !== JSON.stringify(winner[key])) {
      const label = FIELD_LABELS[key] || key;
      if (!labels.includes(label)) labels.push(label);
    }
  }
  return labels;
}

/** 退避された編集の中身プレビュー（Markdown）。 */
export function conflictPreview(item: SyncConflictItem): string {
  const loser = parseConflictProblem(item.loser_body);
  if (!loser) return '退避された編集の中身を読み取れませんでした。';
  if (!isProblemConflict(item)) {
    // ノート類（監査指摘6）: 強制送信で上書きされた側の写し。
    const rec = loser as unknown as Record<string, unknown>;
    const lines = ['強制送信で上書きされたため退避されています。消えてはいません。'];
    for (const key of ['title', 'content', 'trigger', 'action', 'memo', 'name']) {
      if (typeof rec[key] === 'string' && rec[key]) lines.push(`${key}: ${String(rec[key]).slice(0, 4000)}`);
    }
    return lines.join('\n\n');
  }
  const changed = conflictChangedFields(item);
  const lines: string[] = [];
  if (changed.length > 0) lines.push(`今残っている側と違う項目: ${changed.join('・')}`);
  if (loser.problemText) lines.push(`退避された問題文:\n\n${loser.problemText}`);
  const explanation = (loser as unknown as Record<string, unknown>).explanation;
  if (typeof explanation === 'string' && explanation) {
    lines.push(`退避された解説:\n\n${explanation.slice(0, 4000)}`);
  }
  const memo = (loser as unknown as Record<string, unknown>).memo;
  if (typeof memo === 'string' && memo) lines.push(`退避されたメモ:\n\n${memo}`);
  return lines.join('\n\n') || '中身は今残っている側と同じです。';
}

/**
 * 退避された編集を問題一覧へ適用する。
 * 同じIDの問題があれば差し替え、無ければ先頭へ戻す。
 */
export function applyConflictRestore(
  problems: MathProblem[],
  item: SyncConflictItem
): MathProblem[] | null {
  if (!isProblemConflict(item)) return null;
  const loser = parseConflictProblem(item.loser_body);
  if (!loser) return null;
  if (problems.some((p) => p.id === loser.id)) {
    return problems.map((p) => (p.id === loser.id ? loser : p));
  }
  return [loser, ...problems];
}
