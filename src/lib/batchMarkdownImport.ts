/**
 * Markdown一括取り込みのパース（v238 で MarkdownExplanationImportModal から切り出し）。
 * 解説の取り込み箱（muse_patrol.json の explanationInbox）でも同じパーサを使うため、
 * 画面部品から切り離して lib に置く。挙動は移行前と同一。
 */
import { ProblemFolder } from '../types';
import {
  extractEffectiveProblemText,
  extractEffectiveBreakthroughPoint,
  extractEffectiveStrategyAndBreakthrough,
  extractEffectiveMetaSolutionRule
} from './problemUtils';

export interface BatchImportItem {
  id: string;
  fileName: string;
  rawContent: string;
  charCount: number;
  cleanedBody: string;
  hasFrontmatter: boolean;
  problemTitle: string;
  source: string;
  originalSource: string;
  folderIds: string[];
  folderName: string;
  originalFolder: string;
  tags: string[];
  originalTags: string[];
  problemText: string;
  breakthroughPoint: string;
  strategyAndBreakthrough: string;
  metaSolutionRule: string;
  warnings: string[];
  error: string | null;
  isDuplicate: boolean;
  isValid: boolean;
  // Problem text duplicate detection
  isTextDuplicate: boolean;
  textDuplicateType?: 'library' | 'batch' | 'none';
  textDuplicateMatches?: string[];
  textDuplicateUserAction?: 'skip' | 'import' | 'update';
  textDuplicateProblemId?: string;
  // Pre-registration edit tracking
  initialProblemTitle?: string;
  initialSource?: string;
  initialFolderIds?: string[];
  initialFolderName?: string;
  initialTags?: string[];
}

/**
 * Checks whether a batch import item's editable fields (title, source, folder, tags)
 * have been modified from their initial parsed values.
 */
export function isBatchItemEdited(item: BatchImportItem): boolean {
  if (item.problemTitle !== (item.initialProblemTitle ?? '')) return true;
  if (item.source !== (item.initialSource ?? '')) return true;
  const initFolderIds = item.initialFolderIds ?? [];
  if (item.folderIds.length !== initFolderIds.length) return true;
  if (!item.folderIds.every((id) => initFolderIds.includes(id))) return true;
  const initTags = item.initialTags ?? [];
  if (item.tags.length !== initTags.length) return true;
  if (!item.tags.every((t) => initTags.includes(t))) return true;
  return false;
}

/**
 * Normalizes problem text for duplicate detection by stripping all whitespace characters:
 * spaces, tabs, newlines, full-width spaces ([\s\u3000]).
 */
export function normalizeProblemText(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/[\s\u3000]/g, '');
}

/**
 * Parses a single Markdown file for AI Batch Import.
 * Strictly adheres to specifications:
 * 1. Frontmatter enclosed in --- at top is parsed and completely stripped from body.
 * 2. problem -> title (fallback to filename without extension if empty/missing).
 * 3. source -> exact match against availableSources. If unmatched, leave blank + warning "出典未一致". NEVER create new source.
 * 4. folder -> exact match against folders. If unmatched, leave empty + warning "フォルダ未一致". NEVER create new folder.
 * 5. tags -> comma-separated exact match against tags, max 3. Non-matching ignored + warning "不明タグあり". NEVER create new tags.
 * 6. If no frontmatter -> problem = filename without ext, classifications blank, warning "フロントマターなし".
 * 7. charCount = rawContent.length. If 0 -> error "空ファイル（0文字）", excluded from registration.
 * 8. Duplicate detection -> 2nd+ occurrence of same problem title is marked "重複除外" and excluded from registration.
 */
export function parseBatchMarkdownFile(
  rawContent: string,
  fileName: string,
  availableSources: string[],
  availableFolders: ProblemFolder[],
  availableTags: string[],
  seenTitles: Set<string>
): BatchImportItem {
  const id = `batch_item_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const charCount = (rawContent || '').length;
  const fallbackTitle = fileName.replace(/\.(md|markdown|txt)$/i, '').trim() || '（無題）';

  if (charCount === 0 || !rawContent.trim()) {
    return {
      id,
      fileName,
      rawContent: rawContent || '',
      charCount: 0,
      cleanedBody: '',
      hasFrontmatter: false,
      problemTitle: fallbackTitle,
      source: '',
      originalSource: '',
      folderIds: [],
      folderName: '',
      originalFolder: '',
      tags: [],
      originalTags: [],
      problemText: '',
      breakthroughPoint: '',
      strategyAndBreakthrough: '',
      metaSolutionRule: '',
      warnings: [],
      error: '空ファイル（0文字）のため登録対象から除外されます',
      isDuplicate: false,
      isValid: false,
      isTextDuplicate: false,
      textDuplicateType: 'none',
      textDuplicateMatches: [],
      textDuplicateUserAction: 'skip',
      initialProblemTitle: fallbackTitle,
      initialSource: '',
      initialFolderIds: [],
      initialFolderName: '',
      initialTags: [],
    };
  }

  // Frontmatter regex: top of file enclosed in ---
  const frontmatterMatch = rawContent.match(/^\s*---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);
  const hasFrontmatter = Boolean(frontmatterMatch);
  const rawBody = frontmatterMatch
    ? rawContent.replace(/^\s*---\s*\r?\n[\s\S]*?\r?\n---\s*(?:\r?\n|$)/, '').trim()
    : rawContent.trim();
  const cleanedBody = cleanPastedMarkdown(rawBody);

  let rawProblem = '';
  let rawSource = '';
  let rawFolder = '';
  let rawTags = '';

  if (frontmatterMatch) {
    const yaml = frontmatterMatch[1];
    const lines = yaml.split('\n');
    for (const line of lines) {
      const kvMatch = line.match(/^([a-zA-Z0-9_\u4e00-\u9fa5\u3040-\u309f\u30a0-\u30ff]+)\s*[:：]\s*(.*)$/);
      if (kvMatch) {
        const key = kvMatch[1].trim().toLowerCase();
        const val = kvMatch[2].trim().replace(/^['"](.*)['"]$/, '$1');
        if (['problem', 'title', '問題', '問題名', 'タイトル', '題名'].includes(key)) {
          rawProblem = val;
        } else if (['source', 'university', '出典', '大学名', '大学', '出題校', 'exam'].includes(key)) {
          rawSource = val;
        } else if (['folder', 'folders', 'フォルダ', '保存先フォルダ'].includes(key)) {
          rawFolder = val;
        } else if (['tags', 'tag', 'fields', 'field', '分野', '単元', 'タグ', 'カテゴリー'].includes(key)) {
          rawTags = val;
        }
      }
    }
  }

  const problemTitle = (rawProblem && rawProblem.trim()) || fallbackTitle;
  const warnings: string[] = [];

  if (!hasFrontmatter) {
    warnings.push('フロントマターなし（ファイル名を問題名に適用）');
  }

  // Duplicate detection in batch
  const normalizedTitle = problemTitle.trim().toLowerCase();
  const isDuplicate = seenTitles.has(normalizedTitle);
  if (isDuplicate) {
    warnings.push('重複除外（同名問題が前に存在するためスキップ）');
  } else {
    seenTitles.add(normalizedTitle);
  }

  // Source matching (EXACT match only)
  let matchedSource = '';
  if (rawSource && rawSource.trim()) {
    const trimmed = rawSource.trim();
    if (availableSources.includes(trimmed)) {
      matchedSource = trimmed;
    } else {
      warnings.push(`出典未一致（「${trimmed}」）`);
    }
  }

  // Folder matching (EXACT match only by folder name)
  let matchedFolderIds: string[] = [];
  let matchedFolderName = '';
  if (rawFolder && rawFolder.trim()) {
    const trimmed = rawFolder.trim();
    const foundFolder = availableFolders.find((f) => f.name.trim() === trimmed);
    if (foundFolder) {
      matchedFolderIds = [foundFolder.id];
      matchedFolderName = foundFolder.name;
    } else {
      warnings.push(`フォルダ未一致（「${trimmed}」）`);
    }
  }

  // Tags matching (EXACT match only, max 3)
  const matchedTags: string[] = [];
  const rawTagList = rawTags
    ? rawTags.split(/[,，、\r\n]+/).map((s) => s.trim()).filter(Boolean)
    : [];
  let hasUnknownTag = false;
  for (const t of rawTagList) {
    if (availableTags.includes(t)) {
      if (!matchedTags.includes(t) && matchedTags.length < 3) {
        matchedTags.push(t);
      }
    } else {
      hasUnknownTag = true;
    }
  }
  if (hasUnknownTag) {
    warnings.push('不明タグあり（登録外タグは除外）');
  }

  // Section 1 Problem statement extraction
  const extractedProblemText = extractEffectiveProblemText({ analysisResult: cleanedBody });
  const problemText = (extractedProblemText && extractedProblemText.trim())
    ? extractedProblemText.trim()
    : problemTitle;

  // Auxiliary structured points
  const breakthroughPoint = extractEffectiveBreakthroughPoint({ analysisResult: cleanedBody }) || '';
  const strategyAndBreakthrough = extractEffectiveStrategyAndBreakthrough({ analysisResult: cleanedBody }) || '';
  const metaSolutionRule = extractEffectiveMetaSolutionRule({ analysisResult: cleanedBody }) || '';

  const isValid = !isDuplicate && charCount > 0;

  return {
    id,
    fileName,
    rawContent,
    charCount,
    cleanedBody,
    hasFrontmatter,
    problemTitle,
    source: matchedSource,
    originalSource: rawSource,
    folderIds: matchedFolderIds,
    folderName: matchedFolderName,
    originalFolder: rawFolder,
    tags: matchedTags,
    originalTags: rawTagList,
    problemText,
    breakthroughPoint,
    strategyAndBreakthrough,
    metaSolutionRule,
    warnings,
    error: null,
    isDuplicate,
    isValid,
    isTextDuplicate: false,
    textDuplicateType: 'none',
    textDuplicateMatches: [],
    textDuplicateUserAction: 'skip',
    initialProblemTitle: problemTitle,
    initialSource: matchedSource,
    initialFolderIds: matchedFolderIds,
    initialFolderName: matchedFolderName,
    initialTags: matchedTags,
  };
}

/**
 * Strips outer markdown code fences (```markdown ... ``` or ``` ... ```) if the whole text is enclosed.
 */
export function cleanPastedMarkdown(raw: string): string {
  if (!raw) return '';
  let text = raw.trim();

  // Strip wrapping code fence if the user copied raw code block
  if (/^```(?:markdown|md|txt)?\s*\n/i.test(text) && /\n```\s*$/i.test(text)) {
    text = text.replace(/^```(?:markdown|md|txt)?\s*\n/i, '').replace(/\n```\s*$/i, '');
  }

  return text.trim();
}

