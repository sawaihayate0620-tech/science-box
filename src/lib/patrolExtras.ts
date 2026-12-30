/**
* 巡回の小さい5件（2026-11-27 v127、Issues #23/#24/#25）の純粋関数群。
* - パターン鮮度（#23）: patternsText の文章から日付を拾って導出する（保存しない）
* - Issue下書き（#24）: タイトルの接頭辞・コピー用 Markdown・重複注意の判定
* - 巡回ヘルスチェック（#25）: 「異常があった回」かどうかの判定
*/

import type { MusePatrolHealthLog, MusePatrolIssueDraft} from './musePatrol';

// ---------------------------------------------------------------------------
// パターン鮮度（Issue #23）
// ---------------------------------------------------------------------------

export interface PatternFreshness {
/** パターンのタイトル（番号なし） */
title: string;
/** 最後に出た日（M/D 表記）。日付が拾えなければ null */
lastDateLabel: string | null;
/** 最後に出た日（ISO、日付のみ）。日付が拾えなければ null */
lastDateIso: string | null;
/** 出現回数（日付トークンの件数。「（N件）」併記はその数を加える） */
count: number;
/** 基準日から14日以上出ていない＝消す候補 */
stale: boolean;
}

/** 消す候補とみなす日数（基準日からこの日数以上、出ていない） */
export const PATTERN_STALE_DAYS = 14;

interface RawPatternBlock {
title: string;
body: string;
}

/**
* patternsText をパターン単位に分割する。
* 現行形式: 「1. タイトル」行＋状況／条件／ミスの形の行が空行区切りで続く。
* 番号行が無い場合は空行区切りのブロックにフォールバックする。
*/
export function splitPatternBlocks(patternsText: string): RawPatternBlock[] {
const text = (patternsText || '').replace(/\r\n/g, '\n');
const lines = text.split('\n');
const blocks: RawPatternBlock[] = [];
let current: RawPatternBlock | null = null;
const startRe = /^\s*(?:#{1,6}\s*)?(\d+)[.．、)）]\s*(.+)$/;
for (const line of lines) {
const m = line.match(startRe);
if (m && m[2].trim()) {
if (current) blocks.push(current);
current = { title: m[2].trim(), body: line};
} else if (current) {
current.body += `\n${line}`;
}
}
if (current) blocks.push(current);
if (blocks.length > 0) return blocks;
// フォールバック: 空行区切りのブロック（タイトルは先頭行）
return text
.split(/\n\s*\n/)
.map((b) => b.trim())
.filter(Boolean)
.map((b) => {
const firstLine = b.split('\n')[0].replace(/^[-*・]\s*/, '').trim();
return { title: firstLine || '（無題）', body: b};
});
}

export interface PatternCard extends PatternFreshness {
/** タイトル行を除いた本文（Markdown） */
body: string;
/** 出る場面（旧形式の「状況」「条件」もここに入る） */
scene: string;
/** ミスの形 */
mistakeForm: string;
/** 対策（新形式のみ。無ければ空） */
action: string;
/** 最新（新形式のみ。無ければ空） */
latest: string;
/** 見出しに拾えなかった残りの本文（消さずに表示する） */
restBody: string;
}

const PATTERN_SECTION_LABELS: Record<string, 'scene' | 'mistakeForm' | 'action' | 'latest'> = {
出る場面: 'scene',
状況: 'scene',
条件: 'scene',
ミスの形: 'mistakeForm',
対策: 'action',
最新: 'latest',
};

/**
* パターン本文を見出し行（出る場面：／ミスの形：／対策：／最新：、
* 旧形式の状況：／条件：も可）で割る。見出しの無い行は直前の見出しの
* 続きとして扱い、最初の見出しより前の行は restBody に残す。
*/
export function parsePatternSections(body: string): {
scene: string;
mistakeForm: string;
action: string;
latest: string;
restBody: string;
} {
const parts: Record<'scene' | 'mistakeForm' | 'action' | 'latest' | 'restBody', string[]> = {
scene: [],
mistakeForm: [],
action: [],
latest: [],
restBody: [],
};
let current: keyof typeof parts = 'restBody';
for (const line of (body || '').split('\n')) {
const m = line.match(/^\s*(出る場面|状況|条件|ミスの形|対策|最新)\s*[：:]\s*(.*)$/);
if (m) {
current = PATTERN_SECTION_LABELS[m[1]];
if (m[2].trim()) parts[current].push(m[2].trim());
} else if (line.trim()) {
parts[current].push(line.trim());
}
}
return {
scene: parts.scene.join('\n'),
mistakeForm: parts.mistakeForm.join('\n'),
action: parts.action.join('\n'),
latest: parts.latest.join('\n'),
restBody: parts.restBody.join('\n'),
};
}

const DATE_TOKEN_RE = /(\d{1,2})\/(\d{1,2})(?:\s*[（(]\s*(\d+)\s*件\s*[）)])?/g;

function toIsoDate(d: Date): string {
const y = d.getFullYear();
const m = String(d.getMonth() + 1).padStart(2, '0');
const day = String(d.getDate()).padStart(2, '0');
return `${y}-${m}-${day}`;
}

function freshnessOf(block: RawPatternBlock, ref: Date): PatternFreshness {
let count = 0;
let last: Date | null = null;
for (const m of block.body.matchAll(DATE_TOKEN_RE)) {
const month = Number(m[1]);
const day = Number(m[2]);
if (month < 1 || month > 12 || day < 1 || day > 31) continue;
count += m[3]? Math.max(1, Number(m[3])): 1;
let candidate = new Date(ref.getFullYear(), month - 1, day);
if (candidate.getTime() > ref.getTime()) {
candidate = new Date(ref.getFullYear() - 1, month - 1, day);
}
if (!last || candidate.getTime() > last.getTime()) last = candidate;
}
const stale =
last!== null && (ref.getTime() - last.getTime()) / 86400000 >= PATTERN_STALE_DAYS;
// 新形式は履歴を積まない代わりに「最新」行へ（出現N回）を書く。あればそれを出現回数にする
const explicit = block.body.match(/出現\s*(\d+)\s*回/);
if (explicit) count = Math.max(count, Number(explicit[1]));
return {
title: block.title,
lastDateLabel: last? `${last.getMonth() + 1}/${last.getDate()}`: null,
lastDateIso: last? toIsoDate(last): null,
count,
stale,
};
}

/**
* パターンごとの鮮度を数える。
* referenceDate は基準日（最新の記録日。無ければ今日）。
* 年は基準日の年で補い、基準日より未来になる場合は前年として扱う
* （例: 基準日が1月で、パターン内の日付が12月なら前年の12月）。
*/
export function parsePatternFreshness(
patternsText: string,
referenceDate: Date
): PatternFreshness[] {
const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
return splitPatternBlocks(patternsText).map((block) => freshnessOf(block, ref));
}

/**
* patternsText をパターンカード（タイトル＋本文＋鮮度）に割る（v209〜）。
* 並び順は書かれた順のまま。番号付きパターンの前に前置き文があれば、
* 消さずに先頭のカードとして残す（鮮度は付けない）。
*/
export function parsePatternCards(
patternsText: string,
referenceDate: Date
): PatternCard[] {
const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
const text = (patternsText || '').replace(/\r\n/g, '\n');
const cards: PatternCard[] = [];
const startRe = /^\s*(?:#{1,6}\s*)?\d+[.．、)）]\s*.+$/m;
const first = text.match(startRe);
if (first && first.index !== undefined && first.index > 0) {
const preamble = text.slice(0, first.index).trim();
if (preamble) {
cards.push({
title: 'はじめに',
body: preamble,
...parsePatternSections(preamble),
lastDateLabel: null,
lastDateIso: null,
count: 0,
stale: false,
});
}
}
for (const block of splitPatternBlocks(text)) {
const lines = block.body.split('\n');
const body = lines.slice(1).join('\n').trim();
cards.push({ ...freshnessOf(block, ref), body, ...parsePatternSections(body) });
}
return cards;
}

// ---------------------------------------------------------------------------
// Issue下書き（Issue #24）
// ---------------------------------------------------------------------------

export const ISSUE_DRAFT_PREFIX = '[巡回AI] ';

/** タイトルに「[巡回AI] 」が無ければ自動で付ける */
export function issueDraftTitleWithPrefix(title: string): string {
const t = (title || '').trim();
if (!t) return t;
return t.startsWith('[巡回AI]')? t: `${ISSUE_DRAFT_PREFIX}${t}`;
}

/** GitHub Issue に貼れる Markdown 形式の下書き本文を作る */
export function buildIssueDraftMarkdown(
draft: Pick<MusePatrolIssueDraft, 'title' | 'scene' | 'repro' | 'expected'>
): string {
const section = (label: string, body: string) =>
body && body.trim()? `## ${label}\n\n${body.trim()}`: `## ${label}\n\n（未記入）`;
return [
issueDraftTitleWithPrefix(draft.title),
'',
section('起きた場面', draft.scene),
'',
section('再現条件', draft.repro),
'',
section('期待する挙動', draft.expected),
].join('\n');
}

function titleTokens(title: string): Set<string> {
const normalized = (title || '')
.replace('[巡回AI]', '')
.toLowerCase()
.replace(/[\s　・、。，．:：;；!！?？「」『』（）()[\]\-—ー~〜/／]/g, '');
const grams = new Set<string>();
for (let i = 0; i + 1 < normalized.length; i += 1) grams.add(normalized.slice(i, i + 2));
if (normalized.length === 1) grams.add(normalized);
return grams;
}

/**
* 既存の下書きとタイトルが似ているものを探す（文字バイグラムの重なりで判定する
* 単純な重複注意。GitHub 側の Issue とは照合しない）。
*/
export function findSimilarIssueDraft(
drafts: MusePatrolIssueDraft[],
title: string,
excludeId?: string
): MusePatrolIssueDraft | null {
const target = titleTokens(title);
if (target.size === 0) return null;
let best: MusePatrolIssueDraft | null = null;
let bestScore = 0;
for (const d of drafts) {
if (excludeId && d.id === excludeId) continue;
const tokens = titleTokens(d.title);
if (tokens.size === 0) continue;
let inter = 0;
for (const g of target) if (tokens.has(g)) inter += 1;
const score = inter / (target.size + tokens.size - inter);
if (score > bestScore) {
bestScore = score;
best = d;
}
}
return bestScore >= 0.5? best: null;
}

// ---------------------------------------------------------------------------
// 巡回ヘルスチェック（Issue #25）
// ---------------------------------------------------------------------------

export interface PatrolHealthAssessment {
/** 上書き防止で止まったか */
blocked: boolean;
/** 終了フローでの送信試行回数 */
pushAttempts: number;
/** 終了時点の未対応Inbox残数 */
inboxRemaining: number;
/** 終了時点の未見残数 */
unseenRemaining: number;
/** 前回セッションが終了されずに残っていたか */
leftoverSession: boolean;
}

/** 「異常があった回」かどうか（正常な回は記録しない） */
export function isAbnormalPatrolEnd(a: PatrolHealthAssessment): boolean {
return (
a.blocked ||
a.pushAttempts >= 2 ||
a.inboxRemaining > 0 ||
a.unseenRemaining > 0 ||
a.leftoverSession
);
}

/** 異常の要点を短いメモにする */
export function patrolHealthNote(a: PatrolHealthAssessment): string {
const parts: string[] = [];
if (a.leftoverSession) parts.push('前回セッションが終了されずに残っていた');
if (a.blocked) parts.push('送信が上書き防止で止まった');
if (a.pushAttempts >= 2) parts.push(`送信試行${a.pushAttempts}回`);
if (a.inboxRemaining > 0) parts.push(`未対応Inbox ${a.inboxRemaining}件残し`);
if (a.unseenRemaining > 0) parts.push(`未見 ${a.unseenRemaining}件残し`);
return parts.join('・');
}

export type PatrolHealthLogInput = Omit<MusePatrolHealthLog, 'id' | 'createdAt'>;
