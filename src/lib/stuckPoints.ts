import type { CorrectionRecord, MathProblem } from '../types';
import { splitMetaSolutionRules } from './metaRules';
import { parseProblemFields } from './tagUtils';
import { getMasteryStatus } from './masteryUtils';
import type { StuckEvent } from './stuckEvents';
import type { MistakeRecord } from './mistakeRecords';

/**
 * 「詰まりどころ」の集計（UI非依存の純関数群・アプリ内AIは使わない）
 *
 * 問題ごとの「詰まり度」を、現在の状態と履歴イベントから作る。
 *
 * 現在の状態（履歴が貯まる前から効く材料）:
 * - 要復習（masteryStatus = failed）: +3
 * - 復習を何度も回しているのに段階が低い（定着していない）:
 *   reviewCount >= 2 かつ stage <= 1 で +2 / reviewCount >= 4 かつ stage <= 2 で +1
 * - 外部AIへの質問ログ: 質問があれば +1、疑問（doubt）は追加で +1/件（質問分と合わせて最大 +3）
 * - 気づきメモあり: +1
 * - 添削レコードに含まれている: +1
 *
 * 履歴（これから貯まる分）:
 * - 復習で「まだダメ」(again): +2/件（最大 +6）
 * - 復習で「あやしい」(hard): +1/件（最大 +3）
 * - クイズで初手が出なかった (missed): +2/件（最大 +6）
 * - 想起できた / 覚えた は減点しない（詰まりは「困った蓄積」で測る）
 *
 * 実戦ミス記録（模試・過去問で実際に間違えた記録。最重量の材料）:
 * - 紐づいた記録1件につき +8（最大 +16）。1件だけで復習 again や
 *   クイズ初手ミスの上限（+6）を上回る重さにしてある。
 * - ルール別集計では、記録の「関係する合図・ルール」が同じ正規化キーで
 *   合流し、1件につき +8 を加える。未紐づけの記録も、合図と分野の
 *   集計には混ぜる（分野は記録の field 文字列を使う）。
 *
 * 詰まり度が STUCK_SCORE_THRESHOLD 以上の問題を「詰まり問題」として数える。
 * ルール別集計では、問題の寄与に「クイズ初手ミス × QUIZ_MISS_RULE_BOOST」を
 * 上乗せする（初手ミスは「合図に気づけなかった」証拠として最も純粋なため）。
 */

export const STUCK_SCORE_THRESHOLD = 3;
/** ルール別集計でクイズ初手ミス1件あたりに上乗せする重み */
export const QUIZ_MISS_RULE_BOOST = 2;
/** 実戦ミス記録1件あたりの重み（復習・クイズの上限 +6 を上回る最重量） */
export const MISTAKE_RECORD_SCORE = 8;
/** 1問あたりの実戦ミス記録の加点上限（2件分まで） */
export const MISTAKE_RECORD_SCORE_CAP = 16;

export interface ProblemStuckInfo {
  problemId: string;
  /** 詰まり度（現在の状態 + 履歴） */
  score: number;
  /** ルール別集計での寄与（score + クイズ初手ミスの上乗せ） */
  ruleContribution: number;
  againCount: number;
  hardCount: number;
  quizMissedCount: number;
  quizRecalledCount: number;
  /** 紐づいた実戦ミス記録の件数 */
  mistakeCount: number;
  /** 内訳の表示用ラベル（重い順） */
  signals: string[];
}

export interface FieldStuckRank {
  field: string;
  problemCount: number;
  score: number;
  problemIds: string[];
  /** この分野に合流した実戦ミス記録の件数（未紐づけ分を含む） */
  mistakeCount: number;
}

export interface RuleStuckRank {
  key: string;
  trigger: string;
  action: string;
  problemCount: number;
  score: number;
  problemIds: string[];
  /** この合図に合流した実戦ミス記録の件数（未紐づけ分を含む） */
  mistakeCount: number;
}

function problemStuckSignals(
  p: MathProblem,
  hasCorrection: boolean
): { score: number; signals: string[] } {
  let score = 0;
  const signals: string[] = [];

  if (getMasteryStatus(p) === 'failed') {
    score += 3;
    signals.push('要復習');
  }

  const rs = p.reviewState;
  if (rs) {
    if (rs.reviewCount >= 2 && rs.stage <= 1) {
      score += 2;
      signals.push(`復習${rs.reviewCount}回・段階${rs.stage}（定着せず）`);
    } else if (rs.reviewCount >= 4 && rs.stage <= 2) {
      score += 1;
      signals.push(`復習${rs.reviewCount}回・段階${rs.stage}`);
    }
  }

  const chat = Array.isArray(p.chatHistory) ? p.chatHistory : [];
  const userMsgs = chat.filter((m) => m && m.role === 'user');
  if (userMsgs.length > 0) {
    const doubtCount = userMsgs.filter((m) => m.questionType === 'doubt').length;
    score += Math.min(3, 1 + doubtCount);
    signals.push(doubtCount > 0 ? `質問ログあり（疑問 ${doubtCount} 件）` : '質問ログあり');
  }

  if ((p.insightMemo || '').trim().length > 0) {
    score += 1;
    signals.push('気づきメモあり');
  }

  if (hasCorrection) {
    score += 1;
    signals.push('添削あり');
  }

  return { score, signals };
}

/** 問題ごとの詰まり情報を計算する（全問題分。詰まりでない問題も score 付きで返す） */
export function computeProblemStuckInfo(
  problems: MathProblem[],
  events: StuckEvent[],
  correctionRecords: CorrectionRecord[] = [],
  mistakeRecords: MistakeRecord[] = []
): Map<string, ProblemStuckInfo> {
  const correctedIds = new Set<string>();
  for (const rec of correctionRecords || []) {
    for (const id of rec.problemIds || []) correctedIds.add(id);
    for (const sec of rec.sections || []) {
      if (sec.problemId) correctedIds.add(sec.problemId);
    }
  }

  const eventsByProblem = new Map<string, StuckEvent[]>();
  for (const e of events || []) {
    const arr = eventsByProblem.get(e.problemId);
    if (arr) arr.push(e);
    else eventsByProblem.set(e.problemId, [e]);
  }

  const mistakesByProblem = new Map<string, MistakeRecord[]>();
  for (const r of mistakeRecords || []) {
    if (!r.problemId) continue;
    const arr = mistakesByProblem.get(r.problemId);
    if (arr) arr.push(r);
    else mistakesByProblem.set(r.problemId, [r]);
  }

  const out = new Map<string, ProblemStuckInfo>();
  for (const p of problems) {
    const base = problemStuckSignals(p, correctedIds.has(p.id));
    let score = base.score;
    const signals = [...base.signals];
    let againCount = 0;
    let hardCount = 0;
    let quizMissedCount = 0;
    let quizRecalledCount = 0;
    for (const e of eventsByProblem.get(p.id) || []) {
      if (e.kind === 'review' && e.result === 'again') againCount++;
      else if (e.kind === 'review' && e.result === 'hard') hardCount++;
      else if (e.kind === 'quiz' && e.result === 'missed') quizMissedCount++;
      else if (e.kind === 'quiz' && e.result === 'recalled') quizRecalledCount++;
    }
    if (againCount > 0) {
      score += Math.min(6, againCount * 2);
      signals.push(`復習「まだダメ」×${againCount}`);
    }
    if (hardCount > 0) {
      score += Math.min(3, hardCount);
      signals.push(`復習「あやしい」×${hardCount}`);
    }
    if (quizMissedCount > 0) {
      score += Math.min(6, quizMissedCount * 2);
      signals.push(`クイズ初手ミス×${quizMissedCount}`);
    }
    // 実戦ミス記録は最重量：1件で +8（上限 +16）。内訳ラベルも先頭に出す
    const mistakeCount = (mistakesByProblem.get(p.id) || []).length;
    if (mistakeCount > 0) {
      score += Math.min(MISTAKE_RECORD_SCORE_CAP, mistakeCount * MISTAKE_RECORD_SCORE);
      signals.unshift(`実戦ミス×${mistakeCount}`);
    }
    out.set(p.id, {
      problemId: p.id,
      score,
      ruleContribution: score + quizMissedCount * QUIZ_MISS_RULE_BOOST,
      againCount,
      hardCount,
      quizMissedCount,
      quizRecalledCount,
      mistakeCount,
      signals,
    });
  }
  return out;
}

/** 詰まり問題だけを抜き出す */
export function stuckProblemsOf(
  problems: MathProblem[],
  infoMap: Map<string, ProblemStuckInfo>
): MathProblem[] {
  return problems.filter((p) => (infoMap.get(p.id)?.score ?? 0) >= STUCK_SCORE_THRESHOLD);
}

/** 分野・タグ別ランキング（詰まり問題の所属分野ごとに件数とスコアを集計） */
export function buildFieldRankings(
  problems: MathProblem[],
  infoMap: Map<string, ProblemStuckInfo>,
  mistakeRecords: MistakeRecord[] = []
): FieldStuckRank[] {
  const byField = new Map<string, FieldStuckRank>();
  const ensure = (field: string): FieldStuckRank => {
    let rank = byField.get(field);
    if (!rank) {
      rank = { field, problemCount: 0, score: 0, problemIds: [], mistakeCount: 0 };
      byField.set(field, rank);
    }
    return rank;
  };
  for (const p of stuckProblemsOf(problems, infoMap)) {
    const info = infoMap.get(p.id)!;
    for (const field of parseProblemFields(p.field)) {
      const rank = ensure(field);
      rank.problemCount += 1;
      rank.score += info.score;
      rank.problemIds.push(p.id);
      rank.mistakeCount += info.mistakeCount;
    }
  }
  // 未紐づけの実戦ミス記録も、記録の分野文字列で集計に混ぜる
  // （紐づいた記録は上の問題経由で数え済みなので、ここでは扱わない）
  const problemIds = new Set(problems.map((p) => p.id));
  for (const r of mistakeRecords || []) {
    if (r.problemId && problemIds.has(r.problemId)) continue;
    if (!r.field || !r.field.trim()) continue;
    for (const field of parseProblemFields(r.field)) {
      if (field === 'その他') continue;
      const rank = ensure(field);
      rank.score += MISTAKE_RECORD_SCORE;
      rank.mistakeCount += 1;
    }
  }
  return Array.from(byField.values()).sort(
    (a, b) =>
      b.score - a.score || b.problemCount - a.problemCount || a.field.localeCompare(b.field, 'ja')
  );
}

/** ルールの合図をグループ化キーに正規化する（空白・末尾句読点・英字大小を吸収） */
export function normalizeRuleKey(trigger: string): string {
  return (trigger || '')
    .replace(/\s+/g, ' ')
    .replace(/[。．、，・]+$/g, '')
    .trim()
    .toLowerCase();
}

/** ルール（合図）別ランキング（詰まり問題の第6章ルールを集め、登場問題数×重みで並べる） */
export function buildRuleRankings(
  problems: MathProblem[],
  infoMap: Map<string, ProblemStuckInfo>,
  mistakeRecords: MistakeRecord[] = []
): RuleStuckRank[] {
  const byKey = new Map<string, RuleStuckRank>();
  for (const p of stuckProblemsOf(problems, infoMap)) {
    const info = infoMap.get(p.id)!;
    const seenInProblem = new Set<string>();
    for (const rule of splitMetaSolutionRules(p.metaSolutionRule || '')) {
      const key = normalizeRuleKey(rule.trigger);
      if (!key || seenInProblem.has(key)) continue;
      seenInProblem.add(key);
      let rank = byKey.get(key);
      if (!rank) {
        rank = { key, trigger: rule.trigger, action: rule.action || '', problemCount: 0, score: 0, problemIds: [], mistakeCount: 0 };
        byKey.set(key, rank);
      }
      if (!rank.action && rule.action) rank.action = rule.action;
      if (rule.trigger.length > rank.trigger.length) rank.trigger = rule.trigger;
      rank.problemCount += 1;
      rank.score += info.ruleContribution;
      rank.problemIds.push(p.id);
    }
  }
  // 実戦ミス記録の「関係する合図・ルール」を、同じ正規化キーで合流させる。
  // 紐づき先が詰まり問題でなくても（＝第6章経由では出てこなくても）拾う。
  // 未紐づけの記録も合図の集計には混ぜる（problemIds には入らない）。
  const problemById = new Map(problems.map((p) => [p.id, p]));
  for (const r of mistakeRecords || []) {
    const linked = r.problemId ? problemById.get(r.problemId) : undefined;
    const seenInRecord = new Set<string>();
    for (const signal of r.relatedSignals || []) {
      const key = normalizeRuleKey(signal);
      if (!key || seenInRecord.has(key)) continue;
      seenInRecord.add(key);
      let rank = byKey.get(key);
      if (!rank) {
        rank = { key, trigger: signal, action: '', problemCount: 0, score: 0, problemIds: [], mistakeCount: 0 };
        byKey.set(key, rank);
      }
      rank.score += MISTAKE_RECORD_SCORE;
      rank.mistakeCount += 1;
      if (linked && !rank.problemIds.includes(linked.id)) {
        rank.problemIds.push(linked.id);
        rank.problemCount += 1;
      }
    }
  }
  return Array.from(byKey.values()).sort(
    (a, b) =>
      b.score - a.score || b.problemCount - a.problemCount || a.trigger.localeCompare(b.trigger, 'ja')
  );
}
