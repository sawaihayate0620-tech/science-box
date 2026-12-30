/**
 * v382: プロンプトと手書き一括コピーの純粋関数部分。
 * 旧方式は data URL 入り HTML を text/html でコピーしていたが、AI Studio の
 * 貼り付けは HTML 内の画像を受け付けず文字だけになった。そこで手書き全部を
 * 見出し付きで縦に繋いだ1枚画像を image/png でコピーし、プロンプトは
 * AI Studio の URL (?prompt=) で入力済みにして開く形に変えた。
 */

export interface CopyAllImagePlan {
  /** 白紙だった問題番号（1始まり） */
  missing: number[];
  /** コピー対象の画像（問題順・四角順） */
  images: { index: number; part: number; total: number; heading: string }[];
}

/**
 * 各問の手書き画像枚数から、コピー対象と白紙を選定する。
 * 白紙があっても書けた分だけでコピーする（全問白紙の時だけ images が空）。
 */
export function planCopyAllImages(imageCounts: number[], label: string): CopyAllImagePlan {
  const missing: number[] = [];
  const images: CopyAllImagePlan['images'] = [];
  imageCounts.forEach((count, index) => {
    if (count <= 0) {
      missing.push(index + 1);
      return;
    }
    for (let part = 0; part < count; part += 1) {
      images.push({
        index,
        part,
        total: count,
        heading: `第${index + 1}問の${label}${count > 1 ? `（${part + 1}）` : ''}`,
      });
    }
  });
  return { missing, images };
}

export interface CombinedCanvasLayout {
  width: number;
  height: number;
  placements: { x: number; y: number; width: number; height: number; headingY: number }[];
}

/**
 * 見出し付きで縦に繋いだ1枚画像の配置を計算する。
 * 各画像は最大幅まで縮小のみ（拡大しない）し、左寄せで置く。
 */
export function layoutCombinedCanvas(
  sizes: { width: number; height: number }[],
  options?: { maxWidth?: number; padding?: number; headingHeight?: number; gap?: number },
): CombinedCanvasLayout {
  const maxWidth = options?.maxWidth ?? 1400;
  const padding = options?.padding ?? 24;
  const headingHeight = options?.headingHeight ?? 72;
  const gap = options?.gap ?? 24;
  const innerWidth = maxWidth - padding * 2;
  const placements: CombinedCanvasLayout['placements'] = [];
  let y = padding;
  let contentWidth = 0;
  sizes.forEach((size, i) => {
    const scale = size.width > innerWidth ? innerWidth / size.width : 1;
    const width = Math.max(1, Math.round(size.width * scale));
    const height = Math.max(1, Math.round(size.height * scale));
    if (i > 0) y += gap;
    const headingY = y;
    y += headingHeight;
    placements.push({ x: padding, y, width, height, headingY });
    contentWidth = Math.max(contentWidth, width);
    y += height;
  });
  return {
    width: Math.min(maxWidth, contentWidth + padding * 2),
    height: y + padding,
    placements,
  };
}
