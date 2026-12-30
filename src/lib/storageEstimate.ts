/**
 * 端末の保存使用量・上限（理科版 v15、英語アプリから移植）。
 * navigator.storage.estimate() を読むだけ。保存形式は変えない。
 * 取れない・不正な値の環境では null（表示自体を出さない）。
 */

export type StorageLevel = 'ok' | 'warn' | 'danger';

export interface StorageEstimateInfo {
  usage: number;
  quota: number;
  /** 0-100 */
  percent: number;
  level: StorageLevel;
}

export function storageLevelForPercent(percent: number): StorageLevel {
  if (percent >= 95) return 'danger';
  if (percent >= 80) return 'warn';
  return 'ok';
}

/** estimate の生値の検証・整形。usage/quota が正の有限数でなければ null。 */
export function toStorageEstimateInfo(
  raw: { usage?: unknown; quota?: unknown } | null | undefined,
): StorageEstimateInfo | null {
  if (!raw) return null;
  const usage = raw.usage;
  const quota = raw.quota;
  if (typeof usage !== 'number' || typeof quota !== 'number') return null;
  if (!Number.isFinite(usage) || !Number.isFinite(quota) || usage < 0 || quota <= 0) return null;
  const percent = Math.min(100, Math.round((usage / quota) * 1000) / 10);
  return { usage, quota, percent, level: storageLevelForPercent(percent) };
}

export async function readStorageEstimate(): Promise<StorageEstimateInfo | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
    return toStorageEstimateInfo(await navigator.storage.estimate());
  } catch {
    return null;
  }
}
