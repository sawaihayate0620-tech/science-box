/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 * 
 * Helper functions to compose and extract Solution Theme slots to/from Free Markdown text.
 * Allows users to paste AI-generated or copied Markdown and parse into slots,
 * or toggle between structured input and free-form markdown editing.
 */

export interface SolutionThemeSlots {
  questionOverview: string;
  algorithmFlow: string;
  typeBranches: string;
  pointAndTraps: string;
}

/**
 * Composes slots into clean, human-readable Markdown with clear headers
 */
export function composeSolutionMarkdown(slots: SolutionThemeSlots): string {
  const parts: string[] = [];

  if (slots.questionOverview.trim()) {
    parts.push(`### 📝 典型的な問題文・式の形\n${slots.questionOverview.trim()}`);
  }

  if (slots.algorithmFlow.trim()) {
    parts.push(`### 💎 解法定石・ステップ手順（アルゴリズム）\n${slots.algorithmFlow.trim()}`);
  }

  if (slots.typeBranches.trim()) {
    parts.push(`### 🌿 出題タイプの分岐・場合分け\n${slots.typeBranches.trim()}`);
  }

  if (slots.pointAndTraps.trim()) {
    parts.push(`### ⚠️ 答案の減点防止チェック・落とし穴\n${slots.pointAndTraps.trim()}`);
  }

  return parts.join('\n\n');
}

/**
 * Extracts individual slots from Markdown text (flexible regex matching Japanese terms/headers)
 */
export function extractSolutionFromMarkdown(text: string): SolutionThemeSlots {
  if (!text || !text.trim()) {
    return {
      questionOverview: '',
      algorithmFlow: '',
      typeBranches: '',
      pointAndTraps: '',
    };
  }

  // Check for explicit headers like ### 📝 典型的な問題文, ### 💎 解法定石・ステップ手順, etc.
  const overviewMatch = text.match(/(?:^|\n)#{1,4}\s*(?:📝|1\.)?\s*(?:典型的な問題文|問題文|問題概要|式の形|典型例)[^\n]*\n([\s\S]*?)(?=(?:\n#{1,4}\s*|$))/i);
  const algoMatch = text.match(/(?:^|\n)#{1,4}\s*(?:💎|2\.)?\s*(?:解法定石|ステップ手順|アルゴリズム|解法手順|定石|解法|手順)[^\n]*\n([\s\S]*?)(?=(?:\n#{1,4}\s*|$))/i);
  const branchMatch = text.match(/(?:^|\n)#{1,4}\s*(?:🌿|3\.)?\s*(?:出題タイプの分岐|タイプ分岐|場合分け|分岐|タイプ)[^\n]*\n([\s\S]*?)(?=(?:\n#{1,4}\s*|$))/i);
  const trapMatch = text.match(/(?:^|\n)#{1,4}\s*(?:⚠️|4\.)?\s*(?:答案の減点防止チェック|減点防止|落とし穴|注意点|ミス|注意)[^\n]*\n([\s\S]*?)(?=(?:\n#{1,4}\s*|$))/i);

  if (overviewMatch || algoMatch || branchMatch || trapMatch) {
    return {
      questionOverview: overviewMatch ? overviewMatch[1].trim() : '',
      algorithmFlow: algoMatch ? algoMatch[1].trim() : '',
      typeBranches: branchMatch ? branchMatch[1].trim() : '',
      pointAndTraps: trapMatch ? trapMatch[1].trim() : '',
    };
  }

  // If no standard headers found, treat the entire pasted text as the main algorithm flow
  return {
    questionOverview: '',
    algorithmFlow: text.trim(),
    typeBranches: '',
    pointAndTraps: '',
  };
}
