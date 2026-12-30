/**
 * 内部AI「ミスりそう」判定のキャッシュ。
 *
 * 取り込んだ判定用パターン（mistakePatterns）を物差しに、問題ごとに
 * 「この問題には、君がミスる状況が含まれているか」を Gemini Decision で
 * 判定した結果を保持する。判定は問題ごとに保存し、パターンの版
 * （patternVersionId）と、判定時点の入力ハッシュ（contentHash）を
 * 一緒に持つ。パターンが更新されるか問題の内容が変われば、その判定は
 * 「現在の判定」ではなくなる（表示しない・再判定の対象に戻る）。
 *
 * 保存は localStorage、端末間共有は Gist の mistake_judgments.json。
 * マージは問題IDごとに judgedAt が新しい方を採用する。
 */

import type { MathProblem } from '../types';
import { prepareMistakeJudgeInput, type DecisionAnswer } from './decisionClient';
import type { MistakePatternDoc } from './mistakePatterns';
import { parseProblemFields } from './tagUtils';
import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';


/** いずれかのパターンがこの確率以上なら「ミスりそう」とする（既存バッジの線 0.70 に合わせる） */
export const MISTAKE_RISK_THRESHOLD = 0.7;
/** キャッシュに保持する当選パターンの下限（これ未満は保存しない） */
export const MISTAKE_MATCH_STORE_FLOOR = 0.3;

export interface MistakePatternMatch {
  patternId: string;
  probability: number;
  confidence: number;
}

export interface MistakeJudgment {
  problemId: string;
  /** 判定に使ったパターンの版ID */
  patternVersionId: string;
  /** 判定日時 ISO */
  judgedAt: string;
  /** 判定時点の入力（問題文＋突破口＋第6章）のハッシュ */
  contentHash: string;
  /** 確率降順。当選（0.3以上）したパターンだけを保持する */
  matches: MistakePatternMatch[];
  /** いずれかが MISTAKE_RISK_THRESHOLD 以上か */
  risky: boolean;
}

export const MISTAKE_JUDGMENTS_STORAGE_KEY = 'science_mistake_judgments';

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

function validProb(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : null;
}

/** 壊れた・型の合わないエントリを落として MistakeJudgment[] に整える */
export function sanitizeMistakeJudgments(raw: unknown): MistakeJudgment[] {
  if (!Array.isArray(raw)) return [];
  const out: MistakeJudgment[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const j = item as Partial<MistakeJudgment>;
    if (typeof j.problemId !== 'string' || !j.problemId || seen.has(j.problemId)) continue;
    if (typeof j.patternVersionId !== 'string' || !j.patternVersionId) continue;
    const judgedAt = validIso(j.judgedAt);
    if (!judgedAt) continue;
    seen.add(j.problemId);
    const matches: MistakePatternMatch[] = [];
    if (Array.isArray(j.matches)) {
      for (const m of j.matches) {
        if (!m || typeof m !== 'object') continue;
        const mm = m as Partial<MistakePatternMatch>;
        const probability = validProb(mm.probability);
        if (typeof mm.patternId !== 'string' || !mm.patternId || probability === null) continue;
        if (probability < MISTAKE_MATCH_STORE_FLOOR) continue;
        matches.push({
          patternId: mm.patternId,
          probability,
          confidence: validProb(mm.confidence) ?? 0,
        });
      }
    }
    matches.sort((a, b) => b.probability - a.probability);
    out.push({
      problemId: j.problemId,
      patternVersionId: j.patternVersionId,
      judgedAt,
      contentHash: typeof j.contentHash === 'string' ? j.contentHash : '',
      matches,
      risky: matches.some((m) => m.probability >= MISTAKE_RISK_THRESHOLD),
    });
  }
  return out;
}

/**
 * 端末間マージ: 問題IDごとに judgedAt が新しい方を採用する（同刻なら手元優先）。
 * 版の異なる判定も混ざり得るが、「現在有効かどうか」は表示・対象選定の
 * 段階で版IDとハッシュを照合して決める（ここでは消さない）。
 */
export function mergeMistakeJudgments(
  local: MistakeJudgment[],
  cloud: MistakeJudgment[]
): MistakeJudgment[] {
  const byId = new Map<string, MistakeJudgment>();
  for (const j of [...(cloud || []), ...(local || [])]) {
    if (!j || typeof j.problemId !== 'string' || !j.problemId) continue;
    const prev = byId.get(j.problemId);
    if (!prev || (j.judgedAt || '') >= (prev.judgedAt || '')) {
      byId.set(j.problemId, j);
    }
  }
  return Array.from(byId.values());
}

export function loadMistakeJudgments(): MistakeJudgment[] {
  // v94〜: Dexie への段階移行（読みは新→旧、旧データは消さない。詳細は dexieCollection.ts）
  void ensureDexieCollectionMigration(MISTAKE_JUDGMENTS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(MISTAKE_JUDGMENTS_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeMistakeJudgments(JSON.parse(cached));
    } catch {
      /* fall back to legacy below */
    }
  }
  try {
    const raw = localStorage.getItem(MISTAKE_JUDGMENTS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeMistakeJudgments(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveMistakeJudgments(judgments: MistakeJudgment[]): void {
  persistDexieCollection(MISTAKE_JUDGMENTS_STORAGE_KEY, JSON.stringify(judgments), countArrayJson);
}

/** 問題ID → 判定 の索引 */
export function buildJudgmentIndex(judgments: MistakeJudgment[]): Map<string, MistakeJudgment> {
  const map = new Map<string, MistakeJudgment>();
  for (const j of judgments || []) map.set(j.problemId, j);
  return map;
}

/**
 * その判定が「現在も有効」か。パターンの版が一致し、かつ問題の現在の
 * 判定入力ハッシュが判定時点と一致する場合だけ有効。
 */
export function isMistakeJudgmentCurrent(
  judgment: MistakeJudgment | undefined | null,
  problem: MathProblem,
  doc: MistakePatternDoc | null | undefined
): boolean {
  if (!judgment || !doc) return false;
  if (judgment.patternVersionId !== doc.versionId) return false;
  return judgment.contentHash === prepareMistakeJudgeInput(problem).contentHash;
}

/** Decision の回答マップから判定キャッシュのエントリを作る */
export function buildMistakeJudgment(
  problemId: string,
  patternVersionId: string,
  contentHash: string,
  answers: Map<string, DecisionAnswer>,
  judgedAt: string = new Date().toISOString()
): MistakeJudgment {
  const matches: MistakePatternMatch[] = [];
  for (const [patternId, ans] of answers.entries()) {
    if (!Number.isFinite(ans.probability) || ans.probability < MISTAKE_MATCH_STORE_FLOOR) continue;
    matches.push({ patternId, probability: ans.probability, confidence: ans.confidence || 0 });
  }
  matches.sort((a, b) => b.probability - a.probability);
  return {
    problemId,
    patternVersionId,
    judgedAt,
    contentHash,
    matches,
    risky: matches.some((m) => m.probability >= MISTAKE_RISK_THRESHOLD),
  };
}

// ---------------------------------------------------------------------------
// 範囲指定・判定対象の選定
// ---------------------------------------------------------------------------

export interface MistakeJudgeScope {
  university?: string;
  fields?: string[];
}

/** 判定の範囲（分野・大学）で問題を絞る。タグは分野タグ（field）で表す */
export function filterProblemsForMistakeJudgment(
  problems: MathProblem[],
  scope: MistakeJudgeScope
): MathProblem[] {
  const fields = (scope.fields || []).filter(Boolean);
  return (problems || []).filter((p) => {
    if (scope.university && p.university !== scope.university) return false;
    if (fields.length > 0) {
      const own = parseProblemFields(p.field);
      if (!fields.some((f) => own.includes(f))) return false;
    }
    return true;
  });
}

/**
 * 判定キューで処理すべき問題を選ぶ。現在有効な判定が既にある問題は
 * 飛ばす（＝止めても済んだ分は保存され、続きから再開できる）。
 */
export function selectMistakeJudgmentTargets(
  problems: MathProblem[],
  judgments: MistakeJudgment[],
  doc: MistakePatternDoc | null | undefined
): MathProblem[] {
  if (!doc || doc.patterns.length === 0) return [];
  const index = buildJudgmentIndex(judgments || []);
  return (problems || []).filter((p) => !isMistakeJudgmentCurrent(index.get(p.id), p, doc));
}

export interface RiskyEntry {
  problem: MathProblem;
  judgment: MistakeJudgment;
  /** 最高確率（並び替え用） */
  topProbability: number;
}

/** 現在有効で「ミスりそう」な判定の一覧（確率の高い順） */
export function listCurrentRiskyEntries(
  problems: MathProblem[],
  judgments: MistakeJudgment[],
  doc: MistakePatternDoc | null | undefined
): RiskyEntry[] {
  if (!doc || doc.patterns.length === 0) return [];
  const index = buildJudgmentIndex(judgments || []);
  const out: RiskyEntry[] = [];
  for (const p of problems || []) {
    const j = index.get(p.id);
    if (!j || !j.risky) continue;
    if (!isMistakeJudgmentCurrent(j, p, doc)) continue;
    out.push({
      problem: p,
      judgment: j,
      topProbability: j.matches.reduce((m, x) => Math.max(m, x.probability), 0),
    });
  }
  return out.sort((a, b) => b.topProbability - a.topProbability);
}

/**
 * 問題カードのバッジ用: 問題ID → 一番当たったパターンの「状況」（短い表示名）。
 * 現在有効で「ミスりそう」な問題だけを含む。
 */
export function buildMistakeRiskLabelMap(
  problems: MathProblem[],
  judgments: MistakeJudgment[],
  doc: MistakePatternDoc | null | undefined
): Map<string, string> {
  const map = new Map<string, string>();
  if (!doc) return map;
  const patternById = new Map(doc.patterns.map((p) => [p.id, p]));
  for (const e of listCurrentRiskyEntries(problems, judgments, doc)) {
    const top = e.judgment.matches[0];
    const pattern = top ? patternById.get(top.patternId) : undefined;
    const label = (pattern?.situation || 'ミスパターン').trim();
    map.set(e.problem.id, label.length > 18 ? `${label.slice(0, 18)}…` : label);
  }
  return map;
}
