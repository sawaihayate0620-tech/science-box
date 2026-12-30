import type { MathProblem } from '../types';

/**
 * 一覧の1行表示用：問題文の冒頭を、数式の途中で切らないように抜粋する。
 * ミス記録の一覧・復習タブ・Museタブの書き込み見出しで同じ出し方を使う。
 */
export function problemTextExcerpt(p: MathProblem, max = 110): string {
  const raw = p.problemText || '';
  const flat = raw
    .replace(/\$\$/g, '$')
    .replace(/^#+\\s*/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  const source = flat || (p.title || '');
  if (source.length <= max) return source;
  let cut = source.slice(0, max);
  if (((cut.match(/\$/g) || []).length % 2) === 1) {
    cut = cut.slice(0, cut.lastIndexOf('$'));
  }
  if (((cut.match(/\*\*/g) || []).length % 2) === 1) {
    cut = cut.slice(0, cut.lastIndexOf('**'));
  }
  return cut.trimEnd() + '…';
}
