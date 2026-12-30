/**
 * Utility functions for parsing and serializing field tags
 */

export function parseProblemFields(fieldVal?: string | null): string[] {
  if (!fieldVal) return ['その他'];
  const trimmed = fieldVal.trim();
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const filtered = parsed.filter(t => typeof t === 'string' && t.trim().length > 0);
        return filtered.length > 0 ? filtered : ['その他'];
      }
    } catch (e) {
      // Fallback
    }
  }
  // Try comma splitting (Japanese comma 、/，, half-width comma ,, or newline)
  // CRITICAL: NEVER split on '・' (nakaguro) or '/' - tags like '最大・最小', '軌跡・領域', '極限・微積分' must be preserved as single tags
  const splitted = trimmed.split(/[,，、\r\n]+/)
    .map(t => t.trim())
    .filter(t => t.length > 0);
  return splitted.length > 0 ? splitted : ['その他'];
}

export function serializeProblemFields(tags: string[]): string {
  // Ensure we save a JSON serialized array string
  return JSON.stringify(tags.filter(t => t.trim().length > 0));
}

/**
 * Extracts up to 3 tags safely from a TriggerCard
 */
export function getTriggerCardTags(card?: { category?: string; categories?: string[] } | null): string[] {
  if (!card) return ['その他'];
  if (Array.isArray(card.categories) && card.categories.length > 0) {
    const valid = card.categories.filter((t) => typeof t === 'string' && t.trim().length > 0);
    if (valid.length > 0) return valid.slice(0, 3);
  }
  if (card.category) {
    const parsed = parseProblemFields(card.category);
    if (parsed.length > 0) return parsed.slice(0, 3);
  }
  return ['その他'];
}
