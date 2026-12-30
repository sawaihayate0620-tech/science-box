/**
 * 選択式ミス記録（解説から選んだ「ここで間違えた」段落）
 *
 * ユーザーが問題の解説（6章構成）を読みながら、間違えた箇所の段落を
 * メモへの引用と同じ操作感で選び、自分のコメント（任意）を添えて残す記録。
 * 段落そのものが「どこで間違えたか」の記録になる。アプリは判定・採点を
 * せず、記録の保持と、外部AI分析の材料書き出しに使うだけ。
 *
 * v45 の取り込み式「実戦ミス記録」（mistakeRecords.ts）とは別物として併存する。
 * 保存は localStorage、端末間共有は Gist の selected_mistakes.json。
 * マージは記録IDによる和集合（コメント編集があるため同一IDは updatedAt が
 * 新しい方を採用）。削除は deleted_ids.json の墓標で伝播する。
 */

export interface SelectedMistake {
  id: string;
  /** 紐づく問題のID */
  problemId: string;
  /** 引用元の章（セクション見出し。「### 」を除いた文字列。見出しなしは null） */
  sectionTitle: string | null;
  /** 解説セクションの通し番号（0始まり） */
  sectionIndex: number;
  /** 引用した段落テキスト（Markdown + LaTeX の原文） */
  quoteText: string;
  /** ユーザー自身のコメント（どう間違えたか等。空でもよい） */
  comment: string;
  /** 記録日時 ISO */
  createdAt: string;
  /** 最終更新日時 ISO（コメント編集で更新される） */
  updatedAt: string;
}

export const SELECTED_MISTAKES_STORAGE_KEY = 'science_selected_mistakes';

import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';


let recordSeq = 0;

/** 記録IDを作る（端末・時刻・乱数・連番で一意化） */
export function createSelectedMistakeId(at: string = new Date().toISOString()): string {
  recordSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `sel_${Date.parse(at).toString(36)}_${rand}_${recordSeq.toString(36)}`;
}

/** 表示用の章ラベル（見出しがあればそれ、無ければセクション番号） */
export function selectedMistakeSectionLabel(m: Pick<SelectedMistake, 'sectionTitle' | 'sectionIndex'>): string {
  const title = (m.sectionTitle || '').trim();
  if (title) return title;
  return m.sectionIndex === 0 ? '冒頭' : `セクション ${m.sectionIndex + 1}`;
}

/** 新しい順（createdAt 降順、同刻はID順）に並べる */
export function sortSelectedMistakes(records: SelectedMistake[]): SelectedMistake[] {
  return [...records].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

function validIso(raw: unknown): string | null {
  return typeof raw === 'string' && raw && !isNaN(Date.parse(raw)) ? raw : null;
}

/** 壊れた・型の合わないエントリを落として SelectedMistake[] に整える */
export function sanitizeSelectedMistakes(raw: unknown): SelectedMistake[] {
  if (!Array.isArray(raw)) return [];
  const out: SelectedMistake[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<SelectedMistake>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const problemId = typeof r.problemId === 'string' ? r.problemId.trim() : '';
    const quoteText = typeof r.quoteText === 'string' ? r.quoteText.trim() : '';
    // 問題と引用が無い記録は意味を持たないので捨てる
    if (!problemId || !quoteText) continue;
    seen.add(r.id);
    const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
    const updatedAt = validIso(r.updatedAt) || createdAt;
    const sectionTitleRaw = typeof r.sectionTitle === 'string' ? r.sectionTitle.trim() : '';
    out.push({
      id: r.id,
      problemId,
      sectionTitle: sectionTitleRaw ? sectionTitleRaw : null,
      sectionIndex:
        typeof r.sectionIndex === 'number' && Number.isFinite(r.sectionIndex) && r.sectionIndex >= 0
          ? Math.floor(r.sectionIndex)
          : 0,
      quoteText,
      comment: typeof r.comment === 'string' ? r.comment : '',
      createdAt,
      updatedAt,
    });
  }
  return sortSelectedMistakes(out);
}

/**
 * 端末間マージ: 記録IDによる和集合。同一IDが両方にある場合は
 * updatedAt が新しい方を採用する（コメント編集の伝播。同刻なら手元優先）。
 * 墓標（削除済みID）に入っている記録は除外する。結果は新しい順。
 */
export function mergeSelectedMistakes(
  local: SelectedMistake[],
  cloud: SelectedMistake[],
  deletedIds?: Set<string>
): SelectedMistake[] {
  const byId = new Map<string, SelectedMistake>();
  for (const r of [...(cloud || []), ...(local || [])]) {
    if (!r || typeof r.id !== 'string' || !r.id) continue;
    const prev = byId.get(r.id);
    if (!prev || (r.updatedAt || '') >= (prev.updatedAt || '')) {
      byId.set(r.id, r);
    }
  }
  const deleted = deletedIds || new Set<string>();
  return sortSelectedMistakes(Array.from(byId.values()).filter((r) => !deleted.has(r.id)));
}

export function loadSelectedMistakes(): SelectedMistake[] {
  // v94〜: Dexie への段階移行（読みは新→旧、旧データは消さない。詳細は dexieCollection.ts）
  void ensureDexieCollectionMigration(SELECTED_MISTAKES_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(SELECTED_MISTAKES_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeSelectedMistakes(JSON.parse(cached));
    } catch {
      /* fall back to legacy below */
    }
  }
  try {
    const raw = localStorage.getItem(SELECTED_MISTAKES_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeSelectedMistakes(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveSelectedMistakes(records: SelectedMistake[]): void {
  persistDexieCollection(SELECTED_MISTAKES_STORAGE_KEY, JSON.stringify(records), countArrayJson);
}

/** 問題IDごとに選択式ミス記録をまとめる */
export function groupSelectedMistakesByProblem(records: SelectedMistake[]): Map<string, SelectedMistake[]> {
  const map = new Map<string, SelectedMistake[]>();
  for (const r of records || []) {
    const arr = map.get(r.problemId);
    if (arr) arr.push(r);
    else map.set(r.problemId, [r]);
  }
  return map;
}
