/**
 * 元の場所へ戻るボタン（v362）の判定。
 *
 * 別の問題へ飛んだ時、飛ぶ前の場所（タブ・問題・スクロール位置）を
 * 1つだけ覚えて、問題の画面からワンタップで戻れるようにする。
 * ここは「覚えるかどうか」の判定だけを持ち、実際の移動と
 * スクロール復元は App 側が行う。
 */
export interface ReturnPlace {
  tab: string;
  problemId: string | null;
  scrollY: number;
}

export function samePlace(a: ReturnPlace, b: ReturnPlace): boolean {
  return a.tab === b.tab && a.problemId === b.problemId;
}

/**
 * 場所が prev から next へ変わった時、prev を「戻る先」として
 * 覚えるかどうか。覚えない場合は null（今の戻る先はそのまま）。
 *
 * - 問題の画面へ来た時だけ覚える（それ以外への移動では覚えない）
 * - 同じ場所への移動では覚えない
 * - ホームから来た時は覚えない（開いた直後の自動表示で
 *   ボタンが出てしまうのを防ぐ）
 */
export function decideReturnPlace(
  prev: ReturnPlace | null,
  next: ReturnPlace
): ReturnPlace | null {
  if (!prev) return null;
  if (next.tab !== 'problems' || !next.problemId) return null;
  if (samePlace(prev, next)) return null;
  if (prev.tab === 'home') return null;
  return prev;
}
