/**
 * SOP 往復フロー支援:
 * - 書き出し（SOPタスクのコピー/.txt保存）時に「生成に行った」ことを localStorage に記録
 * - アプリに戻ってきたらバナーで貼り付けを促す
 * - AI の出力テキストをノート化用に整形する（前置き・全体フェンスの除去、タイトル候補の抽出）
 */

export interface PendingSopReturn {
  theme: string;
  exportedAt: number;
}

const PENDING_KEY = 'science_pending_sop_return';
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7日以上前の保留は無効

export function setPendingSopReturn(theme: string): void {
  try {
    const payload: PendingSopReturn = { theme: theme || '', exportedAt: Date.now() };
    localStorage.setItem(PENDING_KEY, JSON.stringify(payload));
  } catch {
    // localStorage が使えない環境では往復バナーを諦める（貼り付けボタンは常設）
  }
}

export function getPendingSopReturn(): PendingSopReturn | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSopReturn;
    if (!parsed || typeof parsed.exportedAt !== 'number') return null;
    if (Date.now() - parsed.exportedAt > MAX_AGE_MS) {
      localStorage.removeItem(PENDING_KEY);
      return null;
    }
    return { theme: parsed.theme || '', exportedAt: parsed.exportedAt };
  } catch {
    return null;
  }
}

export function clearPendingSopReturn(): void {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    // noop
  }
}

/**
 * AI の出力テキストをノート本文用に整形する:
 * 1. 全体が1つのコードフェンスで包まれていたら外す
 * 2. 最初の「# 見出し」より前の前置き（挨拶・説明文）を取り除く
 */
export function cleanAiNoteOutput(raw: string): string {
  let text = (raw || '').replace(/\r\n/g, '\n').trim();
  if (!text) return '';

  // 1. 全体フェンスの除去（先頭が ``` で始まり、末尾の ``` と対になっている場合のみ）
  if (text.startsWith('```')) {
    const lines = text.split('\n');
    if (lines.length >= 3 && lines[lines.length - 1].trim() === '```') {
      text = lines.slice(1, -1).join('\n').trim();
    }
  }

  // 2. 最初の見出しより前を落とす
  const lines = text.split('\n');
  const firstHeadingIdx = lines.findIndex((l) => /^#{1,2}\s/.test(l));
  if (firstHeadingIdx > 0) {
    text = lines.slice(firstHeadingIdx).join('\n').trim();
  }

  return text;
}

/**
 * ノートのタイトル候補:
 * - 書き出し時のテーマ（検索語・分野名など）があればそれを最優先
 * - なければ最初の見出しテキスト（長すぎる場合は切り詰め）
 */
export function suggestNoteTitle(cleanedContent: string, theme: string): string {
  if (theme && theme.trim()) return theme.trim();
  const lines = (cleanedContent || '').split('\n');
  const heading = lines.find((l) => /^#{1,2}\s/.test(l));
  if (heading) {
    const text = heading.replace(/^#{1,2}\s*/, '').replace(/\*\*/g, '').trim();
    if (text) return text.length > 40 ? text.slice(0, 40) : text;
  }
  return '';
}
