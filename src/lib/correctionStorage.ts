/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChatMessage, CorrectionRecord, CorrectionSection, FilePayload } from '../types';
import { getLocalDeletedCorrectionRecordIds } from './deletedIds';
import {
  countArrayJson,
  ensureDexieCollectionMigration,
  getDexieCollectionCache,
  persistDexieCollection,
} from './dexieCollection';

/**
 * AI添削レコードのローカル保存・パース・マージ。
 *
 * - レコード本体（テキストのみ）は localStorage 'science_correction_records' と
 *   Gist の 'correction_records.json' に保存される。
 * - 写真の実データはここには絶対に入れない。写真は専用 Gist ファイル
 *   'correction_media_<recordId>.json' に分離し、アップロードできない時だけ
 *   localStorage 'science_correction_media_<recordId>' にフォールバックする。
 */

export const CORRECTION_RECORDS_STORAGE_KEY = 'science_correction_records';
export const CORRECTION_MEDIA_LOCAL_KEY_PREFIX = 'science_correction_media_';

export function getCorrectionMediaFileName(recordId: string): string {
  return `correction_media_${recordId}.json`;
}

export function createCorrectionRecordId(): string {
  return `corr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * AIが書き起こしをコードブロック（```）で囲んで返してきた場合に、その囲みを外す。
 * 書き起こしは手書きメモの文章なのでコードが入ることはなく、そのまま保存すると
 * 履歴で黒い枠の等幅表示になり、数式もレンダリングされなくなってしまう。
 */
export function unwrapTranscriptionCodeFence(text: string): string {
  if (typeof text !== 'string') return '';
  const trimmed = text.trim();
  if (!trimmed.startsWith('```')) return text;
  const lines = trimmed.split('\n');
  lines.shift();
  if (lines.length > 0 && lines[lines.length - 1].trim().startsWith('```')) lines.pop();
  return lines.join('\n').trim();
}

// 日本語・全角文字（文章の範囲）と数式らしい範囲を切り分けるための判定。
// 手書きメモの書き起こしでは数式に $ が付かず、\vec{...} などが生の文字として
// 表示されてしまう。文章（日本語を含む範囲）は一切触らず、数式らしい
// ASCII のみの範囲だけを $...$ で包んで、評価セクションと同じ描画にする。
const JAPANESE_CHAR_RE = /[぀-ヿ㐀-䶿一-鿿＀-￯　-〿※①-⑳]/;
const MATH_SIGNAL_RE = /\\[a-zA-Z]|[\^_\/=<>]|\b(?:log|ln|sin|cos|tan|exp|lim)\b|[a-zA-Z]\(/;

// 書き起こしに混ざる Unicode の数学記号・ギリシャ文字を LaTeX コマンドへ変換する。
// そのまま $...$ に入れても KaTeX が解釈できない記号（∫ や ≦ など）が多く、
// 生の文字のまま表示されて読みにくくなるため、包む前に必ず変換する。
// 変換後の文字列は「包む」と決めた範囲にだけ使い、包まない範囲は原文のまま返す。
const UNICODE_MATH_MAP: Record<string, string> = {
  '≧': '\\ge', '≦': '\\le', '≥': '\\ge', '≤': '\\le', '≠': '\\ne',
  '×': '\\times', '÷': '\\div', '±': '\\pm', '∓': '\\mp', '−': '-',
  '∞': '\\infty', '∫': '\\int', '∑': '\\sum', '∏': '\\prod',
  '√': '\\sqrt', '∂': '\\partial', '∇': '\\nabla',
  '→': '\\to', '←': '\\leftarrow', '↔': '\\leftrightarrow',
  '⇒': '\\Rightarrow', '⇔': '\\Leftrightarrow',
  '∴': '\\therefore', '∵': '\\because', '∝': '\\propto',
  '≈': '\\approx', '≒': '\\approx', '≡': '\\equiv',
  '⊂': '\\subset', '⊃': '\\supset', '⊆': '\\subseteq', '⊇': '\\supseteq',
  '∈': '\\in', '∉': '\\notin', '∪': '\\cup', '∩': '\\cap',
  '∧': '\\land', '∨': '\\lor', '∠': '\\angle', '⊥': '\\perp',
  '∥': '\\parallel', '△': '\\triangle', '○': '\\circ',
  'α': '\\alpha', 'β': '\\beta', 'γ': '\\gamma', 'δ': '\\delta',
  'ε': '\\varepsilon', 'ζ': '\\zeta', 'η': '\\eta', 'θ': '\\theta',
  'ι': '\\iota', 'κ': '\\kappa', 'λ': '\\lambda', 'μ': '\\mu',
  'ν': '\\nu', 'ξ': '\\xi', 'π': '\\pi', 'ρ': '\\rho',
  'σ': '\\sigma', 'τ': '\\tau', 'υ': '\\upsilon', 'φ': '\\varphi',
  'χ': '\\chi', 'ψ': '\\psi', 'ω': '\\omega',
  'Γ': '\\Gamma', 'Δ': '\\Delta', 'Θ': '\\Theta', 'Λ': '\\Lambda',
  'Ξ': '\\Xi', 'Π': '\\Pi', 'Σ': '\\Sigma', 'Φ': '\\Phi',
  'Ψ': '\\Psi', 'Ω': '\\Omega',
};
const UNICODE_MATH_RE = new RegExp(`[${Object.keys(UNICODE_MATH_MAP).join('')}]`, 'g');

export function normalizeUnicodeMathSymbols(text: string): string {
  // 数式の積を表す「・」（例: 2・cos）は \cdot にする。前後とも数式側の
  // 文字のときだけ変換し、日本語の区切り（例: 中心 Q・半径 r）には触らない。
  const withDots = text.replace(
    /([0-9a-zA-Z})\]])[ \t]*・[ \t]*(?=[0-9a-zA-Z({\\])/g,
    '$1 \\cdot '
  );
  return withDots
    .replace(UNICODE_MATH_RE, (ch) => `${UNICODE_MATH_MAP[ch]} `)
    .replace(/°/g, '^\\circ ')
    .replace(/(\\[a-zA-Z]+) {2,}/g, '$1 ');
}

// 1行を「文章（日本語）」と「それ以外」の連続範囲に切り分ける。
// 「・」は数式の積の可能性があるので文章側には倒さない。
function splitMathRuns(line: string): { text: string; isProse: boolean }[] {
  const runs: { text: string; isProse: boolean }[] = [];
  let cur = '';
  let curProse: boolean | null = null;
  for (const ch of line) {
    const prose = ch !== '・' && JAPANESE_CHAR_RE.test(ch);
    if (curProse === null || prose === curProse) {
      cur += ch;
      curProse = prose;
    } else {
      runs.push({ text: cur, isProse: curProse });
      cur = ch;
      curProse = prose;
    }
  }
  if (cur) runs.push({ text: cur, isProse: curProse ?? false });
  return runs;
}

function mathifyPlainSegment(segment: string): string {
  return segment
    .split('\n')
    .map((line) =>
      splitMathRuns(line)
        .map((run) => {
          if (run.isProse || !run.text) return run.text;
          const lead = /^\s*/.exec(run.text)?.[0] || '';
          const trail = /\s*$/.exec(run.text)?.[0] || '';
          const core = normalizeUnicodeMathSymbols(run.text.trim()).trim();
          if (!core || !MATH_SIGNAL_RE.test(core)) return run.text;
          const withFns = core.replace(/(?<!\\)\b(log|ln|sin|cos|tan|exp|lim)\b/g, '\\$1');
          return `${lead}$${withFns}$${trail}`;
        })
        .join('')
    )
    .join('\n');
}

/**
 * 書き起こし中の裸の LaTeX を $...$ で包む。すでに $...$ / $$...$$ で
 * 包まれた部分は数式として壊さないが、中に残っている Unicode 記号だけは
 * LaTeX コマンドに置き換えて描画を揃える。繰り返し適用しても結果は変わらない。
 */
export function mathifyTranscriptionText(text: string): string {
  if (typeof text !== 'string' || !text) return '';
  // AIが語句ごとに `...`（バッククォート）で囲んで返してきた書き起こしの修復。
  // 書き起こしにコード記法が入ることはなく、そのまま保存すると表示側で
  // インラインコード（灰色のピル）として描かれて数式が崩れる。さらに $ が
  // バッククォート断片の内側や末尾にずれて付いているため対が崩れており、
  // $...$ として解釈し直すことはできない。バッククォート混入時は $ を
  // すべて取り除き、裸の数式として包み直す（2026-11-18 の実データで確認）。
  if (text.includes('`')) {
    return text
      .split(/(`[^`]*`)/g)
      .map((part) => {
        if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
          // 断片ごとに $ を取り除いて包み直す。断片の境界がそのまま式の
          // 区切りになる（複数の式を1つの $...$ にまとめると、表示で
          // スペースが消えて式同士がくっついてしまうため）。
          return mathifyPlainSegment(part.slice(1, -1).replace(/\$/g, ''));
        }
        return mathifyPlainSegment(part.replace(/`/g, '').replace(/\$/g, ''));
      })
      .join('');
  }
  const segments = text.split(/(\$\$[\s\S]*?\$\$|\$[^$\n]*?\$)/g);
  return segments
    .map((seg, i) => {
      if (i % 2 === 1) {
        const isDisplay = seg.startsWith('$$');
        const inner = isDisplay ? seg.slice(2, -2) : seg.slice(1, -1);
        const fixed = normalizeUnicodeMathSymbols(inner).trim();
        return isDisplay ? `$$${fixed}$$` : `$${fixed}$`;
      }
      return mathifyPlainSegment(seg);
    })
    .join('');
}

/** 書き起こしの保存時クリーニング（コードフェンス除去＋数式の $ 包み） */
function cleanTranscriptionText(text: string): string {
  return mathifyTranscriptionText(unwrapTranscriptionCodeFence(text));
}

function cleanRecordTranscriptions(record: CorrectionRecord): CorrectionRecord {
  const needsClean = record.sections.some(
    (s) =>
      (s.transcription && cleanTranscriptionText(s.transcription) !== s.transcription) ||
      (s.memoTranscription && cleanTranscriptionText(s.memoTranscription) !== s.memoTranscription)
  );
  if (!needsClean) return record;
  return {
    ...record,
    sections: record.sections.map((s) => ({
      ...s,
      transcription: cleanTranscriptionText(s.transcription),
      ...(s.memoTranscription ? { memoTranscription: cleanTranscriptionText(s.memoTranscription) } : {}),
    })),
  };
}

// ---------------------------------------------------------------------------
// Record persistence (text only — photo data is stripped defensively)
// ---------------------------------------------------------------------------

/**
 * 時刻フィールドが欠けている場合の決定的な代替値（v95）。
 * 以前は読み込みのたびに現在時刻を入れており、同じ保存内容でも読み込むたびに
 * JSON が変わってしまい、下流の同一判定（Dexie 移行の追随・保存・同期署名）が
 * 永遠に一致しなかった。欠けている場合は「不明」を表すこの固定値を使う。
 */
const FALLBACK_TIMESTAMP = '1970-01-01T00:00:00.000Z';

/** Q&Aログ（ChatMessage[]）の防御的サニタイズ。壊れた要素は捨て、文字列以外は落とす */
function sanitizeChatMessages(raw: any): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m: any) => m && typeof m === 'object' && typeof m.id === 'string' && m.id && typeof m.text === 'string')
    .map((m: any) => ({
      id: m.id,
      role: m.role === 'model' ? 'model' : 'user',
      text: m.text,
      timestamp: typeof m.timestamp === 'string' ? m.timestamp : FALLBACK_TIMESTAMP,
      ...(typeof m.aiModelName === 'string' && m.aiModelName ? { aiModelName: m.aiModelName } : {}),
      ...(m.questionType === 'doubt' ||
      m.questionType === 'alternative_solution' ||
      m.questionType === 'my_alternative_solution' ||
      m.questionType === 'general'
        ? { questionType: m.questionType }
        : {}),
    }));
}

export function sanitizeCorrectionRecord(raw: any): CorrectionRecord | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const sections: CorrectionSection[] = Array.isArray(raw.sections)
    ? raw.sections
        .filter((s: any) => s && typeof s === 'object')
        .map((s: any) => {
          const qaLog = sanitizeChatMessages(s.qaLog);
          return {
            problemId: typeof s.problemId === 'string' ? s.problemId : '',
            heading: typeof s.heading === 'string' ? s.heading : '',
            transcription: cleanTranscriptionText(typeof s.transcription === 'string' ? s.transcription : ''),
            body: typeof s.body === 'string' ? s.body : '',
            ...(typeof s.memoTranscription === 'string' && s.memoTranscription
              ? { memoTranscription: cleanTranscriptionText(s.memoTranscription) }
              : {}),
            ...(typeof s.memoBody === 'string' && s.memoBody ? { memoBody: s.memoBody } : {}),
            ...(typeof s.score === 'number' && Number.isFinite(s.score) && s.score >= 0 && s.score <= 30
              ? { score: s.score }
              : {}),
            ...(qaLog.length > 0 ? { qaLog } : {}),
          };
        })
    : [];
  const recordQaLog = sanitizeChatMessages(raw.qaLog);
  const media = Array.isArray(raw.media)
    ? raw.media
        .filter((m: any) => m && typeof m === 'object' && typeof m.gistFileName === 'string')
        .map((m: any) => ({
          gistFileName: m.gistFileName,
          name: typeof m.name === 'string' ? m.name : 'memo_photo.jpg',
          byteSize: typeof m.byteSize === 'number' ? m.byteSize : 0,
          ...(m.group === 'memo' || m.group === 'answer' || m.group === 'other' ? { group: m.group } : {}),
          ...(typeof m.label === 'string' && m.label ? { label: m.label } : {}),
          ...(typeof m.problemId === 'string' && m.problemId ? { problemId: m.problemId } : {}),
        }))
    : [];
  // 時刻の欠けは決定的に補う（v95）: updatedAt が無ければ createdAt、
  // createdAt が無ければ updatedAt、両方無ければ固定値。読み込むたびに
  // 現在時刻を入れると、同一内容の同一判定が永遠に一致しなくなるため。
  const createdAt =
    typeof raw.createdAt === 'string' && raw.createdAt
      ? raw.createdAt
      : typeof raw.updatedAt === 'string' && raw.updatedAt
        ? raw.updatedAt
        : FALLBACK_TIMESTAMP;
  const updatedAt =
    typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;
  return {
    id: raw.id,
    createdAt,
    updatedAt,
    kind: raw.kind === 'single' ? 'single' : raw.kind === 'exam-set' ? 'exam-set' : 'memo-exercise',
    problemIds: Array.isArray(raw.problemIds) ? raw.problemIds.filter((x: any) => typeof x === 'string') : [],
    // v278: 解析済みセクションがある記録は原文を持たない（本文・文字起こし・
    // 全体講評は解析済み側に全部入っている二重持ちのため）。解析に失敗した
    // 記録（セクション無し）だけ原文を残す。
    rawText: sections.length > 0 ? '' : typeof raw.rawText === 'string' ? raw.rawText : '',
    sections,
    overallText: typeof raw.overallText === 'string' ? raw.overallText : undefined,
    memoOverallText: typeof raw.memoOverallText === 'string' ? raw.memoOverallText : undefined,
    memoRecordId: typeof raw.memoRecordId === 'string' ? raw.memoRecordId : undefined,
    sourceExamRecordId: typeof raw.sourceExamRecordId === 'string' ? raw.sourceExamRecordId : undefined,
    ...(recordQaLog.length > 0 ? { qaLog: recordQaLog } : {}),
    media,
    mediaStatus:
      raw.mediaStatus === 'synced' || raw.mediaStatus === 'local-only' || raw.mediaStatus === 'failed' || raw.mediaStatus === 'failed-lost'
        ? raw.mediaStatus
        : 'none',
    driveUrl:
      typeof raw.driveUrl === 'string' && /^https?:\/\//i.test(raw.driveUrl.trim())
        ? raw.driveUrl.trim()
        : undefined,
  };
}

export function loadCorrectionRecords(): CorrectionRecord[] {
  // v94〜: レコード本体は Dexie（IndexedDB）への段階移行対象（写真のローカル控えは対象外）。
  // 読みは「新（キャッシュ）→ 旧」の順で、旧データは消さない。詳細は dexieCollection.ts。
  void ensureDexieCollectionMigration(CORRECTION_RECORDS_STORAGE_KEY, countArrayJson);
  const cached = getDexieCollectionCache(CORRECTION_RECORDS_STORAGE_KEY);
  if (cached !== null) {
    try {
      const parsedCached = JSON.parse(cached);
      if (Array.isArray(parsedCached)) {
        return parsedCached.map(sanitizeCorrectionRecord).filter((r): r is CorrectionRecord => r !== null);
      }
    } catch {
      /* キャッシュが壊れていたら旧へフォールバック */
    }
  }
  try {
    const raw = localStorage.getItem(CORRECTION_RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(sanitizeCorrectionRecord).filter((r): r is CorrectionRecord => r !== null);
  } catch {
    return [];
  }
}

/** 保存できたら true、失敗したら false を返す（呼び出し側が画面に出すため） */
export function saveCorrectionRecords(records: CorrectionRecord[]): boolean {
  try {
    const sanitized = records.map(sanitizeCorrectionRecord).filter((r): r is CorrectionRecord => r !== null);
    // 移行前は旧への書き込み成否、移行後は Dexie への書き込み（失敗時は旧へ自動で書き戻す）
    return persistDexieCollection(
      CORRECTION_RECORDS_STORAGE_KEY,
      JSON.stringify(sanitized),
      countArrayJson
    );
  } catch (err) {
    console.warn('[CorrectionStorage] Failed to save correction records:', err);
    return false;
  }
}

export function upsertCorrectionRecord(
  records: CorrectionRecord[],
  record: CorrectionRecord
): CorrectionRecord[] {
  const idx = records.findIndex((r) => r.id === record.id);
  if (idx >= 0) {
    const next = [...records];
    next[idx] = record;
    return next;
  }
  return [record, ...records];
}

// ---------------------------------------------------------------------------
// Smart merge (union by id, newer updatedAt wins — mirrors mergeCrossNotes)
// ---------------------------------------------------------------------------

export function mergeCorrectionRecords(
  localList: CorrectionRecord[] = [],
  cloudList: CorrectionRecord[] = [],
  knownDeletedIds?: Set<string>
): CorrectionRecord[] {
  // 削除済みID（墓標）はどちら側に残っていても合体結果から除外し、復活を防ぐ
  let deletedIds: Set<string>;
  try {
    deletedIds = new Set(getLocalDeletedCorrectionRecordIds());
  } catch {
    deletedIds = new Set<string>();
  }
  if (knownDeletedIds) {
    knownDeletedIds.forEach((id) => deletedIds.add(id));
  }

  const localMap = new Map(
    (localList || [])
      .filter((r) => !deletedIds.has(r.id))
      .map((r) => [r.id, cleanRecordTranscriptions(r)])
  );
  const merged: CorrectionRecord[] = [];

  for (const rawCr of cloudList || []) {
    if (deletedIds.has(rawCr.id)) continue;
    const cr = cleanRecordTranscriptions(rawCr);
    const lr = localMap.get(cr.id);
    if (lr) {
      const lrTime = new Date(lr.updatedAt || lr.createdAt || 0).getTime();
      const crTime = new Date(cr.updatedAt || cr.createdAt || 0).getTime();
      merged.push(crTime >= lrTime ? cr : lr);
      localMap.delete(cr.id);
    } else {
      merged.push(cr);
    }
  }

  for (const remaining of localMap.values()) {
    merged.unshift(remaining);
  }

  return merged;
}

// ---------------------------------------------------------------------------
// Local photo fallback (used only when the media Gist upload is unavailable)
// ---------------------------------------------------------------------------

export function saveLocalCorrectionMedia(recordId: string, photos: FilePayload[]): boolean {
  try {
    localStorage.setItem(CORRECTION_MEDIA_LOCAL_KEY_PREFIX + recordId, JSON.stringify(photos));
    return true;
  } catch (err) {
    console.warn('[CorrectionStorage] Failed to save local correction media:', err);
    return false;
  }
}

export function loadLocalCorrectionMedia(recordId: string): FilePayload[] | null {
  try {
    const raw = localStorage.getItem(CORRECTION_MEDIA_LOCAL_KEY_PREFIX + recordId);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const photos = parsed.filter(
      (p: any) => p && typeof p === 'object' && typeof p.data === 'string'
    ) as FilePayload[];
    return photos.length > 0 ? photos : null;
  } catch {
    return null;
  }
}

export function clearLocalCorrectionMedia(recordId: string): void {
  try {
    localStorage.removeItem(CORRECTION_MEDIA_LOCAL_KEY_PREFIX + recordId);
  } catch {
    // noop
  }
}

// ---------------------------------------------------------------------------
// 保管庫写真とGist接続（v315）
// 写真の実データはGistの専用ファイルにだけあり、Cloudflare同期には乗らない。
// そのため「写真用Gistが未接続」と「接続済みだが写真が無い／取得失敗」を
// 区別して案内し、この端末だけに残っている写真を後から送れるようにする。
// ---------------------------------------------------------------------------

export type CorrectionPhotoLoadFailure = 'not-connected' | 'not-found' | 'fetch-error';

export interface CorrectionPhotoLoadResult {
  photos: FilePayload[] | null;
  failure?: CorrectionPhotoLoadFailure;
}

export function correctionPhotoLoadErrorMessage(failure: CorrectionPhotoLoadFailure): string {
  switch (failure) {
    case 'not-connected':
      return '写真用Gistが未接続です。同期パネルから接続してください';
    case 'not-found':
      return '写真がGistに見つかりませんでした';
    case 'fetch-error':
      return '写真の読み込みに失敗しました。通信状態を確認して、もう一度お試しください';
  }
}

/**
 * この端末だけに写真の実データが残っていて、Gistへ送り直せる記録を選ぶ。
 * mediaStatus が local-only / failed で、写真の参照があり、実際に
 * ローカルコピーが読めるものだけを対象にする（参照だけ残って実データが
 * 無い記録を「送れる」と数えない）。
 */
export function selectLocalOnlyCorrectionMediaRecords(
  records: CorrectionRecord[],
  hasLocalCopy: (recordId: string) => boolean
): CorrectionRecord[] {
  return records.filter(
    (r) =>
      (r.mediaStatus === 'local-only' || r.mediaStatus === 'failed') &&
      r.media.length > 0 &&
      hasLocalCopy(r.id)
  );
}

// ---------------------------------------------------------------------------
// AI output parser
// ---------------------------------------------------------------------------

const PROBLEM_HEADING_RE = /^#{1,3}\s*第\s*(\d+)\s*問/; // 「## 第1問 ...」（# なしの行は本文として扱う）
// 全体講評の見出し: 「## …全体講評…」という見出し行か、「全体講評」だけの行のみ。
// 本文中の文に「全体講評」という語が含まれても見出しと誤認しないこと。
const OVERALL_HEADING_RE = /^(?:#{1,3}\s*.*全体講評.*|全体講評[：:]?\s*)$/;
const ANY_HEADING_RE = /^#{1,4}\s/;
const TRANSCRIPTION_HEADING_RE = /書き起こし/;

/**
 * Splits one problem section's text into the memo transcription and the rest.
 * The transcription block starts at the 「…書き起こし」 heading line and runs
 * until the next heading of level ##–#### or the end of the section.
 */
function splitTranscription(sectionText: string): { transcription: string; body: string } {
  const lines = sectionText.split('\n');
  const startIdx = lines.findIndex((l) => ANY_HEADING_RE.test(l) && TRANSCRIPTION_HEADING_RE.test(l));
  if (startIdx < 0) {
    return { transcription: '', body: sectionText.trim() };
  }
  let endIdx = lines.length;
  for (let i = startIdx + 1; i < lines.length; i++) {
    if (ANY_HEADING_RE.test(lines[i])) {
      endIdx = i;
      break;
    }
  }
  const transcription = cleanTranscriptionText(lines.slice(startIdx + 1, endIdx).join('\n').trim());
  const body = [...lines.slice(0, startIdx), ...lines.slice(endIdx)].join('\n').trim();
  return { transcription, body };
}

/**
 * Parses an AI Studio correction reply into per-problem sections.
 *
 * Expected format (required by the system instructions):
 *   ## 第1問 …
 *   ### メモの書き起こし
 *   …
 *   （判定・良い点・改善点・模範設計図）
 *   ## 第2問 …
 *   …
 *   ## 全体講評
 *   …
 *
 * Fallbacks (the raw text is always kept on the record regardless):
 * - No 第N問 headings, single mode → whole text becomes the one section's body.
 * - No 第N問 headings, memo-exercise mode → whole text becomes overallText.
 * - Text before the first heading is prepended to the first section's body
 *   (or to overallText when there are no sections).
 */
export type CorrectionParseKind = 'memo-exercise' | 'single' | 'exam-set';

/** 本番セット採点の「点数：X / 30」行から点数を取り出す（見つからなければ null） */
/** 採点テキストから読み取った点数（元の表記と、30点満点への換算値） */
export interface ExamScoreDetail {
  /** 元の表記の得点 */
  score: number;
  /** 元の表記の満点。読み取れなかった場合は null（本番セットの満点30として扱う） */
  max: number | null;
  /** 30点満点に換算した値（保存・合計に使うのはこちら） */
  normalized: number;
}

/**
 * 採点テキストから点数を読み取る。受理形式:
 * - `点数：18 / 30`（従来形式）
 * - `18/20点`、`得点：18点（20点満点）`、`得点：18 / 20`（満点が30でない場合は30点満点に換算）
 * - `採点結果・得点目安 **20点 / 30点**` のようなラベル付き `X点 / Y点`（太字可、満点30以外は換算）
 * - 素の `20点 / 30点`（満点30の時だけ。小問内訳 `(1) 12点 / 12点` 等は合計として拾わない）
 * - `点数：18点`、`得点：18点`（満点なし → 本番セットの満点30として扱う）
 */
export function extractExamScoreDetail(text: string): ExamScoreDetail | null {
  if (typeof text !== 'string') return null;
  const toDetail = (score: number, max: number | null): ExamScoreDetail | null => {
    if (!Number.isFinite(score) || score < 0) return null;
    if (max !== null && (!Number.isFinite(max) || max <= 0 || score > max)) return null;
    const normalized =
      max === null || max === 30 ? score : Math.round(((score / max) * 30 * 10) / 10);
    if (normalized > 30) return null;
    return { score, max, normalized };
  };
  let m: RegExpMatchArray | null;
  // 1) 点数：X / Y
  m = text.match(/点数\s*[：:]?\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/);
  if (m) {
    const d = toDetail(Number(m[1]), Number(m[2]));
    if (d) return d;
  }
  // 2) 得点：X点（Y点満点） / 得点：X / Y
  m = text.match(
    /得点\s*[：:]?\s*(\d+(?:\.\d+)?)\s*(?:点)?\s*(?:[（(]\s*(\d+(?:\.\d+)?)\s*点?\s*満点\s*[）)]|\/\s*(\d+(?:\.\d+)?)(?:\s*点)?)/
  );
  if (m) {
    const d = toDetail(Number(m[1]), Number(m[2] ?? m[3]));
    if (d) return d;
  }
  // 3) ラベル付き X点 / Y点（例: 採点結果・得点目安 **20点 / 30点**）
  m = text.match(
    /(?:点数|得点|採点結果)(?:目安)?[\s：:・*]*(\d+(?:\.\d+)?)\s*点\s*\/\s*(\d+(?:\.\d+)?)\s*点/
  );
  if (m) {
    const d = toDetail(Number(m[1]), Number(m[2]));
    if (d) return d;
  }
  // 4) 素の X点 / 30点（満点30の時だけ受ける。満点が30でない素の表記は
  //    小問内訳と紛れるため受けない。(1) のような小問番号が直前にあるものも内訳として除く）
  for (const bare of text.matchAll(/(\d+(?:\.\d+)?)\s*点\s*\/\s*30(?:\.0+)?\s*点/g)) {
    const before = text.slice(Math.max(0, (bare.index ?? 0) - 10), bare.index ?? 0);
    if (/[（(]\s*\d+\s*[）)]\s*$/.test(before)) continue;
    const d = toDetail(Number(bare[1]), 30);
    if (d) return d;
  }
  // 5) X / Y点（小問番号が直前にある内訳は除く）
  for (const bare of text.matchAll(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*点/g)) {
    const before = text.slice(Math.max(0, (bare.index ?? 0) - 10), bare.index ?? 0);
    if (/[（(]\s*\d+\s*[）)]\s*$/.test(before)) continue;
    const d = toDetail(Number(bare[1]), Number(bare[2]));
    if (d) return d;
  }
  // 6) 点数：X点 / 得点：X点（満点の表記なし）
  m = text.match(/(?:点数|得点|採点結果)(?:目安)?[\s：:・*]*(\d+(?:\.\d+)?)\s*点/);
  if (m) {
    const d = toDetail(Number(m[1]), null);
    if (d) return d;
  }
  // 7) 点数：X（単位・満点なし）
  m = text.match(/点数\s*[：:]\s*(\d+(?:\.\d+)?)(?![\d.])/);
  if (m) {
    const d = toDetail(Number(m[1]), null);
    if (d) return d;
  }
  return null;
}

export function extractExamScore(text: string): number | null {
  const d = extractExamScoreDetail(text);
  return d ? d.normalized : null;
}

export function parseCorrectionText(
  rawText: string,
  problemIds: string[],
  kind: CorrectionParseKind
): { sections: CorrectionSection[]; overallText?: string } {
  const text = (rawText || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n');

  interface Block {
    type: 'problem' | 'overall';
    n?: number;
    heading: string;
    lines: string[];
  }
  const blocks: Block[] = [];
  let preamble: string[] = [];
  let current: Block | null = null;
  // 「## 全体講評」が始まったら、それ以降は全部まとめの本文として扱う。
  // 全体講評の中で「第1問の…」のように行頭に問題番号が出てくる文章を
  // 新しい問題セクションと誤認すると、本物の第1問・第2問が空の断片で
  // 上書きされてしまう（2026-11-22 実データで発生）。
  let overallStarted = false;

  for (const line of lines) {
    const pm = overallStarted ? null : line.match(PROBLEM_HEADING_RE);
    if (pm) {
      current = { type: 'problem', n: parseInt(pm[1], 10), heading: line.replace(/^#+\s*/, '').trim(), lines: [] };
      blocks.push(current);
      continue;
    }
    if (!overallStarted && OVERALL_HEADING_RE.test(line) && !PROBLEM_HEADING_RE.test(line)) {
      overallStarted = true;
      current = { type: 'overall', heading: line.replace(/^#+\s*/, '').trim(), lines: [] };
      blocks.push(current);
      continue;
    }
    if (current) current.lines.push(line);
    else preamble.push(line);
  }

  const preambleText = preamble.join('\n').trim();
  const problemBlocks = blocks.filter((b) => b.type === 'problem');
  const overallBlock = blocks.find((b) => b.type === 'overall');

  if (problemBlocks.length === 0) {
    const whole = text.trim();
    if (kind === 'single' && problemIds.length > 0) {
      // If an overall block exists, keep the rest as the section body
      if (overallBlock) {
        const overallText = overallBlock.lines.join('\n').trim();
        const restLines: string[] = [];
        let inOverall = false;
        for (const line of lines) {
          if (OVERALL_HEADING_RE.test(line)) {
            inOverall = true;
            continue;
          }
          if (!inOverall) restLines.push(line);
        }
        const restText = restLines.join('\n').trim();
        const split = splitTranscription(restText);
        const score = extractExamScore(restText);
        return {
          sections: [
            {
              problemId: problemIds[0],
              heading: '',
              transcription: split.transcription,
              body: split.body,
              ...(score !== null ? { score } : {}),
            },
          ],
          overallText: overallText || undefined,
        };
      }
      const { transcription, body } = splitTranscription(whole);
      const score = extractExamScore(whole);
      return {
        sections: [
          {
            problemId: problemIds[0],
            heading: '',
            transcription,
            body,
            ...(score !== null ? { score } : {}),
          },
        ],
        overallText: undefined,
      };
    }
    return { sections: [], overallText: whole || undefined };
  }

  // 同じ問題番号のブロックが複数ある場合は、本文が一番長いものを採用する
  // （短い断片ブロックが本物のセクションを上書きしないための保険）。
  const bestByN = new Map<number, Block>();
  for (const b of problemBlocks) {
    const key = b.n || 0;
    const prev = bestByN.get(key);
    if (!prev || b.lines.join('\n').length > prev.lines.join('\n').length) {
      bestByN.set(key, b);
    }
  }
  const sections: CorrectionSection[] = Array.from(bestByN.values()).map((b) => {
    const sectionText = b.lines.join('\n');
    const { transcription, body } = splitTranscription(sectionText);
    const n = b.n || 0;
    const problemId = n >= 1 && n <= problemIds.length ? problemIds[n - 1] : '';
    const score = kind === 'exam-set' || kind === 'single' ? extractExamScore(sectionText) : null;
    return { problemId, heading: b.heading, transcription, body, ...(score !== null ? { score } : {}) };
  });

  if (preambleText) {
    sections[0] = { ...sections[0], body: sections[0].body ? `${preambleText}\n\n${sections[0].body}` : preambleText };
  }

  return {
    sections,
    overallText: overallBlock ? overallBlock.lines.join('\n').trim() || undefined : undefined,
  };
}
