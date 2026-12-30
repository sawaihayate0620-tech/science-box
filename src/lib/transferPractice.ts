import type { MathProblem, SmallUnit } from '../types';
import { effectiveGuidanceChain } from './guidanceChain';
import { effectiveRequiredPieces, problemSubject, visibleSmallUnits } from './smallUnits';

/**
 * 未見問題へ移す練習（v32）。
 * 核は問題を解くこと。ここは解いた問題・解説から既にある材料
 * （小さい単位、誘導連鎖、必須ピース、条件変化）だけを使い、
 * 条件変形・誘導隠し・因果接続・組み合わせをこの場で解く形にする。
 * 新しい保存項目は作らない。詰まった所は既存のミス記録へ残す。
 */

export interface TransferStep {
  id: string;
  order: number;
  label: string;
  prompt: string;
  answer: string;
  trap: string;
  conditionChange?: string;
  unitId?: string;
}

export interface TransferPractice {
  units: SmallUnit[];
  steps: TransferStep[];
  /** 順序を隠して出す誘導（元の順序とは違う並び。2段未満は空） */
  hiddenSteps: TransferStep[];
  /** 因果でつなぐ必須ピース（元の順序） */
  causalPieces: string[];
  /** 因果ピースを混ぜた並び */
  shuffledPieces: string[];
  causalUnit?: SmallUnit;
  /** 組み合わせて使う2単位（足りなければ1件以下） */
  combinedUnits: SmallUnit[];
  conditionSeeds: { unitId?: string; text: string }[];
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 決定的に混ぜる。元の並びと一致したら回してずらす（2件以上）。 */
export function deterministicShuffle<T>(items: T[], seedText: string): T[] {
  const out = [...items];
  let seed = hashSeed(seedText) || 1;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  if (out.length > 1 && out.every((item, i) => item === items[i])) {
    out.push(out.shift() as T);
  }
  return out;
}

export function buildTransferPractice(
  problem: Pick<MathProblem, 'id' | 'field' | 'subjectPayload' | 'smallUnits' | 'guidanceChain'>,
): TransferPractice {
  const units = visibleSmallUnits(problem.smallUnits);
  const byId = new Map(units.map((u) => [u.id, u]));
  const steps: TransferStep[] = effectiveGuidanceChain(problem).map((step) => {
    const unit = step.unitId ? byId.get(step.unitId) : units.find((u) => u.guidanceOrder === step.order);
    return {
      id: step.id,
      order: step.order,
      label: step.label,
      prompt: unit?.prompt?.trim() || step.label,
      answer: unit?.answer?.trim() || '',
      trap: unit?.trap?.trim() || '',
      ...((step.conditionChange || unit?.conditionChange)
        ? { conditionChange: step.conditionChange || unit?.conditionChange }
        : {}),
      ...(unit ? { unitId: unit.id } : {}),
    };
  });

  const subject = problemSubject(problem);
  // 明示の必須ピースを持つ単位を優先し、無ければ最初の単位の既定ピースを使う。
  const causalUnit = units.find((u) => (u.requiredPieces || []).length >= 2) || units[0];
  const causalPieces = causalUnit ? effectiveRequiredPieces(causalUnit, subject) : [];

  // 組み合わせは種類か誘導順序が違う2単位を優先する。
  let combinedUnits: SmallUnit[] = [];
  if (units.length >= 2) {
    const first = units[0];
    const partner = units.slice(1).find((u) => u.kind !== first.kind || u.guidanceOrder !== first.guidanceOrder)
      || units[1];
    combinedUnits = [first, partner];
  } else {
    combinedUnits = units;
  }

  const conditionSeeds = [
    ...steps.filter((s) => s.conditionChange).map((s) => ({ unitId: s.unitId, text: s.conditionChange as string })),
    ...units.filter((u) => u.conditionChange?.trim())
      .map((u) => ({ unitId: u.id, text: (u.conditionChange as string).trim() })),
  ].filter((seed, i, all) => all.findIndex((s) => s.text === seed.text) === i);

  return {
    units,
    steps,
    hiddenSteps: steps.length >= 2 ? deterministicShuffle(steps, `${problem.id}:guidance`) : [],
    causalPieces,
    shuffledPieces: causalPieces.length >= 2
      ? deterministicShuffle(causalPieces, `${problem.id}:causal:${causalUnit?.id || ''}`)
      : [],
    ...(causalUnit ? { causalUnit } : {}),
    combinedUnits,
    conditionSeeds,
  };
}

/** 選んだ順序が元の順序と合うか。未選択が残れば false。 */
export function isOrderCorrect(selectedIds: string[], expectedIds: string[]): boolean {
  return selectedIds.length === expectedIds.length
    && selectedIds.every((id, i) => id === expectedIds[i]);
}
