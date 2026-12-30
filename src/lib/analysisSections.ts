export interface AnalysisSection {
  /** 見出し（「### 」を除いた文字列）。冒頭の見出し前ブロックは null */
  title: string | null;
  /** 見出し行を含むセクション全文（コピー・描画に使う原文） */
  text: string;
}

/**
 * 解説本文（analysisResult）を「### 」見出し単位でセクションに分割する。
 * 区切り規則は RenderMarkdown の内部分割（line.trim().startsWith('### ')）と同一。
 * - 見出しの前にある本文は title: null の冒頭ブロックとして返す（空なら返さない）
 * - text は見出し行を含む原文そのまま（末尾の空白行は除く）
 */
export function splitAnalysisSections(text: string): AnalysisSection[] {
  const lines = (text || '').split('\n');
  const sections: AnalysisSection[] = [];
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  const flush = () => {
    const body = currentLines.join('\n').replace(/\s+$/, '');
    if (currentTitle !== null) {
      sections.push({ title: currentTitle, text: body });
    } else if (body.trim()) {
      sections.push({ title: null, text: body });
    }
    currentLines = [];
  };

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('### ')) {
      flush();
      currentTitle = trimmed.replace(/^###\s*/, '');
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  });
  flush();
  return sections;
}

export interface SectionBlock {
  /** ブロックの原文（Markdown + LaTeX） */
  text: string;
  /** セクション見出し行そのもののブロック（ミス記録の対象にしない） */
  isHeading: boolean;
}

type BlockKind = 'para' | 'list' | 'quote' | 'math';

function blockKindOfLine(trimmed: string): BlockKind {
  if (trimmed.startsWith('>')) return 'quote';
  if (/^([・•●]|\d+[.)、]|[-\u2212]\s|\*\s)/.test(trimmed)) return 'list';
  return 'para';
}

/**
 * セクション本文を「段落」単位のブロックに分ける（選択式ミス記録用）。
 * KaTeX 描画済み HTML の自由なテキスト選択はスマホで不安定なため、
 * 段落単位で選べるようにするための分割。規則:
 * - 見出し行（先頭の「### 」）は単独ブロック（isHeading）
 * - $$ ... $$ の別行立て数式は、途中に空行があっても1ブロック
 * - 引用（> ）・箇条書きは、連続する行を1ブロック
 * - それ以外の文章は、空行で区切られた連続行を1ブロック
 */
export function splitSectionBlocks(sectionText: string): SectionBlock[] {
  const lines = (sectionText || '').split('\n');
  const blocks: SectionBlock[] = [];
  let cur: string[] = [];
  let curKind: BlockKind | null = null;
  let inMath = false;

  const flush = () => {
    const text = cur.join('\n').replace(/\s+$/, '');
    if (text.trim()) blocks.push({ text, isHeading: false });
    cur = [];
    curKind = null;
  };

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (idx === 0 && trimmed.startsWith('### ')) {
      blocks.push({ text: line.replace(/\s+$/, ''), isHeading: true });
      return;
    }
    if (inMath) {
      cur.push(line);
      if (trimmed.includes('$$')) {
        inMath = false;
        flush();
      }
      return;
    }
    if (!trimmed) {
      flush();
      return;
    }
    if (trimmed.startsWith('$$')) {
      flush();
      cur = [line];
      curKind = 'math';
      // 1行で閉じている $$ ... $$ はその場で完結
      if (trimmed.length > 2 && trimmed.slice(2).includes('$$')) {
        flush();
      } else {
        inMath = true;
      }
      return;
    }
    const kind = blockKindOfLine(trimmed);
    if (curKind !== null && kind !== curKind) flush();
    curKind = kind;
    cur.push(line);
  });
  flush();
  return blocks;
}
