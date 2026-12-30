// firebaseSync.ts から切り出したモジュール。削除済みIDの記録は Gist 同期のゾンビ復活防止に使う。
// localStorage キー（science_deleted_problem_ids / science_deleted_cross_note_ids）は既存データ互換のため変更禁止。

// 削除済みIDをローカルに保持するキー（ゾンビ問題・復活防止）
export const LOCAL_DELETED_PROBLEMS_KEY = 'science_deleted_problem_ids';
export const LOCAL_DELETED_CROSS_NOTES_KEY = 'science_deleted_cross_note_ids';
export const LOCAL_DELETED_SUBCONSCIOUS_MEMOS_KEY = 'science_deleted_subconscious_memo_ids';
export const LOCAL_DELETED_CORRECTION_RECORDS_KEY = 'science_deleted_correction_record_ids';
export const LOCAL_DELETED_TRIGGER_CARDS_KEY = 'science_deleted_trigger_card_ids';
export const LOCAL_DELETED_SOLUTION_THEMES_KEY = 'science_deleted_solution_theme_ids';
export const LOCAL_DELETED_MISTAKE_RECORDS_KEY = 'science_deleted_mistake_record_ids';
export const LOCAL_DELETED_SELECTED_MISTAKES_KEY = 'science_deleted_selected_mistake_ids';
export const LOCAL_DELETED_FOLDERS_KEY = 'science_deleted_folder_ids';
export const LOCAL_DELETED_SIDE_MEMOS_KEY = 'science_deleted_side_memo_ids';
// ノート内の子要素（紐づけチートシート・ヒューリスティックカード）は
// ID和集合で合体するため、墓標が無いと古い端末から復活する（v227）
export const LOCAL_DELETED_LINKED_SHEETS_KEY = 'science_deleted_linked_sheet_ids';
export const LOCAL_DELETED_HEURISTIC_CARDS_KEY = 'science_deleted_heuristic_card_ids';
// チャットメッセージ（問題・経験則ノート・解法辞典）の削除墓標（v290）。
// 値は「親ID:メッセージID」。メッセージIDは新規追加のたびに新しくなるので
// 付け直しの問題は無く、単純な墓標でよい。
export const LOCAL_DELETED_CHAT_MESSAGES_KEY = 'science_deleted_chat_message_ids';
// 関連問題リンクの解除／付け直し（v290）。リンクは付け直せるため、
// 「所有者ID:問題ID@時刻」の形で解除と付け直しの両方を記録し、
// 新しい方を勝たせる（単純な墓標だと一度外したリンクを二度と付けられない）。
export const LOCAL_REMOVED_RELATED_LINKS_KEY = 'science_removed_related_links';
export const LOCAL_ADDED_RELATED_LINKS_KEY = 'science_added_related_links';
// 経験則カードの配置（どのノートに置いてあるか）の解除／付け直し（v290）。
// 別ノートへ移動したカードが元のノートへ復活しないようにする。
// カード自体の削除は従来の heuristicCards 墓標が担う。
export const LOCAL_REMOVED_CARD_PLACEMENTS_KEY = 'science_removed_card_placements';
// 退避箱restoreで復元済みの問題「ID@復元時刻」（v415〜、最終監査1で端末側も保持）
export const LOCAL_RESTORED_PROBLEMS_KEY = 'science_restored_problem_ids';
export const LOCAL_ADDED_CARD_PLACEMENTS_KEY = 'science_added_card_placements';

/**
 * 端末に保持する墓標の上限（1種類あたり）。
 * 実データ（2026-12-29実測）: 問題墓標150件、deleted_ids.json全体で7.7KB。
 * 500件では長期運用で確実に超え、古い削除が押し出されて復活する
 * （2026-12-27監査指摘7）。5000件でも1種類あたり約250KBが上限で、
 * 送信は差分（変わった時だけ）＋gzipのため通信量への影響は小さい。
 * 上限を超えた場合は、畳み込みを時刻順にして「最新の5000件」を残す。
 */
export const MAX_KEPT_DELETED_IDS = 5000;
const MAX_KEPT_IDS = MAX_KEPT_DELETED_IDS;

/**
 * ISO時刻文字列を数値（ミリ秒）にする。文字列の辞書順比較は
 * +09:00 のようなオフセット表記が混ざると前後が逆転するため、
 * 時刻の比較は必ずこれを通す（2026-12-27 監査指摘3）。
 * 読めない時刻は -Infinity（どの実時刻よりも古い）として扱う。
 */
export function parseTimeMs(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') {
    return Number.NEGATIVE_INFINITY;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : Number.NEGATIVE_INFINITY;
  }
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? Number.NEGATIVE_INFINITY : ms;
}
// 診断ログは再生成可能なデータなので、容量不足時に最初に退避する
const DIAGNOSTICS_LOG_KEY = 'science_diag_log_v1';

/**
 * A2対応: tombstone の保存失敗で削除が復活しないための仕組み。
 *
 * 以前は setItem の例外を空 catch で握り潰していたため、localStorage が
 * 満杯になると削除記録だけが消え、次回マージで削除したはずのデータが
 * 復活しうた。現在は:
 * 1. 書き込みに失敗したら、再生成可能な診断ログを退避して再試行する。
 * 2. それでも書けない場合は、ID をメモリ上の保留リストに保持する。
 *    取得側は常に「保存済み＋保留」を合体して返すため、このセッションの
 *    Gist 送信（deleted_ids.json）にも保留分が含まれ、他端末へ伝播する。
 *    伝播先では通常どおり localStorage に吸収される。
 */
const pendingByKey = new Map<string, string[]>();

function readStoredList(key: string): string[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function getMergedList(key: string): string[] {
  const stored = readStoredList(key);
  const pending = pendingByKey.get(key);
  if (!pending || pending.length === 0) return stored;
  return Array.from(new Set([...stored, ...pending])).slice(-MAX_KEPT_IDS);
}

function writeDeletedIdList(key: string, ids: string[]): void {
  const trimmed = ids.slice(-MAX_KEPT_IDS);
  const value = JSON.stringify(trimmed);
  try {
    localStorage.setItem(key, value);
    pendingByKey.delete(key);
    return;
  } catch {
    // 容量不足の可能性: 診断ログを退避して再試行
  }
  try {
    localStorage.removeItem(DIAGNOSTICS_LOG_KEY);
  } catch {}
  try {
    localStorage.setItem(key, value);
    pendingByKey.delete(key);
    return;
  } catch {
    // それでも書けない場合はメモリに保持し、取得時に合体させる
    pendingByKey.set(key, trimmed);
  }
}

function recordId(key: string, id: string): void {
  const current = getMergedList(key);
  if (!current.includes(id)) {
    writeDeletedIdList(key, [...current, id]);
  }
}

/**
 * 問題の墓標エントリ（v385〜時刻付き）。
 * 新しい削除は「問題ID@ISO時刻」で記録し、合体時に問題の更新時刻と
 * 比べて新しい方を勝たせる。時刻の無い旧エントリ（問題IDのみ）は
 * 従来通り「本体があれば復活」として扱う（既存データを壊さない）。
 */
export function parseProblemTombstone(entry: string): { id: string; at: string | null } {
  const atIndex = entry.lastIndexOf('@');
  if (atIndex > 0) {
    const at = entry.slice(atIndex + 1);
    if (!Number.isNaN(new Date(at).getTime())) {
      return { id: entry.slice(0, atIndex), at };
    }
  }
  return { id: entry, at: null };
}

/** 墓標エントリ一覧を問題IDごとに最新時刻へ畳む（時刻なしは null） */
export function foldProblemTombstones(entries: string[]): Map<string, string | null> {
  const folded = new Map<string, string | null>();
  for (const entry of entries) {
    const { id, at } = parseProblemTombstone(entry);
    if (!id) continue;
    const prev = folded.get(id);
    if (prev === undefined || (at && (!prev || parseTimeMs(at) > parseTimeMs(prev)))) {
      folded.set(id, at);
    }
  }
  // 削除時刻の古い順に並べ替える。初出順のままだと、再削除した問題の
  // 最新墓標が先頭に残り、上限の切り捨て（slice(-上限)）で落ちる（指摘7）。
  // 時刻なし旧墓標は最古として先頭に置く。
  return new Map(
    Array.from(folded.entries()).sort(
      (a, b) => parseTimeMs(a[1]) - parseTimeMs(b[1]),
    ),
  );
}

/** 畳んだ墓標をエントリ一覧に戻す */
export function problemTombstoneEntries(folded: Map<string, string | null>): string[] {
  return Array.from(folded.entries()).map(([id, at]) => (at ? `${id}@${at}` : id));
}

export function getLocalRestoredProblemEntries(): string[] {
  return foldTimedEntries(getMergedList(LOCAL_RESTORED_PROBLEMS_KEY));
}
export function absorbRestoredProblemEntries(entries: string[]): void {
  if (entries.length === 0) return;
  writeDeletedIdList(
    LOCAL_RESTORED_PROBLEMS_KEY,
    foldTimedEntries([...getMergedList(LOCAL_RESTORED_PROBLEMS_KEY), ...entries]).slice(-MAX_KEPT_IDS),
  );
}

export function getLocalDeletedProblemTombstoneEntries(): string[] {
  return problemTombstoneEntries(foldProblemTombstones(getMergedList(LOCAL_DELETED_PROBLEMS_KEY)));
}

export function getLocalDeletedProblemIds(): string[] {
  return Array.from(foldProblemTombstones(getMergedList(LOCAL_DELETED_PROBLEMS_KEY)).keys());
}

export function recordLocalDeletedProblemId(id: string): void {
  const folded = foldProblemTombstones(getMergedList(LOCAL_DELETED_PROBLEMS_KEY));
  folded.delete(id);
  folded.set(id, new Date().toISOString());
  writeDeletedIdList(LOCAL_DELETED_PROBLEMS_KEY, problemTombstoneEntries(folded));
}

export function getLocalDeletedCrossNoteIds(): string[] {
  return getMergedList(LOCAL_DELETED_CROSS_NOTES_KEY);
}

export function recordLocalDeletedCrossNoteId(id: string): void {
  recordId(LOCAL_DELETED_CROSS_NOTES_KEY, id);
}

/** クラウド（他端末）から受け取った削除済みIDをローカル記録へ合体させる */
export function getLocalDeletedSubconsciousMemoIds(): string[] {
  return getMergedList(LOCAL_DELETED_SUBCONSCIOUS_MEMOS_KEY);
}

export function recordLocalDeletedSubconsciousMemoId(id: string): void {
  recordId(LOCAL_DELETED_SUBCONSCIOUS_MEMOS_KEY, id);
}

export function getLocalDeletedCorrectionRecordIds(): string[] {
  return getMergedList(LOCAL_DELETED_CORRECTION_RECORDS_KEY);
}

export function recordLocalDeletedCorrectionRecordId(id: string): void {
  recordId(LOCAL_DELETED_CORRECTION_RECORDS_KEY, id);
}

export function getLocalDeletedTriggerCardIds(): string[] {
  return getMergedList(LOCAL_DELETED_TRIGGER_CARDS_KEY);
}

export function recordLocalDeletedTriggerCardId(id: string): void {
  recordId(LOCAL_DELETED_TRIGGER_CARDS_KEY, id);
}

export function getLocalDeletedSolutionThemeIds(): string[] {
  return getMergedList(LOCAL_DELETED_SOLUTION_THEMES_KEY);
}

export function recordLocalDeletedSolutionThemeId(id: string): void {
  recordId(LOCAL_DELETED_SOLUTION_THEMES_KEY, id);
}

export function getLocalDeletedMistakeRecordIds(): string[] {
  return getMergedList(LOCAL_DELETED_MISTAKE_RECORDS_KEY);
}

export function recordLocalDeletedMistakeRecordId(id: string): void {
  recordId(LOCAL_DELETED_MISTAKE_RECORDS_KEY, id);
}

export function getLocalDeletedSelectedMistakeIds(): string[] {
  return getMergedList(LOCAL_DELETED_SELECTED_MISTAKES_KEY);
}

export function getLocalDeletedFolderIds(): string[] {
  return getMergedList(LOCAL_DELETED_FOLDERS_KEY);
}

export function recordLocalDeletedFolderId(id: string): void {
  recordId(LOCAL_DELETED_FOLDERS_KEY, id);
}

export function recordLocalDeletedSelectedMistakeId(id: string): void {
  recordId(LOCAL_DELETED_SELECTED_MISTAKES_KEY, id);
}

export function getLocalDeletedSideMemoIds(): string[] {
  return getMergedList(LOCAL_DELETED_SIDE_MEMOS_KEY);
}

export function recordLocalDeletedSideMemoId(id: string): void {
  recordId(LOCAL_DELETED_SIDE_MEMOS_KEY, id);
}

export function getLocalDeletedLinkedSheetIds(): string[] {
  return getMergedList(LOCAL_DELETED_LINKED_SHEETS_KEY);
}

export function recordLocalDeletedLinkedSheetId(id: string): void {
  recordId(LOCAL_DELETED_LINKED_SHEETS_KEY, id);
}

export function getLocalDeletedHeuristicCardIds(): string[] {
  return getMergedList(LOCAL_DELETED_HEURISTIC_CARDS_KEY);
}

export function recordLocalDeletedHeuristicCardId(id: string): void {
  recordId(LOCAL_DELETED_HEURISTIC_CARDS_KEY, id);
}

export type DeletedIdKind =
  | 'problems'
  | 'crossNotes'
  | 'subconsciousMemos'
  | 'correctionRecords'
  | 'triggerCards'
  | 'solutionThemes'
  | 'mistakeRecords'
  | 'selectedMistakes'
  | 'folders'
  | 'sideMemos'
  | 'linkedSheets'
  | 'heuristicCards'
  | 'chatMessages'
  | 'removedRelatedLinks'
  | 'addedRelatedLinks'
  | 'removedCardPlacements'
  | 'addedCardPlacements';

const DELETED_ID_KEYS: Record<DeletedIdKind, string> = {
  problems: LOCAL_DELETED_PROBLEMS_KEY,
  crossNotes: LOCAL_DELETED_CROSS_NOTES_KEY,
  subconsciousMemos: LOCAL_DELETED_SUBCONSCIOUS_MEMOS_KEY,
  correctionRecords: LOCAL_DELETED_CORRECTION_RECORDS_KEY,
  triggerCards: LOCAL_DELETED_TRIGGER_CARDS_KEY,
  solutionThemes: LOCAL_DELETED_SOLUTION_THEMES_KEY,
  mistakeRecords: LOCAL_DELETED_MISTAKE_RECORDS_KEY,
  selectedMistakes: LOCAL_DELETED_SELECTED_MISTAKES_KEY,
  folders: LOCAL_DELETED_FOLDERS_KEY,
  sideMemos: LOCAL_DELETED_SIDE_MEMOS_KEY,
  linkedSheets: LOCAL_DELETED_LINKED_SHEETS_KEY,
  heuristicCards: LOCAL_DELETED_HEURISTIC_CARDS_KEY,
  chatMessages: LOCAL_DELETED_CHAT_MESSAGES_KEY,
  removedRelatedLinks: LOCAL_REMOVED_RELATED_LINKS_KEY,
  addedRelatedLinks: LOCAL_ADDED_RELATED_LINKS_KEY,
  removedCardPlacements: LOCAL_REMOVED_CARD_PLACEMENTS_KEY,
  addedCardPlacements: LOCAL_ADDED_CARD_PLACEMENTS_KEY,
};

export function absorbCloudDeletedIds(kind: DeletedIdKind, ids: string[]): void {
  const key = DELETED_ID_KEYS[kind];
  const current = getMergedList(key);
  if (kind === 'problems') {
    const folded = foldProblemTombstones([...current, ...ids]);
    writeDeletedIdList(key, problemTombstoneEntries(folded).slice(-MAX_KEPT_IDS));
    return;
  }
  if (
    kind === 'removedRelatedLinks' ||
    kind === 'addedRelatedLinks' ||
    kind === 'removedCardPlacements' ||
    kind === 'addedCardPlacements'
  ) {
    // キー単位で最新時刻へ畳んでから上限を掛ける。畳まないと
    // 同じキーの古い記録が枠を食い、別の解除が押し出される（指摘7）。
    writeDeletedIdList(key, foldTimedEntries([...current, ...ids]).slice(-MAX_KEPT_IDS));
    return;
  }
  const merged = Array.from(new Set([...current, ...ids])).slice(-MAX_KEPT_IDS);
  writeDeletedIdList(key, merged);
}

/**
 * ローカルの墓標記録から指定IDを取り除く（v302）。
 * 本体と墓標の両方が存在する矛盾（復活した問題）が合体で解消された時に、
 * 古い墓標が残って次回以降の合体で再び消してしまうのを防ぐ。
 */
export function clearLocalDeletedIds(kind: DeletedIdKind, ids: string[]): void {
  if (ids.length === 0) return;
  const key = DELETED_ID_KEYS[kind];
  const remove = new Set(ids);
  const current = getMergedList(key);
  const next =
    kind === 'problems'
      ? current.filter((entry) => !remove.has(parseProblemTombstone(entry).id))
      : current.filter((id) => !remove.has(id));
  if (next.length !== current.length) {
    writeDeletedIdList(key, next);
  }
}

// ---------------------------------------------------------------------------
// チャット・関連リンク・カード配置の墓標（v290）
// ---------------------------------------------------------------------------

export function chatMessageTombstoneKey(parentId: string, messageId: string): string {
  return `${parentId}:${messageId}`;
}

export function getLocalDeletedChatMessageIds(): string[] {
  return getMergedList(LOCAL_DELETED_CHAT_MESSAGES_KEY);
}

export function recordLocalDeletedChatMessage(parentId: string, messageId: string): void {
  recordId(LOCAL_DELETED_CHAT_MESSAGES_KEY, chatMessageTombstoneKey(parentId, messageId));
}

export function recordLocalDeletedChatMessages(parentId: string, messageIds: string[]): void {
  for (const messageId of messageIds) {
    recordLocalDeletedChatMessage(parentId, messageId);
  }
}

/** 時刻付き墓標エントリ「キー@ISO時刻」を作る */
function timedEntry(key: string, at?: string): string {
  return `${key}@${at || new Date().toISOString()}`;
}

/** 時刻付きエントリをキー単位で最新へ畳み、時刻の古い順に並べる（指摘7） */
export function foldTimedEntries(entries: string[]): string[] {
  return Array.from(latestTimedEntries(entries).entries())
    .sort((a, b) => parseTimeMs(a[1]) - parseTimeMs(b[1]))
    .map(([key, at]) => `${key}@${at}`);
}

/** 時刻付きエントリ一覧から、キーごとの最新時刻を取り出す */
function latestTimedEntries(entries: string[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const entry of entries) {
    const atIndex = entry.lastIndexOf('@');
    if (atIndex <= 0) continue;
    const key = entry.slice(0, atIndex);
    const at = entry.slice(atIndex + 1);
    const prev = latest.get(key);
    if (!prev || parseTimeMs(at) > parseTimeMs(prev)) latest.set(key, at);
  }
  return latest;
}

/**
 * 解除と付け直しの記録から、キーが現在「解除された状態」かを判定する。
 * 付け直しが解除より新しければ生きている。同刻は解除を勝たせる
 * （移動の解除と付け直しは別キーなので競合しない）。
 */
export function isTimedRemovalActive(
  key: string,
  removedEntries: string[],
  addedEntries: string[]
): boolean {
  const removedAt = latestTimedEntries(removedEntries).get(key);
  if (!removedAt) return false;
  const addedAt = latestTimedEntries(addedEntries).get(key);
  return !addedAt || parseTimeMs(removedAt) >= parseTimeMs(addedAt);
}

export function getLocalRemovedRelatedLinks(): string[] {
  return foldTimedEntries(getMergedList(LOCAL_REMOVED_RELATED_LINKS_KEY));
}

export function getLocalAddedRelatedLinks(): string[] {
  return foldTimedEntries(getMergedList(LOCAL_ADDED_RELATED_LINKS_KEY));
}

export function recordRemovedRelatedLink(ownerId: string, problemId: string): void {
  const entry = timedEntry(`${ownerId}:${problemId}`);
  writeDeletedIdList(
    LOCAL_REMOVED_RELATED_LINKS_KEY,
    foldTimedEntries([...getLocalRemovedRelatedLinks(), entry]),
  );
}

export function recordAddedRelatedLink(ownerId: string, problemId: string): void {
  // 解除の記録が無いリンクの付け直しは記録不要（墓標一覧を膨らませない）。
  // 解除が他端末で起きてまだ届いていない場合は、届いた時点で解除が勝つ。
  const key = `${ownerId}:${problemId}`;
  const knownRemoved = latestTimedEntries(getLocalRemovedRelatedLinks()).has(key);
  if (!knownRemoved) return;
  writeDeletedIdList(
    LOCAL_ADDED_RELATED_LINKS_KEY,
    foldTimedEntries([...getLocalAddedRelatedLinks(), timedEntry(key)]),
  );
}

export function getLocalRemovedCardPlacements(): string[] {
  return foldTimedEntries(getMergedList(LOCAL_REMOVED_CARD_PLACEMENTS_KEY));
}

export function getLocalAddedCardPlacements(): string[] {
  return foldTimedEntries(getMergedList(LOCAL_ADDED_CARD_PLACEMENTS_KEY));
}

export function recordRemovedCardPlacement(noteId: string, cardId: string): void {
  const entry = timedEntry(`${noteId}:${cardId}`);
  writeDeletedIdList(
    LOCAL_REMOVED_CARD_PLACEMENTS_KEY,
    foldTimedEntries([...getLocalRemovedCardPlacements(), entry]),
  );
}

export function recordAddedCardPlacement(noteId: string, cardId: string): void {
  const key = `${noteId}:${cardId}`;
  const knownRemoved = latestTimedEntries(getLocalRemovedCardPlacements()).has(key);
  if (!knownRemoved) return;
  writeDeletedIdList(
    LOCAL_ADDED_CARD_PLACEMENTS_KEY,
    foldTimedEntries([...getLocalAddedCardPlacements(), timedEntry(key)]),
  );
}

/**
 * 復元（上書き）で消えるものに墓標を立てる（v290）。
 * 復元で消えた記録が、古い状態の他端末との合体で復活しないようにする。
 * 渡されたコレクションだけを対象にする（undefined のコレクションは
 * 復元で触っていないので墓標も立てない）。
 */
export interface RestoreTombstoneCollections {
  problems?: Array<{ id: string; chatHistory?: Array<{ id: string }> }>;
  crossNotes?: Array<{
    id: string;
    chatHistory?: Array<{ id: string }>;
    cards?: Array<{ id: string }>;
    linkedSheets?: Array<{ id: string }>;
  }>;
  solutionThemes?: Array<{ id: string; chatHistory?: Array<{ id: string }> }>;
  triggerCards?: Array<{ id: string }>;
  subconsciousMemos?: Array<{ id: string }>;
  correctionRecords?: Array<{ id: string }>;
  mistakeRecords?: Array<{ id: string }>;
  selectedMistakes?: Array<{ id: string }>;
  sideMemos?: Array<{ id: string }>;
  folders?: Array<{ id: string }>;
}

export function recordRestoreTombstones(
  current: RestoreTombstoneCollections,
  restored: RestoreTombstoneCollections
): void {
  const diff = (
    cur: Array<{ id: string }> | undefined,
    next: Array<{ id: string }> | undefined,
    record: (id: string) => void
  ) => {
    if (!cur || !next) return;
    const nextIds = new Set(next.map((x) => x.id));
    for (const item of cur) {
      if (item?.id && !nextIds.has(item.id)) record(item.id);
    }
  };
  diff(current.problems, restored.problems, recordLocalDeletedProblemId);
  diff(current.crossNotes, restored.crossNotes, recordLocalDeletedCrossNoteId);
  diff(current.solutionThemes, restored.solutionThemes, recordLocalDeletedSolutionThemeId);
  diff(current.triggerCards, restored.triggerCards, recordLocalDeletedTriggerCardId);
  diff(current.subconsciousMemos, restored.subconsciousMemos, recordLocalDeletedSubconsciousMemoId);
  diff(current.correctionRecords, restored.correctionRecords, recordLocalDeletedCorrectionRecordId);
  diff(current.mistakeRecords, restored.mistakeRecords, recordLocalDeletedMistakeRecordId);
  diff(current.selectedMistakes, restored.selectedMistakes, recordLocalDeletedSelectedMistakeId);
  diff(current.sideMemos, restored.sideMemos, recordLocalDeletedSideMemoId);
  diff(current.folders, restored.folders, recordLocalDeletedFolderId);

  // 残る親の中で消えるチャット・カード・シートにも墓標を立てる
  const chatDiff = (
    cur: Array<{ id: string; chatHistory?: Array<{ id: string }> }> | undefined,
    next: Array<{ id: string; chatHistory?: Array<{ id: string }> }> | undefined
  ) => {
    if (!cur || !next) return;
    const nextById = new Map(next.map((x) => [x.id, x]));
    for (const parent of cur) {
      const restoredParent = nextById.get(parent.id);
      if (!restoredParent) continue; // 親ごと消える分は親の墓標で足りる
      const nextMsgIds = new Set((restoredParent.chatHistory || []).map((m) => m.id));
      for (const msg of parent.chatHistory || []) {
        if (msg?.id && !nextMsgIds.has(msg.id)) {
          recordLocalDeletedChatMessage(parent.id, msg.id);
        }
      }
    }
  };
  chatDiff(current.problems, restored.problems);
  chatDiff(current.crossNotes, restored.crossNotes);
  chatDiff(current.solutionThemes, restored.solutionThemes);

  if (current.crossNotes && restored.crossNotes) {
    const nextById = new Map(restored.crossNotes.map((n) => [n.id, n]));
    for (const note of current.crossNotes) {
      const restoredNote = nextById.get(note.id);
      if (!restoredNote) continue;
      diff(note.cards, restoredNote.cards || [], recordLocalDeletedHeuristicCardId);
      diff(note.linkedSheets, restoredNote.linkedSheets || [], recordLocalDeletedLinkedSheetId);
    }
  }
}
