/**
 * 付箋メモの右端目盛り（点）の位置割合。
 *
 * 点は「その文へジャンプした時、スクロールバーのつまみ中心が来る位置」に
 * 置く。つまみは表示領域の割合で動くため、文の位置をそのまま全体高で
 * 割った割合（sentenceTop / docHeight）では、つまみ中心から表示高の半分
 * ぶん（docHeight が表示高の5倍なら画面の10%）上にずれて見える。
 *
 * この割合は「つまみが動く範囲」の中での位置。iOSではその範囲は
 * safe-area の内側（ホーム画面起動時は上59px・下34pxを除いた範囲）で、
 * 画面全高ではない。置き場（SideMemoAnchors の目盛りコンテナ）を
 * safe-area の内側に合わせることで、点とつまみ中心が重なる（v268）。
 *
 * ジャンプ時は文が上端から jumpOffsetPx（84px）の位置に来るので、
 * その時のスクロール量は sentenceTop - jumpOffsetPx。
 * つまみ中心の割合 = scrollY / docHeight + viewportHeight / (2 * docHeight)。
 */
export function sideMemoTickFrac(
  sentenceDocTop: number,
  docHeight: number,
  viewportHeight: number,
  jumpOffsetPx = 84,
): number {
  const h = Math.max(docHeight, 1);
  const frac = (sentenceDocTop - jumpOffsetPx + viewportHeight / 2) / h;
  return Math.min(1, Math.max(0, frac));
}
