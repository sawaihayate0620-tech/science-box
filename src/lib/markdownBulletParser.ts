/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CrossProblemNote, HeuristicRuleCard } from '../types';

export interface ParsedBulletItem {
  id: string;                 // 一意の抽出ID（一時用）
  bulletIndex: number;        // 元文書内での出現順序
  bulletMarker: string;       // '・', '-', '*', '1.', etc.
  rawText: string;            // 箇条書き全体の生テキスト（インデント行・入れ子・数式含む）
  suggestedTitle: string;     // ルールベース抽出された提案タイトル
  suggestedContent: string;   // カード本文（見出しを適宜整理したMarkdown/LaTeXテキスト）
  hash: string;               // 一意のテキストハッシュ（重複変換防止用）
  isAlreadyConverted: boolean;// 既にカード化済みフラグ
  isAmbiguous?: boolean;      // 構文が複雑・判定注意フラグ
  lineStart: number;          // 開始行
  lineEnd: number;            // 終了行
}

/**
 * 文字列の決定論的ハッシュを生成（二重カード化防止の照合キー）
 */
export function computeBulletHash(text: string): string {
  const normalized = text.trim().replace(/\r\n/g, '\n').replace(/\s+/g, ' ');
  let hash = 5381;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) + hash) + normalized.charCodeAt(i);
    hash = hash & hash; // Convert to 32bit integer
  }
  return 'bh_' + Math.abs(hash).toString(36);
}

/**
 * ルールベースで箇条書きテキストから簡潔なタイトルを抽出（AI不使用）
 */
export function extractRuleBasedTitle(rawText: string): string {
  // マーカー（全角中黒・、-, *, 1. など）を除去
  let clean = rawText.replace(/^(\s{0,3}([・•●◆■]|[-*+]|\d+[\.\)])\s*)/, '').trim();

  // 1. 先頭が太字 **見出し** または __見出し__ の場合
  const boldMatch = clean.match(/^(\*\*|__)(.+?)\1/);
  if (boldMatch && boldMatch[2].trim().length > 0) {
    const candidate = boldMatch[2].trim();
    // コロン等で終わる場合は除去
    return candidate.replace(/[:：]$/, '').trim();
  }

  // 2. 先頭が【...】や「...」などの括弧の場合
  const bracketMatch = clean.match(/^[【「『\[](.+?)[】」』\]]/);
  if (bracketMatch && bracketMatch[1].trim().length > 0) {
    return bracketMatch[1].trim();
  }

  // 3. 先頭行にコロン「:」「：」がある場合（例:「共役複素数の処理: 実数条件は...」）
  const firstLine = clean.split('\n')[0].trim();
  const colonMatch = firstLine.match(/^([^:：]{2,28})[:：]/);
  if (colonMatch && colonMatch[1].trim().length > 0) {
    return colonMatch[1].replace(/(\*\*|__)/g, '').trim();
  }

  // 4. 最初の句点（。）または改行までの文頭部
  const sentenceMatch = firstLine.match(/^([^。！？\n]{2,30})[。！？\n]?/);
  if (sentenceMatch && sentenceMatch[1].trim().length > 0) {
    const candidate = sentenceMatch[1].replace(/(\*\*|__)/g, '').trim();
    if (candidate.length > 2) {
      return candidate.length > 25 ? candidate.slice(0, 24) + '…' : candidate;
    }
  }

  // 5. フォールバック
  const fallback = firstLine.replace(/(\*\*|__)/g, '').trim();
  return fallback.length > 20 ? fallback.slice(0, 19) + '…' : (fallback || '経験則項目');
}

/**
 * トップレベル箇条書きの判定正規表現
 * - 全角中黒「・」(U+30FB) および各種黒丸記号（•, ●, ◆, ■）
 * - Markdown記号 (-, *, +)
 * - 番号付きリスト (1., 2), etc.)
 * 日本語の中黒は直後に空白がない場合（例: 「・zが純虚数である...」）にも完全対応
 */
export const TOP_LEVEL_BULLET_REGEX = /^(\s{0,3})([・•●◆■]|[-*+]|\d+[\.\)])(\s*)(.*)$/;

/**
 * Markdownテキストからトップレベル箇条書きブロックを高精度に抽出
 * - 全角中黒「・」による箇条書きを最優先で認識
 * - 単純な行分割は行わず、複数行の継続行、入れ子インデントリスト、数式ブロック、コードブロックを認識
 * - 通常の段落やMarkdown見出し（#）は箇条書きではないため除外
 */
export function parseMarkdownBullets(
  markdownText: string,
  convertedHashes: string[] = []
): ParsedBulletItem[] {
  if (!markdownText || typeof markdownText !== 'string') return [];

  const lines = markdownText.split(/\r?\n/);
  const items: ParsedBulletItem[] = [];

  let inCodeBlock = false;
  let inMathBlock = false;
  let currentBulletLines: string[] = [];
  let currentMarker = '';
  let currentStartLine = -1;

  const flushCurrentBullet = (endLine: number) => {
    if (currentBulletLines.length === 0) return;

    const raw = currentBulletLines.join('\n');
    const hash = computeBulletHash(raw);
    const title = extractRuleBasedTitle(raw);

    // 本文の生成：マーカー（・, -, *, 1. 等）を取り除き、テキストを保持
    let contentBody = raw.replace(/^(\s{0,3}([・•●◆■]|[-*+]|\d+[\.\)])\s*)/, '');
    
    // タイトルと先頭の太字が完全に一致する場合、本文の冒頭の重複見出しを適宜整理
    const titlePattern = new RegExp(`^\\*\\*${escapeRegExp(title)}\\*\\*[:：]?\\s*`, 'i');
    const cleanedDuplicate = contentBody.replace(titlePattern, '').trim();
    if (cleanedDuplicate.length > 0) {
      contentBody = cleanedDuplicate;
    }

    if (!contentBody) {
      contentBody = raw.replace(/^(\s{0,3}([・•●◆■]|[-*+]|\d+[\.\)])\s*)/, '').trim();
    }

    // 構文の曖昧性判定（数式の開閉不整合や深すぎるネスト）
    const isAmbiguous = (raw.match(/\$\$/g) || []).length % 2 !== 0;

    items.push({
      id: `bullet_${items.length}_${hash.slice(0, 6)}`,
      bulletIndex: items.length,
      bulletMarker: currentMarker,
      rawText: raw,
      suggestedTitle: title,
      suggestedContent: contentBody || raw,
      hash,
      isAlreadyConverted: convertedHashes.includes(hash),
      isAmbiguous,
      lineStart: currentStartLine,
      lineEnd: endLine,
    });

    currentBulletLines = [];
    currentMarker = '';
    currentStartLine = -1;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // コードブロック判定 (```)
    if (trimmed.startsWith('```')) {
      inCodeBlock = !inCodeBlock;
      if (currentBulletLines.length > 0) {
        currentBulletLines.push(line);
      }
      continue;
    }
    if (inCodeBlock) {
      if (currentBulletLines.length > 0) {
        currentBulletLines.push(line);
      }
      continue;
    }

    // 数式ブロック判定 ($$)
    if (trimmed.startsWith('$$') && !trimmed.endsWith('$$') && trimmed.length === 2) {
      inMathBlock = !inMathBlock;
      if (currentBulletLines.length > 0) {
        currentBulletLines.push(line);
      }
      continue;
    }
    if (inMathBlock) {
      if (currentBulletLines.length > 0) {
        currentBulletLines.push(line);
      }
      if (trimmed.endsWith('$$')) {
        inMathBlock = false;
      }
      continue;
    }

    // 見出し (#, ##) の出現時は箇条書きの終端
    if (/^#{1,6}\s+/.test(trimmed)) {
      flushCurrentBullet(i - 1);
      continue;
    }

    // 新たなトップレベル箇条書きの開始判定（全角中黒・、•、-, *, 1. 等）
    const bulletMatch = line.match(TOP_LEVEL_BULLET_REGEX);
    if (bulletMatch) {
      // 既存の箇条書きがあれば確定
      flushCurrentBullet(i - 1);

      currentMarker = bulletMatch[2];
      currentStartLine = i;
      currentBulletLines.push(line);
      continue;
    }

    // 箇条書きが継続しているか（インデント行、サブリスト、空行の挟まりなど）
    if (currentBulletLines.length > 0) {
      // 空行の場合: 次の行がインデント継続行またはサブリストなら継続
      if (trimmed === '') {
        const nextLine = lines[i + 1];
        if (nextLine && /^\s{2,}/.test(nextLine)) {
          currentBulletLines.push(line);
          continue;
        } else {
          // 次が通常テキストまたは終了ならここでフラッシュ
          flushCurrentBullet(i - 1);
          continue;
        }
      }

      // インデントされている行（サブ箇条書きや説明行）
      if (/^\s{2,}/.test(line)) {
        currentBulletLines.push(line);
        continue;
      }

      // 非インデントの通常行が出現した場合は箇条書き終了とみなす
      flushCurrentBullet(i - 1);
    }
  }

  // 末尾のフラッシュ
  flushCurrentBullet(lines.length - 1);

  return items;
}

function escapeRegExp(string: string): string {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * カード化された箇条書きを元のまとめノート本文から正確に取り除く
 * 選択されなかった箇条書きや通常文・見出しは完全に保持する
 */
export function removeBulletsFromNoteContent(
  originalContent: string,
  bulletsToRemove: ParsedBulletItem[]
): string {
  if (!originalContent || bulletsToRemove.length === 0) return originalContent;

  const lines = originalContent.split(/\r?\n/);
  const removedLineIndices = new Set<number>();

  for (const bullet of bulletsToRemove) {
    for (let i = bullet.lineStart; i <= bullet.lineEnd; i++) {
      removedLineIndices.add(i);
    }
  }

  const remainingLines: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!removedLineIndices.has(i)) {
      remainingLines.push(lines[i]);
    }
  }

  // 連続する余分な空行を最大1行に正規化
  return remainingLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * 取り消し操作時：カードの元の生テキストをまとめノート本文に復元する
 */
export function restoreBulletToNoteContent(
  currentContent: string,
  originalBulletRawText: string,
  targetIndex?: number
): string {
  if (!originalBulletRawText) return currentContent;

  const trimmedCurrent = (currentContent || '').trim();
  if (!trimmedCurrent) {
    return originalBulletRawText.trim();
  }

  // もし既に元ノート本文に同じテキストが含まれている場合は重複追加しない（元ノート保持の保護）
  if (trimmedCurrent.includes(originalBulletRawText.trim())) {
    return currentContent;
  }

  return `${trimmedCurrent}\n\n${originalBulletRawText.trim()}`;
}

/**
 * 変換前後の整合性照合（データ保護の安全保証）
 */
export interface CollationReport {
  isValid: boolean;
  errors: string[];
  summary: {
    noteId: string;
    noteTitle: string;
    originalContentLength: number;
    nextContentLength: number;
    originalRelatedProblemsCount: number;
    nextRelatedProblemsCount: number;
    createdCardsCount: number;
    convertedBulletsCount: number;
    removedBulletsCount: number;
    remainingBulletsCount: number;
  };
}

export function verifyConversionIntegrity(
  originalNote: CrossProblemNote,
  updatedNote: CrossProblemNote,
  createdCards: HeuristicRuleCard[],
  convertedBullets: ParsedBulletItem[]
): CollationReport {
  const errors: string[] = [];

  // 1. ノートIDの一致確認
  if (originalNote.id !== updatedNote.id) {
    errors.push(`ノートIDの不一致: 元[${originalNote.id}] 変更後[${updatedNote.id}]`);
  }

  // 2. 既存の関連問題IDが1件も失われていないこと
  const origProblems = originalNote.relatedProblemIds || [];
  const nextProblems = updatedNote.relatedProblemIds || [];
  if (origProblems.length !== nextProblems.length) {
    errors.push(`まとめノート全体の関連問題数が一致しません: 元[${origProblems.length}件] 変更後[${nextProblems.length}件]`);
  } else {
    const missing = origProblems.filter((id) => !nextProblems.includes(id));
    if (missing.length > 0) {
      errors.push(`既存の関連問題IDが消失しています: ${missing.join(', ')}`);
    }
  }

  // 3. 変換対象の箇条書きの件数と新規カードの件数が一致すること
  if (createdCards.length !== convertedBullets.length) {
    errors.push(`作成されたカード数(${createdCards.length}件)が選択箇条書き数(${convertedBullets.length}件)と一致しません。`);
  }

  // 4. 新規カードの所属ノートIDの正当性と内容
  for (const card of createdCards) {
    if (card.noteId !== originalNote.id) {
      errors.push(`カード[${card.title}]の所属ノートIDが不正です: ${card.noteId}`);
    }
    if (!card.title.trim()) {
      errors.push(`カードのタイトルが空です。`);
    }
    if (!card.content.trim()) {
      errors.push(`カード[${card.title}]の本文が空です。`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    summary: {
      noteId: originalNote.id,
      noteTitle: originalNote.title,
      originalContentLength: (originalNote.content || '').length,
      nextContentLength: (updatedNote.content || '').length,
      originalRelatedProblemsCount: origProblems.length,
      nextRelatedProblemsCount: nextProblems.length,
      createdCardsCount: createdCards.length,
      convertedBulletsCount: createdCards.filter((c) => !!c.sourceBulletHash).length,
      removedBulletsCount: convertedBullets.length,
      remainingBulletsCount: Math.max(0, (originalNote.content ? parseMarkdownBullets(originalNote.content).length : 0) - convertedBullets.length),
    },
  };
}
