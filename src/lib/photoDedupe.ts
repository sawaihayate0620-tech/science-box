import type { FilePayload } from '../types';

/**
 * v343: 既に保存済みの写真と全く同じ画像 (data が一致) を新規分から除く。
 * 手書き画像は取り込み画面を開くたびに写真欄へ入るため、保存のたびに
 * 同じ画像が蓄積していた。書き直して中身が変わった画像は残る。
 * 新規分同士の重複も除く。並び順は保つ。
 */
export function dedupeNewPhotos(
  existing: FilePayload[],
  news: FilePayload[]
): { photos: FilePayload[]; keptIndexes: number[] } {
  const seen = new Set(existing.map((p) => p.data));
  const photos: FilePayload[] = [];
  const keptIndexes: number[] = [];
  news.forEach((photo, i) => {
    if (seen.has(photo.data)) return;
    seen.add(photo.data);
    photos.push(photo);
    keptIndexes.push(i);
  });
  return { photos, keptIndexes };
}
