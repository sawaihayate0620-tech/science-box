import type { MathProblem } from '../types';
import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';

/**
 * 実戦ミス記録（模試・過去問で実際に間違えた問題の振り返り記録）
 *
 * 振り返りは別アカウントの AI との会話で行い、その AI が会話の最後に
 * 決まった形式（MISTAKE_RECORD_INSTRUCTION）で記録を出力する。
 * ユーザーはそれをコピーして「ミス記録」画面に貼り付けるだけで取り込める。
 * アプリ内 AI は使わず、取り込みは形式のパースのみ。
 *
 * 形式（1問 = 1ブロック、1回の貼り付けで複数ブロック可）:
 *
 * 【ミス記録】
 * 問題：北大2023 第3問
 * 出典：過去問演習（北大2023）
 * ミスの種類：合図の見落とし
 * 間違えたこと：条件の「相異なる」を読み落として場合分けをしなかった
 * 本当は：条件に印をつけてから方針を立てるべきだった
 * 合図：相異なる、場合分け
 * 分野：場合の数
 *
 * 保存は localStorage、端末間共有は Gist の mistake_records.json。
 * マージは記録IDによる和集合。削除は deleted_ids.json の墓標で伝播する。
 */

export type MistakeKind = 'signal' | 'strategy' | 'calculation' | 'misread' | 'time' | 'other';
export type MistakeSourceKind = 'mock' | 'past' | 'other';

export interface MistakeRecord {
  id: string;
  /** 取り込み日時 ISO */
  createdAt: string;
  /** 問題の手がかり（タイトル文字列。紐づかなくてもこの文字列のまま保持する） */
  problemTitle: string;
  /** 紐づいた問題のID（未紐づけは undefined） */
  problemId?: string;
  sourceKind: MistakeSourceKind;
  /** 出典の名前（例: 第3回駿台全国模試 / 過去問演習（北大2023）） */
  sourceName: string;
  kind: MistakeKind;
  /** 何を間違えたか（短文） */
  whatWrong: string;
  /** 本当はどうすべきだったか（短文） */
  shouldHave: string;
  /** 関係する合図・ルール（詰まり集計のルール別ランキングに合流させる） */
  relatedSignals: string[];
  /** 分野（未紐づけ記録の分野別集計用。紐づいた場合は問題側の分野が優先される） */
  field: string;
  /** 実際に間違えた日（分かれば。YYYY-MM-DD） */
  occurredAt?: string;
}

export const MISTAKE_KIND_LABELS: Record<MistakeKind, string> = {
  signal: '合図の見落とし',
  strategy: '方針ミス',
  calculation: '計算ミス',
  misread: '条件の読み落とし',
  time: '時間切れ',
  other: 'その他',
};

export const MISTAKE_SOURCE_KIND_LABELS: Record<MistakeSourceKind, string> = {
  mock: '模試',
  past: '過去問演習',
  other: 'その他',
};

export const MISTAKE_RECORDS_STORAGE_KEY = 'science_mistake_records';

const MISTAKE_KINDS: readonly string[] = ['signal', 'strategy', 'calculation', 'misread', 'time', 'other'];
const MISTAKE_SOURCE_KINDS: readonly string[] = ['mock', 'past', 'other'];

let recordSeq = 0;

/** 記録IDを作る（端末・時刻・乱数・連番で一意化） */
export function createMistakeRecordId(at: string = new Date().toISOString()): string {
  recordSeq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `mis_${Date.parse(at).toString(36)}_${rand}_${recordSeq.toString(36)}`;
}

/** ミスの種類の表記ゆれを enum に寄せる（保存済み enum はそのまま通す） */
export function normalizeMistakeKind(raw: string): MistakeKind {
  if (MISTAKE_KINDS.includes(raw)) return raw as MistakeKind;
  const t = raw || '';
  if (/合図|見落とし|気づけ|気付け/.test(t)) return 'signal';
  if (/読み|条件/.test(t)) return 'misread';
  if (/計算|符号|ケアレス/.test(t)) return 'calculation';
  if (/方針|アプローチ|解法/.test(t)) return 'strategy';
  if (/時間|タイム|配分/.test(t)) return 'time';
  return 'other';
}

/** 出典種別の表記ゆれを enum に寄せる（保存済み enum はそのまま通す） */
export function normalizeMistakeSourceKind(raw: string): MistakeSourceKind {
  if (MISTAKE_SOURCE_KINDS.includes(raw)) return raw as MistakeSourceKind;
  const t = raw || '';
  if (/模試|模擬/.test(t)) return 'mock';
  if (/過去問|本試験|本番|入試/.test(t)) return 'past';
  return 'other';
}

/** 新しい順（createdAt 降順、同刻はID順）に並べる */
export function sortMistakeRecords(records: MistakeRecord[]): MistakeRecord[] {
  return [...records].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : a.id.localeCompare(b.id)
  );
}

/** 壊れた・型の合わないエントリを落として MistakeRecord[] に整える */
export function sanitizeMistakeRecords(raw: unknown): MistakeRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: MistakeRecord[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Partial<MistakeRecord>;
    if (typeof r.id !== 'string' || !r.id || seen.has(r.id)) continue;
    const problemTitle = typeof r.problemTitle === 'string' ? r.problemTitle.trim() : '';
    const whatWrong = typeof r.whatWrong === 'string' ? r.whatWrong.trim() : '';
    // 手がかりも内容も無い記録は意味を持たないので捨てる
    if (!problemTitle && !whatWrong) continue;
    seen.add(r.id);
    const signals = Array.isArray(r.relatedSignals)
      ? Array.from(
          new Set(
            r.relatedSignals
              .filter((s): s is string => typeof s === 'string')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        ).slice(0, 8)
      : [];
    out.push({
      id: r.id,
      createdAt:
        typeof r.createdAt === 'string' && !isNaN(Date.parse(r.createdAt))
          ? r.createdAt
          : new Date(0).toISOString(),
      problemTitle,
      problemId: typeof r.problemId === 'string' && r.problemId ? r.problemId : undefined,
      sourceKind: normalizeMistakeSourceKind(typeof r.sourceKind === 'string' ? r.sourceKind : ''),
      sourceName: typeof r.sourceName === 'string' ? r.sourceName.trim() : '',
      kind: normalizeMistakeKind(typeof r.kind === 'string' ? r.kind : ''),
      whatWrong,
      shouldHave: typeof r.shouldHave === 'string' ? r.shouldHave.trim() : '',
      relatedSignals: signals,
      field: typeof r.field === 'string' ? r.field.trim() : '',
      occurredAt: typeof r.occurredAt === 'string' && r.occurredAt ? r.occurredAt : undefined,
    });
  }
  return sortMistakeRecords(out);
}

/**
 * 端末間マージ: 記録IDによる和集合（記録は不変なので衝突しない）。
 * 墓標（削除済みID）に入っている記録は除外する。結果は新しい順。
 */
export function mergeMistakeRecords(
  local: MistakeRecord[],
  cloud: MistakeRecord[],
  deletedIds?: Set<string>
): MistakeRecord[] {
  const byId = new Map<string, MistakeRecord>();
  for (const r of [...(cloud || []), ...(local || [])]) {
    if (r && typeof r.id === 'string' && r.id) byId.set(r.id, r);
  }
  const deleted = deletedIds || new Set<string>();
  return sortMistakeRecords(Array.from(byId.values()).filter((r) => !deleted.has(r.id)));
}

export function loadMistakeRecords(): MistakeRecord[] {
  // v94〜: Dexie（IndexedDB）への段階移行。読みは「新（キャッシュ）→ 旧」の順で、
  // 移行・検証の詳細は dexieCollection.ts の約束に従う（旧データは消さない）。
  void ensureDexieCollectionMigration(MISTAKE_RECORDS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(MISTAKE_RECORDS_STORAGE_KEY);
  if (cached !== null) {
    try {
      return sanitizeMistakeRecords(JSON.parse(cached));
    } catch {
      /* キャッシュが壊れていたら旧へフォールバック */
    }
  }
  try {
    const raw = localStorage.getItem(MISTAKE_RECORDS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeMistakeRecords(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveMistakeRecords(records: MistakeRecord[]): void {
  persistDexieCollection(MISTAKE_RECORDS_STORAGE_KEY, JSON.stringify(records), countArrayJson);
}

// ----------------------------------------------------------------------------
// パーサ（貼り付けテキスト → 記録の下書き）
// ----------------------------------------------------------------------------

/** パース直後の下書き（ID・取り込み日時・紐づけはまだ無い） */
export interface MistakeRecordDraft {
  problemTitle: string;
  sourceName: string;
  sourceKind: MistakeSourceKind;
  kind: MistakeKind;
  whatWrong: string;
  shouldHave: string;
  relatedSignals: string[];
  field: string;
  occurredAt?: string;
}

type DraftFieldKey = 'problemTitle' | 'source' | 'kind' | 'whatWrong' | 'shouldHave' | 'signals' | 'field' | 'occurredAt';

/** 項目ラベルの表記ゆれ。長いものから照合する（「関係する合図・ルール」を「合図」より先に） */
const FIELD_LABELS: { key: DraftFieldKey; label: string }[] = [
  { key: 'problemTitle', label: '問題' },
  { key: 'problemTitle', label: 'タイトル' },
  { key: 'problemTitle', label: '問題名' },
  { key: 'source', label: '出典' },
  { key: 'source', label: '種別' },
  { key: 'kind', label: 'ミスの種類' },
  { key: 'kind', label: 'ミス種別' },
  { key: 'kind', label: '種類' },
  { key: 'whatWrong', label: '間違えたこと' },
  { key: 'whatWrong', label: '何を間違えたか' },
  { key: 'whatWrong', label: 'ミスの内容' },
  { key: 'whatWrong', label: 'ミス内容' },
  { key: 'shouldHave', label: '本当は' },
  { key: 'shouldHave', label: 'どうすべきだったか' },
  { key: 'shouldHave', label: '正しくは' },
  { key: 'signals', label: '関係する合図・ルール' },
  { key: 'signals', label: '関係する合図' },
  { key: 'signals', label: '合図' },
  { key: 'signals', label: 'ルール' },
  { key: 'field', label: '分野' },
  { key: 'field', label: '単元' },
  { key: 'occurredAt', label: '日付' },
];
FIELD_LABELS.sort((a, b) => b.label.length - a.label.length);

/** 「項目名：内容」の行を判定する。行頭の箇条書き記号・番号・**・【】は吸収する */
function matchFieldLine(line: string): { key: DraftFieldKey; value: string } | null {
  const s = line
    .trim()
    .replace(/^[-・*＊#＞>\s]+/, '')
    .replace(/^\d+[.)、]\s*/, '');
  const colonIdx = s.search(/[:：]/);
  if (colonIdx < 0) return null;
  const labelPart = s
    .slice(0, colonIdx)
    .replace(/\*\*/g, '')
    .replace(/^【/, '')
    .replace(/】$/, '')
    .trim();
  for (const def of FIELD_LABELS) {
    if (labelPart === def.label) {
      return { key: def.key, value: s.slice(colonIdx + 1).trim() };
    }
  }
  return null;
}

const BLOCK_START_RE = /^[-・*＊#＞>\s]*【ミス(?:記録)?】\s*/;

/** テキストを【ミス記録】ブロック（または --- 区切り）に分割する */
function splitMistakeBlocks(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[][] = [];
  let cur: string[] = [];
  let sawStarter = false;
  const flush = () => {
    if (cur.some((l) => l.trim())) blocks.push(cur);
    cur = [];
  };
  for (const line of lines) {
    const trimmed = line.trim();
    const starter = trimmed.match(BLOCK_START_RE);
    if (starter) {
      sawStarter = true;
      flush();
      const rest = trimmed.slice(starter[0].length).trim();
      cur = rest ? [rest] : [];
      continue;
    }
    if (/^(-{3,}|={3,})$/.test(trimmed) && cur.some((l) => l.trim())) {
      flush();
      continue;
    }
    cur.push(line);
  }
  flush();
  if (!sawStarter) {
    // マーカーが無い場合は、項目行を含む全体を1ブロックとして扱う
    const hasField = lines.some((l) => matchFieldLine(l));
    return hasField ? [lines] : [];
  }
  return blocks;
}

/** 「2026年11月15日」「2026/11/15」「2026-11-15」などを YYYY-MM-DD に寄せる */
function parseOccurredDate(raw: string): string | undefined {
  const m = (raw || '').match(/(\d{4})\s*[-/年]\s*(\d{1,2})\s*[-/月]\s*(\d{1,2})/);
  if (!m) return undefined;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return isNaN(Date.parse(iso)) ? undefined : iso;
}

function splitSignals(raw: string): string[] {
  return Array.from(
    new Set(
      (raw || '')
        .split(/[、,，・/／\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  ).slice(0, 8);
}

function parseMistakeBlock(lines: string[]): { draft: MistakeRecordDraft | null; recognized: boolean } {
  const values: Partial<Record<DraftFieldKey, string>> = {};
  let current: DraftFieldKey | null = null;
  let recognized = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = matchFieldLine(line);
    // 合図は1行1合図で列挙されることもあるので、続き行は「、」でつなぐ
    const joiner = (key: DraftFieldKey) => (key === 'signals' ? '、' : ' ');
    if (m) {
      recognized = true;
      values[m.key] = values[m.key] ? `${values[m.key]}${joiner(m.key)}${m.value}` : m.value;
      current = m.key;
    } else if (current) {
      // 項目行でない行は、直前の項目の続きとして足す（複数行の値・合図の列挙を拾う）
      values[current] = values[current] ? `${values[current]}${joiner(current)}${line}` : line;
    }
  }
  if (!recognized) return { draft: null, recognized: false };
  const problemTitle = (values.problemTitle || '').trim();
  const whatWrong = (values.whatWrong || '').trim();
  // 手がかりも内容も無いブロックは記録にしない
  if (!problemTitle && !whatWrong) return { draft: null, recognized: true };
  const sourceRaw = (values.source || '').trim();
  return {
    recognized: true,
    draft: {
      problemTitle,
      sourceName: sourceRaw,
      sourceKind: normalizeMistakeSourceKind(sourceRaw),
      kind: normalizeMistakeKind(values.kind || ''),
      whatWrong,
      shouldHave: (values.shouldHave || '').trim(),
      relatedSignals: splitSignals(values.signals || ''),
      field: (values.field || '').trim(),
      occurredAt: values.occurredAt ? parseOccurredDate(values.occurredAt) : undefined,
    },
  };
}

/**
 * 貼り付けテキストをパースする。多少の表記ゆれ・項目欠けでは落ちない。
 * skipped は「項目行はあるのに記録として成立しなかったブロック」の数。
 */
export function parseMistakeRecordsText(text: string): { drafts: MistakeRecordDraft[]; skipped: number } {
  if (!text || !text.trim()) return { drafts: [], skipped: 0 };
  const blocks = splitMistakeBlocks(text);
  const drafts: MistakeRecordDraft[] = [];
  let skipped = 0;
  for (const block of blocks) {
    const { draft, recognized } = parseMistakeBlock(block);
    if (draft) drafts.push(draft);
    else if (recognized) skipped++;
  }
  return { drafts, skipped };
}

// ----------------------------------------------------------------------------
// 問題との紐づけ
// ----------------------------------------------------------------------------

/** タイトル照合用に正規化する（空白・記号・英字大小を吸収） */
export function normalizeForTitleMatch(s: string): string {
  return (s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　]+/g, '')
    .replace(/[【】「」『』（）()[\]［］:：・,、。.…\-―ー~〜]/g, '');
}

/**
 * 記録のタイトル文字列から、アプリ内の問題を推定する。
 * 完全一致 → 部分一致（どちらかが他方を含む。最長一致が1つだけのとき）の順。
 * 曖昧な場合は無理に紐づけず undefined（未紐づけとして保存される）。
 */
export function matchProblemIdForTitle(title: string, problems: MathProblem[]): string | undefined {
  const target = normalizeForTitleMatch(title);
  if (!target) return undefined;
  const norms = (problems || []).map((p) => ({ id: p.id, norm: normalizeForTitleMatch(p.title || '') }));
  const exact = norms.find((n) => n.norm && n.norm === target);
  if (exact) return exact.id;
  if (target.length < 4) return undefined;
  let best: { id: string; score: number } | null = null;
  let tie = false;
  for (const n of norms) {
    if (!n.norm) continue;
    let score = 0;
    if (n.norm.includes(target)) score = target.length;
    else if (n.norm.length >= 6 && target.includes(n.norm)) score = n.norm.length;
    if (score > 0) {
      if (!best || score > best.score) {
        best = { id: n.id, score };
        tie = false;
      } else if (score === best.score && best.id !== n.id) {
        tie = true;
      }
    }
  }
  return best && !tie ? best.id : undefined;
}

// ----------------------------------------------------------------------------
// 取り込み（パース＋紐づけ＋ID採番）
// ----------------------------------------------------------------------------

export interface MistakeImportResult {
  records: MistakeRecord[];
  /** 項目行はあるのに記録として成立しなかったブロック数 */
  skipped: number;
  /** 問題に紐づいた件数 */
  linkedCount: number;
}

export function buildImportedMistakeRecords(
  text: string,
  problems: MathProblem[],
  now: Date = new Date()
): MistakeImportResult {
  const { drafts, skipped } = parseMistakeRecordsText(text);
  const createdAt = now.toISOString();
  const records: MistakeRecord[] = drafts.map((d) => ({
    id: createMistakeRecordId(createdAt),
    createdAt,
    problemTitle: d.problemTitle,
    problemId: d.problemTitle ? matchProblemIdForTitle(d.problemTitle, problems) : undefined,
    sourceKind: d.sourceKind,
    sourceName: d.sourceName,
    kind: d.kind,
    whatWrong: d.whatWrong,
    shouldHave: d.shouldHave,
    relatedSignals: d.relatedSignals,
    field: d.field,
    occurredAt: d.occurredAt,
  }));
  return { records, skipped, linkedCount: records.filter((r) => r.problemId).length };
}

// ----------------------------------------------------------------------------
// あっちの AI に渡す指示文（取り込み欄の「指示文をコピー」で使う完成文）
// ----------------------------------------------------------------------------

export const MISTAKE_RECORD_INSTRUCTION = `【お願い：ミス記録の出力】
この振り返りの最後に、私のミスを学習アプリへ取り込むための「ミス記録」を、必ず次の形式で出力してください。

■ルール
・間違えた問題1問につき、【ミス記録】で始まるブロックを1つ書く。複数問あれば、ブロックをその数だけ並べる。
・各項目は「項目名：内容」の形で、1項目1行で書く。
・分からない項目は行ごと省略してよい。推測で埋めない。
・「ミスの種類」は、次の6つから1つだけ選ぶ：合図の見落とし／方針ミス／計算ミス／条件の読み落とし／時間切れ／その他
・「合図」は、その問題で効いていた合図・ルールを短く書く。複数あれば「、」で区切る。
・ブロックの外に説明文を書かない。

■形式
【ミス記録】
問題：（問題の名前。大学・年度・大問番号など、分かる範囲で具体的に）
出典：（模試なら模試の名前、過去問演習なら大学と年度）
ミスの種類：（上の6つから1つ）
間違えたこと：（何をどう間違えたか、1〜2文で短く）
本当は：（どうすべきだったか、1〜2文で短く）
合図：（関係する合図・ルール）
分野：（分野名。例：化学、生物、物理、地学）`;
