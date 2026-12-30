import { MathProblem } from '../types';
import { serializeProblemFields } from './tagUtils';

export function parseProblemsFromMarkdownDocument(mdText: string): MathProblem[] {
  if (!mdText || !mdText.trim()) return [];

  // Check if text is actually a Markdown problem document
  if (!mdText.includes('## 📝 問題文') && !mdText.includes('#') && !mdText.includes('## 📘')) {
    return [];
  }

  const problems: MathProblem[] = [];

  // Split either by <!-- PROBLEM_START_... --> or by top-level # headings
  let rawSections: string[] = [];
  if (mdText.includes('<!-- PROBLEM_START_')) {
    rawSections = mdText.split(/<!-- PROBLEM_START_\d+ -->/).filter(s => s.trim().length > 0);
  } else {
    // Split by `\n# ` (main problem titles)
    const splitByH1 = mdText.split(/\n(?=# )/);
    if (splitByH1.length > 1) {
      rawSections = splitByH1;
    } else {
      rawSections = [mdText];
    }
  }

  for (const sec of rawSections) {
    const trimmed = sec.trim();
    if (!trimmed || trimmed.startsWith('> 出力日時') || trimmed.startsWith('## 📑 収録問題一覧')) continue;

    // Check for title
    const titleMatch = trimmed.match(/^#\s+([^\n]+)/m);
    const title = titleMatch ? titleMatch[1].replace(/^[\[【][^\]】]*[\]】]\s*/, '').trim() : 'インポートした問題';

    // University
    const univMatch = trimmed.match(/-\s*\*\*大学・出典\*\*:\s*([^\n]+)/i) || trimmed.match(/^[#\s]*[\[【]([^\]】]+)[\]】]/);
    const university = univMatch ? univMatch[1].replace('未設定', '').trim() : '';

    // Tags
    const tagsMatch = trimmed.match(/-\s*\*\*分野・タグ\*\*:\s*([^\n]+)/i);
    const rawTags = tagsMatch 
      ? tagsMatch[1].split(/[,、]/).map(t => t.trim()).filter(t => t && t !== '未設定')
      : ['その他'];
    const field = serializeProblemFields(rawTags.length > 0 ? rawTags : ['その他']);

    // Problem Text
    const probMatch = trimmed.match(/##\s*📝\s*問題文[^\n]*\n([\s\S]*?)(?=(?:\n##|$))/i);
    const problemText = probMatch ? probMatch[1].replace('（問題文なし）', '').trim() : '';

    // Breakthrough Point
    const breakMatch = trimmed.match(/##\s*💡\s*(?:思考の突破口|初手)[^\n]*\n([\s\S]*?)(?=(?:\n##|$))/i);
    const breakthroughPoint = breakMatch ? breakMatch[1].trim() : '';

    // Analysis Result
    const analysisMatch = trimmed.match(/##\s*📘\s*(?:本質的アプローチ|詳細解説|解説)[^\n]*\n([\s\S]*?)(?=(?:\n##\s*✍️|\n##\s*💬|\n---|$))/i);
    const analysisResult = analysisMatch ? analysisMatch[1].trim() : (trimmed || '解説なし');

    // Insight Memo
    const memoMatch = trimmed.match(/##\s*✍️\s*(?:気づき|復習メモ)[^\n]*\n([\s\S]*?)(?=(?:\n##|$))/i);
    const insightMemo = memoMatch ? memoMatch[1].trim() : '';

    if (problemText || analysisResult) {
      const now = new Date().toISOString();
      problems.push({
        id: `imported-md-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`,
        title: title || '問題',
        university,
        field,
        problemText: problemText || '（テキスト問題）',
        problemFile: null,
        analysisResult: analysisResult || '',
        breakthroughPoint,
        insightMemo,
        chatHistory: [],
        createdAt: now,
        isWeak: trimmed.includes('要復習・苦手問題') || trimmed.includes('⚡'),
      });
    }
  }

  return problems;
}
