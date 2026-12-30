/**
 * エージェント用受け口とタスク箱（v368〜）。
 *
 * 書き込み口の一般化: 既存の巡回JSON（muse_patrol.json）はそのまま残し、
 * その横に用途別の提案受け口 agent_inbox.json を置く。解説・ノート・
 * 講評・ミス記録・問題削除のどれも「提案として入って、本人が承認したら反映」の
 * 同じ形にそろえる。エージェント（巡回キー）はこのファイルと
 * muse_patrol.json にしか書けず、本人の問題・ノート・記録へ直接は
 * 書けない（Worker 側で巡回キーの書き込み範囲を絞る）。
 *
 * タスク箱 agent_tasks.json はアプリが既存データ（未対応のノート
 * コメント、解説が薄い問題、付箋メモの未返信、復習候補）から自動で
 * 立てる。エージェントはこれを読んで拾い、結果を agent_inbox.json へ
 * 提案として戻す（taskId で対応付ける）。本人の画面にはホームの
 * 「エージェント待ち」件数1行だけ出す。
 *
 * 保存は localStorage、端末間共有は同期ファイル2本。マージはIDの和集合。
 * 提案の審査状態はアプリ側だけが pending から先へ進める。
 */
import { notifySaveFailure } from './saveNotice';
import {
  sanitizeNoteProposals,
  type MuseExplanationInboxItem,
  type MuseNoteProposal,
  type MusePatrolCommentRelated,
} from './musePatrol';
import { isSideMemoHelpPending, type SideMemo } from './sideMemos';
import type { CrossProblemNote, MathProblem, ReadingStartPin, ScienceSubject, SmallUnitDirection, SmallUnitKind, SubjectPayload } from '../types';
import { isScienceSubject, sanitizeSubjectPayload } from './subjectPayload';
import { sanitizeReadingStartPin, sanitizeRequiredPieces, sanitizeSmallUnitKind } from './smallUnits';

// ---------------------------------------------------------------------------
// 提案受け口（agent_inbox.json）
// ---------------------------------------------------------------------------

export type AgentProposalKind =
  | 'explanation'
  | 'note'
  | 'review'
  | 'mistake'
  | 'problem-delete'
  | 'problem-fix'
  | 'problem-meta'
  | 'small-unit';

export type AgentProposalStatus =
  | 'pending'
  | 'applied'
  | 'rejected'
  | 'duplicate'
  | 'error';

export const AGENT_PROPOSAL_KIND_LABELS: Record<AgentProposalKind, string> = {
  explanation: '解説',
  note: 'ノート提案',
  review: '講評',
  mistake: 'ミス記録',
  'problem-delete': '問題削除',
  'problem-fix': '問題文修正',
  'problem-meta': '登録情報',
  'small-unit': '小さい単位候補',
};

/** 図の隠す場所の候補座標（相対座標0-1）。承認前にずらせる。 */
export interface ProposalFigureRect { x: number; y: number; w: number; h: number }
export type ProposalFigurePoint = ReadingStartPin;

/** 小さい単位候補の指紋。却下・反映済みと同じ内容は再提案として受け付けない。 */
export function smallUnitProposalFingerprint(input: {
  problemId?: string; unitPrompt?: string; unitAnswer?: string;
}): string {
  const norm = (v?: string) => (v || '').replace(/\s+/g, ' ').trim().toLowerCase();
  return `${input.problemId || ''}|${norm(input.unitPrompt)}|${norm(input.unitAnswer)}`;
}

/** 提案全種類の指紋。種類・対象問題/記録・本文の正規化で作る（v28） */
export function agentProposalFingerprint(input: {
  kind?: string; problemId?: string; recordId?: string; body?: string; markdown?: string;
  unitPrompt?: string; unitAnswer?: string; title?: string; newProblemText?: string;
  noteProposal?: { targetId?: string; body?: string; title?: string } | null;
}): string {
  const norm=(v?:string)=>(v||'').replace(/\s+/g,' ').trim().toLowerCase();
  const body = input.body || input.markdown || input.newProblemText
    || (input.unitPrompt ? `${input.unitPrompt}→${input.unitAnswer||''}` : '')
    || input.noteProposal?.body || input.title || input.noteProposal?.title || '';
  return [input.kind||'', input.problemId||input.recordId||input.noteProposal?.targetId||'', norm(body)].join('|');
}
export const SMALL_UNIT_CANDIDATE_CAPS: Record<string, number> = {
  '生物': 8, '地学': 6, '化学': 8, '物理': 8,
};
export function smallUnitCandidateCap(subject?: ScienceSubject): number {
  return subject ? SMALL_UNIT_CANDIDATE_CAPS[subject] ?? 6 : 6;
}

/**
 * 素材ごとの候補上限（v24）。承認待ちの小さい単位候補だけ数え、
 * 古い順に上限まで残す。超えた分は候補箱へ入れない（次回巡回で出す）。
 */
export function capSmallUnitProposals(proposals: AgentProposal[]): AgentProposal[] {
  const counts = new Map<string, number>();
  const sorted = [...proposals].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const keep = new Set<string>();
  for (const p of sorted) {
    if (p.kind !== 'small-unit' || p.status !== 'pending' || !p.problemId) { keep.add(p.id); continue; }
    const cap = smallUnitCandidateCap(p.unitSubject);
    const n = counts.get(p.problemId) || 0;
    if (n >= cap) continue;
    counts.set(p.problemId, n + 1);
    keep.add(p.id);
  }
  return proposals.filter((p) => keep.has(p.id));
}

export function sanitizeProposalFigureRect(raw: unknown): ProposalFigureRect | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const nums = [r.x, r.y, r.w, r.h];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const [x, y, w, h] = nums as number[];
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.001 || y + h > 1.001) return undefined;
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  return { x: clamp(x), y: clamp(y), w: clamp(w), h: clamp(h) };
}

export interface AgentProposal {
  id: string;
  kind: AgentProposalKind;
  /** 提案者（表示名） */
  proposer: string;
  createdAt: string;
  status: AgentProposalStatus;
  statusUpdatedAt?: string;
  /** なぜ入れるか（1行。任意だが表示の題になる） */
  reason?: string;
  /** 対応するタスク箱のタスクID（任意） */
  taskId?: string;
  // explanation: 解説の取り込み箱と同じ補助情報＋6章解説Markdown全文
  title?: string;
  source?: string;
  tags?: string[];
  folder?: string;
  markdown?: string;
  // note: 既存のノート提案そのまま（審査状態は外側の status が正）
  noteProposal?: MuseNoteProposal;
  // review（講評）: 対象記録と問題、本文
  recordId?: string;
  related?: MusePatrolCommentRelated[];
  // review / mistake 共通。problem-delete では削除対象の問題
  problemId?: string;
  problemTitle?: string;
  body?: string;
  // mistake: 解説の該当箇所への目印（v417〜、任意）
  explanationSectionTitle?: string;
  explanationQuote?: string;
  // problem-delete: 残す元問題（重複コピーの削除で、こちらは消さない）
  keepProblemId?: string;
  keepProblemTitle?: string;
  // problem-fix: 修正前後の問題文（markdown は修正後の6章解説全文で、
  // 第1章の問題文が newProblemText と一致すること）。oldProblemText は
  // 提案時点の問題文で、承認時に現在の問題文と食い違えば競合として止める
  oldProblemText?: string;
  newProblemText?: string;
  // small-unit: 素材（problemId）・科目・種類・問い・答え・落とし方・座標
  unitSubject?: ScienceSubject;
  unitKind?: SmallUnitKind;
  unitPrompt?: string;
  unitAnswer?: string;
  unitTrap?: string;
  unitDirection?: SmallUnitDirection;
  figureRect?: ProposalFigureRect;
  /** 科目別任意項目（化学計算の手順・検算、生物分野、地学の軸の罠など） */
  unitSubjectPayload?: SubjectPayload;
  /** 地学の読み始めピン候補（相対座標。承認前にずらせる） */
  readingStartPin?: ProposalFigurePoint;
  /** 必須ピース2〜4個（v24） */
  unitRequiredPieces?: string[];
  /** 大問の誘導での順序・条件変化（v24） */
  unitGuidanceOrder?: number;
  unitConditionChange?: string;
  /** 却下・反映済みとの突き合わせ用（整形時に計算） */
  unitFingerprint?: string;
  /** 全種類共通の指紋（v28）。却下・反映済みと同じ提案は再提案として落とす */
  proposalFingerprint?: string;
  /** 根拠になったミス記録ID（v28。問題・解説・ミス中心の提案） */
  sourceMistakeId?: string;
  /** 根拠になった小問（v28） */
  sourceSubquestionLabel?: string;
  // 反映結果の書き戻し（書き手が後から確認できる）
  appliedAt?: string;
  appliedProblemId?: string;
  appliedNoteId?: string;
  duplicateProblemId?: string;
  duplicateTitle?: string;
  errorReason?: string;
}

export interface AgentInboxDoc {
  versionId: string;
  updatedAt: string;
  proposals: AgentProposal[];
  /** 履歴整理で落とした提案IDの墓標（古い版から復活させない） */
  prunedProposalIds: string[];
}

export const AGENT_INBOX_STORAGE_KEY = 'science_agent_inbox';
export const AGENT_TASKS_STORAGE_KEY = 'science_agent_tasks';
/** 反映済み・却下済みの提案履歴として残す上限 */
export const AGENT_PROPOSAL_HISTORY_LIMIT = 50;

let seq = 0;
export function createAgentId(prefix: string, at: string = new Date().toISOString()): string {
  seq += 1;
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.parse(at).toString(36)}_${rand}_${seq.toString(36)}`;
}

function asString(v: unknown): string {
  return typeof v === 'string' ? v : '';
}
function validIso(v: unknown): string | null {
  return typeof v === 'string' && v && !Number.isNaN(Date.parse(v)) ? v : null;
}
function cleanIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v === 'string' && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function sanitizeRelated(raw: unknown): MusePatrolCommentRelated[] {
  if (!Array.isArray(raw)) return [];
  const out: MusePatrolCommentRelated[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const recordId = asString(r.recordId);
    if (!recordId) continue;
    out.push({
      recordId,
      ...(asString(r.problemId) ? { problemId: asString(r.problemId) } : {}),
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(asString(r.note) ? { note: asString(r.note) } : {}),
    });
  }
  return out;
}

/** 提案1件の整形。種類ごとに必須項目が欠けたら落とす（壊れた提案で画面を止めない） */
export function sanitizeAgentProposal(raw: unknown): AgentProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const kind = r.kind as AgentProposalKind;
  if (!id || !['explanation', 'note', 'review', 'mistake', 'problem-delete', 'problem-fix', 'problem-meta', 'small-unit'].includes(kind)) return null;
  const status: AgentProposalStatus = (
    ['pending', 'applied', 'rejected', 'duplicate', 'error'] as const
  ).includes(r.status as AgentProposalStatus)
    ? (r.status as AgentProposalStatus)
    : 'pending';
  const base: AgentProposal = {
    id,
    kind,
    proposer: asString(r.proposer) || 'エージェント',
    createdAt: validIso(r.createdAt) || new Date(0).toISOString(),
    status,
    ...(validIso(r.statusUpdatedAt) ? { statusUpdatedAt: validIso(r.statusUpdatedAt) as string } : {}),
    ...(asString(r.reason).trim() ? { reason: asString(r.reason).trim() } : {}),
    ...(asString(r.taskId) ? { taskId: asString(r.taskId) } : {}),
    ...(validIso(r.appliedAt) ? { appliedAt: validIso(r.appliedAt) as string } : {}),
    ...(asString(r.appliedProblemId) ? { appliedProblemId: asString(r.appliedProblemId) } : {}),
    ...(asString(r.appliedNoteId) ? { appliedNoteId: asString(r.appliedNoteId) } : {}),
    ...(asString(r.duplicateProblemId) ? { duplicateProblemId: asString(r.duplicateProblemId) } : {}),
    ...(asString(r.duplicateTitle) ? { duplicateTitle: asString(r.duplicateTitle) } : {}),
    ...(asString(r.errorReason) ? { errorReason: asString(r.errorReason) } : {}),
    ...(asString(r.sourceMistakeId) ? { sourceMistakeId: asString(r.sourceMistakeId) } : {}),
    ...(asString(r.sourceSubquestionLabel) ? { sourceSubquestionLabel: asString(r.sourceSubquestionLabel).slice(0,40) } : {}),
    proposalFingerprint: asString(r.proposalFingerprint) || agentProposalFingerprint({
      kind, problemId: asString(r.problemId), recordId: asString(r.recordId),
      body: asString(r.body), markdown: asString(r.markdown),
      unitPrompt: asString(r.unitPrompt), unitAnswer: asString(r.unitAnswer),
      title: asString(r.title), newProblemText: asString(r.newProblemText),
      noteProposal: (r.noteProposal && typeof r.noteProposal==='object')
        ? r.noteProposal as {targetId?:string;body?:string;title?:string} : null,
    }),
  };
  if (kind === 'explanation') {
    const markdown = asString(r.markdown);
    // 反映済み・却下済みは本文を落として状態だけ残す（履歴で膨らまない）
    if (!markdown.trim() && status !== 'applied' && status !== 'rejected') return null;
    return {
      ...base,
      ...(markdown.trim() ? { markdown } : {}),
      ...(asString(r.title) ? { title: asString(r.title) } : {}),
      ...(asString(r.source) ? { source: asString(r.source) } : {}),
      ...(asString(r.folder) ? { folder: asString(r.folder) } : {}),
      tags: cleanIdList(r.tags).slice(0, 3),
    };
  }
  if (kind === 'note') {
    const inner = sanitizeNoteProposals([r.noteProposal])[0];
    if (!inner) return null;
    return { ...base, noteProposal: { ...inner, status: 'pending' } };
  }
  if (kind === 'problem-delete') {
    const problemId = asString(r.problemId);
    if (!problemId) return null;
    const keepProblemId = asString(r.keepProblemId);
    // 残す元問題と同じIDの削除提案は受け付けない（元問題を消す事故防止）
    if (keepProblemId && keepProblemId === problemId) return null;
    return {
      ...base,
      problemId,
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(keepProblemId ? { keepProblemId } : {}),
      ...(asString(r.keepProblemTitle)
        ? { keepProblemTitle: asString(r.keepProblemTitle) }
        : {}),
      ...(asString(r.body).trim() ? { body: asString(r.body) } : {}),
    };
  }
  if (kind === 'problem-fix') {
    const problemId = asString(r.problemId);
    const oldProblemText = asString(r.oldProblemText);
    const newProblemText = asString(r.newProblemText);
    const markdown = asString(r.markdown);
    if (!problemId) return null;
    // 反映済み・却下済みは本文を落として状態だけ残す（履歴で膨らまない）。
    // 落とした後の履歴を読み直しても消えないよう、必須チェックは
    // 承認待ち・エラー等の未処理分だけに掛ける。
    if (
      status !== 'applied' &&
      status !== 'rejected' &&
      (!oldProblemText.trim() || !newProblemText.trim() || !markdown.trim())
    )
      return null;
    return {
      ...base,
      problemId,
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(status === 'applied' || status === 'rejected'
        ? {}
        : { oldProblemText, newProblemText, markdown }),
    };
  }
  if (kind === 'problem-meta') {
    const problemId = asString(r.problemId);
    if (!problemId) return null;
    const source = asString(r.source).trim();
    const folder = asString(r.folder).trim();
    const tags = cleanIdList(r.tags).slice(0, 3);
    if (!source && !folder && tags.length === 0) return null;
    return {
      ...base,
      problemId,
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(source ? { source } : {}),
      ...(folder ? { folder } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(asString(r.body).trim() ? { body: asString(r.body) } : {}),
    };
  }
  if (kind === 'small-unit') {
    const problemId = asString(r.problemId);
    const unitPrompt = asString(r.unitPrompt).trim();
    const unitAnswer = asString(r.unitAnswer).trim();
    if (!problemId) return null;
    // 反映済み・却下済みは本文を落として指紋だけ残す（再提案防止）
    if (status !== 'applied' && status !== 'rejected' && (!unitPrompt || !unitAnswer)) return null;
    const unitSubject = isScienceSubject(r.unitSubject) ? r.unitSubject : undefined;
    const unitKind = sanitizeSmallUnitKind(r.unitKind, unitSubject);
    const figureRect = sanitizeProposalFigureRect(r.figureRect);
    const unitSubjectPayload = sanitizeSubjectPayload(r.unitSubjectPayload);
    const readingStartPin = sanitizeReadingStartPin(r.readingStartPin);
    // 化学計算候補は裏3段（手順・検算・落とし方）が揃わないと受け付けない。
    // 反映済み・却下済みの指紋履歴だけは残す。
    if (
      status !== 'applied' && status !== 'rejected' &&
      unitSubject === '化学' && unitKind === 'calculation' &&
      (!asString(r.unitTrap).trim() || !unitSubjectPayload?.procedure?.trim() || !unitSubjectPayload?.verification?.trim())
    ) return null;
    // 物理計算候補は手順・単位と次元の検算・落とし方が揃わないと受け付けない（v22）
    if (
      status !== 'applied' && status !== 'rejected' &&
      unitSubject === '物理' && unitKind === 'physics-calculation' &&
      (!asString(r.unitTrap).trim() || !unitSubjectPayload?.procedure?.trim() || !unitSubjectPayload?.dimensionCheck?.trim())
    ) return null;
    // 生物の実験候補は対照（対照そのものか対照との差）が無いと候補箱に出す前に止める（v22）
    if (
      status !== 'applied' && status !== 'rejected' &&
      unitSubject === '生物' && unitKind === 'experiment' &&
      !unitSubjectPayload?.control?.trim() && !unitSubjectPayload?.difference?.trim()
    ) return null;
    return {
      ...base,
      problemId,
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(unitSubject ? { unitSubject } : {}),
      ...(unitKind ? { unitKind } : {}),
      ...(status === 'applied' || status === 'rejected'
        ? {}
        : {
            unitPrompt,
            unitAnswer,
            ...(asString(r.unitTrap).trim() ? { unitTrap: asString(r.unitTrap).trim() } : {}),
            ...(['forward', 'reverse', 'both'].includes(r.unitDirection as string)
              ? { unitDirection: r.unitDirection as SmallUnitDirection }
              : {}),
            ...(figureRect ? { figureRect } : {}),
            ...(unitSubjectPayload ? { unitSubjectPayload } : {}),
            ...(readingStartPin ? { readingStartPin } : {}),
            ...(sanitizeRequiredPieces(r.unitRequiredPieces)
              ? { unitRequiredPieces: sanitizeRequiredPieces(r.unitRequiredPieces) } : {}),
            ...(typeof r.unitGuidanceOrder === 'number' && Number.isFinite(r.unitGuidanceOrder) && r.unitGuidanceOrder >= 1
              ? { unitGuidanceOrder: Math.floor(r.unitGuidanceOrder) } : {}),
            ...(asString(r.unitConditionChange).trim()
              ? { unitConditionChange: asString(r.unitConditionChange).trim().slice(0, 120) } : {}),
          }),
      unitFingerprint:
        asString(r.unitFingerprint) ||
        smallUnitProposalFingerprint({ problemId, unitPrompt, unitAnswer }),
    };
  }
  const body = asString(r.body);
  if (!body.trim()) return null;
  if (kind === 'review') {
    const recordId = asString(r.recordId);
    if (!recordId) return null;
    const related = sanitizeRelated(r.related);
    return {
      ...base,
      recordId,
      body,
      ...(asString(r.problemId) ? { problemId: asString(r.problemId) } : {}),
      ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
      ...(related.length > 0 ? { related } : {}),
    };
  }
  // mistake
  const problemId = asString(r.problemId);
  if (!problemId) return null;
  return {
    ...base,
    problemId,
    body,
    ...(asString(r.problemTitle) ? { problemTitle: asString(r.problemTitle) } : {}),
    ...(asString(r.explanationSectionTitle)
      ? { explanationSectionTitle: asString(r.explanationSectionTitle) }
      : {}),
    ...(asString(r.explanationQuote)
      ? { explanationQuote: asString(r.explanationQuote) }
      : {}),
  };
}

export function createEmptyAgentInboxDoc(now: string = new Date().toISOString()): AgentInboxDoc {
  return { versionId: createAgentId('aiv', now), updatedAt: now, proposals: [], prunedProposalIds: [] };
}

export function sanitizeAgentInboxDoc(raw: unknown): AgentInboxDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<AgentInboxDoc>;
  const prunedProposalIds = cleanIdList(d.prunedProposalIds);
  const pruned = new Set(prunedProposalIds);
  const proposals: AgentProposal[] = [];
  const seen = new Set<string>();
  if (Array.isArray(d.proposals)) {
    for (const item of d.proposals) {
      const p = sanitizeAgentProposal(item);
      if (p && !seen.has(p.id) && !pruned.has(p.id)) {
        seen.add(p.id);
        proposals.push(p);
      }
    }
  }
  // 全種類: 却下・反映済みと同じ指紋の承認待ちは再提案として落とす（v28）。
  // 承認待ち同士の重複も先の1件だけ残す。小さい単位は従来の指紋も見る。
  const fpOf = (p: AgentProposal) => p.proposalFingerprint || p.unitFingerprint || '';
  const settledFingerprints = new Set(
    proposals.filter((p)=>(p.status==='rejected'||p.status==='applied') && fpOf(p)).map(fpOf));
  const settledUnit = new Set(
    proposals.filter((p)=>p.kind==='small-unit' && (p.status==='rejected'||p.status==='applied') && p.unitFingerprint)
      .map((p)=>p.unitFingerprint as string));
  const pendingFingerprints = new Set<string>();
  const deduped = proposals.filter((p) => {
    if (p.status !== 'pending') return true;
    const fp = fpOf(p);
    if (fp && (settledFingerprints.has(fp) || pendingFingerprints.has(fp))) return false;
    if (p.kind==='small-unit' && p.unitFingerprint && settledUnit.has(p.unitFingerprint)) return false;
    if (fp) pendingFingerprints.add(fp);
    return true;
  });
  proposals.length = 0;
  proposals.push(...capSmallUnitProposals(deduped));
  proposals.sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id.localeCompare(b.id)));
  return {
    versionId: typeof d.versionId === 'string' && d.versionId ? d.versionId : createAgentId('aiv'),
    updatedAt: validIso(d.updatedAt) || new Date(0).toISOString(),
    proposals,
    prunedProposalIds,
  };
}

const STATUS_RANK: Record<AgentProposalStatus, number> = {
  pending: 1,
  duplicate: 2,
  error: 2,
  applied: 3,
  rejected: 3,
};

function proposalStamp(p: AgentProposal): string {
  return p.statusUpdatedAt || p.createdAt || '';
}

/** 同じIDの提案の勝者。審査が進んだ方を優先し、同順位なら新しい方 */
export function pickAgentProposalWinner(a: AgentProposal, b: AgentProposal): AgentProposal {
  const ra = STATUS_RANK[a.status];
  const rb = STATUS_RANK[b.status];
  if (ra !== rb) return ra > rb ? a : b;
  return proposalStamp(b) > proposalStamp(a) ? b : a;
}

/** 履歴整理: 反映済み・却下済みは直近分だけ残し、落とした分は墓標に残す */
export function pruneAgentProposals(
  proposals: AgentProposal[],
  prunedProposalIds: string[]
): { proposals: AgentProposal[]; prunedProposalIds: string[] } {
  const waiting = proposals.filter((p) => p.status !== 'applied' && p.status !== 'rejected');
  const done = proposals
    .filter((p) => p.status === 'applied' || p.status === 'rejected')
    .sort((a, b) => proposalStamp(b).localeCompare(proposalStamp(a)));
  const kept = done
    .slice(0, AGENT_PROPOSAL_HISTORY_LIMIT)
    .map((p) =>
      p.kind === 'explanation' && p.markdown
        ? { ...p, markdown: undefined }
        : p.kind === 'problem-fix'
          ? { ...p, markdown: undefined, oldProblemText: undefined, newProblemText: undefined }
          : p.kind === 'small-unit'
            ? { ...p, unitPrompt: undefined, unitAnswer: undefined, unitTrap: undefined, figureRect: undefined, unitSubjectPayload: undefined, readingStartPin: undefined, unitRequiredPieces: undefined, unitGuidanceOrder: undefined, unitConditionChange: undefined }
            : p
    );
  const dropped = done.slice(AGENT_PROPOSAL_HISTORY_LIMIT);
  const pruned = cleanIdList([...prunedProposalIds, ...dropped.map((p) => p.id)]);
  const all = [...waiting, ...kept].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
  return { proposals: all, prunedProposalIds: pruned };
}

export function mergeAgentInboxDocs(
  local: AgentInboxDoc | null,
  cloud: AgentInboxDoc | null
): AgentInboxDoc | null {
  if (!local && !cloud) return null;
  if (!local) return sanitizeAgentInboxDoc(cloud);
  if (!cloud) return sanitizeAgentInboxDoc(local);
  const byId = new Map<string, AgentProposal>();
  for (const p of [...(cloud.proposals || []), ...(local.proposals || [])]) {
    const prev = byId.get(p.id);
    byId.set(p.id, prev ? pickAgentProposalWinner(prev, p) : p);
  }
  const prunedProposalIds = cleanIdList([
    ...(local.prunedProposalIds || []),
    ...(cloud.prunedProposalIds || []),
  ]);
  const pruned = new Set(prunedProposalIds);
  const merged = pruneAgentProposals(
    capSmallUnitProposals(Array.from(byId.values()).filter((p) => !pruned.has(p.id))),
    prunedProposalIds
  );
  const newer = (cloud.updatedAt || '') > (local.updatedAt || '') ? cloud : local;
  // 合体後も却下済みと同じ承認待ち（別IDの再提案）を落とす（v28）
  return sanitizeAgentInboxDoc({ versionId: newer.versionId, updatedAt: newer.updatedAt, ...merged })
    || { versionId: newer.versionId, updatedAt: newer.updatedAt, ...merged };
}

/** 本人の判断が要る提案の件数（承認待ち＋重複確認＋形式エラー） */
export function countAgentProposalsWaiting(doc: AgentInboxDoc | null): number {
  return (doc?.proposals || []).filter(
    (p) => p.status === 'pending' || p.status === 'duplicate' || p.status === 'error'
  ).length;
}

export function agentProposalTitle(p: AgentProposal): string {
  if (p.kind === 'explanation') return p.title || '解説の提案';
  if (p.kind === 'note') return p.noteProposal?.targetTitle || 'ノート提案';
  if (p.kind === 'review') return p.problemTitle || '講評の提案';
  if (p.kind === 'problem-delete') return p.problemTitle || '問題削除の提案';
  if (p.kind === 'problem-fix') return p.problemTitle || '問題文修正の提案';
  if (p.kind === 'problem-meta') return p.problemTitle || '登録情報の提案';
  if (p.kind === 'small-unit') return p.unitPrompt || p.problemTitle || '小さい単位候補';
  return p.problemTitle || 'ミス記録の提案';
}

/** 候補箱の前面に出す1行提案（v24）。長い本文は折りたたみ側で見る。 */
export function agentProposalOneLine(p: AgentProposal): string {
  const one = (v?: string) => (v || '').replace(/\s+/g, ' ').trim();
  let text = '';
  if (p.kind === 'small-unit') {
    text = [one(p.problemTitle), one(p.unitPrompt) && one(p.unitAnswer)
      ? `${one(p.unitPrompt)} → ${one(p.unitAnswer)}` : one(p.unitPrompt)].filter(Boolean).join('：');
  } else {
    text = [one(agentProposalTitle(p)), one(p.reason) || one(p.body).split('。')[0]].filter(Boolean).join('：');
  }
  return text.length > 90 ? `${text.slice(0, 89)}…` : text;
}

/** 解説提案を既存の取り込み計画（planExplanationInboxImport）へ渡す形にする */
export function toExplanationInboxItem(p: AgentProposal): MuseExplanationInboxItem {
  return {
    id: p.id,
    proposer: p.proposer,
    createdAt: p.createdAt,
    ...(p.title ? { title: p.title } : {}),
    ...(p.source ? { source: p.source } : {}),
    ...(p.tags && p.tags.length > 0 ? { tags: p.tags } : {}),
    ...(p.folder ? { folder: p.folder } : {}),
    markdown: p.markdown || '',
    status: 'pending',
  };
}

// ---------------------------------------------------------------------------
// タスク箱（agent_tasks.json）
// ---------------------------------------------------------------------------

export type AgentTaskKind =
  | 'note-comment'
  | 'thin-explanation'
  | 'side-memo-reply'
  | 'review-candidate';

export const AGENT_TASK_KIND_LABELS: Record<AgentTaskKind, string> = {
  'note-comment': '未対応コメント',
  'thin-explanation': '解説が薄い',
  'side-memo-reply': '付箋メモ未返信',
  'review-candidate': '復習候補',
};

export interface AgentTask {
  /** 材料から決定的に作るID（同じ材料では増えない） */
  id: string;
  kind: AgentTaskKind;
  /** エージェント向けの題（対象が分かる1行） */
  title: string;
  /** 材料の要点（コメント本文・引用・疑問など） */
  detail: string;
  /** 材料のID（コメントID／メモID／問題ID） */
  targetId: string;
  problemId?: string;
  noteId?: string;
  /** 材料が最後に変わった日時。再開判定に使う */
  sourceUpdatedAt: string;
  createdAt: string;
  updatedAt: string;
  status: 'open' | 'done';
  doneAt?: string;
  doneReason?: string;
}

export interface AgentTasksDoc {
  versionId: string;
  updatedAt: string;
  tasks: AgentTask[];
}

export const AGENT_TASK_CAPS: Record<AgentTaskKind, number> = {
  'note-comment': 20,
  'side-memo-reply': 20,
  'thin-explanation': 5,
  'review-candidate': 5,
};
export const AGENT_TASK_DONE_LIMIT = 100;

export function createEmptyAgentTasksDoc(now: string = new Date().toISOString()): AgentTasksDoc {
  return { versionId: createAgentId('atv', now), updatedAt: now, tasks: [] };
}

function sanitizeAgentTask(raw: unknown): AgentTask | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = asString(r.id);
  const kind = r.kind as AgentTaskKind;
  if (!id || !(kind in AGENT_TASK_KIND_LABELS)) return null;
  const createdAt = validIso(r.createdAt) || new Date(0).toISOString();
  return {
    id,
    kind,
    title: asString(r.title),
    detail: asString(r.detail),
    targetId: asString(r.targetId),
    ...(asString(r.problemId) ? { problemId: asString(r.problemId) } : {}),
    ...(asString(r.noteId) ? { noteId: asString(r.noteId) } : {}),
    sourceUpdatedAt: validIso(r.sourceUpdatedAt) || createdAt,
    createdAt,
    updatedAt: validIso(r.updatedAt) || createdAt,
    status: r.status === 'done' ? 'done' : 'open',
    ...(validIso(r.doneAt) ? { doneAt: validIso(r.doneAt) as string } : {}),
    ...(asString(r.doneReason) ? { doneReason: asString(r.doneReason) } : {}),
  };
}

export function sanitizeAgentTasksDoc(raw: unknown): AgentTasksDoc | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Partial<AgentTasksDoc>;
  const tasks: AgentTask[] = [];
  const seen = new Set<string>();
  if (Array.isArray(d.tasks)) {
    for (const item of d.tasks) {
      const t = sanitizeAgentTask(item);
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        tasks.push(t);
      }
    }
  }
  return {
    versionId: typeof d.versionId === 'string' && d.versionId ? d.versionId : createAgentId('atv'),
    updatedAt: validIso(d.updatedAt) || new Date(0).toISOString(),
    tasks,
  };
}

function pickTaskWinner(a: AgentTask, b: AgentTask): AgentTask {
  // 完了が基本勝つ。ただし材料が完了後に変わって再開した open は新しい方
  if (a.status !== b.status) {
    const done = a.status === 'done' ? a : b;
    const open = a.status === 'done' ? b : a;
    return (open.updatedAt || '') > (done.doneAt || done.updatedAt || '') ? open : done;
  }
  return (b.updatedAt || '') > (a.updatedAt || '') ? b : a;
}

export function mergeAgentTasksDocs(
  local: AgentTasksDoc | null,
  cloud: AgentTasksDoc | null
): AgentTasksDoc | null {
  if (!local && !cloud) return null;
  if (!local) return sanitizeAgentTasksDoc(cloud);
  if (!cloud) return sanitizeAgentTasksDoc(local);
  const byId = new Map<string, AgentTask>();
  for (const t of [...(cloud.tasks || []), ...(local.tasks || [])]) {
    const prev = byId.get(t.id);
    byId.set(t.id, prev ? pickTaskWinner(prev, t) : t);
  }
  const newer = (cloud.updatedAt || '') > (local.updatedAt || '') ? cloud : local;
  return {
    versionId: newer.versionId,
    updatedAt: newer.updatedAt,
    tasks: pruneDoneTasks(Array.from(byId.values())),
  };
}

function pruneDoneTasks(tasks: AgentTask[]): AgentTask[] {
  const open = tasks.filter((t) => t.status === 'open');
  const done = tasks
    .filter((t) => t.status === 'done')
    .sort((a, b) => (b.doneAt || b.updatedAt).localeCompare(a.doneAt || a.updatedAt))
    .slice(0, AGENT_TASK_DONE_LIMIT);
  return [...open, ...done].sort(
    (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
}

export function countOpenAgentTasks(doc: AgentTasksDoc | null): number {
  return (doc?.tasks || []).filter((t) => t.status === 'open').length;
}

export function countOpenAgentTasksByKind(
  doc: AgentTasksDoc | null
): Record<AgentTaskKind, number> {
  const out: Record<AgentTaskKind, number> = {
    'note-comment': 0,
    'thin-explanation': 0,
    'side-memo-reply': 0,
    'review-candidate': 0,
  };
  for (const t of doc?.tasks || []) if (t.status === 'open') out[t.kind] += 1;
  return out;
}

/** 解説が薄いか: ほぼ無い、または短い上に突破口・第6章の見出しも無い */
export function isThinExplanation(problem: Pick<MathProblem, 'analysisResult'>): boolean {
  const body = (problem.analysisResult || '').trim();
  if (body.length < 600) return true;
  if (body.length >= 2000) return false;
  return !/(突破口|抽象化|メタ解法|6\.\s)/.test(body);
}

export interface AgentTaskSources {
  notes: CrossProblemNote[];
  problems: MathProblem[];
  sideMemos: SideMemo[];
  /** 付箋メモへの返信（メモIDと日時だけ） */
  sideMemoReplies: { memoId: string; createdAt: string }[];
  /** ミス記録のある問題（最新の記録日時つき） */
  mistakeProblems: { problemId: string; at: string; detail?: string }[];
  ownReviewProblemIds: Set<string>;
  recommendationProblemIds: Set<string>;
}

function taskId(kind: AgentTaskKind, targetId: string): string {
  return `task_${kind}_${targetId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
}

function excerpt(text: string, max = 300): string {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

/**
 * 既存データからタスク候補を立てる（純粋関数）。
 * 種類ごとに上限を付け、新しい材料から先に拾う。タスク自体は
 * エージェントが見るもので、本人の画面には件数だけ出す。
 */
export function generateAgentTasks(
  sources: AgentTaskSources,
  now: string = new Date().toISOString()
): AgentTask[] {
  const out: AgentTask[] = [];
  const problemTitle = new Map(sources.problems.map((p) => [p.id, p.title]));

  // 未対応のノートコメント
  const noteComments: AgentTask[] = [];
  for (const note of sources.notes) {
    for (const c of note.noteComments || []) {
      if (c.status !== 'open' || c.deletedAt) continue;
      noteComments.push({
        id: taskId('note-comment', c.id),
        kind: 'note-comment',
        title: `ノート「${note.title}」の未対応コメントに対応する`,
        detail: excerpt(
          [c.quoteText ? `引用: ${c.quoteText}` : '', `コメント: ${c.text}`]
            .filter(Boolean)
            .join(' / ')
        ),
        targetId: c.id,
        noteId: note.id,
        sourceUpdatedAt: c.updatedAt || c.createdAt,
        createdAt: now,
        updatedAt: now,
        status: 'open',
      });
    }
  }
  noteComments.sort((a, b) => b.sourceUpdatedAt.localeCompare(a.sourceUpdatedAt));
  out.push(...noteComments.slice(0, AGENT_TASK_CAPS['note-comment']));

  // 付箋メモの未返信（助け依頼中）
  const repliesByMemo = new Map<string, string[]>();
  for (const r of sources.sideMemoReplies) {
    const arr = repliesByMemo.get(r.memoId) || [];
    arr.push(r.createdAt);
    repliesByMemo.set(r.memoId, arr);
  }
  const sideMemoTasks: AgentTask[] = [];
  for (const memo of sources.sideMemos) {
    if (!isSideMemoHelpPending(memo, repliesByMemo.get(memo.id) || [])) continue;
    sideMemoTasks.push({
      id: taskId('side-memo-reply', memo.id),
      kind: 'side-memo-reply',
      title: `付箋メモに返信する（${problemTitle.get(memo.problemId) || '問題'}）`,
      detail: excerpt(
        [`引用: ${memo.quoteText}`, memo.comment ? `疑問: ${memo.comment}` : '']
          .filter(Boolean)
          .join(' / ')
      ),
      targetId: memo.id,
      problemId: memo.problemId,
      sourceUpdatedAt: memo.helpRequestedAt || memo.updatedAt,
      createdAt: now,
      updatedAt: now,
      status: 'open',
    });
  }
  sideMemoTasks.sort((a, b) => b.sourceUpdatedAt.localeCompare(a.sourceUpdatedAt));
  out.push(...sideMemoTasks.slice(0, AGENT_TASK_CAPS['side-memo-reply']));

  // 解説が薄い問題（最近触ったものから）
  const thin = sources.problems
    .filter((p) => isThinExplanation(p))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))
    .slice(0, AGENT_TASK_CAPS['thin-explanation']);
  for (const p of thin) {
    out.push({
      id: taskId('thin-explanation', p.id),
      kind: 'thin-explanation',
      title: `解説が薄い問題の解説を作り直す（${p.title}）`,
      detail: excerpt(p.problemText || ''),
      targetId: p.id,
      problemId: p.id,
      sourceUpdatedAt: p.updatedAt || p.createdAt,
      createdAt: now,
      updatedAt: now,
      status: 'open',
    });
  }

  // 復習候補（ミス記録があるのに復習リストにもおすすめにも入っていない問題）
  const reviewCandidates = sources.mistakeProblems
    .filter(
      (m) =>
        problemTitle.has(m.problemId) &&
        !sources.ownReviewProblemIds.has(m.problemId) &&
        !sources.recommendationProblemIds.has(m.problemId)
    )
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, AGENT_TASK_CAPS['review-candidate']);
  for (const m of reviewCandidates) {
    out.push({
      id: taskId('review-candidate', m.problemId),
      kind: 'review-candidate',
      title: `復習に入れるか判断する（${problemTitle.get(m.problemId)}）`,
      detail: excerpt(m.detail || 'ミス記録があるのに、復習リストにもおすすめにも入っていない'),
      targetId: m.problemId,
      problemId: m.problemId,
      sourceUpdatedAt: m.at,
      createdAt: now,
      updatedAt: now,
      status: 'open',
    });
  }

  return out;
}

/**
 * 生成したタスク候補と既存タスク箱を突き合わせる。
 * - 新しい材料は open で追加
 * - 既存 open は材料の要点だけ最新化
 * - 完了済みは、材料が完了後に変わった時だけ再開
 * - 材料が消えた open は完了にする（対応済み・解消）
 * - 提案が届いたタスク（proposalTaskIds）は完了にする
 * 変化が無ければ null（同期を無駄に発火させない）。
 */
export function reconcileAgentTasks(
  existing: AgentTasksDoc | null,
  generated: AgentTask[],
  proposalTaskIds: Set<string>,
  now: string = new Date().toISOString()
): AgentTasksDoc | null {
  const byId = new Map<string, AgentTask>();
  for (const t of existing?.tasks || []) byId.set(t.id, t);
  const generatedIds = new Set(generated.map((t) => t.id));
  let changed = false;

  for (const g of generated) {
    const prev = byId.get(g.id);
    if (!prev) {
      if (proposalTaskIds.has(g.id)) continue;
      byId.set(g.id, g);
      changed = true;
      continue;
    }
    if (prev.status === 'done') {
      // 材料が解消して閉じた分は、材料が戻ってきたら再開する
      // （読み込み途中の空データで誤って閉じた場合の自己修復も兼ねる）
      const materialReturned = prev.doneReason === '材料が解消した';
      if (
        (materialReturned || g.sourceUpdatedAt > (prev.doneAt || '')) &&
        !proposalTaskIds.has(g.id)
      ) {
        byId.set(g.id, {
          ...g,
          createdAt: prev.createdAt,
          status: 'open',
          doneAt: undefined,
          doneReason: undefined,
        });
        changed = true;
      }
      continue;
    }
    // open のまま: 材料の要点が変わっていたら最新化（時刻だけでは変えない）
    if (
      prev.title !== g.title ||
      prev.detail !== g.detail ||
      prev.sourceUpdatedAt !== g.sourceUpdatedAt
    ) {
      byId.set(g.id, { ...prev, title: g.title, detail: g.detail, sourceUpdatedAt: g.sourceUpdatedAt, updatedAt: now });
      changed = true;
    }
  }

  for (const t of Array.from(byId.values())) {
    if (t.status !== 'open') continue;
    if (proposalTaskIds.has(t.id)) {
      byId.set(t.id, { ...t, status: 'done', doneAt: now, doneReason: '提案が届いた', updatedAt: now });
      changed = true;
    } else if (!generatedIds.has(t.id)) {
      byId.set(t.id, { ...t, status: 'done', doneAt: now, doneReason: '材料が解消した', updatedAt: now });
      changed = true;
    }
  }

  if (!changed && existing) return null;
  return {
    versionId: createAgentId('atv', now),
    updatedAt: now,
    tasks: pruneDoneTasks(Array.from(byId.values())),
  };
}

// ---------------------------------------------------------------------------
// 端末内保存
// ---------------------------------------------------------------------------

function loadDoc<T>(key: string, sanitize: (raw: unknown) => T | null): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return sanitize(JSON.parse(raw));
  } catch {
    return null;
  }
}

function saveDoc(key: string, doc: unknown, label: string): void {
  try {
    if (doc) localStorage.setItem(key, JSON.stringify(doc));
    else localStorage.removeItem(key);
  } catch {
    notifySaveFailure(label, async () => {
      try {
        if (doc) localStorage.setItem(key, JSON.stringify(doc));
        else localStorage.removeItem(key);
        return true;
      } catch {
        return false;
      }
    });
  }
}

export function loadAgentInbox(): AgentInboxDoc | null {
  return loadDoc(AGENT_INBOX_STORAGE_KEY, sanitizeAgentInboxDoc);
}
export function saveAgentInbox(doc: AgentInboxDoc | null): void {
  saveDoc(AGENT_INBOX_STORAGE_KEY, doc, 'エージェント提案の保存');
}
export function loadAgentTasks(): AgentTasksDoc | null {
  return loadDoc(AGENT_TASKS_STORAGE_KEY, sanitizeAgentTasksDoc);
}
export function saveAgentTasks(doc: AgentTasksDoc | null): void {
  saveDoc(AGENT_TASKS_STORAGE_KEY, doc, 'エージェント用タスク箱の保存');
}
