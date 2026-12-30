import { splitAnalysisSections } from './analysisSections';
import { cleanSnippetText } from './problemUtils';
import { normalizeForAnchor } from './sideMemos';

/**
 * 解説の中の検索（v241〜）。
 * 1つの問題の6章解説の中で言葉を探し、章名と抜粋の一覧を出すための当たり判定。
 *
 * 当たり判定は原文（Markdown＋LaTeX）に対して、付箋メモの位置特定と同じ
 * 正規化（normalizeForAnchor: 記号・空白を落として文字と数字だけ比べる）で行う。
 * そのため数式の中の言葉（sin、alpha 等）も当たり、抜粋は cleanSnippetText で
 * 読める形（α、≤、→ 等）にして生のLaTeX記号を出さない。
 * 検索語の側に読める形の記号（α、≤、→ 等）が入っていたら、原文の
 * コマンド名（alpha、le、to 等）へ戻してから当てる。
 *
 * 一覧をタップした時の移動は、ここで返す quoteText＋前後の文脈を
 * 付箋メモの「位置へ」と同じ位置特定（findAnchorRange）に渡して行う。
 */
export interface ExplanationSearchMatch {
  /** 章の番号（splitAnalysisSections の添字） */
  sectionIndex: number;
  /** 章の名前。冒頭ブロックは空文字 */
  sectionTitle: string;
  /** 抜粋（読める形）。一致部分だけ分けて返し、表示側でハイライトする */
  snippetBefore: string;
  snippetMatch: string;
  snippetAfter: string;
  /** 数式を保った抜粋（原文）。一覧では問題文プレビューと同じKaTeX表示で出す（v242） */
  snippetRaw: string;
  /** 位置特定に渡す原文の引用（一致箇所を含む前後の文） */
  quoteText: string;
  anchorBefore: string;
  anchorAfter: string;
}

/** 読める形の記号 → 原文のコマンド名（cleanSnippetText の逆向き） */
const READABLE_SYMBOL_TO_TEX: Record<string, string> = {
  '…': 'cdots', '→': 'to', '←': 'leftarrow',
  '≤': 'le', '≥': 'ge', '≠': 'ne',
  '∞': 'infty', '×': 'times', '・': 'cdot', '±': 'pm', '≈': 'approx', '≡': 'equiv',
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'θ': 'theta', 'λ': 'lambda',
  'μ': 'mu', 'π': 'pi', 'σ': 'sigma', 'φ': 'phi', 'ω': 'omega',
  'Δ': 'Delta', 'Σ': 'Sigma', 'Ω': 'Omega',
  '∈': 'in', '∉': 'notin', '⊂': 'subset', '⊃': 'supset', '∪': 'cup', '∩': 'cap',
  '∠': 'angle', '⊥': 'perp', '∥': 'parallel', '△': 'triangle', '√': 'sqrt',
  '∫': 'int', '∂': 'partial', '∀': 'forall', '∃': 'exists',
};

/** 検索語を、原文の正規化テキストに当てる形へ変える */
export function normalizeExplanationQuery(query: string): string {
  const expanded = Array.from(query || '')
    .map((ch) => READABLE_SYMBOL_TO_TEX[ch] ?? ch)
    .join('');
  return normalizeForAnchor(expanded);
}

/**
 * 原文を正規化し、正規化後の各文字が原文のどこから来たか（添字）も返す。
 * normalizeForAnchor は1文字ごとに「残る／落ちる」が決まるので対応が取れる。
 */
function normalizeWithMap(raw: string): { normalized: string; map: number[] } {
  let normalized = '';
  const map: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const n = normalizeForAnchor(raw[i]);
    if (!n) continue;
    // 正規化で複数文字になることは無い想定だが、なっても同じ原文位置に紐づける
    for (let j = 0; j < n.length; j++) map.push(i);
    normalized += n;
  }
  return { normalized, map };
}

/** 一致箇所を含む文の範囲（原文の添字）。文の区切り「。」と改行で切る */
function sentenceRange(raw: string, start: number, end: number): { start: number; end: number } {
  let s = start;
  while (s > 0 && !'。\n'.includes(raw[s - 1]) && start - s < 120) s--;
  let e = end;
  while (e < raw.length && !'。\n'.includes(raw[e]) && e - end < 160) e++;
  if (e < raw.length && raw[e] === '。') e++;
  return { start: s, end: e };
}

const DEFAULT_LIMIT = 100;

export function findExplanationMatches(
  text: string,
  query: string,
  limit: number = DEFAULT_LIMIT
): ExplanationSearchMatch[] {
  const needle = normalizeExplanationQuery(query);
  if (!text || !needle) return [];
  const sections = splitAnalysisSections(text);
  const matches: ExplanationSearchMatch[] = [];

  for (let sectionIndex = 0; sectionIndex < sections.length; sectionIndex++) {
    const section = sections[sectionIndex];
    const raw = section.text;
    const { normalized, map } = normalizeWithMap(raw);
    let from = 0;
    while (matches.length < limit) {
      const hit = normalized.indexOf(needle, from);
      if (hit < 0) break;
      from = hit + Math.max(1, needle.length);
      const rawStart = map[hit];
      const rawEnd = map[hit + needle.length - 1] + 1;

      // 抜粋は一致箇所の前後を長く取り、読める形にして一致部分を分ける
      const ctxStart = Math.max(0, rawStart - 70);
      const ctxEnd = Math.min(raw.length, rawEnd + 110);
      const snippet = cleanSnippetText(raw.slice(ctxStart, ctxEnd));
      const matchedReadable = cleanSnippetText(raw.slice(rawStart, rawEnd));
      const queryReadable = cleanSnippetText(query.trim());
      let snippetBefore = snippet;
      let snippetMatch = '';
      let snippetAfter = '';
      const candidates = [matchedReadable, queryReadable].filter(
        (c, i, arr) => c && arr.indexOf(c) === i
      );
      for (const cand of candidates) {
        const idx = snippet.toLowerCase().indexOf(cand.toLowerCase());
        if (idx >= 0) {
          snippetBefore = (ctxStart > 0 ? '…' : '') + snippet.slice(0, idx);
          snippetMatch = snippet.slice(idx, idx + cand.length);
          snippetAfter = snippet.slice(idx + cand.length) + (ctxEnd < raw.length ? '…' : '');
          break;
        }
      }
      if (!snippetMatch) {
        snippetBefore = (ctxStart > 0 ? '…' : '') + snippet + (ctxEnd < raw.length ? '…' : '');
      }

      // 数式を保った抜粋。別行立てはインラインに畳み、数式の途中で切らない
      let rawCtxStart = ctxStart;
      let rawCtxEnd = ctxEnd;
      const dollarsBefore = (raw.slice(0, rawCtxStart).match(/\$/g) || []).length;
      if (dollarsBefore % 2 === 1) {
        const open = raw.lastIndexOf('$', rawCtxStart - 1);
        if (open >= 0) rawCtxStart = open;
      }
      const dollarsIn = (raw.slice(rawCtxStart, rawCtxEnd).match(/\$/g) || []).length;
      if (dollarsIn % 2 === 1) {
        const close = raw.indexOf('$', rawCtxEnd);
        rawCtxEnd = close === -1 ? raw.length : close + 1;
      }
      let snippetRaw = raw
        .slice(rawCtxStart, rawCtxEnd)
        .replace(/\$\$([\s\S]*?)\$\$/g, (_m, f) => `$${f.replace(/\s+/g, ' ').trim()}$`)
        .replace(/^\s*#{1,6}\s+/gm, '')
        .replace(/^\s*>\s*/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (rawCtxStart > 0) snippetRaw = '…' + snippetRaw;
      if (rawCtxEnd < raw.length) snippetRaw = snippetRaw + '…';

      const sentence = sentenceRange(raw, rawStart, rawEnd);
      matches.push({
        sectionIndex,
        sectionTitle: section.title ?? '',
        snippetBefore,
        snippetMatch,
        snippetAfter,
        snippetRaw,
        quoteText: raw.slice(sentence.start, sentence.end).trim(),
        anchorBefore: raw.slice(Math.max(0, sentence.start - 80), sentence.start),
        anchorAfter: raw.slice(sentence.end, sentence.end + 80),
      });
    }
    if (matches.length >= limit) break;
  }
  return matches;
}
