/**
 * ミス記録から解説の該当箇所への目印（v417）と、解説から保管庫への入口。
 *
 * 目印は「章見出し＋解説本文の正確な引用」。解説が上書きされても
 * 引用で探し直せるよう、章番号ではなく引用を正にする。
 * 引用が消えていたら章見出し、それも無ければ not-found を返し、
 * 画面側は「該当箇所が見つかりませんでした」と明示する
 * （黙って先頭を開いて成功したふりをしない）。
 */
import { splitAnalysisSections } from './analysisSections';
import type { CorrectionRecord } from '../types';

export interface ExplanationAnchor {
  explanationSectionTitle?: string;
  explanationQuote?: string;
}

export function hasExplanationAnchor(note: ExplanationAnchor | null | undefined): boolean {
  return Boolean(note?.explanationQuote?.trim() || note?.explanationSectionTitle?.trim());
}

/** 空白・Markdown記号の揺れを吸収して照合するための正規化 */
export function normalizeAnchorText(s: string): string {
  return (s || '')
    .replace(/[\s　]+/g, '')
    .replace(/[*_`#>]/g, '')
    .toLowerCase();
}

export interface AnchorResolution {
  status: 'quote' | 'section' | 'not-found';
  /** splitAnalysisSections の添字。not-found は -1 */
  sectionIndex: number;
}

export function resolveExplanationAnchor(
  analysisText: string,
  anchor: ExplanationAnchor
): AnchorResolution {
  const sections = splitAnalysisSections(analysisText || '');
  const quote = normalizeAnchorText(anchor.explanationQuote || '');
  if (quote) {
    const idx = sections.findIndex((s) => normalizeAnchorText(s.text).includes(quote));
    if (idx >= 0) return { status: 'quote', sectionIndex: idx };
  }
  const title = normalizeAnchorText(anchor.explanationSectionTitle || '');
  if (title) {
    const idx = sections.findIndex(
      (s) => s.title !== null && normalizeAnchorText(s.title) === title
    );
    if (idx >= 0) return { status: 'section', sectionIndex: idx };
    // 見出しの表記が少し変わった場合の保険（部分一致）
    const loose = sections.findIndex(
      (s) =>
        s.title !== null &&
        (normalizeAnchorText(s.title).includes(title) ||
          title.includes(normalizeAnchorText(s.title)))
    );
    if (loose >= 0) return { status: 'section', sectionIndex: loose };
  }
  return { status: 'not-found', sectionIndex: -1 };
}

// ---- 解説から保管庫の添削へ ----

export interface VaultEntry {
  recordId: string;
  kind: CorrectionRecord['kind'];
  /** 「メモ演習 11/22」のような一覧表示 */
  label: string;
  createdAt: string;
}

const VAULT_KIND_LABELS: Record<CorrectionRecord['kind'], string> = {
  'memo-exercise': '設計図演習',
  'exam-set': '本番セット',
  single: '単問',
};

/** その問題を含む保管庫記録を新しい順に。無ければ空（ボタン自体を出さない） */
export function vaultEntriesForProblem(
  records: CorrectionRecord[],
  problemId: string
): VaultEntry[] {
  return (records || [])
    .filter((r) => r.problemIds?.includes(problemId))
    .slice()
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
    .map((r) => {
      const d = new Date(r.createdAt);
      const date = Number.isNaN(d.getTime())
        ? ''
        : ` ${d.getMonth() + 1}/${d.getDate()}`;
      return {
        recordId: r.id,
        kind: r.kind,
        label: `${VAULT_KIND_LABELS[r.kind] || r.kind}${date}`,
        createdAt: r.createdAt,
      };
    });
}

export type VaultJumpDecision =
  | { type: 'none' }
  | { type: 'direct'; entry: VaultEntry }
  | { type: 'choose'; entries: VaultEntry[] };

export function decideVaultJump(entries: VaultEntry[]): VaultJumpDecision {
  if (entries.length === 0) return { type: 'none' };
  if (entries.length === 1) return { type: 'direct', entry: entries[0] };
  return { type: 'choose', entries };
}
