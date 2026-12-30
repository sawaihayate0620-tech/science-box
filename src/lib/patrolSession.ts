/**
* 巡回モード（同期ガード）＋未対応Inbox＋送信前チェック（2026-11-27 v125、Issues #10/#14/#12）。
*
* - 巡回セッションは端末ローカルのみ（localStorage、Gist には同期しない）。
* 開始時に受信1回→自動PushをOFFにしてロック→終了時に送信1回、という
* 巡回の絶対ルールを注意力ではなく仕組みで守るための状態。
* - 未対応Inboxは巡回ドキュメントから純粋に導出する（新しい保存項目は作らない）。
* - 送信前チェックも純粋関数（開始時控え・現在の doc・Inbox件数が入力）。
*/

import type {
MusePatrolDoc,
MusePatrolRecordComment,
MusePatrolRecommendation,
} from './musePatrol';

export const PATROL_SESSION_STORAGE_KEY = 'science_muse_patrol_session';
export const PATROL_SESSION_EVENT = 'muse-patrol-session-changed';

export interface PatrolSession {
/** 巡回を開始した日時 ISO */
startedAt: string;
/** 開始時点の巡回ドキュメントの控え（差分の基準） */
baseline: MusePatrolDoc;
/** 開始前の自動Push設定（終了時に戻す） */
autoSyncWasEnabled: boolean;
}

function isRecord(v: unknown): v is Record<string, unknown> {
return typeof v === 'object' && v!== null &&!Array.isArray(v);
}

export function loadPatrolSession(): PatrolSession | null {
try {
const raw = localStorage.getItem(PATROL_SESSION_STORAGE_KEY);
if (!raw) return null;
const parsed: unknown = JSON.parse(raw);
if (!isRecord(parsed)) return null;
if (typeof parsed.startedAt!== 'string' ||!parsed.startedAt) return null;
if (!isRecord(parsed.baseline)) return null;
return {
startedAt: parsed.startedAt,
baseline: parsed.baseline as unknown as MusePatrolDoc,
autoSyncWasEnabled: parsed.autoSyncWasEnabled!== false,
};
} catch {
return null;
}
}

export function isPatrolSessionActive(): boolean {
return loadPatrolSession()!== null;
}

export function notifyPatrolSessionChanged(): void {
try {
if (typeof window!== 'undefined') {
window.dispatchEvent(new Event(PATROL_SESSION_EVENT));
}
} catch {
/* noop */
}
}

export function savePatrolSession(session: PatrolSession): void {
try {
localStorage.setItem(PATROL_SESSION_STORAGE_KEY, JSON.stringify(session));
} catch {
/* storage unavailable */
}
notifyPatrolSessionChanged();
}

export function clearPatrolSession(): void {
try {
localStorage.removeItem(PATROL_SESSION_STORAGE_KEY);
} catch {
/* storage unavailable */
}
notifyPatrolSessionChanged();
}

/** セッション状態の変化（開始・終了・別タブでの変更）を購読する */
export function subscribePatrolSessionChanges(cb: () => void): () => void {
if (typeof window === 'undefined') return () => {};
const onStorage = (e: StorageEvent) => {
if (e.key === PATROL_SESSION_STORAGE_KEY) cb();
};
window.addEventListener(PATROL_SESSION_EVENT, cb);
window.addEventListener('storage', onStorage);
return () => {
window.removeEventListener(PATROL_SESSION_EVENT, cb);
window.removeEventListener('storage', onStorage);
};
}

// ---------------------------------------------------------------------------
// 差分（開始時控え → 現在）
// ---------------------------------------------------------------------------

function byId<T extends { id: string}>(arr: T[] | undefined): Map<string, T> {
const map = new Map<string, T>();
for (const item of arr || []) map.set(item.id, item);
return map;
}

/** ID持ちコレクションの「新規＋変更」の件数（削除は墓標側で数える） */
function countCollectionChanges<T extends { id: string}>(base: T[] | undefined, cur: T[] | undefined): number {
const baseMap = byId(base);
let n = 0;
for (const item of cur || []) {
const prev = baseMap.get(item.id);
if (!prev || JSON.stringify(prev)!== JSON.stringify(item)) n += 1;
}
return n;
}

function countNewIds(base: string[] | undefined, cur: string[] | undefined): number {
const baseSet = new Set(base || []);
let n = 0;
for (const id of cur || []) if (!baseSet.has(id)) n += 1;
return n;
}

function recommendationKey(r: MusePatrolRecommendation): string {
const { createdAt: _createdAt,...rest} = r;
return JSON.stringify(rest);
}

function countRecommendationChanges(
base: MusePatrolRecommendation[] | undefined,
cur: MusePatrolRecommendation[] | undefined
): number {
const baseMap = new Map<string, MusePatrolRecommendation>();
for (const r of base || []) baseMap.set(r.problemId, r);
let n = 0;
for (const r of cur || []) {
const prev = baseMap.get(r.problemId);
if (!prev || recommendationKey(prev)!== recommendationKey(r)) n += 1;
}
return n;
}

export interface PatrolDocDiff {
/** 新規・変更された講評（全 author） */
changedComments: MusePatrolRecordComment[];
/** 新規・変更されたおすすめ（problemId 単位、createdAt の差は無視） */
changedRecommendations: MusePatrolRecommendation[];
/** 今回増えた墓標（削除しようとしている対象） */
newDeletedCommentIds: string[];
newDeletedEntryIds: string[];
newDeletedProblemNoteIds: string[];
/** 未送信の変更の総件数（バナー表示用） */
changeCount: number;
}

export function diffPatrolDocs(
base: MusePatrolDoc | null,
cur: MusePatrolDoc | null
): PatrolDocDiff {
const empty: PatrolDocDiff = {
changedComments: [],
changedRecommendations: [],
newDeletedCommentIds: [],
newDeletedEntryIds: [],
newDeletedProblemNoteIds: [],
changeCount: 0,
};
if (!cur) return empty;
const b: Partial<MusePatrolDoc> = base || {};

const baseComments = byId(b.recordComments);
const changedComments = (cur.recordComments || []).filter((c) => {
const prev = baseComments.get(c.id);
return!prev || JSON.stringify(prev)!== JSON.stringify(c);
});

const baseRecs = new Map<string, MusePatrolRecommendation>();
for (const r of b.recommendations || []) baseRecs.set(r.problemId, r);
const changedRecommendations = (cur.recommendations || []).filter((r) => {
const prev = baseRecs.get(r.problemId);
return!prev || recommendationKey(prev)!== recommendationKey(r);
});

const newDeletedCommentIds = (cur.deletedCommentIds || []).filter(
(id) =>!(b.deletedCommentIds || []).includes(id)
);
const newDeletedEntryIds = (cur.deletedEntryIds || []).filter(
(id) =>!(b.deletedEntryIds || []).includes(id)
);
const newDeletedProblemNoteIds = (cur.deletedProblemNoteIds || []).filter(
(id) =>!(b.deletedProblemNoteIds || []).includes(id)
);

let changeCount = 0;
changeCount += countCollectionChanges(b.entries, cur.entries);
changeCount += changedComments.length;
changeCount += countCollectionChanges(b.problemNotes, cur.problemNotes);
changeCount += countCollectionChanges(b.replies, cur.replies);
changeCount += countCollectionChanges(b.talkMessages, cur.talkMessages);
changeCount += countRecommendationChanges(b.recommendations, cur.recommendations);
changeCount += newDeletedCommentIds.length;
changeCount += newDeletedEntryIds.length;
changeCount += newDeletedProblemNoteIds.length;
changeCount += countNewIds(b.deletedTalkMessageIds, cur.deletedTalkMessageIds);
changeCount += countNewIds(b.deletedReplyIds, cur.deletedReplyIds);
changeCount += countCollectionChanges(b.issueDrafts, cur.issueDrafts);
changeCount += countNewIds(b.deletedIssueDraftIds, cur.deletedIssueDraftIds);
changeCount += countCollectionChanges(b.patrolHealthLogs, cur.patrolHealthLogs);
if ((b.patternsText || '')!== (cur.patternsText || '')) changeCount += 1;
if ((b.instructionsText || '')!== (cur.instructionsText || '')) changeCount += 1;

return {
changedComments,
changedRecommendations,
newDeletedCommentIds,
newDeletedEntryIds,
newDeletedProblemNoteIds,
changeCount,
};
}

/** バナー表示用: 未送信の変更件数 */
export function countPatrolDocChanges(
base: MusePatrolDoc | null,
cur: MusePatrolDoc | null
): number {
return diffPatrolDocs(base, cur).changeCount;
}

// ---------------------------------------------------------------------------
// 未対応Inbox（Issue #14）
// ---------------------------------------------------------------------------

/** 質問らしい本文か（？ /? / 文末の「〜ですか」等）。あくまで印付け用 */
export function isQuestionLike(body: string): boolean {
const text = body || '';
if (/[？?]/.test(text)) return true;
return /(?:ですか|ますか|でしょうか|ないですか|ますでしょうか)[。！!]?\s*$/.test(text.trim());
}

export type PatrolInboxItem =
| {
kind: 'reply';
id: string;
targetType: 'entry' | 'comment' | 'problemNote';
targetId: string;
body: string;
createdAt: string;
isQuestion: boolean;
}
| { kind: 'entry'; id: string; body: string; createdAt: string; isQuestion: boolean}
| {
kind: 'talk';
id: 'talk';
count: number;
body: string;
createdAt: string;
isQuestion: boolean;
};

/**
* 君（author='user'）の書き込みのうち、まだ Muse が応答していないものを集める。
* - 返信: その targetId への、それより後の muse 返信が無いもの
* - 日記エントリ（君からのコメント欄）: そのエントリへの muse 返信が後に無いもの
* - トーク: 最後の muse 発言より後の user 発言をまとめて1件（件数つき）
* 並びは古い順（見落としを防ぐため）。
*/
export function buildPatrolInbox(doc: MusePatrolDoc | null): PatrolInboxItem[] {
if (!doc) return [];
const items: PatrolInboxItem[] = [];
const replies = doc.replies || [];

const hasLaterMuseReply = (targetId: string, afterIso: string): boolean =>
replies.some(
(r) => r.targetId === targetId && r.author === 'muse' && (r.createdAt || '') > (afterIso || '')
);

for (const r of replies) {
if (r.author!== 'user') continue;
if (hasLaterMuseReply(r.targetId, r.createdAt)) continue;
items.push({
kind: 'reply',
id: r.id,
targetType: r.targetType,
targetId: r.targetId,
body: r.body,
createdAt: r.createdAt,
isQuestion: isQuestionLike(r.body),
});
}

for (const e of doc.entries || []) {
if (e.author!== 'user') continue;
if (hasLaterMuseReply(e.id, e.createdAt)) continue;
items.push({
kind: 'entry',
id: e.id,
body: e.body,
createdAt: e.createdAt,
isQuestion: isQuestionLike(e.body),
});
}

const talk = [...(doc.talkMessages || [])].sort((a, b) =>
(a.createdAt || '') < (b.createdAt || '')? -1: (a.createdAt || '') > (b.createdAt || '')? 1: 0
);
let lastMuseIdx = -1;
talk.forEach((m, i) => {
if (m.author === 'muse') lastMuseIdx = i;
});
const pendingTalk = talk.slice(lastMuseIdx + 1).filter((m) => m.author === 'user');
if (pendingTalk.length > 0) {
const latest = pendingTalk[pendingTalk.length - 1];
items.push({
kind: 'talk',
id: 'talk',
count: pendingTalk.length,
body: latest.body,
createdAt: latest.createdAt,
isQuestion: pendingTalk.some((m) => isQuestionLike(m.body)),
});
}

items.sort((a, b) =>
(a.createdAt || '') < (b.createdAt || '')? -1: (a.createdAt || '') > (b.createdAt || '')? 1: 0
);
return items;
}

// ---------------------------------------------------------------------------
// 送信前チェック（Issue #12）
// ---------------------------------------------------------------------------

/** 講評本文に「質問」の節があるか（見出し行、または単独の「質問」ラベル行） */
export function hasQuestionSection(body: string): boolean {
const lines = (body || '').split(/\r?\n/);
for (const raw of lines) {
const line = raw.trim();
if (/^#{1,6}\s.*質問/.test(line)) return true;
if (/^(?:\*\*|)?\s*(?:（[^）]*）)?\s*[:：]?\s*$/.test(line)) return true;
}
return false;
}

function normalizeForSimilarity(text: string): string {
return (text || '')
.toLowerCase()
.replace(/[\s　、。・:：;；!！?？「」『』（）()[\]\-—ー~〜]/g, '');
}

function charBigrams(text: string): Set<string> {
const set = new Set<string>();
for (let i = 0; i + 1 < text.length; i += 1) set.add(text.slice(i, i + 2));
return set;
}

/** テーマと理由の近さ（文字バイグラムの Jaccard。包含関係も拾う）。0〜1 */
export function textSimilarity(a: string, b: string): number {
const na = normalizeForSimilarity(a);
const nb = normalizeForSimilarity(b);
if (!na ||!nb) return 0;
if (na === nb) return 1;
if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return 1;
const ba = charBigrams(na);
const bb = charBigrams(nb);
if (ba.size === 0 || bb.size === 0) return 0;
let inter = 0;
for (const g of ba) if (bb.has(g)) inter += 1;
return inter / (ba.size + bb.size - inter);
}

/** テーマと理由が「ほぼ同文」と言える閾値 */
export const REC_THEME_REASON_SIMILARITY_THRESHOLD = 0.5;

export interface PatrolCheckIssue {
kind: string;
/** ジャンプ先の種別 */
targetType?: 'comment' | 'recommendation' | 'entry' | 'problemNote' | 'inbox';
targetId?: string;
message: string;
}

export interface PatrolPreSendCheckResult {
errors: PatrolCheckIssue[];
warnings: PatrolCheckIssue[];
}

/**
* 送信前チェック。検査対象は開始時控えとの差分で増えた・変わった分だけ。
* 要修正（errors）がある間は送信しない。警告（warnings）は送信可。
*/
export function runPatrolPreSendCheck(
base: MusePatrolDoc | null,
cur: MusePatrolDoc | null,
inboxCount: number
): PatrolPreSendCheckResult {
const errors: PatrolCheckIssue[] = [];
const warnings: PatrolCheckIssue[] = [];
if (!cur) return { errors, warnings};
const diff = diffPatrolDocs(base, cur);

for (const c of diff.changedComments) {
if (c.author!== 'muse') continue;
if (!hasQuestionSection(c.body)) {
errors.push({
kind: 'comment-no-question',
targetType: 'comment',
targetId: c.id,
message: '講評に「質問」の節がありません（最後に質問だけを集めた節を付けてください）',
});
}
if (!c.related || c.related.length === 0) {
warnings.push({
kind: 'comment-no-related',
targetType: 'comment',
targetId: c.id,
message: '関連が付いていない講評があります（本文で触れた記録・問題には関連を付けてください）',
});
}
}

for (const r of diff.changedRecommendations) {
const theme = (r.displayTitle || '').trim();
if (theme && textSimilarity(theme, r.reason || '') >= REC_THEME_REASON_SIMILARITY_THRESHOLD) {
errors.push({
kind: 'recommendation-theme-reason-similar',
targetType: 'recommendation',
targetId: r.problemId,
message: `おすすめ「${r.problemTitle || r.problemId}」のテーマと理由がほぼ同じ文になっています`,
});
}
if (!r.related || r.related.length === 0) {
errors.push({
kind: 'recommendation-no-related',
targetType: 'recommendation',
targetId: r.problemId,
message: `おすすめ「${r.problemTitle || r.problemId}」に関連問題がありません`,
});
}
}

const replies = cur.replies || [];
const repliedTargetIds = new Set(replies.map((r) => r.targetId));
for (const id of diff.newDeletedCommentIds) {
if (repliedTargetIds.has(id)) {
errors.push({
kind: 'delete-replied-comment',
targetType: 'comment',
targetId: id,
message: '返信が付いている講評を削除しようとしています（返信が宙に浮くため削除できません）',
});
}
}
for (const id of diff.newDeletedEntryIds) {
if (repliedTargetIds.has(id)) {
errors.push({
kind: 'delete-replied-entry',
targetType: 'entry',
targetId: id,
message: '返信が付いている日記エントリを削除しようとしています（返信が宙に浮くため削除できません）',
});
}
}
for (const id of diff.newDeletedProblemNoteIds) {
if (repliedTargetIds.has(id)) {
errors.push({
kind: 'delete-replied-problem-note',
targetType: 'problemNote',
targetId: id,
message: '返信が付いている書き込みを削除しようとしています（返信が宙に浮くため削除できません）',
});
}
}

if (inboxCount > 0) {
warnings.push({
kind: 'inbox-remains',
targetType: 'inbox',
message: `未対応Inboxが ${inboxCount}件 残っています`,
});
}

return { errors, warnings};
}
