/**
 * 試験日までの残りで仕分け間隔の上限を切る（v23）。
 * 共通テスト終わりから二次試験までは短い。分かった=30日後のような
 * 長い間隔をそのまま置くと、試験前に二度と出てこない単位ができる。
 * 試験日は端末内保存（science_exam_date、YYYY-MM-DD）。未設定なら従来通り。
 * 旧データの期限は書き換えず、出す日を引く時に上限で切るだけ。
 */
export const EXAM_DATE_STORAGE_KEY = 'science_exam_date';

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function isDateKey(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_KEY.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function localDateKeyOf(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${m}-${d}`;
}

export function addDaysToKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return localDateKeyOf(new Date(y, m - 1, d + days));
}

/** key から examDate までの日数（同じ日=0、過ぎていれば負）。 */
export function daysUntilExam(examDate: string | undefined, fromKey: string): number | null {
  if (!isDateKey(examDate) || !isDateKey(fromKey)) return null;
  const [ey, em, ed] = examDate.split('-').map(Number);
  const [fy, fm, fd] = fromKey.split('-').map(Number);
  const diff = new Date(ey, em - 1, ed).getTime() - new Date(fy, fm - 1, fd).getTime();
  return Math.round(diff / 86400000);
}

/**
 * 残り日数で決まる間隔の上限（日）。
 * 直前期ほど短く回す。試験当日・前日は当日中にもう一度出す。
 */
export function intervalCapDays(examDate: string | undefined, fromKey: string): number | null {
  const remaining = daysUntilExam(examDate, fromKey);
  if (remaining === null) return null;
  if (remaining <= 1) return 0;
  if (remaining <= 7) return 1;
  if (remaining <= 14) return 2;
  if (remaining <= 30) return 3;
  if (remaining <= 60) return 7;
  return null;
}

/** 期限を、試験日までの残りで切った日へ寄せる。試験日を過ぎる期限は作らない。 */
export function capDueAt(dueAt: string, examDate: string | undefined, fromKey: string): string {
  if (!isDateKey(dueAt)) return dueAt;
  const cap = intervalCapDays(examDate, fromKey);
  if (cap === null || !isDateKey(examDate)) return dueAt;
  const capped = addDaysToKey(fromKey, cap);
  // 既に期限が来ている分は前倒しも後ろ倒しもしない
  if (dueAt <= fromKey) return dueAt;
  return dueAt < capped ? dueAt : capped;
}

/** 端末に保存された試験日。無い・壊れていれば undefined（従来の間隔のまま）。 */
export function storedExamDate(): string | undefined {
  try {
    const raw = globalThis.localStorage?.getItem(EXAM_DATE_STORAGE_KEY);
    return isDateKey(raw) ? raw : undefined;
  } catch {
    return undefined;
  }
}

export function saveExamDate(examDate: string | undefined): void {
  try {
    if (isDateKey(examDate)) globalThis.localStorage?.setItem(EXAM_DATE_STORAGE_KEY, examDate);
    else globalThis.localStorage?.removeItem(EXAM_DATE_STORAGE_KEY);
  } catch { /* 保存できない端末では従来の間隔のまま */ }
}
