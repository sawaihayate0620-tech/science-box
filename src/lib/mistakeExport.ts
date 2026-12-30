import type { MathProblem } from '../types';
import { MISTAKE_DROPPED_LAYER_LABELS, MISTAKE_KIND_LABELS, subjectMistakeCategoryDef, type MistakeRecord } from './mistakeRecords';
import {
  groupSelectedMistakesByProblem,
  selectedMistakeSectionLabel,
  type SelectedMistake,
} from './selectedMistakes';
import { userDoubtQuestions, type ShelfEntry } from './mistakeShelf';
import { parseProblemFields } from './tagUtils';
import { extractEffectiveProblemText } from './problemUtils';

/**
 * 外部AI分析のための材料書き出し（深さB）。
 *
 * アプリは分析をしない。ユーザーの記録（選んだ段落＋コメント、
 * 質問した内容、実戦ミス記録）と問題文を、指示文とセットで1つのテキストに
 * まとめ、外部AIに渡せる形にするのが役割。
 * 気づきメモは材料に入れない（2026-11-21 ユーザー決定：棚の条件からも外した）。
 * 質問は「疑問」だけを含める。別解リクエストや自分の別解検証は
 * 「分からなかった」証拠ではないので、材料に入れるとノイズになる。
 * 突破口は含めない（ユーザーの明示）。質問へのAIの回答も含めない
 * （材料は「ユーザーが何を間違えたか」であって「何を教わったか」ではない）。
 *
 * 返答は2部構成で返させる。第2部「判定用パターン」は、後半フェーズの
 * 内部AI判定で機械的にパースして使うため、1パターン = 次の固定形式:
 *
 * 【パターン】
 * 状況：（そのパターンが起きる問題・場面を短く）
 * 条件：（引き金になる条件や式の形を短く）
 * ミスの形：（そのときユーザーがどう間違えるかを短く）
 */

export const MISTAKE_ANALYSIS_INSTRUCTION = `【お願い：ミスの分析】
以下は、私が理科の問題を解いて間違えたときの記録を集めたものです。
各問題には、問題文と、私が「ここで間違えた」と選んだ解説の段落（引用）と自分のコメント、私が外部AIに質問した内容、実戦（模試・過去問）でのミス記録が載っています。

これらを読んで、私のミスについて分析してください。

■分析してほしいこと
・私は何を間違えるのか（ミスの種類や傾向）
・どういう状況や条件でミスをするのか（問題文の条件の形、式の形、解法のどの段階で起きるかなど。「化学が苦手」のような科目単位ではなく、もっと具体的な状況・条件で書いてください）

■返答の形式（必ず2部構成で返してください）
第1部「分析」：人間向けの分析を、文章と箇条書きで書いてください。
第2部「判定用パターン」：第1部の分析から、他の問題にも当てはまるミスのパターンを抜き出し、次の形式で1パターンにつき1ブロックずつ書いてください。第2部にはパターンのブロック以外を書かないでください。

【パターン】
状況：（そのパターンが起きる問題・場面を短く）
条件：（引き金になる条件や式の形を短く）
ミスの形：（そのとき私がどう間違えるかを短く）`;

/** 1問分の材料ブロックを作る */
function buildProblemMaterial(
  problem: MathProblem,
  selected: SelectedMistake[],
  imported: MistakeRecord[],
  index: number
): string {
  const lines: string[] = [];
  lines.push(`【問題${index + 1}】`);
  lines.push(`タイトル：${problem.title || '（タイトルなし）'}`);
  if (problem.university) lines.push(`出典：${problem.university}`);
  const fields = parseProblemFields(problem.field);
  if (fields.length > 0) lines.push(`分野：${fields.join('、')}`);
  const problemText = extractEffectiveProblemText(problem) || problem.problemText || '';
  lines.push('問題文：');
  lines.push(problemText.trim() || '（問題文なし）');

  if (selected.length > 0) {
    lines.push('');
    lines.push('ミス記録（解説から選んだ「ここで間違えた」段落）：');
    const ordered = [...selected].sort(
      (a, b) => a.sectionIndex - b.sectionIndex || (a.createdAt < b.createdAt ? -1 : 1)
    );
    for (const m of ordered) {
      lines.push(`・セクション「${selectedMistakeSectionLabel(m)}」から`);
      lines.push(m.quoteText);
      if (m.comment && m.comment.trim()) {
        lines.push(`自分のコメント：${m.comment.trim()}`);
      }
    }
  }

  const questions = userDoubtQuestions(problem);
  if (questions.length > 0) {
    lines.push('');
    lines.push('質問した内容：');
    for (const q of questions) lines.push(`・${q.text}`);
  }

  if (imported.length > 0) {
    lines.push('');
    lines.push('実戦ミス記録：');
    for (const r of imported) {
      const parts = [`種類：${MISTAKE_KIND_LABELS[r.kind]}`];
      if (r.subjectCategory) {
        parts.push(`科目別分類：${r.subject || subjectMistakeCategoryDef(r.subjectCategory)?.subject}・${subjectMistakeCategoryDef(r.subjectCategory)?.label}`);
      }
      if (r.droppedLayer) parts.push(`落ちた層：${MISTAKE_DROPPED_LAYER_LABELS[r.droppedLayer]}`);
      if (r.whatWrong) parts.push(`間違えたこと：${r.whatWrong}`);
      if (r.shouldHave) parts.push(`本当は：${r.shouldHave}`);
      if (r.relatedSignals.length > 0) parts.push(`合図：${r.relatedSignals.join('、')}`);
      lines.push(`・${parts.join('／')}`);
    }
  }

  return lines.join('\n');
}

export interface MistakeAnalysisExport {
  text: string;
  problemCount: number;
  charCount: number;
}

/**
 * 指示文＋材料の書き出しテキストを作る。
 * entries は棚の並び（記録の新しい順）のまま材料の順序になる。
 */
export function buildMistakeAnalysisExport(
  entries: ShelfEntry[],
  selectedMistakes: SelectedMistake[],
  mistakeRecords: MistakeRecord[]
): MistakeAnalysisExport {
  const selectedByProblem = groupSelectedMistakesByProblem(selectedMistakes || []);
  const importedByProblem = new Map<string, MistakeRecord[]>();
  for (const r of mistakeRecords || []) {
    if (!r.problemId) continue;
    const arr = importedByProblem.get(r.problemId);
    if (arr) arr.push(r);
    else importedByProblem.set(r.problemId, [r]);
  }
  const blocks = (entries || []).map((e, i) =>
    buildProblemMaterial(
      e.problem,
      selectedByProblem.get(e.problem.id) || [],
      importedByProblem.get(e.problem.id) || [],
      i
    )
  );
  const text = [MISTAKE_ANALYSIS_INSTRUCTION, '', '■分析材料', '', blocks.join('\n\n')].join('\n');
  return { text, problemCount: (entries || []).length, charCount: text.length };
}
