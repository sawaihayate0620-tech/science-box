/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 原稿（紙・原寸写真）の Drive リンク用ユーティリティ。
 *
 * 以前は「共通の原稿フォルダ」設定（全レコード共通の初期値フォルダ）が
 * あったが、使われなくなったため v166 で廃止した。現在はレコード単位の
 * driveUrl だけを扱う。
 */

/** http(s):// で始まる URL のときだけその文字列（前後空白除去）を返し、それ以外は '' を返す */
export function sanitizeOriginalsDriveFolderUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

/**
 * 取り込み画面の Drive リンク欄の初期値を決める。
 * レコード自身の URL をサニタイズして返す（無効なら ''）。
 */
export function resolveIntakeDriveUrl(
  recordUrl: string | null | undefined
): string {
  return sanitizeOriginalsDriveFolderUrl(recordUrl ?? '');
}
