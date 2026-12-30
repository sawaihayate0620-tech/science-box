import React, { useState} from 'react';
import {
List,
X,
FileText,
Zap,
Target,
Brain,
Shuffle,
BookOpenCheck,
Lightbulb,
NotebookPen,
LibraryBig,
StickyNote,
MessageCircleQuestion,
Search,
Sparkles,
NotebookTabs,
Compass,
ChevronRight,
type LucideIcon,
} from 'lucide-react';
import { chatAnswerHeadingLabel } from '../lib/chatExchangeTitle';
import { requestExplanationOpenAll } from '../lib/explanationStages';

// 問題詳細のフローティングボタン群に追加する「セクションへ移動」ナビ。
// 対象セクションは見出しテキストから動的に発見するので、問題ごとに
// 存在するセクションだけが一覧に出る（解説の章立て・AI質問・おすすめ等）。

interface JumpEntry {
key: string;
label: string;
Icon: LucideIcon;
chip: string;
el: HTMLElement;
isContainerTop?: boolean;
}

interface ClassifyResult {
label: string;
Icon: LucideIcon;
chip: string;
}

function classifyH4(rawText: string): ClassifyResult | null {
const t = rawText.replace(/\s+/g, ' ').trim();
if (!t) return null;
if (t.includes('解説マニュアル')) return null; // 章を包む見出しは対象外
if (t.includes('想起トレーニング')) return { label: '読み始めトレーニング', Icon: Zap, chip: 'bg-orange-100 text-orange-700'};
if (t.includes('本番戦略') || t.includes('突破口') || t.includes('読み始め')) return { label: '読み始め・方針', Icon: Target, chip: 'bg-indigo-100 text-indigo-700'};
if (t.includes('脳内実況')) return { label: '脳内実況', Icon: Brain, chip: 'bg-violet-100 text-violet-700'};
if (t.includes('別解')) return { label: '別解・検算', Icon: Shuffle, chip: 'bg-teal-100 text-teal-700'};
if (t.includes('模範解答')) return { label: '模範解答', Icon: BookOpenCheck, chip: 'bg-emerald-100 text-emerald-700'};
if (t.includes('メタ解法ルール') || t.includes('読み方の型')) return { label: '読み方の型', Icon: Lightbulb, chip: 'bg-amber-100 text-amber-700'};
if (t.includes('問題の再掲')) return { label: '問題の再掲', Icon: FileText, chip: 'bg-slate-200 text-slate-600'};
if (t.includes('型メモとの相互リンク') || t.startsWith('型メモ')) return { label: '型メモ連携', Icon: NotebookPen, chip: 'bg-rose-100 text-rose-700'};
if (t.includes('手順メモとの相互リンク')) return { label: '手順メモ連携', Icon: LibraryBig, chip: 'bg-cyan-100 text-cyan-700'};
if (t.includes('気づきメモ')) return { label: '気づきメモ', Icon: StickyNote, chip: 'bg-lime-100 text-lime-700'};
if (t.includes('AIへの質問')) return { label: 'AI質問', Icon: MessageCircleQuestion, chip: 'bg-sky-100 text-sky-700'};
// 番号付きの章見出しは、名前を整えて汎用的に取り込む
const stripped = t.replace(/^[^0-9０-９]*/, '');
if (/^[0-9０-９]+[.．、]/.test(stripped)) {
const core = stripped
.replace(/^[0-9０-９]+[.．、]\s*/, '')
.replace(/[]/g, '')
.split(/[：:(（]/)[0]
.trim()
.slice(0, 12);
if (core) return { label: core, Icon: Compass, chip: 'bg-slate-100 text-slate-600'};
}
return null;
}

function discoverEntries(): JumpEntry[] {
const container = document.getElementById('active-problem-container');
if (!container) return [];
const entries: JumpEntry[] = [];
const push = (el: HTMLElement, c: ClassifyResult, isContainerTop = false) => {
if (entries.some((e) => e.label === c.label)) return;
entries.push({ key: c.label, el, isContainerTop, label: c.label, Icon: c.Icon, chip: c.chip});
};
// 問題文 = 詳細の先頭
push(container, { label: '問題文', Icon: FileText, chip: 'bg-blue-100 text-blue-700'}, true);
container.querySelectorAll('h4').forEach((h) => {
// 開いている質疑応答の返答内の見出し（v361）: 閉じている間は画面に
// 無いので出てこない。開いたら「Q&A #2 疑問の核心」の形で並ぶ。
const chatCard = h.closest('[data-chat-exchange-card]');
if (chatCard) {
if (!h.closest('[data-chat-answer]')) return;
const core = chatAnswerHeadingLabel(h.textContent || '');
if (core) push(h as HTMLElement, { label: `Q&A #${chatCard.getAttribute('data-exchange-index')} ${core}`, Icon: Compass, chip: 'bg-sky-100 text-sky-700'});
return;
}
const c = classifyH4(h.textContent || '');
if (c) push(h as HTMLElement, c);
});
// 紐づいたノート・解法の切替（v362）: 見出しでない要素も移動先にする
container.querySelectorAll('[data-jump-heading]').forEach((h) => {
const c = classifyH4(h.textContent || '');
if (c) push(h as HTMLElement, c);
});
// おすすめブロックの小見出し（h5）
container.querySelectorAll('h5').forEach((h) => {
const chatCard = h.closest('[data-chat-exchange-card]');
if (chatCard) {
if (!h.closest('[data-chat-answer]')) return;
const core = chatAnswerHeadingLabel(h.textContent || '');
if (core) push(h as HTMLElement, { label: `Q&A #${chatCard.getAttribute('data-exchange-index')} ${core}`, Icon: Compass, chip: 'bg-sky-100 text-sky-700'});
return;
}
const t = (h.textContent || '').replace(/\s+/g, ' ').trim();
if (t.startsWith('類題')) {
push(h as HTMLElement, { label: '類題', Icon: Search, chip: 'bg-violet-100 text-violet-700'});
} else if (t.includes('効きそうな読み方の型')) {
push(h as HTMLElement, { label: '読み方の型のおすすめ', Icon: Sparkles, chip: 'bg-amber-100 text-amber-700'});
} else if (t.startsWith('関係する型メモ')) {
push(h as HTMLElement, { label: '関係する型メモ', Icon: NotebookTabs, chip: 'bg-rose-100 text-rose-700'});
}
});
// 文書順に並べ替え
entries.sort((a, b) => {
if (a.el === b.el) return 0;
const pos = a.el.compareDocumentPosition(b.el);
return pos & Node.DOCUMENT_POSITION_PRECEDING? 1: -1;
});
return entries;
}

export default function SectionJumpNav() {
const [open, setOpen] = useState(false);
const [entries, setEntries] = useState<JumpEntry[]>([]);

const toggle = () => {
if (!open) setEntries(discoverEntries());
setOpen((v) =>!v);
};

const jump = (entry: JumpEntry) => {
setOpen(false);
// 解説の段階表示（v31）で畳んだ章へも飛べるよう全部開く
requestExplanationOpenAll();
const el = entry.el;
requestAnimationFrame(() => {
try {
el.style.scrollMarginTop = '84px';
el.scrollIntoView({ behavior: 'smooth', block: 'start'});
} catch {
/* noop */
}
if (!entry.isContainerTop) {
const target = (el.closest('section') as HTMLElement | null) || el;
const prevShadow = target.style.boxShadow;
const prevTransition = target.style.transition;
target.style.transition = 'box-shadow 0.3s ease';
target.style.boxShadow = '0 0 0 3px rgba(245, 158, 11, 0.6)';
setTimeout(() => {
target.style.boxShadow = prevShadow;
target.style.transition = prevTransition;
}, 1600);
}
});
};

return (
<div className="relative">
<button
type="button"
id="section-jump-nav-btn"
onClick={toggle}
className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-teal-700 hover:bg-teal-800 text-white border border-teal-300 shadow-md hover:shadow-lg flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer"
title="セクションへ移動（問題文・読み始め・模範解答・AI質問・おすすめ等）"
aria-label="セクションへ移動"
>
{open? <X className="w-5 h-5 sm:w-6 sm:h-6" />: <List className="w-5 h-5 sm:w-6 sm:h-6" />}
</button>
{open && (
<div className="absolute right-[calc(100%+10px)] bottom-0 z-50 w-64 max-h-[62vh] overflow-y-auto bg-white rounded-2xl border border-slate-200 shadow-2xl p-2 animate-fadeIn">
<div className="px-2 pt-1.5 pb-1 text-[10px] font-extrabold text-slate-500">
セクションへ移動（タップでジャンプ）
</div>
{entries.length === 0 && (
<p className="px-2 py-2 text-xs text-slate-500">移動できるセクションが見つかりませんでした。</p>
)}
{entries.map((e) => (
<button
key={e.key}
type="button"
onClick={() => jump(e)}
className="min-h-[44px] w-full flex items-center gap-2.5 px-2 py-2 rounded-xl text-left hover:bg-slate-50 active:bg-slate-100 cursor-pointer transition-colors"
>
<span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${e.chip}`}>
<e.Icon className="w-4 h-4" />
</span>
<span className="flex-1 min-w-0 text-xs font-extrabold text-slate-700 truncate">{e.label}</span>
<ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
</button>
))}
<div className="px-2 pt-1 pb-1.5 text-[10px] text-slate-500 leading-relaxed">
この問題にあるセクションだけを表示しています。
</div>
</div>
)}
</div>
);
}
