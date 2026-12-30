import type { MathProblem } from '../types';
import { problemTextExcerpt } from './problemExcerpt';

/**
 * 問題フィンガープリント（2026-11-27 v126、Issue #11）。
 *
 * 「第5問」のような同名タイトルが大量にある中で、巡回が問題を取り違えないための
 * 識別表示。問題データからその場で決定的に計算するだけで、保存はしない。
 * 要素: 大学・分野、問題文の冒頭抜粋、問題文から作る短いハッシュ。
 */

export interface ProblemFingerprint {
  university: string;
  field: string;
  /** 問題文の冒頭抜粋（数式の途中で切らない） */
  excerpt: string;
  /** 問題文（正規化済み）から決定的に計算する短いハッシュ（4桁 hex） */
  hash: string;
}

/** ハッシュ材料の正規化（空白を潰すだけ。意味は変えない） */
export function normalizeProblemTextForHash(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim();
}

/** FNV-1a 32bit → 4桁 hex。決定的（同じ問題文なら常に同じ値） */
export function problemTextHash(problemText: string): string {
  const normalized = normalizeProblemTextForHash(problemText);
  let h = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    h ^= normalized.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0').slice(0, 4);
}

export function problemFingerprint(p: MathProblem): ProblemFingerprint {
  return {
    university: (p.university || '').trim(),
    field: (p.field || '').trim(),
    excerpt: problemTextExcerpt(p, 60),
    hash: problemTextHash(p.problemText || ''),
  };
}

/** 候補の2行目に出す識別表示（例: 北大・確率 ／ サイコロを3回投げ… ／ #a3f9） */
export function problemFingerprintLabel(p: MathProblem): string {
  const fp = problemFingerprint(p);
  const head = [fp.university, fp.field].filter(Boolean).join('・');
  const parts = [head, fp.excerpt, `#${fp.hash}`].filter(Boolean);
  return parts.join(' ／ ');
}

/** 同じ title の問題が何件あるか（同名バッジ用。自分自身も含む） */
export function countSameTitleProblems(
  problems: Array<Pick<MathProblem, 'title'>>,
  title: string
): number {
  const t = (title || '').trim();
  if (!t) return 0;
  return problems.filter((p) => (p.title || '').trim() === t).length;
}
