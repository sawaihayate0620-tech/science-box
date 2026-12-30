/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 原本写真を OS の共有シート（Web Share API）へ渡すための下ごしらえ。
 *
 * 背景（2026-11-21 実機報告）: iPad Safari では、選んだ原本をそのまま
 * navigator.share({ files }) に渡すと、共有シートが出る前に失敗することがある。
 * 原因候補として「HEIC など端末側が共有時に弾く形式」「複数枚一括の負荷」が
 * あるため、共有直前に形式を JPEG へ正規化できるようにする。
 *
 * - 判定（needsShareConversion / shareJpegFileName）は純粋関数で単体テスト対象。
 * - 変換（convertImageFileToJpeg）は canvas で原寸のまま再エンコードする
 *   （リサイズしない）。失敗したら呼び出し側が原本のまま共有へ進む。
 */

/** 共有時にそのまま渡してよい形式（主要な共有先が広く受け付ける） */
const SHARE_READY_TYPES = new Set(['image/jpeg', 'image/png']);

/**
 * そのファイルを共有前に JPEG へ変換すべきかどうか。
 * - type が image/jpeg / image/png → 変換しない（原本のまま）
 * - type がそれ以外（heic/heif/webp/gif/空でない）→ 変換する
 * - type が空 → ファイル名の拡張子で判定する（.jpg/.jpeg/.png は変換しない、
 *   .heic/.heif や拡張子なしは変換する）
 */
export function needsShareConversion(file: { type: string; name: string }): boolean {
  const type = (file.type || '').trim().toLowerCase();
  if (SHARE_READY_TYPES.has(type)) return false;
  if (type !== '') return true;
  const name = (file.name || '').toLowerCase();
  if (/\.(jpe?g|png)$/.test(name)) return false;
  return true;
}

/** 変換後ファイルの名前（元のベース名 + .jpg）。名前が無い場合は photo.jpg */
export function shareJpegFileName(name: string): string {
  const base = (name || '').replace(/\.[^/.]+$/, '');
  return `${base || 'photo'}.jpg`;
}

/**
 * 画像ファイルを原寸のまま JPEG（quality 0.95）へ再エンコードする。
 * リサイズはしない。デコードや canvas が使えない環境では例外を投げる
 * （呼び出し側で原本フォールバックすること）。
 */
export async function convertImageFileToJpeg(file: File): Promise<File> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
    reader.onload = () => resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error('画像の解析に失敗しました'));
    image.onload = () => resolve(image);
    image.src = dataUrl;
  });
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  if (!width || !height) throw new Error('画像サイズが取得できませんでした');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas が使えません');
  // JPEG には透明度が無いので白で塗ってから描く
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.95);
  });
  if (!blob) throw new Error('JPEG への変換に失敗しました');
  return new File([blob], shareJpegFileName(file.name), {
    type: 'image/jpeg',
    lastModified: file.lastModified || Date.now(),
  });
}

/**
 * 共有用にファイルを整える。変換が要らないファイルは原本そのまま、
 * 変換が要るファイルは JPEG 化を試み、失敗したら原本にフォールバックする。
 *
 * 注意（v58）: これは写真を選んだ時点で呼んで結果を保持しておくこと。
 * クリックハンドラ内で await してから navigator.share を呼ぶと、iOS
 * Safari がジェスチャー失効とみなして即座に AbortError になる。
 */
export async function prepareFileForShare(file: File): Promise<File> {
  if (!needsShareConversion(file)) return file;
  try {
    return await convertImageFileToJpeg(file);
  } catch {
    return file;
  }
}

/**
 * navigator.share() が即座に AbortError で落ちた場合に、それを「開始失敗」
 * として画面に表示すべきかどうか。
 *
 * 背景（2026-11-21 実機報告の続き）: iOS Safari / WebKit では、クリックの
 * ジェスチャー有効期間（transient activation）を過ぎてから share() を呼ぶと、
 * 共有シートを出す前に即座に AbortError で reject される。これを通常の
 * 「ユーザーがシートを閉じたキャンセル（AbortError）」と区別するため、
 * 呼び出しからの経過時間で判定する。シートが実際に表示されてからユーザーが
 * 閉じるには最低でも数百 ms かかる、という前提で 600ms を境にする。
 *
 * - AbortError かつ 600ms 未満 → true（開始失敗として表示する）
 * - AbortError かつ 600ms 以上 → false（ユーザーキャンセルとして無表示）
 * - それ以外のエラー → 常に true（表示する）
 */
export function shouldSurfaceShareError(errName: string, elapsedMs: number): boolean {
  if (errName === 'AbortError') return elapsedMs < 600;
  return true;
}
