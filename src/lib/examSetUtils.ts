/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { CorrectionMediaRef, CorrectionRecord, CorrectionSection, MathProblem } from '../types';
import { extractEffectiveProblemText } from './problemUtils';
import { getProblemBreakthroughText } from './memoExerciseUtils';
import {
  createCorrectionRecordId,
  extractExamScore,
  getCorrectionMediaFileName,
} from './correctionStorage';

// =========================================================================
// Phase logic (120 minutes total; boundaries are GUIDES only)
// =========================================================================

export const EXAM_TOTAL_SECONDS = 120 * 60;
export const EXAM_MEMO_END_SECONDS = 15 * 60;
export const EXAM_CONFIRM_END_SECONDS = 20 * 60;
export const EXAM_MAX_SCORE_PER_PROBLEM = 30;
export const EXAM_TOTAL_MAX_SCORE = 150;

export type ExamPhase = 'memo' | 'confirm' | 'solve' | 'overtime';

export interface ExamPhaseInfo {
  phase: ExamPhase;
  /** フェーズ表示名（例: メモ） */
  label: string;
  /** フェーズの開始秒（経過） */
  startSec: number;
  /** フェーズの終了秒（経過）。overtime は null（上限なし） */
  endSec: number | null;
  /** そのフェーズに入ってからの経過秒 */
  phaseElapsedSec: number;
  /** そのフェーズの目安終了までの残り秒。overtime では 0 */
  phaseRemainingSec: number;
  /** 120分を超えているか */
  isOvertime: boolean;
  /** 120分超過秒（overtime でなければ 0） */
  overtimeSec: number;
}

const PHASE_DEFS: { phase: ExamPhase; label: string; startSec: number; endSec: number | null }[] = [
  { phase: 'memo', label: 'メモ', startSec: 0, endSec: EXAM_MEMO_END_SECONDS },
  { phase: 'confirm', label: 'メモ確認', startSec: EXAM_MEMO_END_SECONDS, endSec: EXAM_CONFIRM_END_SECONDS },
  { phase: 'solve', label: '解く', startSec: EXAM_CONFIRM_END_SECONDS, endSec: EXAM_TOTAL_SECONDS },
  { phase: 'overtime', label: '延長', startSec: EXAM_TOTAL_SECONDS, endSec: null },
];

/** 経過秒から現在のフェーズ情報を返す純関数（境界は目安。ブロックはしない） */
export function getExamPhaseInfo(elapsedSeconds: number): ExamPhaseInfo {
  const elapsed = Math.max(0, Math.floor(elapsedSeconds || 0));
  const def =
    elapsed < EXAM_MEMO_END_SECONDS
      ? PHASE_DEFS[0]
      : elapsed < EXAM_CONFIRM_END_SECONDS
        ? PHASE_DEFS[1]
        : elapsed < EXAM_TOTAL_SECONDS
          ? PHASE_DEFS[2]
          : PHASE_DEFS[3];
  const isOvertime = def.phase === 'overtime';
  return {
    phase: def.phase,
    label: def.label,
    startSec: def.startSec,
    endSec: def.endSec,
    phaseElapsedSec: elapsed - def.startSec,
    phaseRemainingSec: def.endSec === null ? 0 : Math.max(0, def.endSec - elapsed),
    isOvertime,
    overtimeSec: isOvertime ? elapsed - EXAM_TOTAL_SECONDS : 0,
  };
}

export function getExamPhase(elapsedSeconds: number): ExamPhase {
  return getExamPhaseInfo(elapsedSeconds).phase;
}

// =========================================================================
// Phase boundary crossings (合図用: 区切りは目安。止めない・強制遷移しない)
// =========================================================================

export type ExamBoundaryId = 'memoEnd' | 'confirmEnd' | 'totalEnd';

export interface ExamBoundaryEvent {
  id: ExamBoundaryId;
  /** 区切りの経過秒 */
  atSeconds: number;
  /** 区切りの直前のフェーズ */
  fromPhase: ExamPhase;
  /** 区切りを跨いだ後のフェーズ */
  toPhase: ExamPhase;
}

export const EXAM_BOUNDARY_DEFS: { id: ExamBoundaryId; atSeconds: number }[] = [
  { id: 'memoEnd', atSeconds: EXAM_MEMO_END_SECONDS },
  { id: 'confirmEnd', atSeconds: EXAM_CONFIRM_END_SECONDS },
  { id: 'totalEnd', atSeconds: EXAM_TOTAL_SECONDS },
];

/**
 * 前回の経過秒 → 現在の経過秒のあいだに新たに跨いだ区切りを返す純関数。
 * - 区切りちょうど（例: 14:59→15:00）で発火する。
 * - 進んでいない（同値・巻き戻し）場合は空。同じ区切りは、呼び出し側が
 *   前回値を更新し続ける限り二重に返らない。
 * - 復帰時は呼び出し側が現在値を初期値として渡すことで、過去の区切りを
 *   遡って鳴らさない。
 */
export function getCrossedExamBoundaries(
  prevElapsedSeconds: number,
  currentElapsedSeconds: number
): ExamBoundaryEvent[] {
  const prev = Math.max(0, Math.floor(prevElapsedSeconds || 0));
  const cur = Math.max(0, Math.floor(currentElapsedSeconds || 0));
  if (cur <= prev) return [];
  return EXAM_BOUNDARY_DEFS.filter((d) => prev < d.atSeconds && cur >= d.atSeconds).map((d) => ({
    id: d.id,
    atSeconds: d.atSeconds,
    fromPhase: getExamPhase(d.atSeconds - 1),
    toPhase: getExamPhase(d.atSeconds),
  }));
}

/** mm:ss 表示（60分以上はそのまま分を伸ばす。例: 125:00） */
export function formatExamClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

// =========================================================================
// AI Studio export formatters
// =========================================================================

function problemHeaderLines(problem: MathProblem, index: number): string[] {
  const fieldText = problem.field?.trim() || '（未設定）';
  const sourceText = problem.university?.trim() || '（未設定）';
  const titleText = problem.title?.trim() || '（無題の問題）';
  return [`第${index + 1}問`, '', `* 分野：${fieldText}`, `* 出典：${sourceText}`, `* 問題名：${titleText}`, ''];
}

function problemStatementText(problem: MathProblem): string {
  const directText = (problem.problemText || '').trim();
  const effectiveText = (extractEffectiveProblemText(problem) || '').trim();
  return directText || effectiveText || '（問題文なし）';
}

/**
 * メモ評価用データ: 5問分の問題文＋思考の突破口（メモ演習の
 * formatProblemsForAiStudio と同形式。答案はまだ見せない＝ブラインド評価）。
 */
export function formatExamMemoProblemsForAiStudio(problems: MathProblem[]): string {
  const titleHeader = '# 本番セット演習：メモ評価用 問題データ\n';
  const blocks = problems.map((problem, index) =>
    [
      ...problemHeaderLines(problem, index),
      '問題文',
      '',
      problemStatementText(problem),
      '',
      '思考の突破口',
      '',
      getProblemBreakthroughText(problem),
    ].join('\n')
  );
  return `${titleHeader}\n${blocks.join('\n\n⸻\n\n')}`;
}

function gradingProblemBlock(problem: MathProblem, index: number): string {
  const explanation = (problem.analysisResult || '').trim() || '（解説が未登録です。問題文から独自に検証して採点してください）';
  return [
    ...problemHeaderLines(problem, index),
    '問題文',
    '',
    problemStatementText(problem),
    '',
    '解説（全文・採点の基準）',
    '',
    explanation,
  ].join('\n');
}

/**
 * 採点用データ（1問分）: 問題文＋解説フル（analysisResult 全文）。
 * 解説フルを送るのは本番セットの採点リレーだけのユーザー明示決定（2026-11-21）。
 * 1問だけ採点し直す時に使う。
 */
export function formatExamGradingProblemForAiStudio(problem: MathProblem, index: number): string {
  return `# 本番セット演習：採点用 問題データ\n\n${gradingProblemBlock(problem, index)}`;
}

/**
 * 採点用データ（5問まとめて）: 全問分の問題文＋解説フルを1つのコピーにまとめる
 * （2026-12-12 一括採点。実験で1問ずつと同程度のばらつきを確認済み）。
 * 写真の対応付けは依頼文側で「第1問から順に添付」と伝える。
 */
export function formatExamGradingProblemsForAiStudio(problems: MathProblem[]): string {
  const blocks = problems.map((problem, index) => gradingProblemBlock(problem, index));
  return `# 本番セット演習：採点用 問題データ（${problems.length}問分）\n\n${blocks.join('\n\n⸻\n\n')}`;
}

/** 単問演習メモ評価用データ: 問題文＋思考の突破口（答案・解説は渡さない） */
export function formatSingleMemoProblemForAiStudio(problem: MathProblem): string {
  return [
    '# 単問演習：メモ評価用 問題データ',
    '',
    ...problemHeaderLines(problem, 0),
    '問題文',
    '',
    problemStatementText(problem),
    '',
    '思考の突破口',
    '',
    getProblemBreakthroughText(problem),
  ].join('\n');
}

/** 単問演習採点用データ: 問題文＋解説全文（採点の基準） */
export function formatSingleGradingProblemForAiStudio(problem: MathProblem): string {
  return `# 単問演習：採点用 問題データ\n\n${gradingProblemBlock(problem, 0)}`;
}

// =========================================================================
// Score helpers
// =========================================================================

/** レコードの合計点（score が付いたセクションだけを合計。未採点は 0 扱い） */
export function totalScoreOfRecord(record: CorrectionRecord | null | undefined): number {
  if (!record) return 0;
  return record.sections.reduce((acc, s) => acc + (typeof s.score === 'number' ? s.score : 0), 0);
}

/**
 * 問題ID → その問題を含む最新の exam-set レコード の対応表。
 * カードの「採点履歴を見る」ボタン（本番保管庫へのジャンプ）の表示判定と、
 * App 側のフォーカス対象選定と同じ「最新」定義（createdAt 降順で最初）を使う。
 * exam-set 以外のレコードは対象外。
 */
export function buildLatestExamRecordByProblem(records: CorrectionRecord[]): Map<string, CorrectionRecord> {
  const map = new Map<string, CorrectionRecord>();
  const sorted = records
    .filter((r) => r.kind === 'exam-set')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  for (const rec of sorted) {
    for (const pid of rec.problemIds) {
      if (!map.has(pid)) map.set(pid, rec);
    }
  }
  return map;
}

/** 採点済み（score あり）セクションの問題ID集合 */
export function gradedProblemIdsOfRecord(record: CorrectionRecord | null | undefined): Set<string> {
  const set = new Set<string>();
  if (!record) return set;
  for (const s of record.sections) {
    if (s.problemId && typeof s.score === 'number') set.add(s.problemId);
  }
  return set;
}

// =========================================================================
// Import merge: 1セッション = 1レコード（kind 'exam-set'）へ段階的に取り込む
// =========================================================================

/** 本番セットの取り込み種別。メモ評価・採点・全体講評は別々の枠に保存する */
export type ExamIntakeKind = 'memo' | 'grading' | 'grading-batch' | 'overall' | 'mixed';

export interface ExamSectionParts {
  memoTranscription: string;
  memoBody: string;
  gradingTranscription: string;
  gradingBody: string;
  hasMemo: boolean;
  hasGrading: boolean;
}

/**
 * 1問分のセクションから「メモ評価」と「採点」を取り出す。
 * 旧形式（分離前に保存されたレコード）もここで読み替える:
 * - score がある旧セクションは採点（メモ評価は当時上書き済みで復元できない）。
 * - score が無く memo フィールドも無い旧セクションはメモ評価として扱う。
 */
export function getExamSectionParts(section: CorrectionSection): ExamSectionParts {
  const memoTranscription = section.memoTranscription || '';
  const memoBody = section.memoBody || '';
  if (memoTranscription || memoBody) {
    return {
      memoTranscription,
      memoBody,
      gradingTranscription: section.transcription || '',
      gradingBody: section.body || '',
      hasMemo: true,
      hasGrading:
        typeof section.score === 'number' || !!(section.transcription || '').trim() || !!(section.body || '').trim(),
    };
  }
  if (typeof section.score === 'number') {
    return {
      memoTranscription: '',
      memoBody: '',
      gradingTranscription: section.transcription || '',
      gradingBody: section.body || '',
      hasMemo: false,
      hasGrading: true,
    };
  }
  // 旧形式のメモ評価のみのセクション
  return {
    memoTranscription: section.transcription || '',
    memoBody: section.body || '',
    gradingTranscription: '',
    gradingBody: '',
    hasMemo: !!(section.transcription || '').trim() || !!(section.body || '').trim(),
    hasGrading: false,
  };
}

/** 旧形式セクションを分離形式（memo フィールド＋採点フィールド）へ正規化する */
function normalizeExamSection(section: CorrectionSection): CorrectionSection {
  const parts = getExamSectionParts(section);
  return {
    ...section,
    transcription: parts.gradingTranscription,
    body: parts.gradingBody,
    memoTranscription: parts.memoTranscription || undefined,
    memoBody: parts.memoBody || undefined,
  };
}

/**
 * パース済みの取り込み（メモ評価 / 1問の採点 / 全体講評）を、セッションの
 * レコードへマージする純関数。
 *
 * - 既存レコードがなければ新規作成する（id は createCorrectionRecordId）。
 * - セクションは問題IDで対応付けする。メモ評価は memo フィールドへ、
 *   採点は transcription/body/score へ保存し、互いに上書きしない
 *   （その問題への質問ログ qaLog は引き継ぐ）。未取り込みの問題はそのまま残る。
 * - セクションの並びは problemIds の順に揃える。
 * - 全体講評まわりは種別で厳密に分ける:
 *   - memo: 返信末尾の「## 全体講評」はメモ評価のまとめなので memoOverallText へ。
 *     最終の全体講評（overallText）には絶対に入れない。
 *   - grading: overall は無視する（1問の採点で最終講評が済んだことにはしない）。
 *   - grading-batch: 5問分の採点セクション＋末尾の全体講評をまとめて保存する。
 *   - overall: overallText へ保存する（この取り込みだけが最終講評を更新できる）。
 *   - mixed（保管庫からの取り込み直し）: 点数つきセクションを含む返信の
 *     overall は最終講評、含まない返信の overall はメモ評価のまとめとして扱う。
 * - rawText は取り込みのたびに追記する（原文を失わない）。
 * - media / mediaStatus / driveUrl は呼び出し側（写真まわり）で扱うため、
 *   既存の値をそのまま引き継ぐ（新規時は空 / 'none'）。
 */
export function mergeParsedIntoExamRecord(
  existing: CorrectionRecord | null,
  problemIds: string[],
  parsed: { sections: CorrectionSection[]; overallText?: string },
  rawTextChunk: string,
  now: string,
  intakeKind: ExamIntakeKind = 'mixed',
  recordKind: 'exam-set' | 'single' = 'exam-set'
): CorrectionRecord {
  const base: CorrectionRecord =
    existing ??
    ({
      id: createCorrectionRecordId(),
      createdAt: now,
      updatedAt: now,
      kind: recordKind,
      problemIds: [...problemIds],
      rawText: '',
      sections: [],
      media: [],
      mediaStatus: 'none',
    } as CorrectionRecord);

  const byProblem = new Map<string, CorrectionSection>();
  for (const s of base.sections) {
    byProblem.set(s.problemId, normalizeExamSection(s));
  }
  if (intakeKind !== 'overall') {
    for (const s of parsed.sections) {
      if (!s.problemId) continue;
      // v343: 空のセクションで前の本文を消さない
      if (!(s.body || '').trim() && !(s.transcription || '').trim()) continue;
      const prev = byProblem.get(s.problemId);
      const scoreFromText =
        typeof s.score === 'number'
          ? s.score
          : extractExamScore(`${s.transcription || ''}\n${s.body || ''}`) ?? undefined;
      const target: 'memo' | 'grading' =
        intakeKind === 'memo'
          ? 'memo'
          : intakeKind === 'grading' || intakeKind === 'grading-batch'
            ? 'grading'
            : scoreFromText !== undefined
              ? 'grading'
              : 'memo';
      const baseSection: CorrectionSection = prev ?? {
        problemId: s.problemId,
        heading: s.heading || '',
        transcription: '',
        body: '',
      };
      const merged: CorrectionSection =
        target === 'memo'
          ? {
              ...baseSection,
              heading: baseSection.heading || s.heading || '',
              memoTranscription: s.transcription || '',
              memoBody: s.body || '',
            }
          : {
              ...baseSection,
              heading: s.heading || baseSection.heading || '',
              transcription: s.transcription || '',
              body: s.body || '',
              // v343: 新しい本文で点数が読めなければ古い点数を残さない
              score: scoreFromText,
            };
      byProblem.set(s.problemId, merged);
    }
  }

  const orderIndex = (pid: string) => {
    const i = problemIds.indexOf(pid);
    return i >= 0 ? i : problemIds.length + 1;
  };
  const sections = Array.from(byProblem.values()).sort(
    (a, b) => orderIndex(a.problemId) - orderIndex(b.problemId)
  );

  const chunk = (rawTextChunk || '').trim();
  const rawText = base.rawText && chunk ? `${base.rawText}\n\n---\n\n${chunk}` : chunk || base.rawText;

  let overallText = base.overallText;
  let memoOverallText = base.memoOverallText;
  const parsedOverall = parsed.overallText?.trim() ? parsed.overallText : undefined;
  if (intakeKind === 'overall') {
    overallText = parsedOverall !== undefined ? parsedOverall : chunk || overallText;
  } else if (intakeKind === 'grading-batch') {
    // 一括採点の返信末尾の全体講評は最終講評として保存する
    if (parsedOverall !== undefined) overallText = parsedOverall;
  } else if (intakeKind === 'memo') {
    if (parsedOverall !== undefined) memoOverallText = parsedOverall;
  } else if (intakeKind === 'mixed') {
    if (parsedOverall !== undefined) {
      const anyScored = parsed.sections.some(
        (s) =>
          typeof s.score === 'number' ||
          extractExamScore(`${s.transcription || ''}\n${s.body || ''}`) !== null
      );
      if (anyScored) overallText = parsedOverall;
      else memoOverallText = parsedOverall;
    }
  }
  // intakeKind === 'grading'（1問だけの採点し直し）では overall は一切触らない

  return {
    ...base,
    kind: recordKind,
    problemIds: [...problemIds],
    updatedAt: now,
    rawText,
    sections,
    overallText,
    memoOverallText,
  };
}

/** 単問演習の1記録へメモ評価・採点を段階的に取り込む（片方を消さない） */
export function mergeParsedIntoSingleRecord(
  existing: CorrectionRecord | null,
  problemIds: string[],
  parsed: { sections: CorrectionSection[]; overallText?: string },
  rawTextChunk: string,
  now: string,
  intakeKind: ExamIntakeKind = 'mixed'
): CorrectionRecord {
  return mergeParsedIntoExamRecord(existing, problemIds, parsed, rawTextChunk, now, intakeKind, 'single');
}

/**
 * 今回取り込んだセクションのうち、点数が読み取れたもの／読み取れなかったものを返す。
 * 復習への自動追加（30点未満）と、読み取れなかった場合の注意表示に使う。
 */
// =========================================================================
// メモ評価の分離: 本番セットのメモ評価は「メモの保管庫」の別レコードに分ける
// （2026-11-22 ユーザー決定: 案1。採点は本番保管庫、メモ評価はメモの保管庫）
// =========================================================================

/** 本番セットのレコードIDから、対になるメモ評価レコードのIDを決める（決定的・冪等な分離のため） */
export function examMemoRecordId(examRecordId: string): string {
  return `exam-memo-${examRecordId}`;
}

/** その本番レコードに、まだ分離されていないメモ評価（本文・まとめ・メモ写真）が残っているか */
export function examRecordHasMemoData(record: CorrectionRecord): boolean {
  if (record.kind !== 'exam-set') return false;
  if ((record.memoOverallText || '').trim()) return true;
  if (record.media.some((m) => m.group === 'memo')) return true;
  return record.sections.some((s) => getExamSectionParts(s).hasMemo);
}

export interface ExamMemoSplit {
  examRecord: CorrectionRecord;
  memoRecord: CorrectionRecord;
}

/**
 * 本番レコードからメモ評価を分離する純関数。
 * - メモ評価の本文・まとめ・メモ写真の参照は、メモレコード（kind 'memo-exercise'、
 *   id は examMemoRecordId で決定的）へ移す。本番レコードには採点だけが残り、
 *   memoRecordId のリンクが付く。メモレコードには sourceExamRecordId が付く。
 * - 既存のメモレコードがある場合は、その内容（質問ログ等）を土台に保持する（冪等）。
 * - 分けるものが何も無ければ null。
 * - 写真の実データの振り分け（メディアファイルの書き換え）は呼び出し側の責任。
 *   movePhotos=false のときは写真の参照を本番側に残す（実データを読めなかった時の縮退動作で、
 *   その場合もメモ評価の本文だけは分ける）。
 */
export function splitExamMemoRecord(
  examRecord: CorrectionRecord,
  existingMemo: CorrectionRecord | null,
  now: string,
  movePhotos: boolean = true
): ExamMemoSplit | null {
  if (examRecord.kind !== 'exam-set') return null;
  const memoId = examMemoRecordId(examRecord.id);

  const memoSectionsByProblem = new Map<string, CorrectionSection>();
  for (const s of existingMemo?.sections ?? []) {
    memoSectionsByProblem.set(s.problemId, s);
  }
  let memoTextMoved = false;
  for (const s of examRecord.sections) {
    const parts = getExamSectionParts(s);
    if (!parts.hasMemo) continue;
    memoTextMoved = true;
    const prev = memoSectionsByProblem.get(s.problemId);
    memoSectionsByProblem.set(s.problemId, {
      problemId: s.problemId,
      heading: s.heading || prev?.heading || '',
      transcription: parts.memoTranscription,
      body: parts.memoBody,
      ...(prev?.qaLog && prev.qaLog.length > 0 ? { qaLog: prev.qaLog } : {}),
    });
  }
  const examMemoOverall = (examRecord.memoOverallText || '').trim() ? examRecord.memoOverallText : undefined;
  if (examMemoOverall) memoTextMoved = true;
  const memoOverall = examMemoOverall ?? existingMemo?.overallText;

  const examMemoRefs = examRecord.media.filter((m) => m.group === 'memo');
  const photosMoved = movePhotos && examMemoRefs.length > 0;
  const memoMedia: CorrectionMediaRef[] = photosMoved
    ? examMemoRefs.map((m) => ({ ...m, gistFileName: getCorrectionMediaFileName(memoId) }))
    : (existingMemo?.media ?? []);

  if (!memoTextMoved && !photosMoved) {
    if (!existingMemo) return null;
    if (examRecord.memoRecordId === memoId) return null;
  }

  const orderIndex = (pid: string) => {
    const i = examRecord.problemIds.indexOf(pid);
    return i >= 0 ? i : examRecord.problemIds.length + 1;
  };
  const memoSections = Array.from(memoSectionsByProblem.values()).sort(
    (a, b) => orderIndex(a.problemId) - orderIndex(b.problemId)
  );

  const memoRecord: CorrectionRecord = {
    id: memoId,
    createdAt: existingMemo?.createdAt ?? examRecord.createdAt,
    updatedAt: now,
    kind: 'memo-exercise',
    problemIds: [...examRecord.problemIds],
    rawText: existingMemo?.rawText ?? '',
    sections: memoSections,
    overallText: memoOverall,
    ...(existingMemo?.qaLog && existingMemo.qaLog.length > 0 ? { qaLog: existingMemo.qaLog } : {}),
    media: memoMedia,
    mediaStatus:
      memoMedia.length > 0 ? (existingMemo?.mediaStatus ?? examRecord.mediaStatus) : 'none',
    sourceExamRecordId: examRecord.id,
    ...(examRecord.driveUrl ? { driveUrl: examRecord.driveUrl } : {}),
  };

  const strippedSections: CorrectionSection[] = examRecord.sections.map((s) => {
    const parts = getExamSectionParts(s);
    if (!parts.hasMemo) return s;
    return {
      ...s,
      transcription: parts.gradingTranscription,
      body: parts.gradingBody,
      memoTranscription: undefined,
      memoBody: undefined,
    };
  });
  const strippedMedia = movePhotos
    ? examRecord.media.filter((m) => m.group !== 'memo')
    : examRecord.media;

  const stripped: CorrectionRecord = {
    ...examRecord,
    updatedAt: now,
    sections: strippedSections,
    memoOverallText: undefined,
    media: strippedMedia,
    mediaStatus: strippedMedia.length === 0 ? 'none' : examRecord.mediaStatus,
    memoRecordId: memoId,
  };
  return { examRecord: stripped, memoRecord };
}

/**
 * メモ評価の取り込みを、メモの保管庫側のレコードへマージする純関数（取り込み用）。
 * parsed は parseCorrectionText の結果（セクションの transcription/body がメモ評価、
 * overallText は「メモ評価のまとめ」としてメモレコードの overallText へ入る）。
 */
export function mergeParsedIntoMemoRecord(
  existingMemo: CorrectionRecord | null,
  examRecordId: string,
  problemIds: string[],
  parsed: { sections: CorrectionSection[]; overallText?: string },
  rawTextChunk: string,
  now: string
): CorrectionRecord {
  const byProblem = new Map<string, CorrectionSection>();
  for (const s of existingMemo?.sections ?? []) {
    byProblem.set(s.problemId, s);
  }
  for (const s of parsed.sections) {
    if (!s.problemId) continue;
    // v343: 空のセクションで前の本文を消さない
    if (!(s.body || '').trim() && !(s.transcription || '').trim()) continue;
    const prev = byProblem.get(s.problemId);
    byProblem.set(s.problemId, {
      problemId: s.problemId,
      heading: s.heading || prev?.heading || '',
      transcription: s.transcription || '',
      body: s.body || '',
      ...(prev?.qaLog && prev.qaLog.length > 0 ? { qaLog: prev.qaLog } : {}),
    });
  }
  const orderIndex = (pid: string) => {
    const i = problemIds.indexOf(pid);
    return i >= 0 ? i : problemIds.length + 1;
  };
  const sections = Array.from(byProblem.values()).sort(
    (a, b) => orderIndex(a.problemId) - orderIndex(b.problemId)
  );
  const chunk = (rawTextChunk || '').trim();
  const rawText =
    existingMemo?.rawText && chunk
      ? `${existingMemo.rawText}\n\n---\n\n${chunk}`
      : chunk || existingMemo?.rawText || '';
  return {
    id: examMemoRecordId(examRecordId),
    createdAt: existingMemo?.createdAt ?? now,
    updatedAt: now,
    kind: 'memo-exercise',
    problemIds: [...problemIds],
    rawText,
    sections,
    overallText: parsed.overallText?.trim() ? parsed.overallText : existingMemo?.overallText,
    ...(existingMemo?.qaLog && existingMemo.qaLog.length > 0 ? { qaLog: existingMemo.qaLog } : {}),
    media: existingMemo?.media ?? [],
    mediaStatus: existingMemo?.mediaStatus ?? 'none',
    sourceExamRecordId: examRecordId,
  };
}

/**
 * 今回取り込んだセクションのうち、点数が読み取れたもの／読み取れなかったものを返す。
 * 復習への自動追加（30点未満）と、読み取れなかった場合の注意表示に使う。
 */
export function summarizeExamImport(parsed: {
  sections: CorrectionSection[];
}): { scored: { problemId: string; score: number }[]; unscoredProblemIds: string[] } {
  const scored: { problemId: string; score: number }[] = [];
  const unscoredProblemIds: string[] = [];
  for (const s of parsed.sections) {
    if (!s.problemId) continue;
    if (typeof s.score === 'number') scored.push({ problemId: s.problemId, score: s.score });
    else unscoredProblemIds.push(s.problemId);
  }
  return { scored, unscoredProblemIds };
}

export interface ExamBatchPreviewRow {
  problemId: string;
  /** 第N問（1始まり） */
  number: number;
  /** 読み取れた点数。セクション自体が無い／点数が読めない場合は null */
  score: number | null;
  /** その問題のセクションが返信に含まれていたか */
  hasSection: boolean;
}

/**
 * 一括採点の取り込みプレビュー: 問題ごとに「何点として読み取ったか」と
 * 全体講評の有無を、保存前に見せるための純関数。
 */
export function buildExamBatchPreview(
  parsed: { sections: CorrectionSection[]; overallText?: string },
  problemIds: string[]
): { rows: ExamBatchPreviewRow[]; hasOverall: boolean; totalScore: number } {
  const byProblem = new Map<string, CorrectionSection>();
  for (const s of parsed.sections) {
    if (s.problemId) byProblem.set(s.problemId, s);
  }
  const rows = problemIds.map((problemId, i) => {
    const section = byProblem.get(problemId);
    const score = section
      ? typeof section.score === 'number'
        ? section.score
        : extractExamScore(`${section.transcription || ''}\n${section.body || ''}`)
      : null;
    return { problemId, number: i + 1, score, hasSection: !!section };
  });
  return {
    rows,
    hasOverall: !!(parsed.overallText || '').trim(),
    totalScore: rows.reduce((acc, r) => acc + (r.score ?? 0), 0),
  };
}
