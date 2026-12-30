/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem, MasteryStatus } from '../types';

export type MasteryFilter = 'all' | MasteryStatus;

export interface MasteryConfig {
  status: MasteryStatus;
  label: string;
  shortLabel: string;
  symbol: string;
  description: string;
  badgeClass: string;
  activePillClass: string;
  inactivePillClass: string;
  iconBgClass: string;
  textColor: string;
  borderColor: string;
}

export const MASTERY_CONFIGS: Record<MasteryStatus, MasteryConfig> = {
  unattempted: {
    status: 'unattempted',
    label: 'まだ挑んでない',
    shortLabel: '未挑戦',
    symbol: '−',
    description: 'まだ解いていない・初見の問題',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-300 hover:bg-slate-200/80',
    activePillClass: 'bg-slate-700 text-white border-slate-700 shadow-2xs font-extrabold',
    inactivePillClass: 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100',
    iconBgClass: 'bg-slate-100 text-slate-500',
    textColor: 'text-slate-600',
    borderColor: 'border-slate-300',
  },
  failed: {
    status: 'failed',
    label: '出来なかった',
    shortLabel: '要復習',
    symbol: '✕',
    description: '解けなかった・初手が出なかった要復習問題',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100',
    activePillClass: 'bg-rose-600 text-white border-rose-600 shadow-2xs font-extrabold',
    inactivePillClass: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50',
    iconBgClass: 'bg-rose-100 text-rose-600',
    textColor: 'text-rose-600',
    borderColor: 'border-rose-300',
  },
  mastered: {
    status: 'mastered',
    label: 'できるようになった',
    shortLabel: 'できた',
    symbol: '〇',
    description: '初手・方針が自力で想起できるようになった習得済問題',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100',
    activePillClass: 'bg-emerald-600 text-white border-emerald-600 shadow-2xs font-extrabold',
    inactivePillClass: 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50',
    iconBgClass: 'bg-emerald-100 text-emerald-600',
    textColor: 'text-emerald-600',
    borderColor: 'border-emerald-300',
  },
};

/**
 * Resolves current mastery status for a problem, with full backward compatibility.
 */
export function getMasteryStatus(problem?: Partial<MathProblem> | null): MasteryStatus {
  if (!problem) return 'unattempted';
  if (problem.masteryStatus === 'mastered') return 'mastered';
  if (problem.masteryStatus === 'failed') return 'failed';
  if (problem.masteryStatus === 'unattempted') return 'unattempted';
  // Backwards compatibility for legacy isWeak flag
  if (problem.isWeak) return 'failed';
  return 'unattempted';
}

/**
 * Cycles to the next mastery status: unattempted -> failed -> mastered -> unattempted
 */
export function getNextMasteryStatus(current: MasteryStatus): MasteryStatus {
  switch (current) {
    case 'unattempted':
      return 'failed';
    case 'failed':
      return 'mastered';
    case 'mastered':
      return 'unattempted';
    default:
      return 'unattempted';
  }
}
