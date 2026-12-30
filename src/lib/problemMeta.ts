/**
 * 登録情報の提案（agent_inbox の kind='problem-meta'）の反映判定（v395〜）。
 *
 * 出典・フォルダ・分野タグだけを、ID・問題文・解説・記録を保ったまま
 * 直すための受け口。承認するまで本人のデータは変わらない。
 * ここは判定だけを行い、保存と status の書き戻しは App 側が行う。
 *
 * 安全装置:
 * - 出典・フォルダ・分野は既存の名前と完全一致したものだけ付く
 *   （勝手に新しい出典・フォルダ・タグを作らない）
 * - 提案に無い項目は今の値をそのまま残す
 */
import type { MathProblem, ProblemFolder } from '../types';
import type { AgentProposal } from './agentInbox';

export type ProblemMetaResult =
  | { ok: true; problem: MathProblem }
  | { ok: false; reason: string };

export function applyProblemMeta(
  problems: MathProblem[],
  proposal: AgentProposal,
  sources: string[],
  folders: ProblemFolder[],
  tags: string[],
  now: string = new Date().toISOString()
): ProblemMetaResult {
  if (proposal.kind !== 'problem-meta' || !proposal.problemId) {
    return { ok: false, reason: '登録情報の提案ではありません' };
  }
  const target = problems.find((p) => p.id === proposal.problemId);
  if (!target) {
    return { ok: false, reason: '対象の問題が見つかりません' };
  }
  const next: MathProblem = { ...target };
  let changed = false;
  if (proposal.source) {
    if (!sources.includes(proposal.source)) {
      return { ok: false, reason: `出典「${proposal.source}」は既存の出典にありません` };
    }
    if (next.university !== proposal.source) changed = true;
    next.university = proposal.source;
  }
  if (proposal.folder) {
    const folder = folders.find((f) => f.name === proposal.folder);
    if (!folder) {
      return { ok: false, reason: `フォルダ「${proposal.folder}」は既存のフォルダにありません` };
    }
    const current = next.folderIds && next.folderIds.length > 0
      ? next.folderIds
      : next.folderId
        ? [next.folderId]
        : [];
    if (!(current.length === 1 && current[0] === folder.id)) changed = true;
    next.folderId = folder.id;
    next.folderIds = [folder.id];
    next.marksUpdatedAt = { ...(next.marksUpdatedAt || {}), folderIds: now };
  }
  if (proposal.tags && proposal.tags.length > 0) {
    const unknown = proposal.tags.filter((t) => !tags.includes(t));
    if (unknown.length > 0) {
      return { ok: false, reason: `分野「${unknown.join('・')}」は既存の分野にありません` };
    }
    const field = JSON.stringify(proposal.tags);
    if (next.field !== field) changed = true;
    next.field = field;
  }
  if (!changed) {
    return { ok: false, reason: '登録情報が今と同じです' };
  }
  next.updatedAt = now;
  return { ok: true, problem: next };
}
