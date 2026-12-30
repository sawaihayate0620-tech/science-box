/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MathProblem, FilePayload, CrossProblemNote, SolutionTheme, MasteryStatus } from '../types';
import { extractEffectiveProblemText, extractEffectiveBreakthroughPoint } from './problemUtils';
import { parseProblemFields, serializeProblemFields } from './tagUtils';

export interface ExtractedPrinciple {
  problemId: string;
  problemTitle: string;
  university: string;
  field: string;
  problemText: string;
  problemFile?: FilePayload;
  principlesText: string;
  breakthroughText: string;
  insightMemo?: string;
  insightMemoFile?: FilePayload | null;
  createdAt: string;
  isWeak: boolean;
  /** 学習ステータス（未挑戦／出来なかった／できた）。カード上で切り替えるために持つ */
  masteryStatus?: MasteryStatus;
}

export interface IfThenSlots {
  trigger: string;
  action: string;
  pitfall: string;
}

/**
 * Extracts If-Then components from Section 6 / analysisResult
 */
export function extractIfThenFromText(text: string): IfThenSlots {
  if (!text || !text.trim()) {
    return { trigger: '', action: '', pitfall: '' };
  }

  // Check for explicit headers (e.g. ### 🎯 トリガー, ### 💎 初手・鉄則, ### ⚠️ 悪手)
  const triggerMatch = text.match(/###\s*(?:🎯|1\.)?\s*トリガー[^\n]*\n([\s\S]*?)(?=(?:\n###|$))/i);
  const actionMatch = text.match(/###\s*(?:💎|2\.)?\s*(?:読み始め|初手|鉄則|アクション|定石)[^\n]*\n([\s\S]*?)(?=(?:\n###|$))/i);
  const pitfallMatch = text.match(/###\s*(?:⚠️|3\.)?\s*(?:悪手|落とし穴|注意点)[^\n]*\n([\s\S]*?)(?=(?:\n###|$))/i);

  if (triggerMatch || actionMatch || pitfallMatch) {
    return {
      trigger: triggerMatch ? triggerMatch[1].trim() : '',
      action: actionMatch ? actionMatch[1].trim() : '',
      pitfall: pitfallMatch ? pitfallMatch[1].trim() : '',
    };
  }

  // Check for bullet lines with arrow: ・「...」を見たら → ... or If-Then pattern
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const triggerLines: string[] = [];
  const actionLines: string[] = [];
  const pitfallLines: string[] = [];

  for (const line of lines) {
    if (line.includes('→') || line.includes('⇒') || line.includes('->') || line.includes('【状況') || line.includes('【トリガー')) {
      const parts = line.split(/[→⇒]|->/);
      if (parts.length >= 2) {
        triggerLines.push(parts[0].replace(/^[・\-\*\s]+/, '').replace(/【[^】]*】/g, '').trim());
        actionLines.push(parts.slice(1).join('→').replace(/【[^】]*】/g, '').trim());
        continue;
      }
    }
    if (line.includes('悪手') || line.includes('落とし穴') || line.includes('泥沼') || line.includes('自滅') || line.includes('減点')) {
      pitfallLines.push(line.replace(/^[・\-\*\s]+/, '').trim());
    } else if (line.includes('初手') || line.includes('定石') || line.includes('鉄則') || line.includes('まず')) {
      actionLines.push(line.replace(/^[・\-\*\s]+/, '').trim());
    } else if (line.includes('見たら') || line.includes('とき') || line.includes('場合') || line.includes('条件')) {
      triggerLines.push(line.replace(/^[・\-\*\s]+/, '').trim());
    } else {
      actionLines.push(line);
    }
  }

  if (actionLines.length === 0 && text.trim()) {
    actionLines.push(text.trim());
  }

  return {
    trigger: triggerLines.join('\n'),
    action: actionLines.join('\n'),
    pitfall: pitfallLines.join('\n'),
  };
}

/**
 * Composes 3 slots into standard formatted Markdown for cross notes
 */
export function composeIfThenMarkdown(slots: IfThenSlots): string {
  const parts: string[] = [];
  if (slots.trigger.trim()) {
    parts.push(`### 🎯 トリガー（もし〜なら）\n${slots.trigger.trim()}`);
  }
  if (slots.action.trim()) {
    parts.push(`### 💎 読み始め・手順（まず〜せよ）\n${slots.action.trim()}`);
  }
  if (slots.pitfall.trim()) {
    parts.push(`### ⚠️ 悪手・落とし穴\n${slots.pitfall.trim()}`);
  }
  return parts.join('\n\n');
}

/**
 * Automatically creates an If-Then CrossProblemNote from a MathProblem's Section 6
 */
export function createIfThenNoteFromProblem(prob: MathProblem): CrossProblemNote {
  const analysis = prob.analysisResult || '';

  // Look for Section 6 in analysisResult
  const sec6Regex = /###\s*(?:💎\s*)?(?:6[\.|\s]|抽象化|メタ解法|大原則|一生モノ|解法ルール)[^\n]*\n([\s\S]*?)(?=(?:\n###|\n---|$))/i;
  const match = analysis.match(sec6Regex);

  let rawSection6 = '';
  if (match && match[1] && match[1].trim()) {
    rawSection6 = match[1].trim();
  } else {
    // Fallback to Breakthrough point or extracted principles
    const extracted = extractPrinciplesFromProblem(prob);
    rawSection6 = extracted.principlesText || extracted.breakthroughText || '問題の解説から導かれる定石・解法パターン。';
  }

  // Parse into structured If-Then slots
  const slots = extractIfThenFromText(rawSection6);

  // If slots are sparse, populate trigger from problem title/condition and action from rawSection6
  if (!slots.trigger && prob.title) {
    slots.trigger = `${prob.university ? `【${prob.university}】` : ''}${prob.title}の条件設定を見たとき`;
  }
  if (!slots.action && rawSection6) {
    slots.action = rawSection6;
  }

  const composedContent = composeIfThenMarkdown(slots) || rawSection6;

  // Title for the note
  const noteTitle = `【${prob.university ? `${prob.university} ` : ''}${prob.title || '問題'}】の解法鉄則`;

  const tags = parseProblemFields(prob.field).slice(0, 3);

  return {
    id: `cross_note_ifthen_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: noteTitle,
    content: composedContent,
    category: serializeProblemFields(tags),
    categories: tags,
    attachedFile: null,
    relatedProblemIds: [prob.id],
    chatHistory: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Creates a SolutionTheme item from problem explanation Section 6 / breakthrough
 */
export function createSolutionThemeFromProblem(prob: MathProblem): SolutionTheme {
  const note = createIfThenNoteFromProblem(prob);
  return {
    id: `solution_theme_ifthen_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    title: note.title,
    themeTitle: note.title,
    content: note.content,
    category: note.category,
    categories: note.categories,
    attachedFile: null,
    relatedProblemIds: [prob.id],
    chatHistory: [],
    isPinned: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

// In-memory cache to prevent re-parsing regex on every tab switch
const extractedPrinciplesCache = new Map<string, { cacheKey: string; result: ExtractedPrinciple }>();

/**
 * Parses analysisResult to extract the Principles / Techniques section (大原則・テクニック)
 * and Breakthrough points (突破口ポイント).
 */
export function extractPrinciplesFromProblem(prob: MathProblem): ExtractedPrinciple {
  const cacheKey = `${prob.id}_${prob.createdAt}_${prob.analysisResult?.length || 0}_${prob.breakthroughPoint?.length || 0}_${prob.insightMemo?.length || 0}_${prob.isWeak ? '1' : '0'}_${prob.masteryStatus || ''}_${prob.university}_${prob.field}_${prob.title}`;
  
  const cached = extractedPrinciplesCache.get(prob.id);
  if (cached && cached.cacheKey === cacheKey) {
    return cached.result;
  }

  const analysis = prob.analysisResult || '';
  const problemStatement = extractEffectiveProblemText(prob);
  
  // 1. Extract Principles / Techniques Section (### 💎, ### 6., ### 大原則, etc.)
  let principles = '';
  
  // Try pattern for Section 6 / 大原則 / テクニック / 鉄則
  const principlesRegex = /###\s*(?:💎|6\.|[0-9]+\.)?\s*【?[^#\n]*(?:大原則|テクニック|鉄則|他でも使える|定石|解法のポイント)[^#\n]*】?\n([\s\S]*?)(?=(?:\n###|\n---|$))/i;
  const principlesMatch = analysis.match(principlesRegex);
  
  if (principlesMatch && principlesMatch[1] && principlesMatch[1].trim().length > 0) {
    principles = principlesMatch[1].trim();
  }

  // 2. Extract Breakthrough Point Section (### 💡, ### 2., ### 突破口, etc.)
  const breakthrough = extractEffectiveBreakthroughPoint(prob);

  // Fallback: If no dedicated principles section found, use breakthrough or memo
  if (!principles) {
    if (breakthrough) {
      principles = breakthrough;
    } else if (prob.insightMemo) {
      principles = prob.insightMemo;
    } else if (analysis) {
      principles = '問題の解説から導かれる定石・解法パターン。';
    } else {
      principles = '（解説生成待ち）';
    }
  }

  const result: ExtractedPrinciple = {
    problemId: prob.id,
    problemTitle: prob.title || '無題の問題',
    university: prob.university || '出典未登録',
    field: prob.field || 'その他',
    problemText: problemStatement,
    problemFile: null,
    principlesText: principles,
    breakthroughText: breakthrough,
    insightMemo: prob.insightMemo,
    insightMemoFile: null,
    createdAt: prob.createdAt,
    isWeak: !!prob.isWeak,
    masteryStatus: prob.masteryStatus,
  };

  extractedPrinciplesCache.set(prob.id, { cacheKey, result });
  return result;
}

