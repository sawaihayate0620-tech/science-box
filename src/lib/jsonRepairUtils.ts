/**
 * Robust JSON Preprocessor & Repair Utility
 * Resilient against:
 * - JS variable assignments (const TRIGGER_CARDS = [...], var data = {...})
 * - Unquoted object keys ({ TRIGGER: "...", action: "..." })
 * - Single-quoted strings ({ 'trigger': '...' })
 * - Trailing commas ({ "a": 1, })
 * - Markdown fences (```json ... ```)
 * - Leading/trailing conversational text
 */
export function repairAndParseJson(rawInput: string): any {
  if (!rawInput || !rawInput.trim()) {
    throw new Error('入力データが空です。');
  }

  let text = rawInput.replace(/^\uFEFF/, '').trim();

  // 1. Fast Path: standard JSON.parse
  try {
    return JSON.parse(text);
  } catch {
    // Continue to repair pipeline
  }

  // 2. Strip Markdown code fences
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (codeBlockMatch) {
    text = codeBlockMatch[1].trim();
    try {
      return JSON.parse(text);
    } catch {
      // Continue
    }
  } else if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    try {
      return JSON.parse(text);
    } catch {
      // Continue
    }
  }

  // 3. Remove JavaScript variable declarations
  // e.g. const TRIGGER_CARDS = [...]; or export const data = {...};
  text = text
    .replace(/^(?:export\s+)?(?:const|let|var)\s+[a-zA-Z0-9_$]+\s*=\s*/, '')
    .replace(/;\s*$/, '')
    .trim();

  try {
    return JSON.parse(text);
  } catch {
    // Continue
  }

  // 4. Remove standalone label prefix before JSON object/array
  // e.g. TRIGGER: [{ ... }] or triggerCards: [...]
  text = text.replace(/^[a-zA-Z0-9_$]+\s*:\s*(?=[{\[])/, '').trim();

  try {
    return JSON.parse(text);
  } catch {
    // Continue
  }

  // 5. Extract outermost JSON structure if surrounded by other text
  const firstBrace = text.indexOf('{');
  const firstBracket = text.indexOf('[');
  let startIndex = -1;
  let endIndex = -1;

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIndex = firstBrace;
    endIndex = text.lastIndexOf('}');
  } else if (firstBracket !== -1) {
    startIndex = firstBracket;
    endIndex = text.lastIndexOf(']');
  }

  if (startIndex !== -1 && endIndex !== -1 && endIndex > startIndex) {
    const extracted = text.substring(startIndex, endIndex + 1);
    try {
      return JSON.parse(extracted);
    } catch {
      text = extracted;
    }
  }

  // 6. Relaxed normalization:
  // a) Replace single quotes with double quotes
  let relaxed = text.replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_m, p1) => {
    return '"' + p1.replace(/"/g, '\\"') + '"';
  });

  // b) Quote unquoted object keys (e.g. { TRIGGER: "...", action: 123 })
  relaxed = relaxed.replace(/([{,]\s*)([a-zA-Z0-9_$]+)\s*:/g, '$1"$2":');

  // c) Remove trailing commas
  relaxed = relaxed.replace(/,\s*([}\]])/g, '$1');

  try {
    return JSON.parse(relaxed);
  } catch {
    // Continue
  }

  // 7. Handle unquoted word identifiers (e.g. {"trigger": TRIGGER} or [TRIGGER, ACTION])
  // Quote bare uppercase words that look like identifiers:
  const relaxedIdent = relaxed.replace(/:\s*([A-Z0-9_]{2,})\b(?=\s*[,}\]])/g, ':"$1"');
  try {
    return JSON.parse(relaxedIdent);
  } catch (finalErr: any) {
    throw finalErr;
  }
}
