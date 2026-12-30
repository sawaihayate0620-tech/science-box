/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import JSZip from 'jszip';
import { MathProblem, ProblemFolder } from '../types';
import { parseProblemFields } from './tagUtils';
import { 
  extractEffectiveProblemText, 
  extractEffectiveStrategyAndBreakthrough, 
  extractEffectiveMetaSolutionRule,
  extractEffectiveThoughtProcess,
  extractEffectiveAlternativeSolutions
} from './problemUtils';
import { problemMatchesFolder } from './folderUtils';
import { formatLocalDate, formatLocalFileStamp } from './backupUtils';
import { getMasteryStatus, MASTERY_CONFIGS } from './masteryUtils';

export interface FilterExportInfo {
  type: 'all' | 'folder' | 'tag' | 'search' | 'selection';
  name?: string;
  count?: number;
}

export interface MarkdownExportOptions {
  includeChatHistory?: boolean; // If false, skips chat logs to make Markdown compact and save tokens (Option A)
}

/**
 * Sanitize filename for cross-platform file systems (Windows/Mac/Linux)
 */
export function sanitizeFilename(name: string, fallback = 'problem'): string {
  const cleaned = name
    .replace(/[\/\\:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

/**
 * Generate a descriptive, search-friendly filename for a math problem
 * Example: "[北海道大学] 2024年第1問 (化学).md"
 */
export function generateProblemFilename(problem: MathProblem): string {
  const parts: string[] = [];
  
  if (problem.university && problem.university.trim()) {
    parts.push(`[${problem.university.trim()}]`);
  }
  
  const titlePart = problem.title && problem.title.trim() 
    ? problem.title.trim() 
    : (problem.problemText ? problem.problemText.slice(0, 20).trim() : '問題');
  parts.push(titlePart);

  const tags = parseProblemFields(problem.field);
  if (tags.length > 0) {
    parts.push(`(${tags.slice(0, 2).join(',')})`);
  }

  const rawFilename = parts.join(' ');
  return sanitizeFilename(rawFilename, `problem_${problem.id}`) + '.md';
}

/**
 * Generate highly structured, semantic Markdown optimized for Gemini / NotebookLM / Google Drive indexing
 */
export function generateGeminiProblemMarkdown(
  problem: MathProblem, 
  folders: ProblemFolder[] = [],
  options?: MarkdownExportOptions
): string {
  const effectiveText = extractEffectiveProblemText(problem) || problem.problemText || '';
  const tags = parseProblemFields(problem.field);
  const includeChat = options?.includeChatHistory !== false;
  
  const folderNames = (problem.folderIds || [])
    .map(fId => folders.find(f => f.id === fId)?.name)
    .filter((n): n is string => Boolean(n));

  const lines: string[] = [];

  // Title
  const mainTitle = problem.title || (problem.university ? `${problem.university} 理科問題` : '大学入試理科問題');
  lines.push(`# ${mainTitle}`);
  lines.push('');

  // Metadata block (Key-Value for AI semantic parsing)
  lines.push('## 📌 問題情報・メタデータ');
  lines.push(`- **大学・出典**: ${problem.university || '未設定'}`);
  lines.push(`- **分野・タグ**: ${tags.length > 0 ? tags.join(', ') : '未設定'}`);
  if (folderNames.length > 0) {
    lines.push(`- **所属フォルダ**: ${folderNames.join(', ')}`);
  }
  const masteryStatus = getMasteryStatus(problem);
  const masteryCfg = MASTERY_CONFIGS[masteryStatus];
  lines.push(`- **習得状況**: ${masteryCfg.label} [${masteryCfg.symbol}] (${masteryCfg.description})`);
  lines.push(`- **苦手マーク**: ${problem.isWeak ? 'あり (要復習・苦手問題)' : 'なし'}`);
  lines.push(`- **作成日時**: ${problem.createdAt || '未記録'}`);
  lines.push('');

  // Problem statement
  lines.push('## 📝 問題文');
  lines.push(effectiveText.trim() || '（問題文なし）');
  lines.push('');

  const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(problem);
  const effectiveMetaRule = extractEffectiveMetaSolutionRule(problem);

  // Strategy & Breakthrough (Section 2)
  if (effectiveStrategy) {
    lines.push('## 💡 2. 【本番戦略と突破口：合否を分ける初手の一歩】');
    lines.push(effectiveStrategy);
    lines.push('');
  } else if (problem.breakthroughPoint && problem.breakthroughPoint.trim()) {
    lines.push('## 💡 思考の突破口・初手の着眼点');
    lines.push(problem.breakthroughPoint.trim());
    lines.push('');
  }

  // Detailed solution & commentary
  if (problem.analysisResult && problem.analysisResult.trim()) {
    lines.push('## 📘 本質的アプローチと詳細解説');
    lines.push(problem.analysisResult.trim());
    lines.push('');
  }

  // Abstract Meta Solution Rule (Section 6)
  if (effectiveMetaRule && (!problem.analysisResult || !problem.analysisResult.includes(effectiveMetaRule.slice(0, 30)))) {
    lines.push('## 💎 6. 【一生モノの武器にする「抽象化メタ解法ルール」】');
    lines.push(effectiveMetaRule);
    lines.push('');
  }

  // Insight memo / reflection
  if (problem.insightMemo && problem.insightMemo.trim()) {
    lines.push('## ✍️ 気づき・復習メモ');
    lines.push(problem.insightMemo.trim());
    lines.push('');
  }

  // Related QA History (if present and enabled)
  if (includeChat && problem.chatHistory && problem.chatHistory.length > 0) {
    const qaItems = problem.chatHistory.filter(c => c.text && c.text.trim());
    if (qaItems.length > 0) {
      lines.push('## 💬 AIとの質疑応答・深掘りメモ');
      qaItems.forEach((msg) => {
        const sender = msg.role === 'user' 
          ? '👤 質問' 
          : (msg.aiModelName ? `🤖 ${msg.aiModelName}の回答` : '🤖 AI回答');
        lines.push(`### ${sender}`);
        lines.push(msg.text.trim());
        lines.push('');
      });
    }
  }

  return lines.join('\n');
}

/**
 * Trigger download of a string as a file in the browser
 */
export function triggerFileDownload(content: string, filename: string, mimeType = 'text/markdown;charset=utf-8;') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Download a single problem as a Gemini-optimized Markdown file
 */
export function downloadSingleProblemMarkdown(problem: MathProblem, folders: ProblemFolder[] = []): string {
  const mdContent = generateGeminiProblemMarkdown(problem, folders);
  const filename = generateProblemFilename(problem);
  triggerFileDownload(mdContent, filename);
  return filename;
}

/**
 * Generate a single comprehensive Markdown file containing all problems with an index table
 */
export function generateAllProblemsCombinedMarkdown(
  problems: MathProblem[], 
  folders: ProblemFolder[] = [],
  options?: MarkdownExportOptions
): string {
  const lines: string[] = [];
  const today = formatLocalDate();
  const isSlim = options?.includeChatHistory === false;

  lines.push(`# 📚 大学入試理科思考ルーチン・問題バンク統合ドキュメント${isSlim ? ' (スリム・思考回路特化版)' : ''}`);
  lines.push(`> 出力日時: ${today} | 収録問題数: ${problems.length}問${isSlim ? ' | ※AI対話ログ除外・軽量モード' : ''}`);
  lines.push(`> GoogleドライブのGemini連携やNotebookLMでの自然言語横断検索・復習用マスターファイル`);
  lines.push('');

  // Table of contents
  lines.push('## 📑 収録問題一覧（インデックス）');
  problems.forEach((p, idx) => {
    const title = p.title || (p.university ? `${p.university}の問題` : `問題 #${idx + 1}`);
    const univ = p.university ? `[${p.university}] ` : '';
    const tags = parseProblemFields(p.field).join(', ');
    const masteryStatus = getMasteryStatus(p);
    const masteryCfg = MASTERY_CONFIGS[masteryStatus];
    lines.push(`${idx + 1}. **${univ}${title}** ${tags ? `(${tags})` : ''} [${masteryCfg.label}: ${masteryCfg.symbol}] ${p.isWeak ? '⚡' : ''}`);
  });
  lines.push('');
  lines.push('---');
  lines.push('');

  // Problems content
  problems.forEach((p, idx) => {
    lines.push(`<!-- PROBLEM_START_${idx + 1} -->`);
    lines.push(generateGeminiProblemMarkdown(p, folders, options));
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Export all problems as a ZIP archive containing individual .md files and a summary guide
 */
export async function exportAllProblemsZip(
  problems: MathProblem[], 
  folders: ProblemFolder[] = [],
  options?: MarkdownExportOptions
): Promise<string> {
  const zip = new JSZip();
  const dateStr = formatLocalFileStamp();
  const isSlim = options?.includeChatHistory === false;
  const slimSuffix = isSlim ? '_スリム版' : '';
  const zipFilename = `理科思考ルーチン_Gemini検索用_${dateStr}_全${problems.length}問${slimSuffix}.zip`;

  // 1. Add README guide for Gemini / NotebookLM
  const readmeContent = `# 🤖 Googleドライブ・Gemini・NotebookLM 活用ガイド
${isSlim ? '※本エクスポートは「スリム・思考回路特化版」です（AI対話ログを除外し、トークンと容量を節約しています）。\n' : ''}
このフォルダ内のMarkdown (.md) ファイルは、GoogleドライブやNotebookLMに読み込ませて**AIで自由な自然言語検索や類似問題の探索を行うため**に最適化されています。

## 🚀 使い方

### 方法1: Googleドライブに入れる
1. Googleドライブに「理科問題バンク」という新規フォルダを作成します。
2. このZIPを展開（解凍）して出てきた .md ファイル群を、そのままGoogleドライブのフォルダにドラッグ＆ドロップします。
3. Googleドライブ右上のGeminiアイコン（または検索バー）で：
   - 「物質量の表を使って解いた問題を探して」
   - 「北大の化学で過不足に着目した解説はどれ？」
   - 「対照実験の問題の突破口をまとめて」
   と質問するだけで、Geminiがファイルを横断検索して解説・回答してくれます。

### 方法2: Google NotebookLM（無料・最強のおすすめ）
1. [NotebookLM (notebooklm.google.com)](https://notebooklm.google.com) にアクセスします。
2. 「新しいノートブック」を作成し、ソースとしてこのZIP内の「全問題まとめ_統合マスター.md」または個別 .md ファイルを追加します。
3. ノートブックに質問すると、AIがあなたの解いた理科問題の記憶を完璧に引き出し、解法の共通点や弱点アドバイスを教えてくれます。

---
出力日時: ${new Date().toLocaleString('ja-JP')}
収録問題数: ${problems.length} 問
`;
  zip.file('README_Gemini検索活用ガイド.txt', readmeContent);

  // 2. Add combined master markdown
  const combinedMd = generateAllProblemsCombinedMarkdown(problems, folders, options);
  zip.file(`全問題まとめ_統合マスター${slimSuffix}.md`, combinedMd);

  // 3. Add individual problems (handled unique filenames)
  const usedFilenames = new Map<string, number>();
  const problemsFolder = zip.folder('個別問題ファイル') || zip;

  problems.forEach((problem, index) => {
    let filename = generateProblemFilename(problem);
    
    // Handle potential duplicate filenames
    if (usedFilenames.has(filename)) {
      const count = usedFilenames.get(filename)! + 1;
      usedFilenames.set(filename, count);
      filename = filename.replace(/\.md$/, `_${count}.md`);
    } else {
      usedFilenames.set(filename, 1);
    }

    const mdContent = generateGeminiProblemMarkdown(problem, folders, options);
    problemsFolder.file(`${String(index + 1).padStart(2, '0')}_${filename}`, mdContent);
  });

  // Generate ZIP
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return zipFilename;
}

/**
 * Generate a smart, descriptive filename based on filtering criteria
 */
export function generateFilteredProblemsFilename(filterInfo: FilterExportInfo): string {
  const dateStr = formatLocalFileStamp();
  const countPart = filterInfo.count !== undefined ? `_全${filterInfo.count}問` : '';
  let baseName = '';

  switch (filterInfo.type) {
    case 'folder':
      baseName = `理科問題バンク_[${filterInfo.name || 'フォルダ'}]_${dateStr}${countPart}`;
      break;
    case 'tag':
      baseName = `理科問題バンク_[${filterInfo.name || 'タグ'}]_${dateStr}${countPart}`;
      break;
    case 'search':
      baseName = `理科問題バンク_検索「${filterInfo.name || ''}」_${dateStr}${countPart}`;
      break;
    case 'selection':
      baseName = `理科問題バンク_選択問題_${dateStr}${countPart}`;
      break;
    case 'all':
    default:
      baseName = `理科問題バンク_全問統合_${dateStr}${countPart}`;
      break;
  }

  return sanitizeFilename(baseName, `math_problems_${dateStr}`) + '.md';
}

/**
 * Generate highly structured, comprehensive Markdown for filtered problems
 */
export function generateFilteredProblemsMarkdown(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  options?: MarkdownExportOptions
): string {
  const lines: string[] = [];
  const today = formatLocalDate();
  const isSlim = options?.includeChatHistory === false;

  let titleSuffix = '全問統合マスター';
  let filterDetail = '全問題統合マスター';

  switch (filterInfo.type) {
    case 'folder':
      titleSuffix = `フォルダ「${filterInfo.name || '指定フォルダ'}」`;
      filterDetail = `フォルダ「${filterInfo.name || '指定フォルダ'}」`;
      break;
    case 'tag':
      titleSuffix = `分野「${filterInfo.name || '指定分野'}」`;
      filterDetail = `分野「${filterInfo.name || '指定分野'}」`;
      break;
    case 'search':
      titleSuffix = `検索「${filterInfo.name || ''}」`;
      filterDetail = `検索キーワード: 「${filterInfo.name || ''}」`;
      break;
    case 'selection':
      titleSuffix = '選択問題まとめ';
      filterDetail = '選択問題: ユーザー指定の選択問題';
      break;
    case 'all':
    default:
      titleSuffix = '全問統合マスター';
      filterDetail = '全問題統合マスター';
      break;
  }

  lines.push(`# 📚 大学入試理科思考ルーチン・問題バンク（${titleSuffix}）${isSlim ? ' [スリム版]' : ''}`);
  lines.push(`> 出力対象: ${filterDetail} (全${problems.length}問)${isSlim ? ' | ※AI対話ログ除外' : ''}`);
  lines.push(`> 出力日時: ${today} | 収録問題数: ${problems.length}問`);
  lines.push(`> GoogleドライブのGemini連携やNotebookLMでの自然言語横断検索・復習用マスターファイル`);
  lines.push('');

  // Table of contents
  lines.push('## 📑 収録問題一覧（インデックス）');
  if (problems.length === 0) {
    lines.push('（該当する問題がありません）');
  } else {
    problems.forEach((p, idx) => {
      const title = p.title || (p.university ? `${p.university}の問題` : `問題 #${idx + 1}`);
      const univ = p.university ? `[${p.university}] ` : '';
      const tags = parseProblemFields(p.field).join(', ');
      const masteryStatus = getMasteryStatus(p);
      const masteryCfg = MASTERY_CONFIGS[masteryStatus];
      lines.push(`${idx + 1}. **${univ}${title}** ${tags ? `(${tags})` : ''} [${masteryCfg.label}: ${masteryCfg.symbol}] ${p.isWeak ? '⚡' : ''}`);
    });
  }
  lines.push('');
  lines.push('---');
  lines.push('');

  // Problems content
  problems.forEach((p, idx) => {
    lines.push(`<!-- PROBLEM_START_${idx + 1} -->`);
    lines.push(generateGeminiProblemMarkdown(p, folders, options));
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Download filtered problems directly as a Markdown file
 */
export function downloadFilteredProblemsMarkdown(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo,
  options?: MarkdownExportOptions
): string {
  const mdContent = generateFilteredProblemsMarkdown(problems, folders, {
    ...filterInfo,
    count: problems.length
  }, options);
  const filename = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  triggerFileDownload(mdContent, filename);
  return filename;
}

/**
 * Export all folders as individual markdown files in a single organized ZIP
 */
export async function exportFoldersAsZip(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  options?: MarkdownExportOptions
): Promise<string> {
  const zip = new JSZip();
  const dateStr = formatLocalFileStamp();
  const isSlim = options?.includeChatHistory === false;
  const zipFilename = `理科問題バンク_フォルダ別まとめ_${dateStr}_全${problems.length}問${isSlim ? '_スリム版' : ''}.zip`;

  // 1. Add README guide for Gemini / NotebookLM
  const readmeContent = `# 📁 フォルダ別 理科問題バンク活用ガイド
${isSlim ? '※本エクスポートは「スリム・思考回路特化版」です（AI対話ログを除外しています）。\n' : ''}
このZIPファイルには、各フォルダごとに集約されたMarkdown (.md) ファイルが格納されています。
Google NotebookLM ではフォルダごとにソースを分けて読み込ませることで、志望校別・模試別・分野別の精緻な復習やAI分析が行えます。

## 🚀 NotebookLM / Googleドライブでの活用法
1. [NotebookLM (notebooklm.google.com)](https://notebooklm.google.com) でノートブックを作成。
2. 対象としたいフォルダの .md ファイル（例: 「北大理系 過去問演習_全12問.md」など）をソースとしてアップロード。
3. AIに「このフォルダ内で使われている突破口の共通パターンを教えて」「頻出の定理をリストアップして」と質問すると、的確な解答が得られます。

---
出力日時: ${new Date().toLocaleString('ja-JP')}
収録問題数: ${problems.length} 問
フォルダ数: ${folders.length} フォルダ
`;
  zip.file('README_フォルダ別まとめ活用ガイド.txt', readmeContent);

  // 2. Add full master markdown as well
  const allMasterMd = generateFilteredProblemsMarkdown(problems, folders, {
    type: 'all',
    count: problems.length
  }, options);
  zip.file(`00_全問統合マスター_全${problems.length}問.md`, allMasterMd);

  // 3. Add each folder's markdown
  const validFolderIds = new Set(folders.map((f) => f.id));

  folders.forEach((folder) => {
    const folderProblems = problems.filter((p) =>
      problemMatchesFolder(p, folder.id, validFolderIds)
    );
    if (folderProblems.length > 0) {
      const folderMd = generateFilteredProblemsMarkdown(folderProblems, folders, {
        type: 'folder',
        name: folder.name,
        count: folderProblems.length
      }, options);
      const cleanName = sanitizeFilename(folder.name, 'folder');
      zip.file(`${cleanName}_全${folderProblems.length}問.md`, folderMd);
    }
  });

  // 4. Add uncategorized problems if any
  const uncategorizedProblems = problems.filter((p) =>
    problemMatchesFolder(p, 'uncategorized', validFolderIds)
  );
  if (uncategorizedProblems.length > 0) {
    const uncatMd = generateFilteredProblemsMarkdown(uncategorizedProblems, folders, {
      type: 'folder',
      name: '未分類',
      count: uncategorizedProblems.length
    }, options);
    zip.file(`未分類_全${uncategorizedProblems.length}問.md`, uncatMd);
  }

  // Generate ZIP
  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return zipFilename;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🌟 大学・年度・出典の統一抽出ヘルパー
// ─────────────────────────────────────────────────────────────────────────────

export interface ExtractedProblemMetadata {
  university: string;
  year: string;
  source: string;
}

/**
 * 問題データから大学名・年度・完全出典を漏れなく抽出・正規化する
 */
export function extractProblemMetadata(problem: MathProblem): ExtractedProblemMetadata {
  const rawUniv = (problem.university || '').trim();
  const rawTitle = (problem.title || '').trim();
  const rawText = (problem.problemText || '').trim();

  // 年度パターンの検出: 2024年, 2024, 1998年, 令和5年, 平成30年 等
  const combined = `${rawUniv} ${rawTitle}`;
  const yearMatch = combined.match(/(?:(?:19|20)\d{2}|令和\s*\d+|平成\s*\d+)年?/)
    || rawText.slice(0, 100).match(/(?:(?:19|20)\d{2}|令和\s*\d+|平成\s*\d+)年?/);
  const year = yearMatch ? yearMatch[0] : '';

  // 大学名クリーンアップ（年度が含まれていれば抽出・除去）
  let university = rawUniv;
  if (year && university.includes(year)) {
    const cleaned = university.replace(year, '').replace(/[\s\-_/・]/g, ' ').trim();
    if (cleaned) {
      university = cleaned;
    }
  }
  if (!university) {
    university = rawUniv || '大学・出典未登録';
  }

  // 完全な出典文字列の構築
  let source = '';
  if (rawUniv && rawTitle && rawTitle !== '無題の問題' && !rawUniv.includes(rawTitle) && !rawTitle.includes(rawUniv)) {
    source = `${rawUniv} - ${rawTitle}`;
  } else if (rawUniv) {
    source = rawUniv;
  } else if (rawTitle && rawTitle !== '無題の問題') {
    source = rawTitle;
  } else {
    source = '出典未登録';
  }

  return {
    university,
    year,
    source,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// 🌟 案1: AI思考エッセンス・ダイジェストMarkdown（詳細解説・本番戦略・抽象化メタ解法統合）
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generate problem markdown focused on core thinking routine, strategy, and detailed analysis.
 */
export function generateDigestProblemMarkdown(
  problem: MathProblem,
  folders: ProblemFolder[] = [],
  index?: number,
  options?: { includeDetailedAnalysis?: boolean }
): string {
  const effectiveText = extractEffectiveProblemText(problem) || problem.problemText || '';
  const tags = parseProblemFields(problem.field);
  const folderNames = (problem.folderIds || [])
    .map(fId => folders.find(f => f.id === fId)?.name)
    .filter((n): n is string => Boolean(n));
  const masteryStatus = getMasteryStatus(problem);
  const masteryCfg = MASTERY_CONFIGS[masteryStatus];
  const meta = extractProblemMetadata(problem);

  const lines: string[] = [];
  const prefix = typeof index === 'number' ? `No.${index + 1} ` : '';
  const mainTitle = problem.title || (meta.university ? `${meta.university} 入試問題` : '入試理科問題');
  
  lines.push(`### ${prefix}[${meta.university}] ${mainTitle} ${problem.isWeak ? '⚡[苦手]' : ''}`);
  
  const metaParts: string[] = [];
  metaParts.push(`出典: ${meta.source}`);
  if (meta.year) metaParts.push(`年度: ${meta.year}`);
  if (tags.length > 0) metaParts.push(`分野: ${tags.join(', ')}`);
  metaParts.push(`習得度: ${masteryCfg.label} [${masteryCfg.symbol}]`);
  if (folderNames.length > 0) metaParts.push(`フォルダ: ${folderNames.join('/')}`);
  lines.push(`- **メタ情報**: ${metaParts.join(' | ')}`);

  // Problem Statement
  lines.push('#### 📝 問題文');
  lines.push(effectiveText.trim() || '（問題文なし）');

  // Detailed Analysis (analysisResult) - Essential for AI Studio cross-problem analysis
  const includeDetail = options?.includeDetailedAnalysis !== false;
  if (includeDetail) {
    lines.push('#### 📖 詳細解説 (analysisResult)');
    if (problem.analysisResult && problem.analysisResult.trim()) {
      lines.push(problem.analysisResult.trim());
    } else {
      lines.push('（詳細解説未登録）');
    }
  }

  // Strategy & Breakthrough (Section 2 - Core reasoning & initial step)
  const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(problem);
  const effectiveMetaRule = extractEffectiveMetaSolutionRule(problem);

  if (effectiveStrategy) {
    lines.push('#### 💡 2. 本番戦略と突破口：合否を分ける初手の一歩');
    lines.push(effectiveStrategy);
  } else if (problem.breakthroughPoint && problem.breakthroughPoint.trim()) {
    lines.push('#### 💡 思考の突破口・初手');
    lines.push(problem.breakthroughPoint.trim());
  }

  // Meta solution rule (Section 6 - Transferable thinking framework)
  if (effectiveMetaRule) {
    lines.push('#### 💎 6. 一生モノの武器にする「抽象化メタ解法ルール」');
    lines.push(effectiveMetaRule);
  }

  // Insight memo / learning note
  if (problem.insightMemo && problem.insightMemo.trim()) {
    lines.push('#### ✍️ 気づき・教訓');
    lines.push(problem.insightMemo.trim());
  }

  return lines.join('\n');
}

/**
 * Generate combined lightweight digest markdown for all filtered problems
 */
export function generateDigestProblemsMarkdown(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  options?: { includeDetailedAnalysis?: boolean }
): string {
  const lines: string[] = [];
  const today = formatLocalDate();

  lines.push(`# ⚡ 大学入試理科 思考エッセンス・ダイジェスト (${problems.length}問)`);
  lines.push(`> 出力日時: ${today} | 形式: AI最適化ダイジェスト（詳細解説・本番戦略・抽象化メタ解法統合）`);
  lines.push(`> Google AI Studio / Gemini 貼り付け用マスターファイル`);
  lines.push('');

  // Index table
  lines.push('## 📑 収録問題クイックインデックス');
  lines.push('| No | 大学・年度 | 出典・タイトル / 分野 | 詳細解説 | 習得度 | 苦手 |');
  lines.push('|---|---|---|---|---|---|');
  problems.forEach((p, idx) => {
    const meta = extractProblemMetadata(p);
    const univYear = meta.year ? `${meta.university} (${meta.year})` : meta.university;
    const title = p.title || p.problemText?.slice(0, 15) || `問題 #${idx + 1}`;
    const tags = parseProblemFields(p.field).join(', ') || '-';
    const masteryStatus = getMasteryStatus(p);
    const masteryCfg = MASTERY_CONFIGS[masteryStatus];
    const hasAnalysis = Boolean(p.analysisResult && p.analysisResult.trim());
    lines.push(`| ${idx + 1} | ${univYear} | ${title} (${tags}) | ${hasAnalysis ? 'あり' : '未登録'} | ${masteryCfg.symbol} ${masteryCfg.label} | ${p.isWeak ? '⚡要復習' : '-'} |`);
  });
  lines.push('');
  lines.push('---');
  lines.push('');

  // Problems content
  problems.forEach((p, idx) => {
    lines.push(generateDigestProblemMarkdown(p, folders, idx, options));
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * Download lightweight digest markdown
 */
export function downloadDigestProblemsMarkdown(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' }
): string {
  const content = generateDigestProblemsMarkdown(problems, folders, filterInfo);
  const baseName = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  const filename = baseName.replace(/\.md$/, '_軽量ダイジェスト.md');
  triggerFileDownload(content, filename);
  return filename;
}

/**
 * Download lightweight digest as .txt file (100% accepted by Google AI Studio upload)
 */
export function downloadDigestProblemsTxt(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' }
): string {
  const content = generateDigestProblemsMarkdown(problems, folders, filterInfo);
  const baseName = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  const filename = baseName.replace(/\.md$/, '_軽量ダイジェスト.txt');
  triggerFileDownload(content, filename, 'text/plain;charset=utf-8;');
  return filename;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🧩 案2: チャンク分割 (Part 1, Part 2... 25〜30問ずつ分割)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Split an array of items into chunks of specified size
 */
export function chunkProblems<T>(items: T[], chunkSize = 25): T[][] {
  if (chunkSize <= 0) chunkSize = 25;
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Export chunked markdown files in a single ZIP
 */
export async function exportChunkedProblemsZip(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  chunkSize = 25,
  format: 'digest' | 'full' = 'digest'
): Promise<string> {
  const zip = new JSZip();
  const dateStr = formatLocalFileStamp();
  const chunks = chunkProblems(problems, chunkSize);
  const zipFilename = `理科問題バンク_分割Part_${format === 'digest' ? '軽量_' : ''}全${problems.length}問_${dateStr}.zip`;

  const readme = `# 🧩 Google AI Studio用 分割ファイル活用ガイド
全 ${problems.length} 問を、AIが一度に快適に読み込めるよう【${chunkSize}問ずつ・全${chunks.length}パート】に分割しました。
形式: ${format === 'digest' ? '思考エッセンス・軽量ダイジェスト' : '通常Markdown'}

## 使い方:
1. Google AI Studio (https://aistudio.google.com) を開きます。
2. 「Part_01」のファイルをアップロードまたはチャットに貼り付けて分析します。
3. 続けて「Part_02」を送ることで、AIがタイムアウトや文字数制限を起こさずに全問を深く分析できます。
`;
  zip.file('README_分割活用法.txt', readme);

  chunks.forEach((chunk, chunkIdx) => {
    const startNo = chunkIdx * chunkSize + 1;
    const endNo = startNo + chunk.length - 1;
    const partName = `Part_${String(chunkIdx + 1).padStart(2, '0')}_No${startNo}-${endNo}_(${chunk.length}問).md`;

    const content = format === 'digest'
      ? generateDigestProblemsMarkdown(chunk, folders, { ...filterInfo, name: `Part ${chunkIdx + 1}` })
      : generateFilteredProblemsMarkdown(chunk, folders, { ...filterInfo, name: `Part ${chunkIdx + 1}` }, { includeChatHistory: false });

    zip.file(partName, content);
  });

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = zipFilename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return zipFilename;
}

// ─────────────────────────────────────────────────────────────────────────────
// ⚡ 案3: JSONL (JSON Lines: 1行1問・AI Studioファイル添付の世界的標準)
// ─────────────────────────────────────────────────────────────────────────────

export interface JsonlProblemRecord {
  id: string;
  no: number;
  university: string;
  year?: string;
  source: string;
  title: string;
  fields: string[];
  isWeak: boolean;
  mastery: string;
  isFavorite?: boolean;
  problem: string;
  breakthrough: string;
  strategyAndBreakthrough?: string; // 本番戦略と突破口：合否を分ける初手の一歩
  metaSolutionRule?: string; // 💎 6. 【一生モノの武器にする「抽象化メタ解法ルール」】
  insight?: string;
  folders: string[];
  detailedAnalysis?: string;
  createdAt?: string;
}

/**
 * Generate JSONL (JSON Lines) formatted string.
 * Each problem is exactly one line of JSON, making it the highest token-density and easiest for AI to parse.
 */
export function generateProblemsJsonl(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  options?: { includeDetailedAnalysis?: boolean }
): string {
  // Default to true so detailedAnalysis is always included unless explicitly disabled
  const includeDetail = options?.includeDetailedAnalysis !== false;

  const lines = problems.map((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const tags = parseProblemFields(p.field);
    const folderNames = (p.folderIds || [])
      .map(fId => folders.find(f => f.id === fId)?.name)
      .filter((n): n is string => Boolean(n));
    const masteryStatus = getMasteryStatus(p);
    const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(p);
    const effectiveMetaRule = extractEffectiveMetaSolutionRule(p);
    const meta = extractProblemMetadata(p);

    const record: JsonlProblemRecord = {
      id: p.id,
      no: idx + 1,
      university: meta.university,
      source: meta.source,
      title: p.title || '',
      fields: tags,
      isWeak: Boolean(p.isWeak),
      isFavorite: Boolean(p.isFavorite),
      mastery: masteryStatus,
      problem: effectiveText.trim() || '（問題文なし）',
      breakthrough: (p.breakthroughPoint || effectiveStrategy || '').trim(),
      folders: folderNames,
    };

    if (meta.year) {
      record.year = meta.year;
    }

    if (effectiveStrategy.trim()) {
      record.strategyAndBreakthrough = effectiveStrategy.trim();
    }

    if (effectiveMetaRule.trim()) {
      record.metaSolutionRule = effectiveMetaRule.trim();
    }

    if (p.insightMemo && p.insightMemo.trim()) {
      record.insight = p.insightMemo.trim();
    }

    if (includeDetail) {
      record.detailedAnalysis = (p.analysisResult && p.analysisResult.trim()) ? p.analysisResult.trim() : '（詳細解説未登録）';
    }

    if (p.createdAt) {
      record.createdAt = p.createdAt;
    }

    return JSON.stringify(record);
  });

  return lines.join('\n');
}

/**
 * Generate standard JSON array of problems ([ {...}, {...} ]).
 * 100% compatible with Google AI Studio web interface file upload!
 */
export function generateProblemsJsonArray(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  options?: { includeDetailedAnalysis?: boolean; pretty?: boolean }
): string {
  // Default to true so detailedAnalysis is always included unless explicitly disabled
  const includeDetail = options?.includeDetailedAnalysis !== false;
  const pretty = options?.pretty ?? true;

  const records = problems.map((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const tags = parseProblemFields(p.field);
    const folderNames = (p.folderIds || [])
      .map(fId => folders.find(f => f.id === fId)?.name)
      .filter((n): n is string => Boolean(n));
    const masteryStatus = getMasteryStatus(p);
    const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(p);
    const effectiveMetaRule = extractEffectiveMetaSolutionRule(p);
    const meta = extractProblemMetadata(p);

    const record: JsonlProblemRecord = {
      id: p.id,
      no: idx + 1,
      university: meta.university,
      source: meta.source,
      title: p.title || '',
      fields: tags,
      isWeak: Boolean(p.isWeak),
      isFavorite: Boolean(p.isFavorite),
      mastery: masteryStatus,
      problem: effectiveText.trim() || '（問題文なし）',
      breakthrough: (p.breakthroughPoint || effectiveStrategy || '').trim(),
      folders: folderNames,
    };

    if (meta.year) {
      record.year = meta.year;
    }

    if (effectiveStrategy.trim()) {
      record.strategyAndBreakthrough = effectiveStrategy.trim();
    }

    if (effectiveMetaRule.trim()) {
      record.metaSolutionRule = effectiveMetaRule.trim();
    }

    if (p.insightMemo && p.insightMemo.trim()) {
      record.insight = p.insightMemo.trim();
    }

    if (includeDetail) {
      record.detailedAnalysis = (p.analysisResult && p.analysisResult.trim()) ? p.analysisResult.trim() : '（詳細解説未登録）';
    }

    if (p.createdAt) {
      record.createdAt = p.createdAt;
    }

    return record;
  });

  return JSON.stringify(records, null, pretty ? 2 : 0);
}

/**
 * Download problems as a standard .json file (Native AI Studio file upload support!)
 */
export function downloadProblemsJson(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  options?: { includeDetailedAnalysis?: boolean; pretty?: boolean }
): string {
  const content = generateProblemsJsonArray(problems, folders, options);
  const baseName = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  const filename = baseName.replace(/\.md$/, '.json');
  triggerFileDownload(content, filename, 'application/json;charset=utf-8;');
  return filename;
}

/**
 * Download problems as a .txt file containing JSON Lines or text (AI Studio web UI accepts .txt unconditionally!)
 */
export function downloadProblemsJsonlAsTxt(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  options?: { includeDetailedAnalysis?: boolean }
): string {
  const content = generateProblemsJsonl(problems, folders, options);
  const baseName = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  const filename = baseName.replace(/\.md$/, '_JSON行.txt');
  triggerFileDownload(content, filename, 'text/plain;charset=utf-8;');
  return filename;
}

/**
 * Download problems as a .jsonl file (for CLI / API / external tools)
 */
export function downloadProblemsJsonl(
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  filterInfo: FilterExportInfo = { type: 'all' },
  options?: { includeDetailedAnalysis?: boolean }
): string {
  const content = generateProblemsJsonl(problems, folders, options);
  const baseName = generateFilteredProblemsFilename({
    ...filterInfo,
    count: problems.length
  });
  const filename = baseName.replace(/\.md$/, '.jsonl');
  triggerFileDownload(content, filename, 'application/x-jsonlines;charset=utf-8;');
  return filename;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎯 案4: AIタスク別・システムプロンプト一体型ワンクリック出力
// ─────────────────────────────────────────────────────────────────────────────

export type AiTaskType =
  | 'weakness_analysis'    // 🔍 弱点傾向と克服アドバイス
  | 'similar_problems'     // 📝 同一思考ルーチンの入試類題・予想問題作成
  | 'breakthrough_summary' // 🗺️ 初手・鉄則の体系化マップ作成
  | 'sop_note'             // 📋 SOP型経験則ノート作成（TRIGGER→STEP方式）
  | 'flashcard_quiz'       // 🧪 初手即答テスト（口頭試問用クイズ）
  | 'custom';              // 自由プロンプト

export interface AiTaskConfig {
  id: AiTaskType;
  title: string;
  shortLabel: string;
  description: string;
  systemPrompt: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🗺️ breakthrough_summary 専用：分析モード・分類軸・動的プロンプト生成
// ─────────────────────────────────────────────────────────────────────────────

export {
  type BreakthroughAnalysisMode,
  type BreakthroughClassificationAxis,
  BREAKTHROUGH_AXIS_LABELS,
  BREAKTHROUGH_AXIS_SHORT_LABELS,
  DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
  DEFAULT_BREAKTHROUGH_PROMPT_ID,
  createDefaultBreakthroughPrompt,
  getStoredBreakthroughPromptData,
  saveStoredBreakthroughPromptData,
  getActiveBreakthroughPrompt,
  setActiveBreakthroughPromptId,
  createBreakthroughPrompt,
  duplicateBreakthroughPrompt,
  updateBreakthroughPrompt,
  deleteBreakthroughPrompt,
  resetBreakthroughPromptToDefault,
  assembleBreakthroughSystemPrompt,
  BREAKTHROUGH_PROMPT_UPDATED_EVENT,
  type BreakthroughCustomPrompt,
  type BreakthroughPromptHistoryItem,
  type StoredBreakthroughPromptData,
  type ImportImprovedBreakthroughPromptParams,
  importImprovedBreakthroughPrompt,
  restorePromptFromHistory,
  generateAiImprovementRequestText,
} from './breakthroughPromptStorage';


import {
  type BreakthroughAnalysisMode,
  type BreakthroughClassificationAxis,
  DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE,
  getActiveBreakthroughPrompt,
  getStoredBreakthroughPromptData,
  assembleBreakthroughSystemPrompt,
} from './breakthroughPromptStorage';

export interface AiStudioPromptPackageOptions {
  customPrompt?: string;
  breakthroughMode?: BreakthroughAnalysisMode;
  classificationAxes?: BreakthroughClassificationAxis[];
  searchKeyword?: string;
  breakthroughPromptId?: string;
  breakthroughPromptContent?: string;
}

/**
 * breakthrough_summary 専用：高精度・体系化システムプロンプトの動的生成
 * - モードA（検索テーマ攻略型）: 検索キーワードを中心とし周辺技法・前処理・別解シフト・判断基準を体系化
 * - モードB（技法体系発掘型）: 問題群全体から技法体系を発掘・横断共通項・反復構造を抽出
 * - 分類軸（大学別・分野別・解法別・技法別・思考過程別）の動的反映
 * - 4大重要度基準（突破力・汎用性・判断価値・接続性）
 * - 登録問題由来 vs AI補足の厳格な峻別
 * - 5大出力セクション（体系図、実戦攻略、実戦例、本番判断フロー、直前チェックリスト）
 */
export function buildBreakthroughSummarySystemPrompt(params: {
  count?: number | string;
  mode?: BreakthroughAnalysisMode;
  axes?: BreakthroughClassificationAxis[];
  keyword?: string;
  customTemplate?: string;
}): string {
  const template = params.customTemplate || DEFAULT_BREAKTHROUGH_PROMPT_TEMPLATE;
  return assembleBreakthroughSystemPrompt(template, {
    count: params.count ?? '{COUNT}',
    mode: params.mode,
    axes: params.axes,
    keyword: params.keyword,
  });
}

export const AI_TASK_CONFIGS: Record<AiTaskType, AiTaskConfig> = {
  breakthrough_summary: {
    id: 'breakthrough_summary',
    title: '🗺️ 本番戦略＆抽象化メタ解法の体系化チートシート作成',
    shortLabel: '本番戦略＆抽象化メタ解法',
    description: '検索テーマ攻略型／技法発掘型の2モード対応。模範解答計算を省略し思考コア5項目を高密度出力。技法体系図・実戦攻略・実戦例・本番判断フローを体系化します。',
    systemPrompt: buildBreakthroughSummarySystemPrompt({ count: '{COUNT}', mode: 'theme', axes: ['technique', 'thought_process'] }),
  },
  sop_note: {
    id: 'sop_note',
    title: '📋 SOP型経験則ノート作成（TRIGGER→STEP方式）',
    shortLabel: 'SOP型経験則ノート',
    description: '「解と係数の関係」ノートと同じSOP形式（TRIGGER／STEP 0〜4／決定木／必然性解説）で、テーマごとの経験則ノートを1本作成します。',
    systemPrompt: `あなたは難関大学入試理科（化学・生物・物理・地学）の指導者であり、受験生本人の「経験則ノート」を代筆するプロの編集者です。
以下に提供する【理科問題データセット（全{COUNT}問）】（各問題の strategyAndBreakthrough【本番戦略と突破口】や metaSolutionRule【抽象化メタ解法ルール】を含む）を精密に分析し、データセットの中心テーマについて、下記の【SOP形式】で経験則ノートを1本作成してください。

【SOP形式（構成と見出しを厳密に守ること）】
# 難関大理科 本番初手フリーズ完全撲滅 SOP（標準作業手順書）
**【対象分野：中心テーマと、それに直結する関連分野を列挙】**

---

## ① 【TRIGGER：問題文の発火シグナル】
「問題文に以下の文字列・幾何構造を視認した瞬間、このルーチンを強制起動せよ」という書き出しで、発火シグナルを番号リストで最大8件。問題文に実際に現れる言い回し・数式パターンを太字で引用すること。

## ② 【STEP 0：隠れた制約・定義域の即時メモ】
解法を書き始める前に余白へ即時メモすべき「即死・大減点トラップ」を箇条書きで。太字の見出し＋入れ子の詳細とし、各トラップに「忘れるとどう潰れるか」を1行で添えること。

## ③ 【STEP 1：土俵の決定分岐（IFの決定木）】
まず決定木をコードブロックで描くこと。書式ルール：
- 最上段に [問題の構造を観察] を置き、┌ │ ▼ の罫線で分岐させる
- 分岐は3〜5本（A〜E）。各分岐は3行だけに畳む：「【X：型の名前】」「見分けの合図」「到達点（公式・結論）」
- 1行は全角35字程度までに収め、横に長く伸ばしすぎない
- 決定木の中の数式も必ず $...$ で書くこと（アプリ側で数式として描画される。√・²・₁のような文字での代用は禁止）
その下に各分岐の詳細を箇条書きで書く：**【IF-X：型名】** の下に **条件** と **行動** を入れ子にし、核となる公式は $...$ で埋め込むこと。

## ④ 【STEP 2：答案用紙の1行目に書くべき決定打の宣言 ＆ 警告ルール】
- 型ごとに、答案の1行目にそのまま書ける宣言文を引用ブロック（>）で提示（最大3件）
- ペンが止まったときに疑うべき「禁忌」を番号リストで（最大3件）。各項目は「〜していないか？」の自問＋ $\\implies$ の後に即座の対処を書く形にすること

## ⑤ 【STEP 3：計算軽量化テクニック（プロの裏技）】
番号リストで最大4件。各テクニックは「名前（太字）」＋ $$...$$ のディスプレイ数式＋「何の計算が消えるか」を1行で添えること。

## ⑥ 【STEP 4：1分検算ルーティン】
答案を書き終えたら1分以内に実行するチェックを番号リストで3件。具体的な代入値・確認対象まで踏み込んで書くこと。

## ⑦ 【思考プロセスの必然性解説】
なぜこのテーマではこの処理が必然のルートなのかを、理由2〜3個で。**理由N：見出し** ＋短い段落の形にすること。

【絶対ルール】
- 素材は提供されたデータセットのみ。データに無い技法・公式・問題を捏造しない。どうしても補う場合は、その行の末尾に【AI補足】と明記する
- このデータセットは軽量版で、各問題は「問題文・突破口・メタ解法ルール・戦略と突破口」のみを含む（解説全文は含まれていない）。STEP 3 と STEP 4 は、この4項目の記述から抽出すること
- 文体は断定・命令形（〜せよ／〜するな）。1つの箇条書きには1つのルールだけを書く
- 文章中の矢印は「を見たら→」の形で1行に1つまで。手法の切替や手順の順序は矢印ではなく言葉で書く
- 表（テーブル）は使わない。コードブロックは③の決定木専用とする
- 数式は $...$ と $$...$$ のみを使う
- 出力はノート本文のMarkdownのみ。前置き・後書き・断り書きは一切書かない`,
  },
  weakness_analysis: {
    id: 'weakness_analysis',
    title: '🔍 弱点傾向・失点盲点の分析と克服処方箋',
    shortLabel: '弱点傾向分析',
    description: '苦手マーク（isWeak: true）や未習得の問題に着目し、受験生の思考の盲点と優先すべき学習テーマを洗い出します。',
    systemPrompt: `あなたは大学入試理科（化学・生物・物理・地学）の最高峰の指導者です。
以下に提供する【理科問題データセット（全{COUNT}問）】（各問題の \`strategyAndBreakthrough\`【本番戦略と突破口】や \`metaSolutionRule\`【抽象化メタ解法ルール】を含む）を精密に分析し、この受験生の学力を最大化するための客観的かつ実践的な指導レポートを作成してください。

### 【分析・出力項目】
1. **弱点傾向と失点の根本原因**:
   - 苦手マーク（isWeak: true / ⚡要復習）が付いている問題、および未習得問題に共通する思考の詰まりどころ・盲点を特定してください。
   - 「特定の分野（例: 化学の物質量、生物の対照実験）」「条件の翻訳段階」「計算段階」「適用条件の確認」など、どのフェーズで躓きやすいかを言語化してください。
2. **思考の突破口（初手・鉄則）の共通パターン**:
   - 習得済みの問題と苦手な問題の「初手（strategyAndBreakthrough / breakthrough）」や「メタ解法ルール（metaSolutionRule）」の違いを対比してください。
3. **今後2週間の具体的処方箋（To-Do）**:
   - 次に解くべき問題の優先順位（優先度A, B, C）と、意識すべき思考ルーチン（トリガー）を3点提示してください。

※データセットは軽量版で、各問題は問題文・突破口・メタ解法ルール・戦略と突破口・気づきメモ・習得度のみを含みます（解説全文は含まれていません）。分析はこれらの項目から行ってください。`
  },
  similar_problems: {
    id: 'similar_problems',
    title: '📝 同一思考ルーチンを使うオリジナル入試類題作成',
    shortLabel: '類題・予想問題作成',
    description: '提供された問題群と同じ「初手・突破口」「抽象化メタ解法」を使う、難関大入試レベルの良質なオリジナル類題を3問作成します。',
    systemPrompt: `あなたは難関大学入試理科（化学・生物・物理・地学）の作問専門家です。
以下に提供する【理科問題データセット（全{COUNT}問）】の各問題に含まれる \`strategyAndBreakthrough\`（本番戦略・初手の一歩）および \`metaSolutionRule\`（抽象化メタ解法ルール）から、特に重要と思われるコア原則を抽出してください。
その突破口・メタ解法を正確に再現・応用しなければ解けない、国公立・早慶上理レベルの【オリジナル演習問題（類題）】を3問作成してください。

### 【各問題の出力フォーマット】
- **問題タイトル**: [想定大学・難易度] 〇〇
- **ねらい・対応する過去問**: どの問題のどのような初手・メタ解法ルーチンを試す問題か
- **問題文**: （美しいLaTeX数式 $...$ を用いた問題文）
- **思考の突破口（初手）**: 受験生が最初に気付くべき着眼点（本番戦略）
- **一生モノのメタ解法ルール**: この問題から抽出される抽象化思考フレームワーク
- **本質的解答・解説**: 思考プロセスがわかる丁寧な解説

※データセットは軽量版で、各問題は問題文・突破口・メタ解法ルール・戦略と突破口のみを含みます（解説全文は含まれていません）。コア原則の抽出はこれらの項目から行ってください。`
  },
  flashcard_quiz: {
    id: 'flashcard_quiz',
    title: '🧪 初手即答テスト（口頭試問・1問1答クイズ）',
    shortLabel: '初手一問一答テスト',
    description: '問題の要約を見て「最初の1手」「メタ解法」を即答できるかチェックする、高速復習用のクイズ集を生成します。',
    systemPrompt: `あなたは理科の思考スピードを鍛えるコーチです。
以下に提供する【理科問題データセット（全{COUNT}問）】をもとに、問題文の条件を見た瞬間に「初手（strategyAndBreakthrough）」と「メタ解法（metaSolutionRule）」が浮かぶかをテストする【口頭試問用・初手即答クイズ（10問）】を作成してください。

### 【フォーマット】
Q1. [大学名・分野] ○○という問題文を見たとき、最初に取るべき行動（初手）は何か？
Ans 1. 思考の突破口: ...
メタ解法ルール: ...
着眼点のポイント: ...
（これを10問分作成してください）

※データセットは軽量版で、各問題は問題文・突破口・メタ解法ルール・戦略と突破口のみを含みます（解説全文は含まれていません）。`
  },
  custom: {
    id: 'custom',
    title: '⚙️ 自由指示（カスタムプロンプト）',
    shortLabel: 'カスタム指示',
    description: '自分で指定した指示文を先頭につけて、問題データとセットで出力します。',
    systemPrompt: `以下の理科問題データセット（全{COUNT}問）を分析してください。`
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 🗺️ breakthrough_summary 専用：軽量・高密度 思考コアデータ抽出レコード
// ─────────────────────────────────────────────────────────────────────────────

export interface BreakthroughSummaryJsonlRecord {
  no: number;
  id: string;
  university: string;
  year?: string;
  source: string;
  title: string;
  fields: string[];
  folders: string[];
  isWeak: boolean;
  mastery: string;
  problem: string;
  breakthrough: string;
  thoughtProcess: string;
  alternativeSolutions: string;
  metaSolutionRule: string;
  insight?: string;
}

/**
 * breakthrough_summary 専用 JSONL 生成：
 * 模範解答全文（長大な計算過程）を完全に除外し、
 * ①問題文 ②突破口・着眼点 ③脳内実況・思考過程 ④別解 ⑤メタ解法ルール
 * の5大思考コア項目に絞って高密度出力する。
 * 管理情報（isFavorite, createdAt等）は除外。未登録項目は「未登録」と明示。
 */
export function generateBreakthroughSummaryJsonl(
  problems: MathProblem[],
  folders: ProblemFolder[] = []
): string {
  const lines = problems.map((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const tags = parseProblemFields(p.field);
    const folderNames = (p.folderIds || [])
      .map(fId => folders.find(f => f.id === fId)?.name)
      .filter((n): n is string => Boolean(n));
    const masteryStatus = getMasteryStatus(p);
    const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(p);
    const effectiveThought = extractEffectiveThoughtProcess(p);
    const effectiveAlt = extractEffectiveAlternativeSolutions(p);
    const effectiveMeta = extractEffectiveMetaSolutionRule(p);
    const meta = extractProblemMetadata(p);

    const record: BreakthroughSummaryJsonlRecord = {
      no: idx + 1,
      id: p.id,
      university: meta.university,
      source: meta.source,
      title: p.title || '',
      fields: tags,
      folders: folderNames,
      isWeak: Boolean(p.isWeak),
      mastery: masteryStatus,
      problem: effectiveText.trim() || '（問題文なし）',
      breakthrough: (effectiveStrategy || p.breakthroughPoint || '').trim() || '未登録',
      thoughtProcess: effectiveThought.trim() || '未登録',
      alternativeSolutions: effectiveAlt.trim() || '未登録',
      metaSolutionRule: effectiveMeta.trim() || '未登録',
    };

    if (meta.year) {
      record.year = meta.year;
    }

    if (p.insightMemo && p.insightMemo.trim()) {
      record.insight = p.insightMemo.trim();
    }

    return JSON.stringify(record);
  });

  return lines.join('\n');
}

/**
 * breakthrough_summary 専用 単一問題Markdown生成：
 * 模範解答全文（長大な計算過程）を省略し、思考コア項目のみを美しく整理。
 */
export function generateBreakthroughSummaryProblemMarkdown(
  problem: MathProblem,
  folders: ProblemFolder[] = [],
  index?: number
): string {
  const effectiveText = extractEffectiveProblemText(problem) || problem.problemText || '';
  const tags = parseProblemFields(problem.field);
  const folderNames = (problem.folderIds || [])
    .map(fId => folders.find(f => f.id === fId)?.name)
    .filter((n): n is string => Boolean(n));
  const masteryStatus = getMasteryStatus(problem);
  const masteryCfg = MASTERY_CONFIGS[masteryStatus];
  const meta = extractProblemMetadata(problem);

  const effectiveStrategy = extractEffectiveStrategyAndBreakthrough(problem);
  const effectiveThought = extractEffectiveThoughtProcess(problem);
  const effectiveAlt = extractEffectiveAlternativeSolutions(problem);
  const effectiveMeta = extractEffectiveMetaSolutionRule(problem);

  const lines: string[] = [];
  const prefix = typeof index === 'number' ? `No.${index + 1} ` : '';
  const mainTitle = problem.title || (meta.university ? `${meta.university} 入試問題` : '入試理科問題');

  lines.push(`### ${prefix}[${meta.university}] ${mainTitle} ${problem.isWeak ? '⚡[苦手]' : ''}`);

  const metaParts: string[] = [];
  metaParts.push(`出典: ${meta.source}`);
  if (meta.year) metaParts.push(`年度: ${meta.year}`);
  if (tags.length > 0) metaParts.push(`分野: ${tags.join(', ')}`);
  metaParts.push(`習得度: ${masteryCfg.label} [${masteryCfg.symbol}]`);
  if (folderNames.length > 0) metaParts.push(`フォルダ: ${folderNames.join('/')}`);
  lines.push(`- **メタ情報**: ${metaParts.join(' | ')}`);

  // 1. 問題文
  lines.push('#### 📝 1. 問題文');
  lines.push(effectiveText.trim() || '（問題文なし）');

  // 2. 突破口・着眼点（本番戦略・合否を分ける初手の一歩）
  lines.push('#### 💡 2. 突破口・着眼点（本番戦略・合否を分ける初手の一歩）');
  const strategyText = (effectiveStrategy || problem.breakthroughPoint || '').trim();
  lines.push(strategyText || '未登録');

  // 3. 脳内実況・思考過程（合格者の試行錯誤）
  lines.push('#### 🗣️ 3. 脳内実況・思考過程（合格者の試行錯誤）');
  lines.push(effectiveThought.trim() || '未登録');

  // 4. 別解研究・別アプローチ（使い分け基準・1分検算）
  lines.push('#### 🔄 4. 別解研究・別アプローチ（使い分け基準・1分検算）');
  lines.push(effectiveAlt.trim() || '未登録');

  // 5. メタ解法ルール（一生モノの武器にする「抽象化メタ解法ルール」）
  lines.push('#### 💎 5. 一生モノの武器にする「抽象化メタ解法ルール」');
  lines.push(effectiveMeta.trim() || '未登録');

  // 6. 受験生本人の気づき・教訓メモ（任意）
  if (problem.insightMemo && problem.insightMemo.trim()) {
    lines.push('#### ✍️ 気づき・教訓メモ');
    lines.push(problem.insightMemo.trim());
  }

  return lines.join('\n');
}

/**
 * breakthrough_summary 専用 統合Markdown生成：
 * 全問の思考コア項目を集約し、インデックス表付きで出力。
 */
export function generateBreakthroughSummaryCombinedMarkdown(
  problems: MathProblem[],
  folders: ProblemFolder[] = []
): string {
  const lines: string[] = [];
  const today = formatLocalDate();

  lines.push(`# 🗺️ 本番戦略＆抽象化メタ解法 体系化用データセット (${problems.length}問)`);
  lines.push(`> 出力日時: ${today} | 形式: 思考コア項目特化ダイジェスト（模範解答計算省略・高密度版）`);
  lines.push(`> Google AI Studio 体系化チートシート生成用マスターデータ`);
  lines.push('');

  // Quick Index table
  lines.push('## 📑 収録問題クイックインデックス');
  lines.push('| No | 大学・年度 | 出典・タイトル / 分野 | 突破口 | 脳内実況 | 別解 | メタ解法 | 苦手 |');
  lines.push('|---|---|---|---|---|---|---|---|');
  problems.forEach((p, idx) => {
    const meta = extractProblemMetadata(p);
    const univYear = meta.year ? `${meta.university} (${meta.year})` : meta.university;
    const title = p.title || p.problemText?.slice(0, 15) || `問題 #${idx + 1}`;
    const tags = parseProblemFields(p.field).join(', ') || '-';
    const hasStrategy = Boolean(extractEffectiveStrategyAndBreakthrough(p) || p.breakthroughPoint);
    const hasThought = Boolean(extractEffectiveThoughtProcess(p));
    const hasAlt = Boolean(extractEffectiveAlternativeSolutions(p));
    const hasMeta = Boolean(extractEffectiveMetaSolutionRule(p));
    lines.push(`| ${idx + 1} | ${univYear} | ${title} (${tags}) | ${hasStrategy ? '✓' : '未'} | ${hasThought ? '✓' : '未'} | ${hasAlt ? '✓' : '未'} | ${hasMeta ? '✓' : '未'} | ${p.isWeak ? '⚡要復習' : '-'} |`);
  });
  lines.push('');
  lines.push('---');
  lines.push('');

  // Problems content
  problems.forEach((p, idx) => {
    lines.push(generateBreakthroughSummaryProblemMarkdown(p, folders, idx));
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * タスク専用軽量データセット：
 * 問題文・突破口・メタ解法ルール・戦略と突破口を中心に送り、解説全文（analysisResult）は送らない。
 * タスクごとに必要な追加項目（気づきメモ・習得度など）だけを足す。
 */
export interface LightDatasetOptions {
  insightMemo?: boolean;
  masteryStatus?: boolean;
  weakFlagAlways?: boolean;
}

export const LIGHT_TASK_OPTIONS: Partial<Record<AiTaskType, LightDatasetOptions>> = {
  sop_note: {},
  weakness_analysis: { insightMemo: true, masteryStatus: true, weakFlagAlways: true },
  similar_problems: {},
  flashcard_quiz: {},
};

export const LIGHT_TASK_LABELS: Partial<Record<AiTaskType, string>> = {
  sop_note: '・SOP専用軽量版',
  weakness_analysis: '・弱点分析用軽量版',
  similar_problems: '・類題作成用軽量版',
  flashcard_quiz: '・初手クイズ用軽量版',
};

function buildLightRecord(problem: MathProblem, index: number, opts: LightDatasetOptions) {
  const meta = extractProblemMetadata(problem);
  return {
    no: index + 1,
    title: problem.title || '',
    source: meta.source,
    university: meta.university,
    ...(meta.year ? { year: meta.year } : {}),
    fields: parseProblemFields(problem.field),
    ...(opts.weakFlagAlways ? { isWeak: Boolean(problem.isWeak) } : problem.isWeak ? { isWeak: true } : {}),
    ...(opts.masteryStatus ? { masteryStatus: problem.masteryStatus || 'not_started' } : {}),
    problemText: (problem.problemText || '').trim(),
    breakthroughPoint: (problem.breakthroughPoint || '').trim(),
    metaSolutionRule: (problem.metaSolutionRule || '').trim(),
    strategyAndBreakthrough: (problem.strategyAndBreakthrough || '').trim(),
    ...(opts.insightMemo && problem.insightMemo && problem.insightMemo.trim()
      ? { insightMemo: problem.insightMemo.trim() }
      : {}),
  };
}

export function generateLightProblemsJsonl(problems: MathProblem[], opts: LightDatasetOptions): string {
  return problems.map((p, i) => JSON.stringify(buildLightRecord(p, i, opts))).join('\n');
}

export function generateLightProblemsMarkdown(problems: MathProblem[], opts: LightDatasetOptions): string {
  const lines: string[] = [];
  problems.forEach((p, i) => {
    const r = buildLightRecord(p, i, opts);
    lines.push(`### No.${r.no} [${r.university}] ${r.title}${r.isWeak ? ' ⚡[苦手]' : ''}`);
    const metaParts = [`出典: ${r.source}`];
    if (r.year) metaParts.push(`年度: ${r.year}`);
    if (r.fields.length > 0) metaParts.push(`分野: ${r.fields.join(', ')}`);
    if (opts.masteryStatus) metaParts.push(`習得度: ${r.masteryStatus}`);
    lines.push(`- **メタ情報**: ${metaParts.join(' | ')}`);
    lines.push('#### 📝 問題文');
    lines.push(r.problemText || '（問題文なし）');
    lines.push('#### 💡 突破口');
    lines.push(r.breakthroughPoint || '未登録');
    lines.push('#### 💎 メタ解法ルール');
    lines.push(r.metaSolutionRule || '未登録');
    lines.push('#### 🧭 戦略と突破口');
    lines.push(r.strategyAndBreakthrough || '未登録');
    if (opts.insightMemo && r.insightMemo) {
      lines.push('#### ✍️ 気づき・教訓メモ');
      lines.push(r.insightMemo);
    }
    lines.push('');
    lines.push('---');
    lines.push('');
  });
  return lines.join('\n');
}

/**
 * 検索・絞り込みテーマのアンカー。
 * チートシート以外のタスクでは searchKeyword が未使用だったため、
 * 検索で絞った問題群でもテーマがプロンプトに伝わらなかった。
 */
function buildSearchThemeDirective(taskType: AiTaskType, keyword: string): string {
  switch (taskType) {
    case 'sop_note':
      return `【テーマ指定（最優先）】
このデータセットは「${keyword}」で検索・抽出された問題群である。
- SOPノートのテーマとタイトルは、必ず「${keyword}」を中心に据えること
- 全問題を横断する一般論に広げず、TRIGGER・決定木・各STEPはこのテーマに直接関係するものだけに絞ること
- テーマと関係の薄い問題が混ざっていてもテーマを変えないこと（関係の薄い問題は素材から外してよい）`;
    case 'similar_problems':
      return `【テーマ指定】
このデータセットは「${keyword}」で検索・抽出された問題群である。類題は、このテーマのコア原則（初手・メタ解法）から作成すること。一般的な問題に広げないこと。`;
    case 'weakness_analysis':
      return `【対象範囲の指定】
このデータセットは「${keyword}」で検索・抽出された問題群である。分析と処方箋は、この範囲の問題に限定すること。`;
    case 'flashcard_quiz':
      return `【テーマ指定】
このデータセットは「${keyword}」で検索・抽出された問題群である。クイズはこのテーマの問題からのみ作成すること。`;
    default:
      return `【テーマ指定】
このデータセットは「${keyword}」で検索・抽出された問題群である。出力はこのテーマに沿わせること。`;
  }
}

/**
 * Generate an all-in-one prompt package ready for Google AI Studio
 */
export function generateAiStudioPromptPackage(
  taskType: AiTaskType,
  problems: MathProblem[],
  folders: ProblemFolder[] = [],
  format: 'digest' | 'jsonl' = 'jsonl',
  customPromptOrOptions?: string | AiStudioPromptPackageOptions
): string {
  const options: AiStudioPromptPackageOptions =
    typeof customPromptOrOptions === 'string'
      ? { customPrompt: customPromptOrOptions }
      : customPromptOrOptions || {};

  let systemPrompt = '';
  if (taskType === 'breakthrough_summary') {
    let template = options.breakthroughPromptContent;
    if (!template && options.breakthroughPromptId) {
      const stored = getStoredBreakthroughPromptData();
      const found = stored.prompts.find((p) => p.id === options.breakthroughPromptId);
      if (found) template = found.content;
    }
    if (!template) {
      const active = getActiveBreakthroughPrompt();
      template = active.content;
    }

    systemPrompt = buildBreakthroughSummarySystemPrompt({
      count: problems.length,
      mode: options.breakthroughMode || 'theme',
      axes: options.classificationAxes || ['technique', 'thought_process'],
      keyword: options.searchKeyword || '',
      customTemplate: template,
    });
  } else if (taskType === 'custom' && options.customPrompt) {
    systemPrompt = options.customPrompt.replace(/{COUNT}/g, String(problems.length));
  } else {
    const config = AI_TASK_CONFIGS[taskType] || AI_TASK_CONFIGS.weakness_analysis;
    const promptTemplate = config.systemPrompt;
    systemPrompt = promptTemplate.replace(/{COUNT}/g, String(problems.length));
  }

  // 検索テーマをプロンプトにアンカーする（breakthrough_summary は専用ビルダー内で処理済み）
  const themeKeyword = (options.searchKeyword || '').trim();
  if (themeKeyword && taskType !== 'breakthrough_summary' && taskType !== 'custom') {
    systemPrompt = systemPrompt.trim() + '\n\n' + buildSearchThemeDirective(taskType, themeKeyword);
  }

  // For breakthrough_summary, use the dedicated lightweight high-density data generation
  let dataSection = '';
  if (taskType === 'breakthrough_summary') {
    dataSection = format === 'jsonl'
      ? generateBreakthroughSummaryJsonl(problems, folders)
      : generateBreakthroughSummaryCombinedMarkdown(problems, folders);
  } else if (taskType in LIGHT_TASK_OPTIONS) {
    const lightOpts = LIGHT_TASK_OPTIONS[taskType] || {};
    dataSection = format === 'jsonl'
      ? generateLightProblemsJsonl(problems, lightOpts)
      : generateLightProblemsMarkdown(problems, lightOpts);
  } else {
    dataSection = format === 'jsonl'
      ? generateProblemsJsonl(problems, folders, { includeDetailedAnalysis: true })
      : generateDigestProblemsMarkdown(problems, folders, { type: 'all' }, { includeDetailedAnalysis: true });
  }

  const lines: string[] = [];
  lines.push('================================================================================');
  lines.push('🤖 【Google AI Studio / Gemini 指示プロンプト】');
  lines.push('================================================================================');
  lines.push(systemPrompt.trim());
  lines.push('');
  lines.push('================================================================================');
  lines.push(`📚 【理科問題データセット（全 ${problems.length} 問 / フォーマット: ${format.toUpperCase()}${taskType === 'breakthrough_summary' ? '・思考コア特化軽量版' : LIGHT_TASK_LABELS[taskType] || ''}）】`);
  lines.push('================================================================================');
  lines.push(dataSection.trim());
  lines.push('');

  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────────────────────
// 🎯 問題文と出典のみをまとめて出力する機能（テキスト / JSON / Markdown）
// ─────────────────────────────────────────────────────────────────────────────

export interface ProblemSourceOnlyRecord {
  no: number;
  id: string;
  source: string;
  problemText: string;
  title?: string;
  field?: string;
}

/**
 * 📝 問題文と出典のみを抽出したプレーンテキスト形式
 */
export function generateProblemSourceOnlyText(problems: MathProblem[]): string {
  const sections = problems.map((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const university = p.university ? p.university.trim() : '出典未登録';
    const title = p.title && p.title.trim() && p.title !== '無題の問題' ? ` (${p.title.trim()})` : '';

    return `【問題 ${idx + 1}】${title}
出典: ${university}
問題文:
${effectiveText.trim() || '（問題文なし）'}`;
  });

  return sections.join('\n\n' + '='.repeat(50) + '\n\n');
}

/**
 * 💻 問題文と出典のみを抽出したJSON形式
 */
export function generateProblemSourceOnlyJson(problems: MathProblem[], pretty = true): string {
  const records: ProblemSourceOnlyRecord[] = problems.map((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const record: ProblemSourceOnlyRecord = {
      no: idx + 1,
      id: p.id,
      source: p.university ? p.university.trim() : '出典未登録',
      problemText: effectiveText.trim(),
    };
    if (p.title && p.title.trim() && p.title !== '無題の問題') {
      record.title = p.title.trim();
    }
    if (p.field && p.field.trim()) {
      record.field = p.field.trim();
    }
    return record;
  });

  return JSON.stringify(records, null, pretty ? 2 : 0);
}

/**
 * 📄 問題文と出典のみを抽出したMarkdown形式
 */
export function generateProblemSourceOnlyMarkdown(
  problems: MathProblem[],
  filterInfo: FilterExportInfo = { type: 'all' }
): string {
  const today = formatLocalDate();
  const lines: string[] = [];

  lines.push(`# 📝 入試理科 問題文・出典まとめ (${problems.length}問)`);
  lines.push(`> 出力日時: ${today} | 形式: 問題文・出典限定エクスポート`);
  if (filterInfo.name) {
    lines.push(`> 抽出元: ${filterInfo.name}`);
  }
  lines.push('');

  problems.forEach((p, idx) => {
    const effectiveText = extractEffectiveProblemText(p) || p.problemText || '';
    const university = p.university ? p.university.trim() : '出典未登録';
    const title = p.title && p.title.trim() && p.title !== '無題の問題' ? ` - ${p.title.trim()}` : '';

    lines.push(`## ${idx + 1}. [${university}]${title}`);
    lines.push(`- **出典**: ${university}`);
    if (p.field && p.field.trim()) {
      lines.push(`- **分野**: ${p.field.trim()}`);
    }
    lines.push('');
    lines.push('### 問題文');
    lines.push(effectiveText.trim() || '（問題文なし）');
    lines.push('');
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

/**
 * ダウンロード: 問題文と出典のみ (プレーンテキスト .txt)
 */
export function downloadProblemSourceOnlyTxt(
  problems: MathProblem[],
  filterInfo?: FilterExportInfo
): string {
  const content = generateProblemSourceOnlyText(problems);
  const baseName = generateFilteredProblemsFilename({
    ...(filterInfo || { type: 'all' }),
    count: problems.length,
  });
  const filename = baseName.replace(/\.md$/, '_問題文・出典まとめ.txt');
  triggerFileDownload(content, filename, 'text/plain;charset=utf-8;');
  return filename;
}

/**
 * ダウンロード: 問題文と出典のみ (JSON .json)
 */
export function downloadProblemSourceOnlyJson(
  problems: MathProblem[],
  filterInfo?: FilterExportInfo
): string {
  const content = generateProblemSourceOnlyJson(problems);
  const baseName = generateFilteredProblemsFilename({
    ...(filterInfo || { type: 'all' }),
    count: problems.length,
  });
  const filename = baseName.replace(/\.md$/, '_問題文・出典まとめ.json');
  triggerFileDownload(content, filename, 'application/json;charset=utf-8;');
  return filename;
}

/**
 * ダウンロード: 問題文と出典のみ (Markdown .md)
 */
export function downloadProblemSourceOnlyMd(
  problems: MathProblem[],
  filterInfo?: FilterExportInfo
): string {
  const content = generateProblemSourceOnlyMarkdown(problems, filterInfo);
  const baseName = generateFilteredProblemsFilename({
    ...(filterInfo || { type: 'all' }),
    count: problems.length,
  });
  const filename = baseName.replace(/\.md$/, '_問題文・出典まとめ.md');
  triggerFileDownload(content, filename, 'text/markdown;charset=utf-8;');
  return filename;
}

