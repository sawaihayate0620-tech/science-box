/**
 * 問題文修正の提案（agent_inbox の kind='problem-fix'）の反映判定。
 *
 * 解説の取り込み箱の上書きは解説系だけを差し替え、問題文は変えられない。
 * 問題文自体に欠陥がある問題（条件の誤り・曖昧な指定など）を、ID・記録の
 * 紐づけ・習得状況を保ったまま直すための受け口。承認するまで本人の
 * データは変わらない。ここは判定だけを行い、保存と status の書き戻しは
 * App 側が行う。
 *
 * 安全装置:
 * - 提案時点の問題文（oldProblemText）と現在の問題文が食い違えば競合として止める
 * - 修正後の問題文が別の既存問題と重複すれば止める
 * - 解説全文（markdown）の第1章の問題文が newProblemText と一致しなければ止める
 * - 6章解説の形をしていないものは止める
 */
import type { MathProblem } from '../types';
import type { AgentProposal } from './agentInbox';
import { toExplanationInboxItem } from './agentInbox';
import { normalizeProblemText, parseBatchMarkdownFile } from './batchMarkdownImport';
import { looksLikeSixChapterExplanation, withSynthesizedFrontmatter } from './explanationInbox';
import { extractEffectiveProblemText } from './problemUtils';

export type ProblemFixResult =
  | { ok: true; problem: MathProblem }
  | { ok: false; reason: string };

export function applyProblemFix(
  problems: MathProblem[],
  proposal: AgentProposal,
  now: string = new Date().toISOString()
): ProblemFixResult {
  if (proposal.kind !== 'problem-fix' || !proposal.problemId) {
    return { ok: false, reason: '問題文修正の提案ではありません' };
  }
  const target = problems.find((p) => p.id === proposal.problemId);
  if (!target) {
    return { ok: false, reason: '対象の問題が見つかりません' };
  }
  const oldNorm = normalizeProblemText(proposal.oldProblemText || '');
  const newNorm = normalizeProblemText(proposal.newProblemText || '');
  if (!oldNorm || !newNorm) {
    return { ok: false, reason: '修正前後の問題文が入っていません' };
  }
  if (oldNorm === newNorm) {
    return { ok: false, reason: '問題文が変わっていません（解説だけの修正は解説の取り込み箱へ）' };
  }
  if (normalizeProblemText(target.problemText || '') !== oldNorm) {
    return {
      ok: false,
      reason: '問題文が提案時点から変わっています。競合のため反映しません',
    };
  }
  const duplicate = problems.find(
    (p) =>
      p.id !== target.id &&
      (normalizeProblemText(p.problemText || '') === newNorm ||
        normalizeProblemText(extractEffectiveProblemText(p) || '') === newNorm)
  );
  if (duplicate) {
    return {
      ok: false,
      reason: `修正後の問題文が別の問題「${duplicate.title}」と重複します`,
    };
  }
  const parsed = parseBatchMarkdownFile(
    withSynthesizedFrontmatter(toExplanationInboxItem(proposal)),
    proposal.problemTitle || target.title || '（無題）',
    [],
    [],
    [],
    new Set<string>()
  );
  if (parsed.error || !parsed.cleanedBody.trim()) {
    return { ok: false, reason: parsed.error || '解説本文が空のため反映できません' };
  }
  if (!looksLikeSixChapterExplanation(parsed.cleanedBody)) {
    return {
      ok: false,
      reason: '6章解説の見出し（「1. 問題の再掲」など）が見つからないため反映できません',
    };
  }
  if (normalizeProblemText(parsed.problemText) !== newNorm) {
    return {
      ok: false,
      reason: '解説第1章の問題文と、修正後の問題文が一致しません',
    };
  }
  return {
    ok: true,
    problem: {
      ...target,
      problemText: (proposal.newProblemText || '').trim(),
      analysisResult: parsed.cleanedBody,
      breakthroughPoint: parsed.breakthroughPoint,
      strategyAndBreakthrough: parsed.strategyAndBreakthrough,
      metaSolutionRule: parsed.metaSolutionRule,
      updatedAt: now,
    },
  };
}
