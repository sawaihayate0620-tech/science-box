/**
* 外部AIフィードバック（ミス分析）の取り込みと「判定用パターン」の保持。
*
* 前半（v47）の書き出し指示文は、外部AIに2部構成の返答を求めている:
* 第1部＝人間向けの分析、第2部＝判定用パターン（1パターン = 次の固定形式）。
*
*
* 状況：（そのパターンが起きる問題・場面を短く）
* 条件：（引き金になる条件や式の形を短く）
* ミスの形：（そのときユーザーがどう間違えるかを短く）
*
* このファイルは、貼り付けられたフィードバック全文からパターンブロックを
* 抽出するパーサと、取り込み結果（版つきドキュメント）の整形・マージ・
* ローカル保存を担う。アプリは分析をしない。パターンの版が変わると、
* そのパターンで判定した結果（mistakeJudgments）は自動的に無効になる
* （判定側が版IDを照合する）。
*
* 保存は localStorage、端末間共有は Gist の mistake_patterns.json。
* ドキュメントは1つだけを保持し、マージは importedAt が新しい方を採用する
* （取り込み・パターン削除のたびに versionId と importedAt が進む）。
*/

export interface MistakePattern {
/** ドキュメント内での安定ID（pat_1, pat_2,...） */
id: string;
/** 状況：そのパターンが起きる問題・場面 */
situation: string;
/** 条件：引き金になる条件や式の形 */
condition: string;
/** ミスの形：そのときユーザーがどう間違えるか */
mistakeForm: string;
}

export interface MistakePatternDoc {
/** 版ID。取り込み・パターン削除のたびに新しい値になる（判定キャッシュの照合キー） */
versionId: string;
/** この版が作られた日時 ISO（マージの新旧判定にも使う） */
importedAt: string;
/** 第1部「分析」のテキスト（人間向け） */
analysisText: string;
patterns: MistakePattern[];
}

export const MISTAKE_PATTERNS_STORAGE_KEY = 'science_mistake_patterns';

import {
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
  type CollectionCountOf,
} from './dexieCollection';

/** パターンドキュメント用の件数の数え方（null文書は0件、patterns 配列の長さで検証する） */
export const countMistakePatternDocJson: CollectionCountOf = (json: string): number | null => {
  try {
    const parsed = JSON.parse(json);
    if (parsed === null) return 0;
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { patterns?: unknown }).patterns)) {
      return (parsed as { patterns: unknown[] }).patterns.length;
    }
    return null;
  } catch {
    return null;
  }
};

const LQ = '\u3010'; // left lenticular bracket
const RQ = '\u3011'; // right lenticular bracket

let versionSeq = 0;

/** 版IDを作る（端末・時刻・乱数・連番で一意化） */
export function createPatternVersionId(at: string = new Date().toISOString()): string {
versionSeq += 1;
const rand = Math.random().toString(36).slice(2, 8);
return `patv_${Date.parse(at).toString(36)}_${rand}_${versionSeq.toString(36)}`;
}

// ---------------------------------------------------------------------------
// パーサ
// ---------------------------------------------------------------------------

// パターンブロックの見出し行。基本形は「」だが、
// 「」「」や行頭の装飾（■・#・箇条書き記号）も許す。
const BLOCK_HEADER_RE = new RegExp(
`^\\s*(?:[#■●◆・\\-*]*\\s*)?${LQ}\\s*パターン[^\\n${RQ}]*${RQ}`
);
// フィールド行。「状況：」「条件：」「ミスの形：」＋表記ゆれ（場面／ミス、
// 全角・半角コロン、ラベル後の空白）を許す。値は次行以降にも続くことがある。
const FIELD_RE = /^\s*(状況|場面|条件|ミスの形|ミス)\s*[：:]\s*(.*)$/;
// 第2部の見出し行（分析テキストの末尾から落とすため）
const PART2_HEADER_RE = /第\s*2\s*部|判定用パターン/;
// 第1部の見出し行（分析テキストの先頭から落とすため）
const PART1_HEADER_RE = /^\s*(?:#+\s*)?第\s*1\s*部.*$/;

export interface ParsedMistakeFeedback {
analysisText: string;
patterns: MistakePattern[];
}

type FieldKey = 'situation' | 'condition' | 'mistakeForm';

function fieldKeyOf(label: string): FieldKey {
if (label === '条件') return 'condition';
if (label === 'ミスの形' || label === 'ミス') return 'mistakeForm';
return 'situation';
}

/**
* フィードバック全文をパースする。
* パターンブロックが1つも取れなければ patterns は空配列（呼び出し側で
* 「パターンが見つからない」として扱い、保存しないのが原則）。
* 分析テキストは最初のブロックより前の部分から、第1部/第2部の見出し行を
* 落としたもの。ブロックが無い場合は全文を分析テキストとして返す。
*/
export function parseMistakeFeedback(rawText: string): ParsedMistakeFeedback {
const text = (rawText || '').replace(/\r\n?/g, '\n');
const lines = text.split('\n');

const blocks: { situation: string; condition: string; mistakeForm: string}[] = [];
let current: Record<FieldKey, string[]> | null = null;
let currentField: FieldKey | null = null;
let firstBlockLine = -1;

const flush = () => {
if (!current) return;
const joined = (arr: string[]) => arr.join('\n').trim();
const block = {
situation: joined(current.situation),
condition: joined(current.condition),
mistakeForm: joined(current.mistakeForm),
};
// 状況が必須。条件・ミスの形はどちらか一方があればブロックとして数える
if (block.situation && (block.condition || block.mistakeForm)) {
blocks.push(block);
}
current = null;
currentField = null;
};

lines.forEach((line, idx) => {
if (BLOCK_HEADER_RE.test(line)) {
if (firstBlockLine < 0) firstBlockLine = idx;
flush();
current = { situation: [], condition: [], mistakeForm: []};
currentField = null;
return;
}
if (!current) return;
const m = line.match(FIELD_RE);
if (m) {
currentField = fieldKeyOf(m[1]);
if (m[2]) current[currentField].push(m[2]);
return;
}
// フィールドの続きの行は、直前のフィールドの値に足す
if (currentField) current[currentField].push(line);
});
flush();

// 分析テキスト: 最初のブロック見出しより前。第2部の見出し行が末尾に
// 付いていたら落とす（ブロックだけが第2部の中身）。
let analysisLines = firstBlockLine >= 0? lines.slice(0, firstBlockLine): [...lines];
while (analysisLines.length > 0) {
const last = analysisLines[analysisLines.length - 1];
if (last.trim() === '' || PART2_HEADER_RE.test(last)) {
analysisLines = analysisLines.slice(0, -1);
} else {
break;
}
}
if (analysisLines.length > 0 && PART1_HEADER_RE.test(analysisLines[0])) {
analysisLines = analysisLines.slice(1);
}
const analysisText = analysisLines.join('\n').trim();

const patterns: MistakePattern[] = blocks.map((b, i) => ({
id: `pat_${i + 1}`,
situation: b.situation,
condition: b.condition,
mistakeForm: b.mistakeForm,
}));
return { analysisText, patterns};
}

/** パース結果から新しい版のドキュメントを作る */
export function makeMistakePatternDoc(
analysisText: string,
patterns: MistakePattern[],
at: string = new Date().toISOString()
): MistakePatternDoc {
return {
versionId: createPatternVersionId(at),
importedAt: at,
analysisText: (analysisText || '').trim(),
patterns: (patterns || []).map((p, i) => ({
id: p.id || `pat_${i + 1}`,
situation: (p.situation || '').trim(),
condition: (p.condition || '').trim(),
mistakeForm: (p.mistakeForm || '').trim(),
})),
};
}

// ---------------------------------------------------------------------------
// 整形・マージ・保存
// ---------------------------------------------------------------------------

function validIso(raw: unknown): string | null {
return typeof raw === 'string' && raw &&!isNaN(Date.parse(raw))? raw: null;
}

/** 壊れた・型の合わないデータを落として MistakePatternDoc | null に整える */
export function sanitizeMistakePatternDoc(raw: unknown): MistakePatternDoc | null {
if (!raw || typeof raw!== 'object') return null;
const d = raw as Partial<MistakePatternDoc>;
const importedAt = validIso(d.importedAt);
if (!importedAt) return null;
const versionId = typeof d.versionId === 'string' && d.versionId? d.versionId: `patv_${Date.parse(importedAt).toString(36)}`;
const patterns: MistakePattern[] = [];
if (Array.isArray(d.patterns)) {
d.patterns.forEach((item, i) => {
if (!item || typeof item!== 'object') return;
const p = item as Partial<MistakePattern>;
const situation = typeof p.situation === 'string'? p.situation.trim(): '';
if (!situation) return;
patterns.push({
id: typeof p.id === 'string' && p.id? p.id: `pat_${i + 1}`,
situation,
condition: typeof p.condition === 'string'? p.condition.trim(): '',
mistakeForm: typeof p.mistakeForm === 'string'? p.mistakeForm.trim(): '',
});
});
}
return {
versionId,
importedAt,
analysisText: typeof d.analysisText === 'string'? d.analysisText: '',
patterns,
};
}

/**
* 端末間マージ: ドキュメントは1つだけなので、importedAt が新しい方を採用する
* （同刻なら手元＝第1引数を優先）。片方が無ければもう片方を返す。
*/
export function mergeMistakePatternDocs(
local: MistakePatternDoc | null | undefined,
cloud: MistakePatternDoc | null | undefined
): MistakePatternDoc | null {
const l = sanitizeMistakePatternDoc(local?? null);
const c = sanitizeMistakePatternDoc(cloud?? null);
if (!l) return c;
if (!c) return l;
return c.importedAt > l.importedAt? c: l;
}

export function loadMistakePatterns(): MistakePatternDoc | null {
// v94〜: Dexie への段階移行（読みは新→旧、旧データは消さない。詳細は dexieCollection.ts）
void ensureDexieCollectionMigration(MISTAKE_PATTERNS_STORAGE_KEY, countMistakePatternDocJson);
const cached = getDexieCollectionCache(MISTAKE_PATTERNS_STORAGE_KEY);
if (cached !== null) {
try {
return sanitizeMistakePatternDoc(JSON.parse(cached));
} catch {
/* キャッシュが壊れていたら旧へフォールバック */
}
}
try {
const raw = localStorage.getItem(MISTAKE_PATTERNS_STORAGE_KEY);
if (!raw) return null;
return sanitizeMistakePatternDoc(JSON.parse(raw));
} catch {
return null;
}
}

export function saveMistakePatterns(doc: MistakePatternDoc | null): void {
// null文書は Dexie 側では 'null' として保持する。旧キーは移行の控えとして残すため、
// 移行後は旧キーを消さない（読みは新が優先されるので stale な旧が復活することはない）。
persistDexieCollection(
MISTAKE_PATTERNS_STORAGE_KEY,
doc ? JSON.stringify(doc) : 'null',
countMistakePatternDocJson
);
}
