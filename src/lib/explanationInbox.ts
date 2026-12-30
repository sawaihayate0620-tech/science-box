/**
 * 解説の取り込み箱（v238〜）の取り込み計画。
 *
 * muse_patrol.json の explanationInbox に積まれた、Google AI Studio 生成の
 * 6章解説Markdownを、既存のMarkdown一括取り込みと同じパーサ
 * （lib/batchMarkdownImport.ts の parseBatchMarkdownFile）で読み、
 * 1件ごとに「取り込む／重複で確認待ち／形式エラーで箱に残す」を決める。
 * 実際の保存と status の書き戻しは App 側が行う（ここは判定だけ）。
 */
import { MathProblem, ProblemFolder } from '../types';
import {
  normalizeProblemText,
  parseBatchMarkdownFile,
} from './batchMarkdownImport';
import type { MuseExplanationInboxItem } from './musePatrol';
import { extractEffectiveProblemText } from './problemUtils';
import { serializeProblemFields } from './tagUtils';

export interface ExplanationInboxContext {
  /** 君の問題ぜんぶ（重複判定と取り込み済み判定に使う） */
  problems: MathProblem[];
  /** 既存の出典名（完全一致した時だけ付く） */
  sources: string[];
  /** 既存フォルダ（名前の完全一致で付く） */
  folders: ProblemFolder[];
  /** 既存タグ（完全一致したものだけ付く） */
  tags: string[];
  /** 削除済み問題の墓標。ある問題は自動取り込みで作り直さない（v405） */
  deletedProblemIds?: string[];
}

export type ExplanationInboxPlan =
  | { item: MuseExplanationInboxItem; action: 'apply'; problem: MathProblem }
  | {
      item: MuseExplanationInboxItem;
      action: 'overwrite';
      /** 上書き後の問題（ID・タイトル等は既存のまま、解説系だけ差し替え済み） */
      problem: MathProblem;
    }
  | {
      item: MuseExplanationInboxItem;
      action: 'duplicate';
      duplicateProblemId: string;
      duplicateTitle: string;
    }
  | { item: MuseExplanationInboxItem; action: 'error'; reason: string }
  | { item: MuseExplanationInboxItem; action: 'already-applied'; appliedProblemId: string };

/**
 * 取り込みで作る問題のID。取り込み箱のIDから決定的に作るので、
 * 両端末が同期前に同じ解説を取り込んでも問題は1件に収束する。
 */
export function explanationInboxProblemId(itemId: string): string {
  const safe = (itemId || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  return `math_inbox_${safe || 'unknown'}`;
}

const HAS_FRONTMATTER = /^\s*---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/;

/**
 * フロントマターが無いMarkdownには、取り込み箱の補助情報
 * （title/source/folder/tags）をフロントマターとして合成してから
 * 既存パーサへ渡す。フロントマターがある場合はそちらが優先される。
 */
export function withSynthesizedFrontmatter(item: MuseExplanationInboxItem): string {
  const md = item.markdown || '';
  if (HAS_FRONTMATTER.test(md)) return md;
  const clean = (v?: string) => (v || '').replace(/[\r\n]+/g, ' ').trim();
  const lines: string[] = [];
  if (clean(item.title)) lines.push(`problem: ${clean(item.title)}`);
  if (clean(item.source)) lines.push(`source: ${clean(item.source)}`);
  if (clean(item.folder)) lines.push(`folder: ${clean(item.folder)}`);
  const tags = (item.tags || []).map(clean).filter(Boolean);
  if (tags.length > 0) lines.push(`tags: ${tags.join(', ')}`);
  if (lines.length === 0) return md;
  return `---\n${lines.join('\n')}\n---\n\n${md}`;
}

/** 6章解説らしい見出しがあるか（第1章と、突破口か第6章のどちらか） */
export function looksLikeSixChapterExplanation(body: string): boolean {
  const hasSection1 = /(?:^|\n)#{2,3}\s*[^\n]*(?:1\.\s*|問題の再掲|問題文)/.test(body);
  const hasSection2Or6 =
    /(?:^|\n)#{2,3}\s*[^\n]*(?:2\.\s*|突破口|本番戦略|6\.\s*|抽象化|メタ解法)/.test(body);
  return hasSection1 && hasSection2Or6;
}

/**
 * 取り込み箱の未処理分（pending）と、本人が判断した確認待ち分
 * （forceIds＝別問題として追加、overwriteIds＝既存を上書き）の計画を立てる。
 * それ以外の状態（applied/rejected/error/確認待ちのまま）は計画に入れない。
 */
export function planExplanationInboxImport(
  items: MuseExplanationInboxItem[],
  ctx: ExplanationInboxContext,
  options?: { forceIds?: Set<string>; overwriteIds?: Set<string>; now?: string }
): ExplanationInboxPlan[] {
  const now = options?.now || new Date().toISOString();
  const forceIds = options?.forceIds || new Set<string>();
  const overwriteIds = options?.overwriteIds || new Set<string>();
  const targets = (items || []).filter(
    (i) =>
      i.status === 'pending' ||
      (i.status === 'duplicate' && (forceIds.has(i.id) || overwriteIds.has(i.id)))
  );
  if (targets.length === 0) return [];

  const existingIds = new Set(ctx.problems.map((p) => p.id));
  // 問題文（空白を除いた形）→ 既存問題。同じ問題文が複数ある時（図入りの
  // コピー等）は、一番古い元の問題を重複の相手・上書き先にする。新しい
  // コピーは配列の先頭に積まれるため、先頭一致だとコピーを上書きしてしまう。
  const byNormalizedText = new Map<string, MathProblem>();
  const createdTime = (p: MathProblem) => {
    const t = new Date(p.createdAt || 0).getTime();
    return Number.isNaN(t) ? 0 : t;
  };
  for (const p of ctx.problems) {
    const texts = [p.problemText || ''];
    const extracted = extractEffectiveProblemText(p);
    if (extracted && extracted !== p.problemText) texts.push(extracted);
    for (const t of texts) {
      const norm = normalizeProblemText(t);
      if (!norm) continue;
      const current = byNormalizedText.get(norm);
      if (!current || createdTime(p) < createdTime(current)) {
        byNormalizedText.set(norm, p);
      }
    }
  }

  const plans: ExplanationInboxPlan[] = [];
  const seenTitles = new Set<string>();
  for (const item of targets) {
    const problemId = explanationInboxProblemId(item.id);
    const tombstoned = (ctx.deletedProblemIds || []).some(
      (e) => e === problemId || e.startsWith(problemId + '@')
    );
    if (tombstoned && !forceIds.has(item.id) && !overwriteIds.has(item.id)) {
      // 削除済みの問題。取り込み箱が未処理のまま残っていても作り直さない。
      plans.push({ item, action: 'already-applied', appliedProblemId: problemId });
      continue;
    }
    if (existingIds.has(problemId)) {
      // 他端末が先に取り込んでいた。作り直さず取り込み済みとして書き戻す
      plans.push({ item, action: 'already-applied', appliedProblemId: problemId });
      continue;
    }
    const parsed = parseBatchMarkdownFile(
      withSynthesizedFrontmatter(item),
      item.title || '（無題）',
      ctx.sources,
      ctx.folders,
      ctx.tags,
      seenTitles
    );
    if (parsed.error || !parsed.cleanedBody.trim()) {
      plans.push({
        item,
        action: 'error',
        reason: parsed.error || '解説本文が空のため取り込めません',
      });
      continue;
    }
    if (!looksLikeSixChapterExplanation(parsed.cleanedBody)) {
      plans.push({
        item,
        action: 'error',
        reason:
          '6章解説の見出し（「1. 問題の再掲」など）が見つからないため取り込めません。AI Studioの出力全文をそのまま入れてください',
      });
      continue;
    }
    const norm = normalizeProblemText(parsed.problemText);
    const duplicate = norm ? byNormalizedText.get(norm) : undefined;
    if (duplicate && overwriteIds.has(item.id)) {
      // 既存を上書き（v279）: ID・タイトル・出典・フォルダ・タグ・習得状況・
      // 記録の紐づけは元のまま、解説本文とそこから作られる突破口・
      // 第6章ルールだけを差し替える。updatedAt を新しくするので、
      // 同期マージ（新しい方が勝つ）で他端末にも伝わる。
      plans.push({
        item,
        action: 'overwrite',
        problem: {
          ...duplicate,
          analysisResult: parsed.cleanedBody,
          breakthroughPoint: parsed.breakthroughPoint,
          strategyAndBreakthrough: parsed.strategyAndBreakthrough,
          metaSolutionRule: parsed.metaSolutionRule,
          updatedAt: now,
        },
      });
      continue;
    }
    if (duplicate && !forceIds.has(item.id)) {
      plans.push({
        item,
        action: 'duplicate',
        duplicateProblemId: duplicate.id,
        duplicateTitle: duplicate.title,
      });
      continue;
    }
    const problem: MathProblem = {
      id: problemId,
      title: parsed.problemTitle,
      university: parsed.source,
      field: serializeProblemFields(parsed.tags.length > 0 ? parsed.tags : ['その他']),
      problemText: parsed.problemText,
      problemFile: null,
      folderId: parsed.folderIds[0] || null,
      folderIds: parsed.folderIds,
      createdAt: now,
      updatedAt: now,
      isWeak: false,
      isFavorite: false,
      masteryStatus: 'unattempted',
      analysisResult: parsed.cleanedBody,
      breakthroughPoint: parsed.breakthroughPoint,
      strategyAndBreakthrough: parsed.strategyAndBreakthrough,
      metaSolutionRule: parsed.metaSolutionRule,
      chatHistory: [],
    };
    plans.push({ item, action: 'apply', problem });
    // 同じ箱の中の後続分とも重複判定する
    if (norm && !byNormalizedText.has(norm)) {
      byNormalizedText.set(norm, problem);
    }
    existingIds.add(problem.id);
  }
  return plans;
}

/** 確認待ち・エラーなど、本人の判断が要る取り込み箱の件数 */
export function countExplanationInboxWaiting(items: MuseExplanationInboxItem[] | undefined): number {
  return (items || []).filter(
    (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
  ).length;
}
