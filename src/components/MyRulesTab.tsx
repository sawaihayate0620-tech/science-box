/**
* @license
* SPDX-License-Identifier: Apache-2.0
*/

/**
* マイルール (My Rules)
*
* 経験則ノートでピン留めしたノート（CrossProblemNote.isPinned === true）だけを
* 集めた独立タブ。ピン留めは「移動」であり、ピン留めされたノートは
* 経験則ノート側には表示されない。ピンは Gist 同期されるノートデータ側に
* 保存されるため、端末を変えても引き継がれる。
* ノートの編集は、経験則ノートと共通の CrossNoteEditor（3マス穴埋め／
* 自由記述・write-through 保存）で行う。保存は onSaveNote 経由で、
* isPinned は true のまま維持される。
* ノート詳細では、経験則ノートと同じ LinkedCheatSheetsSection で
* 紐づけチートシートの閲覧・追加・編集ができる。
*/

import React, { useCallback, useEffect, useMemo, useState} from 'react';
import {
Pin,
PinOff,
X,
BookOpen,
Link2,
ChevronRight,
Edit3,
CheckSquare,
Check,
Pencil,
} from 'lucide-react';
import PixelIcon from './PixelIcon';
import { confirmDialog } from './ui/confirm-dialog';
import { CrossProblemNote, MathProblem, ProblemFolder} from '../types';
import { loadCrossNoteFields, saveCrossNoteFields} from '../lib/crossNoteStorage';
import { CrossNoteEditor} from './CrossNoteEditor';
import { LinkedCheatSheetsSection} from './LinkedCheatSheetsSection';
import NoteProposalInbox from './NoteProposalInbox';
import type { MuseNoteProposal } from '../lib/musePatrol';
import NoteQuickEdit from './NoteQuickEdit';
import DirectWriteToggle from './DirectWriteToggle';
import NoteBodyAnnotations from './NoteBodyAnnotations';
import NoteWholeComments from './NoteWholeComments';
import NoteCommentResponses from './NoteCommentResponses';
import NotesTabSwitcher from './NotesTabSwitcher';
import { openNoteCommentCount } from '../lib/noteAnnotations';
import { resolveNoteFieldGroup } from '../lib/noteFieldGroups';

interface MyRulesTabProps {
notes: CrossProblemNote[];
problems: MathProblem[];
folders?: ProblemFolder[];
tags?: string[];
onSaveNote: (note: CrossProblemNote) => void;
/** 紐づいた問題を押したら「次にどうする？」窓を開く（解説へ直接飛ばない。v347〜） */
onNextAction: (problemId: string) => void;
/** 空状態から経験則ノートタブへ移動する */
onGoToNotes?: () => void;
/** ノート提案（v197〜。ピン留め済みノートへの提案だけを受信箱に出す） */
noteProposals?: MuseNoteProposal[];
onApplyProposalNotes?: (
updates: CrossProblemNote[],
creations: {
title: string;
content: string;
relatedProblemIds?: string[];
bulletGroupLinks?: CrossProblemNote['bulletGroupLinks'];
recentProposalChanges?: CrossProblemNote['recentProposalChanges'];
}[]
) => Promise<{ createdIds: string[]; saved: boolean }>;
onSetNoteProposalStatus?: (
proposalId: string,
status: 'applied' | 'rejected',
extra?: { appliedLines?: string[]; appliedNoteId?: string }
) => void;
/** ノート提案の一括取り込み前に操作前スナップショットを取る（v234〜） */
onBeforeBulkNoteProposalApply?: () => Promise<boolean>;
}


export default function MyRulesTab({
notes,
problems,
folders,
tags,
onSaveNote,
onNextAction,
onGoToNotes,
noteProposals = [],
onApplyProposalNotes,
onSetNoteProposalStatus,
onBeforeBulkNoteProposalApply,
}: MyRulesTabProps) {
const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
const [isEditing, setIsEditing] = useState(false);
const [isQuickEditing, setIsQuickEditing] = useState(false);
const [showMoveSheet, setShowMoveSheet] = useState(false);
// 複数選択モード（書き込み許可の一括付与専用・v205〜）
const [isSelectMode, setIsSelectMode] = useState(false);
const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
const [isPermModalOpen, setIsPermModalOpen] = useState(false);
const [permValue, setPermValue] = useState<boolean>(true);
const [permResultMessage, setPermResultMessage] = useState<string | null>(null);


const pinnedNotes = useMemo(
() => notes.filter((n) => n.isPinned === true),
[notes]
);

const exitSelectMode = useCallback(() => {
setIsSelectMode(false);
setSelectedIds(new Set());
}, []);

const toggleSelectNote = useCallback((id: string) => {
setSelectedIds((prev) => {
const next = new Set(prev);
if (next.has(id)) next.delete(id);
else next.add(id);
return next;
});
}, []);

// 書き込み許可の一括適用（directWriteAllowed だけを書き換え、他の項目は保持する）
const handleApplyPerm = useCallback(async () => {
const targets = pinnedNotes.filter((n) => selectedIds.has(n.id));
if (targets.length === 0) return;
const ok = await confirmDialog({
message: `${targets.length}件のノートの書き込み許可を${permValue ? '付けます' : '外します'}か？`,
confirmText: '適用する',
});
if (!ok) return;
const now = new Date().toISOString();
let changed = 0;
targets.forEach((note) => {
if ((note.directWriteAllowed === true) !== permValue) {
onSaveNote({ ...note, directWriteAllowed: permValue, updatedAt: now });
changed += 1;
}
});
setIsPermModalOpen(false);
exitSelectMode();
setPermResultMessage(
changed === 0
? '変更はありませんでした'
: `${changed}件のノートの書き込み許可を${permValue ? '付けました' : '外しました'}`
);
}, [pinnedNotes, selectedIds, permValue, onSaveNote, exitSelectMode]);

const problemById = useMemo(() => {
const map = new Map<string, MathProblem>();
problems.forEach((p) => map.set(p.id, p));
return map;
}, [problems]);

// 所属分野（大分類）マスター: 経験則ノートと共通（CrossNoteEditor へ渡す）
const [customFields, setCustomFields] = useState<string[]>(() => loadCrossNoteFields());

// 分野（大分類）の保存・更新ハンドラ（経験則ノートと同一ロジック）
const handleSaveFields = useCallback((
updatedFields: string[],
renames?: Record<string, string>,
deletedReassignments?: Record<string, string>
) => {
saveCrossNoteFields(updatedFields);
setCustomFields(updatedFields);

if ((renames && Object.keys(renames).length > 0) || (deletedReassignments && Object.keys(deletedReassignments).length > 0)) {
notes.forEach((note) => {
let updatedField = note.field;
let needsSave = false;
if (renames && note.field && renames[note.field]) {
updatedField = renames[note.field];
needsSave = true;
}
if (deletedReassignments && note.field && deletedReassignments[note.field]) {
updatedField = deletedReassignments[note.field];
needsSave = true;
}
if (needsSave) {
onSaveNote({...note, field: updatedField, updatedAt: new Date().toISOString()});
}
});
}
}, [notes, onSaveNote]);

// フォーカス中のノート（ピンが外れたら自動的に一覧へ戻る）
const focusedNote = focusedNoteId
? pinnedNotes.find((n) => n.id === focusedNoteId)?? null
: null;

// フォーカスが切り替わったら編集モードは解除する
useEffect(() => {
setIsEditing(false);
setIsQuickEditing(false);
setShowMoveSheet(false);
}, [focusedNoteId]);

const handleUnpin = (note: CrossProblemNote) => {
onSaveNote({
...note,
isPinned: false,
updatedAt: new Date().toISOString(),
});
setFocusedNoteId(null);
};


return (
<div className="flex-1 w-full px-3 sm:px-5 lg:px-6 py-4 sm:py-6 pb-16">
<NotesTabSwitcher current="myRules" onGoToNotes={onGoToNotes} />
{/* Header */}
<div className="flex items-center gap-2.5 mb-1.5">
<PixelIcon name="myRules" size={28} tile />
<h2 className="text-lg sm:text-xl font-black text-slate-900">マイルール</h2>
{pinnedNotes.length > 0 && (
<span className="text-[11px] px-2 py-0.5 rounded-full font-mono font-bold bg-amber-100 text-amber-800 border border-amber-200/70">
{pinnedNotes.length}
</span>
)}
{!focusedNote && (
<div className="ml-auto flex items-center gap-1.5">
<button
type="button"
data-testid="myrules-select-mode-btn"
onClick={() => {
if (isSelectMode) exitSelectMode();
else setIsSelectMode(true);
}}
className={`px-2.5 py-1.5 rounded-lg font-bold shrink-0 border transition-all flex items-center gap-1 cursor-pointer text-xs ${
isSelectMode
? 'bg-blue-600 text-white border-blue-600'
: 'bg-white hover:bg-blue-50 text-slate-600 hover:text-slate-900 border-slate-200'
}`}
title="ノートを複数選んで、書き込み許可をまとめて付け外し"
>
<CheckSquare className="w-3.5 h-3.5" />
<span>{isSelectMode ? '選択を終了' : '複数選択'}</span>
</button>
</div>
)}
</div>
<p className="text-[11px] sm:text-xs text-slate-500 mb-5 ml-0.5">
経験則ノートから移行した、あなたの正典コレクションです。ここで直接編集できます（移行したノートは経験則ノートには表示されません）。
</p>

{permResultMessage && (
<div
data-testid="myrules-bulk-result"
className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 mb-4"
>
<span>{permResultMessage}</span>
<button
type="button"
onClick={() => setPermResultMessage(null)}
className="p-0.5 text-emerald-600 hover:text-emerald-900 rounded cursor-pointer shrink-0"
title="閉じる" aria-label="閉じる"
>
<X className="w-3.5 h-3.5" />
</button>
</div>
)}

{isSelectMode && !focusedNote && (
<div
data-testid="myrules-bulk-bar"
className="bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-2 mb-4"
>
<span className="text-xs font-extrabold text-blue-800">{selectedIds.size}件選択中</span>
<button
type="button"
data-testid="myrules-bulk-select-all-btn"
onClick={() => setSelectedIds(new Set(pinnedNotes.map((n) => n.id)))}
className="px-2.5 py-1.5 bg-white hover:bg-blue-100 text-blue-700 font-bold rounded-lg text-[11px] border border-blue-200 transition-colors cursor-pointer"
>
全選択
</button>
<button
type="button"
data-testid="myrules-bulk-perm-btn"
onClick={() => setIsPermModalOpen(true)}
disabled={selectedIds.size === 0}
className="px-3 py-1.5 bg-violet-600 hover:bg-violet-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-extrabold rounded-lg text-[11px] transition-colors cursor-pointer"
>
書き込み許可
</button>
<button
type="button"
onClick={() => setSelectedIds(new Set())}
disabled={selectedIds.size === 0}
className="px-2.5 py-1.5 bg-white hover:bg-slate-100 disabled:opacity-50 text-slate-600 font-bold rounded-lg text-[11px] border border-slate-200 transition-colors cursor-pointer"
>
選択解除
</button>
<button
type="button"
onClick={exitSelectMode}
className="px-2.5 py-1.5 bg-white hover:bg-slate-100 text-slate-600 font-bold rounded-lg text-[11px] border border-slate-200 transition-colors cursor-pointer ml-auto"
>
終了
</button>
</div>
)}

{/* ノート提案の受信箱（v197〜。マイルールのノートへの提案だけ） */}
{onApplyProposalNotes && onSetNoteProposalStatus && (
<NoteProposalInbox
proposals={noteProposals}
notes={notes}
problems={problems}
pinnedOnly
onApplyProposalNotes={onApplyProposalNotes}
onSetProposalStatus={onSetNoteProposalStatus}
onBeforeBulkApply={onBeforeBulkNoteProposalApply}
/>
)}

{focusedNote? (
/* ===== Focus view ===== */
<div>
{isEditing? (
/* ===== Edit form: 経験則ノートと共通のエディタ ===== */
<div className="space-y-3 flex flex-col">
<CrossNoteEditor
note={focusedNote}
notes={notes}
problems={problems}
folders={folders}
tags={tags || []}
customFields={customFields}
onSaveFields={handleSaveFields}
onSaveNote={onSaveNote}
onComplete={() => setIsEditing(false)}
/>
</div>
): (
/* ===== Read view ===== */
<>
<h3 className="text-base sm:text-xl font-black text-slate-900 leading-snug break-words whitespace-normal mb-4">
{focusedNote.title || '（無題の経験則メモ）'}
</h3>

{/* Body (read-only, same rendering as the note detail) */}
<div className="border border-slate-200/90 rounded-2xl overflow-hidden bg-white shadow-2xs mb-4">
<div className="note-reading-body p-5 sm:p-6 bg-slate-50/50 text-slate-800 font-sans">
{isQuickEditing? (
<NoteQuickEdit
key={focusedNote.id}
testIdPrefix="myrules"
floatingActionsClassName="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40 flex flex-col items-end gap-2 no-print"
initialContent={focusedNote.content || ''}
onSave={(content) => {
onSaveNote({...focusedNote, content, updatedAt: new Date().toISOString()});
setIsQuickEditing(false);
}}
onCancel={() => setIsQuickEditing(false)}
onOpenFullEdit={() => {
setIsQuickEditing(false);
setIsEditing(true);
}}
/>
): focusedNote.content? (
<NoteBodyAnnotations
note={focusedNote}
problems={problems}
folders={folders}
tags={tags || []}
onSaveNote={onSaveNote}
onNextAction={onNextAction}
testIdPrefix="myrules"
/>
): (
<p className="text-xs text-slate-500 italic">本文が入力されていません。</p>
)}
</div>
</div>

{/* ノート自体へのコメント（v322〜） */}
<div className="mb-4">
<NoteWholeComments note={focusedNote} onSaveNote={onSaveNote} testIdPrefix="myrules" />
</div>
<div className="mb-4">
<NoteCommentResponses note={focusedNote} problems={problems} testIdPrefix="myrules" />
</div>

{/* 書き込み許可トグル（v199〜） */}
<div className="mb-4">
<DirectWriteToggle note={focusedNote} onSaveNote={onSaveNote} testIdPrefix="myrules" />
</div>

{/* Related problems */}
{(focusedNote.relatedProblemIds || []).length > 0 && (
<div className="mb-5">
<div className="flex items-center gap-1.5 text-xs font-extrabold text-indigo-950 mb-2">
<Link2 className="w-4 h-4 text-indigo-600" />
<span>関連問題（{(focusedNote.relatedProblemIds || []).length}問）</span>
</div>
<div className="flex flex-wrap gap-2">
{(focusedNote.relatedProblemIds || []).map((pid) => {
const prob = problemById.get(pid);
const label = prob
? prob.title || '（無題の問題）'
: '（削除された問題）';
return (
<button
key={pid}
type="button"
disabled={!prob}
onClick={() => prob && onNextAction(pid)}
className={`px-3 py-1.5 border rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs ${
prob
? 'bg-white hover:bg-indigo-50/70 border-indigo-200/90 text-slate-800 hover:text-indigo-900 cursor-pointer'
: 'bg-slate-50 border-slate-200 text-slate-500 cursor-not-allowed'
}`}
>
<span className="truncate max-w-[220px]">{label}</span>
{prob && <ChevronRight className="w-3 h-3 text-slate-500" />}
</button>
);
})}
</div>
</div>
)}

{/* Linked cheat sheets (same section as the 経験則ノート detail) */}
<div className="mb-5">
<LinkedCheatSheetsSection note={focusedNote} onSaveNote={onSaveNote} />
</div>

{/* Actions */}
<div className="flex flex-wrap gap-2">
<button
type="button"
onClick={() => setIsEditing(true)}
className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-2xs transition-all active:scale-95 cursor-pointer"
>
<Edit3 className="w-3.5 h-3.5" />
<span>詳しく編集</span>
</button>
<button
type="button"
onClick={() => handleUnpin(focusedNote)}
className="px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-amber-700 text-xs font-extrabold flex items-center gap-1.5 shadow-2xs hover:bg-amber-50 transition-colors cursor-pointer"
title="ピン留めを外して経験則ノートの一覧に戻します"
>
<PinOff className="w-3.5 h-3.5" />
<span>経験則ノートに戻す</span>
</button>
</div>

{/* Floating buttons: 読み画面に常時表示（v197〜）。
    v198: 縦並び（編集が上・移動が下）に変更し、位置は浮き閉じるボタンと同じ
    基準（下タブ 64px + セーフエリア + 1.5rem / right-4）へ統一。
    旧 sm:bottom-6 はタブレット幅で下タブに重なっていた */}
{!isQuickEditing && (
<div className="fixed bottom-[calc(64px+env(safe-area-inset-bottom)+1.5rem)] right-4 z-40 flex flex-col items-end gap-2 no-print">
<button
type="button"
data-testid="myrules-quick-edit-btn"
onClick={() => setIsQuickEditing(true)}
className="h-11 px-4 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-lg flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
>
<span>✎ 編集</span>
</button>
<button
type="button"
data-testid="myrules-move-btn"
onClick={() => setShowMoveSheet(true)}
className="h-11 px-4 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-extrabold shadow-lg flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
>
<span>⇄ 移動</span>
</button>
</div>
)}

{/* 移動シート: 他のマイルールへ直接ジャンプ＋一覧に戻る（v197〜） */}
{showMoveSheet && (
<div className="fixed inset-0 z-50 no-print">
<div className="absolute inset-0 bg-slate-900/40" onClick={() => setShowMoveSheet(false)} aria-hidden="true" />
<div
data-testid="myrules-move-sheet"
className="absolute inset-x-0 bottom-0 bg-white rounded-t-2xl shadow-2xl max-h-[75vh] flex flex-col animate-in slide-in-from-bottom duration-200"
>
<div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
<span className="text-sm font-black text-slate-900">移動先を選ぶ</span>
<button
type="button"
onClick={() => setShowMoveSheet(false)}
className="p-1.5 text-slate-500 hover:text-slate-700 rounded-lg cursor-pointer"
aria-label="閉じる"
>
<X className="w-4.5 h-4.5" />
</button>
</div>
<div className="overflow-y-auto p-3 space-y-1.5">
<button
type="button"
data-testid="myrules-move-to-list"
onClick={() => {
setShowMoveSheet(false);
setFocusedNoteId(null);
}}
className="w-full text-left px-3.5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-sm font-extrabold text-slate-700 cursor-pointer"
>
← 一覧に戻る
</button>
{pinnedNotes.filter((n) => n.id !== focusedNote.id).map((n) => (
<button
key={n.id}
type="button"
data-testid={`myrules-move-to-${n.id}`}
onClick={() => {
setShowMoveSheet(false);
setFocusedNoteId(n.id);
}}
className="w-full text-left px-3.5 py-3 rounded-xl bg-white border border-amber-200 hover:bg-amber-50 text-sm font-bold text-slate-800 cursor-pointer"
>
{n.title || '（無題の経験則メモ）'}
</button>
))}
{pinnedNotes.length <= 1 && (
<p className="text-xs text-slate-500 px-2 py-2">他にマイルールはありません。</p>
)}
</div>
</div>
</div>
)}
</>
)}
</div>
): pinnedNotes.length === 0? (
/* ===== Empty state ===== */
<div className="border border-dashed border-amber-300/80 bg-amber-50/40 rounded-2xl px-5 py-10 text-center">
<Pin className="w-8 h-8 text-amber-400 mx-auto mb-3" />
<p className="text-sm font-bold text-slate-700 mb-1.5">
まだマイルールがありません
</p>
<p className="text-xs text-slate-500 leading-relaxed mb-5">
経験則ノートで大切なノートを「マイルールへ移行」すると、
<br />
ここへ移動して集まります。
</p>
</div>
): (
/* ===== List view（v366: 題名と分野だけの1行リスト。未対応コメント件数だけ残す） ===== */
<div className="bg-white rounded-2xl border border-amber-300/90 shadow-2xs divide-y divide-amber-100 overflow-hidden">
{pinnedNotes.map((note) => {
const openComments = openNoteCommentCount(note);
return (
<div
key={note.id}
onClick={() => {
if (isSelectMode) toggleSelectNote(note.id);
else setFocusedNoteId(note.id);
}}
className={`flex items-center gap-2 px-3 py-2.5 min-h-[44px] cursor-pointer transition-colors group ${
isSelectMode && selectedIds.has(note.id)
? 'bg-violet-50'
: 'hover:bg-amber-50/50'
}`}
>
{isSelectMode && (
<span
className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
selectedIds.has(note.id)
? 'bg-violet-600 border-violet-600 text-white'
: 'bg-white border-slate-300 text-transparent'
}`}
>
<Check className="w-3.5 h-3.5" />
</span>
)}
<h3 className="flex-1 min-w-0 truncate text-sm font-black text-slate-900 group-hover:text-amber-700 transition-colors">
{note.title || '（無題の経験則メモ）'}
</h3>
{openComments > 0 && (
<span data-testid="myrules-open-comments-badge" className="shrink-0 text-[10px] font-extrabold text-amber-800 bg-yellow-100 px-1.5 py-0.5 rounded-md border border-yellow-300">
💬 未対応{openComments}件
</span>
)}
<span className="shrink-0 text-[11px] font-bold text-slate-500">
{resolveNoteFieldGroup(note)}
</span>
{!isSelectMode && <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />}
</div>
);
})}
</div>
)}

{/* 書き込み許可の一括変更モーダル（複数選択モード専用・v205〜） */}
{isPermModalOpen && (
<div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
<div
data-testid="myrules-bulk-perm-modal"
className="bg-white rounded-2xl shadow-2xl border border-slate-100 max-w-md w-full flex flex-col p-4 text-slate-800"
>
<div className="flex items-center justify-between pb-2 border-b border-slate-100 mb-3 shrink-0">
<h4 className="font-extrabold text-slate-800 text-sm flex items-center gap-1.5">
<Pencil className="w-4 h-4 text-violet-600" />
<span>書き込み許可の一括変更（{selectedIds.size}件）</span>
</h4>
<button
type="button"
onClick={() => setIsPermModalOpen(false)}
className="p-1 text-slate-500 hover:text-slate-600 rounded-full cursor-pointer"
 aria-label="閉じる">
<X className="w-4 h-4" />
</button>
</div>
<p className="text-[11px] text-slate-500 leading-relaxed mb-3">
許可を付けたノートは、提案が届いたら承認を待たずに自動で本文へ反映されます。本文・分野・ピンは変わりません。
</p>
<div className="space-y-2">
<label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-violet-50/60">
<input
type="radio"
name="myrules-bulk-perm"
data-testid="myrules-bulk-perm-on"
checked={permValue === true}
onChange={() => setPermValue(true)}
className="accent-violet-600"
/>
<span className="text-xs font-extrabold text-slate-700">許可を付ける</span>
</label>
<label className="flex items-center gap-2 px-3 py-2.5 rounded-xl border border-slate-200 cursor-pointer hover:bg-violet-50/60">
<input
type="radio"
name="myrules-bulk-perm"
data-testid="myrules-bulk-perm-off"
checked={permValue === false}
onChange={() => setPermValue(false)}
className="accent-violet-600"
/>
<span className="text-xs font-extrabold text-slate-700">許可を外す</span>
</label>
</div>
<div className="flex items-center gap-2 pt-3 border-t border-slate-100 mt-3 shrink-0">
<button
type="button"
onClick={() => setIsPermModalOpen(false)}
className="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-lg transition-all cursor-pointer"
>
キャンセル
</button>
<button
type="button"
data-testid="myrules-bulk-perm-apply-btn"
onClick={handleApplyPerm}
className="flex-1 py-2 bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-xs rounded-lg transition-all cursor-pointer"
>
{selectedIds.size}件に適用する
</button>
</div>
</div>
</div>
)}
</div>
);
}
