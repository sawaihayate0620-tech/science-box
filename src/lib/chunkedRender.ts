/**
 * 問題一覧のカード上限（v246 段階描画 → v286 窓方式）。
 *
 * 一覧を開いた時に全カード（1,787枚）を作ると要素が11万個を超え、
 * メモリも240MB級になる。作るカードは最大300枚の「窓」に絞り、
 * スクロールに合わせて窓をずらす。窓の外は高さだけ確保した仮置きを
 * 置くので、スクロールバーの長さと位置は保たれる。
 * 画面内の分だけ作る仮想化は v97 で外した経緯（iOS Safari の
 * React error #185）があるため、ここでは使わない。窓の移動は
 * スクロールの合間に60枚単位で、連続的な再計算はしない。
 */

export interface CardWindow {
  start: number;
  end: number;
}

/** 一覧を開いた直後に作るカード数 */
export const CHUNKED_RENDER_INITIAL_COUNT = 60;
/** 操作の合間・スクロールで1回に足すカード数 */
export const CHUNKED_RENDER_CHUNK_SIZE = 60;
/** 作るカードの上限（窓の大きさ） */
export const CHUNKED_RENDER_MAX_CARDS = 300;
/** 窓の端にこの枚数まで近づいたら先を作る */
export const CHUNKED_RENDER_EDGE_MARGIN = 60;
/** 目印・ジャンプ先の周りにまず作る枚数（合間に上限まで育つ） */
export const CHUNKED_RENDER_AROUND_COUNT = 180;

export function initialCardWindow(total: number): CardWindow {
  return { start: 0, end: Math.min(Math.max(total, 0), CHUNKED_RENDER_INITIAL_COUNT) };
}

/** 合間に少しずつ足す（上限300枚まで） */
export function growCardWindow(win: CardWindow, total: number): CardWindow {
  const limit = Math.min(total, win.start + CHUNKED_RENDER_MAX_CARDS);
  if (win.end >= limit) return win;
  return { start: win.start, end: Math.min(limit, win.end + CHUNKED_RENDER_CHUNK_SIZE) };
}

/** 指定した問題の周りに窓を作る（目印戻り・遠くへのジャンプ用） */
export function cardWindowAroundIndex(index: number, total: number): CardWindow {
  if (total <= 0) return { start: 0, end: 0 };
  const size = Math.min(total, CHUNKED_RENDER_AROUND_COUNT);
  const clamped = Math.min(Math.max(index, 0), total - 1);
  let start = Math.min(Math.max(clamped - CHUNKED_RENDER_EDGE_MARGIN, 0), total - size);
  if (start < 0) start = 0;
  return { start, end: Math.min(total, start + size) };
}

/**
 * スクロール位置から窓の移動先を求める。
 * 画面の上端・下端が一覧全体の何割の所にあるかで枚数に換算する。
 * 窓の外へ飛んだらその周りに窓を作り直し、端に近づいたら60枚ずつ
 * ずらす（反対側の古いカードは仮置きに戻る）。
 */
export function scrollCardWindowTarget(args: {
  win: CardWindow;
  total: number;
  scrollY: number;
  viewportHeight: number;
  documentHeight: number;
}): CardWindow {
  const { win, total, scrollY, viewportHeight, documentHeight } = args;
  if (total <= 0) return { start: 0, end: 0 };
  if (documentHeight <= 0 || viewportHeight <= 0) return win;
  const topIndex = Math.floor((Math.max(scrollY, 0) / documentHeight) * total);
  const bottomIndex = Math.ceil(((scrollY + viewportHeight) / documentHeight) * total);

  // 窓の外へ一気に飛んだ（スクロールバー・目印戻りなど）
  if (topIndex >= win.end || bottomIndex <= win.start) {
    return cardWindowAroundIndex(topIndex, total);
  }
  // 下の端に近づいたら下へずらす
  if (bottomIndex > win.end - CHUNKED_RENDER_EDGE_MARGIN && win.end < total) {
    const end = Math.min(total, win.end + CHUNKED_RENDER_CHUNK_SIZE);
    const start = Math.max(win.start, end - CHUNKED_RENDER_MAX_CARDS);
    return { start, end };
  }
  // 上の端に近づいたら上へずらす
  if (topIndex < win.start + CHUNKED_RENDER_EDGE_MARGIN && win.start > 0) {
    const start = Math.max(0, win.start - CHUNKED_RENDER_CHUNK_SIZE);
    let end = Math.min(total, start + CHUNKED_RENDER_MAX_CARDS);
    // 画面の下側が窓から外れないようにする
    if (end < bottomIndex + CHUNKED_RENDER_EDGE_MARGIN) {
      end = Math.min(total, bottomIndex + CHUNKED_RENDER_EDGE_MARGIN);
      return { start: Math.max(0, end - CHUNKED_RENDER_MAX_CARDS), end };
    }
    return { start, end };
  }
  return win;
}
