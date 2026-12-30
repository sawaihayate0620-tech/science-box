/**
 * 経験則ノート一覧カードの本文プレビュー（v282 UI整理 段階3）。
 */
/**
 * v282（UI整理 段階3）: 一覧カードに出す本文プレビュー。
 * 見出し・箇条書き記号・強調記号を外した素の文を、先頭からつないで返す。
 * 数式は $...$ のまま（短い印として読める）。本文が無ければ空文字。
 */
export function crossNoteCardPreview(content?: string | null): string {
  if (!content) return '';
  const lines: string[] = [];
  let inFence = false;
  for (const raw of content.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) { inFence = !inFence; continue; }
    if (inFence || !line) continue;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) continue;
    const cleaned = line
      .replace(/^#{1,6}\s*/, '')
      .replace(/^>\s*/, '')
      .replace(/^[-*+]\s+(\[[ xX]\]\s*)?/, '')
      .replace(/^\d+[.)]\s*/, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .trim();
    if (cleaned) lines.push(cleaned);
    if (lines.join(' ').length >= 180) break;
  }
  return lines.join(' ').slice(0, 180);
}

