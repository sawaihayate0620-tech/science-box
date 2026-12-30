import type { AnalysisSection } from './analysisSections';

/**
 * 解説の段階表示（v31）。
 * 長い解説を一括で出すと、自分の考えとどこで分かれたかが見えにくい。
 * まず冒頭＋最初の章（最初の一手・方針）だけ出し、続きは章ごとに開く。
 * 章ジャンプ・解説内検索・ミス記録からの目印ジャンプは、隠れた章へ
 * 飛ぶ前にこのイベントで全部開く（DOMからは消さない）。
 */
export const EXPLANATION_OPEN_ALL_EVENT = 'science-explanation-open-all';

export function requestExplanationOpenAll(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(EXPLANATION_OPEN_ALL_EVENT));
  }
}

/** 最初に見せるセクション数（冒頭ブロック＋最初の見出し章まで） */
export function initialVisibleSectionCount(sections: AnalysisSection[]): number {
  const firstTitled = sections.findIndex((s) => s.title !== null);
  if (firstTitled === -1) return sections.length;
  return Math.min(sections.length, firstTitled + 1);
}

/** 段階表示を使うか（見出し章が2つ以上ある時だけ） */
export function usesStagedExplanation(sections: AnalysisSection[]): boolean {
  return sections.filter((s) => s.title !== null).length >= 2;
}
