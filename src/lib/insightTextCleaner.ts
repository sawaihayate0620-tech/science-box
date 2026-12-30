/**
* 経験則ノートの本文を「気づきメモ」用の素の文章に整えるクリーナー。
*
* 引用ノートのテンプレート（### 引用・着眼点 / ### 普遍的な教訓・マイルール /
* > 引用マーカー / プレフィックス）は、気づきメモに持ち込むと
* 余計な足場になるため取り除く。本文そのもの（数式・箇条書き）は保持する。
*/

const SCAFFOLD_HEADINGS = [
'引用・着眼点',
'引用',
'着眼点',
'普遍的な教訓・マイルール',
'普遍的な教訓',
'教訓・マイルール',
'教訓',
'マイルール',
];

/** タイトル先頭のを取り除く */
export function cleanNoteTitleForInsight(title: string): string {
return (title || '').replace(/^\s*【要点】\s*/, '').trim();
}

/** ノート本文から足場（見出し・引用マーカー・空プレースホルダ）を取り除く */
export function cleanInsightText(raw: string): string {
const lines = (raw || '').split('\n');
const out: string[] = [];

for (let line of lines) {
// 引用マーカーを剥がす（> が重なっている場合も）
while (/^\s*>\s?/.test(line)) {
line = line.replace(/^\s*>\s?/, '');
}

const trimmed = line.trim();

// 足場見出し行は丸ごと捨てる
const headingMatch = trimmed.match(/^#{1,6}\s*(.+?)\s*$/);
if (headingMatch && SCAFFOLD_HEADINGS.includes(headingMatch[1].replace(/[:：]$/, ''))) {
continue;
}
// それ以外の見出しは # を外して本文として残す
if (headingMatch) {
line = headingMatch[1];
}

// 先頭の ・ の重なりを1つに畳む（引用変換で「・ ・」になるケース）
line = line.replace(/^(\s*)・\s*・\s*/, '$1・');

// 空のプレースホルダ行（・ / - / * だけの行）は捨てる
const bare = line.trim();
if (bare === '・' || bare === '-' || bare === '*' || bare === '・ ') {
continue;
}

out.push(line.replace(/\s+$/, ''));
}

// 空行の連続を最大1行に畳み、前後の空行を落とす
const result: string[] = [];
let prevBlank = true; // 先頭の空行を落とすため true から始める
for (const line of out) {
const isBlank = line.trim() === '';
if (isBlank && prevBlank) continue;
result.push(line);
prevBlank = isBlank;
}
while (result.length > 0 && result[result.length - 1].trim() === '') result.pop();

return result.join('\n').trim();
}

/** ノート1件から、気づきメモへ入れる文章を組み立てる */
export function composeInsightTextFromNote(note: { title?: string; content?: string}): string {
const title = cleanNoteTitleForInsight(note.title || '');
const body = cleanInsightText(note.content || '');
if (!body) return title;
if (!title) return body;
if (body.includes(title)) return body;
return `${title}\n${body}`;
}
