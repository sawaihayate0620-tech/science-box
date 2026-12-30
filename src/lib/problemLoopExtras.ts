/**
 * 問題を解く形の中の補助（v34）。
 *
 * 答案写真と詰まった所のピン、元の問題全体を解き直す提案、
 * 卒業承認、直前圧縮を、管理の負担を増やさずに置くための純関数。
 * 新しい保存項目は作らない:
 * - 答案写真は既存の whiteOutputPhotoFile（全科目で同じ場所）
 * - 詰まった所のピンは既存の figurePins に answerpin_ 接頭辞で入れ、
 *   問題の図のピンとは表示で分ける（同期・削除の仕組みはそのまま）
 * - 解き直す提案の承認は既存の自分の復習リストへ入れるだけ
 * - 卒業承認は既存の仕分け（分かった）1回分として履歴に積む
 * - 直前圧縮は今日の問題からその場で組み立てるだけで保存しない
 */
import type { FigurePin, MathProblem, SmallUnit } from '../types';
import { visibleSmallUnits } from './smallUnits';

export const ANSWER_PIN_ID_PREFIX = 'answerpin_';

export function isAnswerPin(pin: Pick<FigurePin, 'id'>): boolean {
  return pin.id.startsWith(ANSWER_PIN_ID_PREFIX);
}

/** 問題の図に出すピン（答案写真のピンは混ぜない） */
export function problemFigurePins(pins: FigurePin[] | undefined): FigurePin[] {
  return (pins || []).filter((p) => !isAnswerPin(p));
}

/** 答案写真に出す詰まった所のピン */
export function answerPhotoPins(pins: FigurePin[] | undefined): FigurePin[] {
  return (pins || []).filter(isAnswerPin);
}

/** 答案写真側で変わったピンを、問題の図のピンを壊さず戻す */
export function mergeAnswerPhotoPins(
  all: FigurePin[] | undefined,
  nextAnswerPins: FigurePin[],
): FigurePin[] {
  return [...problemFigurePins(all), ...nextAnswerPins.filter(isAnswerPin)];
}

// ---------------------------------------------------------------------------
// 元の問題全体を解き直す提案
// ---------------------------------------------------------------------------

export interface WholeRedoProposal {
  problem: MathProblem;
  /** なぜ全体を解き直すか（根拠1行） */
  reason: string;
  score: number;
}

/**
 * 小さい単位やミスが同じ問題に集まっている時だけ、全体を解き直す提案を出す。
 * 既に今日のおすすめ・自分の復習リストにある問題、できるようになった問題、
 * 復習から外した問題には出さない。最大3件で、承認は復習リストへ入れるだけ。
 */
export function wholeRedoProposals(
  problems: readonly MathProblem[],
  options: {
    mistakeCounts?: ReadonlyMap<string, number>;
    excludeProblemIds?: ReadonlySet<string>;
    limit?: number;
  } = {},
): WholeRedoProposal[] {
  const limit = options.limit ?? 3;
  const out: WholeRedoProposal[] = [];
  for (const problem of problems) {
    if (problem.reviewExcluded) continue;
    if (problem.masteryStatus === 'mastered') continue;
    if (options.excludeProblemIds?.has(problem.id)) continue;
    const weakUnits = visibleSmallUnits(problem.smallUnits)
      .filter((u) => u.status === 'impossible' || u.status === 'vague');
    const mistakes = options.mistakeCounts?.get(problem.id) || 0;
    const failed = problem.masteryStatus === 'failed' || problem.isWeak;
    const score = weakUnits.length * 2 + mistakes + (failed ? 2 : 0);
    if (!(weakUnits.length >= 2 || mistakes >= 2 || (failed && (weakUnits.length >= 1 || mistakes >= 1)))) continue;
    const parts: string[] = [];
    if (weakUnits.length) parts.push(`曖昧・無理の単位${weakUnits.length}件`);
    if (mistakes) parts.push(`ミス記録${mistakes}件`);
    if (failed) parts.push('要復習');
    out.push({
      problem,
      reason: `${parts.join('・')}が同じ問題に集まっている。部分でなく全体を解き直す`,
      score,
    });
  }
  out.sort((a, b) => b.score - a.score
    || (a.problem.updatedAt || '').localeCompare(b.problem.updatedAt || '')
    || a.problem.id.localeCompare(b.problem.id));
  return out.slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------
// 卒業承認
// ---------------------------------------------------------------------------

/** 直近の「分かった」連続回数（取り消し済み履歴は数えない） */
export function okStreak(unit: Pick<SmallUnit, 'reviewHistory' | 'reviewHistoryDeletedIds'>): number {
  const deleted = new Set(unit.reviewHistoryDeletedIds || []);
  const history = [...(unit.reviewHistory || [])]
    .filter((e) => e && !deleted.has(e.id))
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  let streak = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].status !== 'ok') break;
    streak++;
  }
  return streak;
}

export interface GraduationCandidate {
  problem: MathProblem;
  unit: SmallUnit;
  streak: number;
}

/**
 * 「分かった」が3回続いた単位だけ卒業候補に出す（最大5件）。
 * 承認すると仕分け1回分が積まれて4回連続になり、今日の仕分けから外れる。
 * 承認しなければ何も変わらない。両方向の単位は向きごとに回数が違うため出さない。
 */
export function graduationCandidates(
  problems: readonly MathProblem[],
  limit = 5,
): GraduationCandidate[] {
  const out: GraduationCandidate[] = [];
  for (const problem of problems) {
    for (const unit of visibleSmallUnits(problem.smallUnits)) {
      if (unit.direction === 'both') continue;
      if (unit.kind === 'discourse' || unit.kind === 'experiment') continue;
      const streak = okStreak(unit);
      if (streak === 3) out.push({ problem, unit, streak });
    }
  }
  out.sort((a, b) => (a.unit.updatedAt || '').localeCompare(b.unit.updatedAt || '')
    || a.unit.id.localeCompare(b.unit.id));
  return out.slice(0, Math.max(0, limit));
}

// ---------------------------------------------------------------------------
// 直前圧縮
// ---------------------------------------------------------------------------

const oneLine = (text: string, max = 90): string => {
  const flat = (text || '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
};

/**
 * 今日解く問題だけから、直前に読み切れる短い圧縮を作る（保存しない）。
 * 出すのは問題名・ミスの1行・落とし方だけで、解説全文は入れない。
 * 最大30行。今日の問題が無ければ空文字。
 */
export function finalCompressionSheet(
  problems: readonly MathProblem[],
  options: {
    todayProblemIds: ReadonlySet<string>;
    mistakeLinesByProblem?: ReadonlyMap<string, string[]>;
    maxLines?: number;
  },
): string {
  const maxLines = options.maxLines ?? 30;
  const today = problems.filter((p) => options.todayProblemIds.has(p.id));
  if (!today.length) return '';
  const lines: string[] = ['# 直前圧縮（今日解く問題だけ）'];
  for (const problem of today) {
    if (lines.length >= maxLines) break;
    lines.push(`## ${oneLine(problem.title || '無題の問題', 60)}`);
    for (const mistake of options.mistakeLinesByProblem?.get(problem.id) || []) {
      if (lines.length >= maxLines) break;
      if (mistake.trim()) lines.push(`- ミス: ${oneLine(mistake)}`);
    }
    for (const unit of visibleSmallUnits(problem.smallUnits)) {
      if (lines.length >= maxLines) break;
      if (unit.status !== 'impossible' && unit.status !== 'vague') continue;
      const trap = oneLine(unit.trap || unit.answer || '');
      if (trap) lines.push(`- 落とし方: ${trap}`);
    }
    for (const pin of answerPhotoPins(problem.figurePins).filter((p) => !p.deletedAt)) {
      if (lines.length >= maxLines) break;
      lines.push(`- 詰まった所: ${oneLine(pin.note || pin.label)}`);
    }
  }
  return lines.slice(0, maxLines).join('\n');
}
