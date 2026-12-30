/**
 * 北大過去問の取り込み口（v21）。
 *
 * 本人の指示「ものになってきたら各科目の北大の問題を取り込む」への準備。
 * 実際の問題の中身はここには入れない。空の取り込み口と検証だけを持つ。
 *
 * 形: Markdown一括貼り付け（複数素材可）
 *   ## 化学 2025 第1問
 *   - 科目: 化学
 *   - 年度: 2025
 *   - 大問: 第1問
 *   ### 問題文
 *   （問題文）
 *   ### 図
 *   ![図](data:image/png;base64,....)   ← 図本体は data URI の時だけ取り込む
 *   （図の説明文だけなら問題文の末尾へ【図】として残す。外部URLは取り込まない）
 *   ### 小さい単位候補
 *   - 問い: ○○ | 答え: ○○ | 落とし方: ○○ | 種類: 反応 | 向き: 両方向
 *     - 手順: ○○（化学計算の裏）
 *     - 検算: ○○
 *     - 軸・凡例の罠: ○○（地学の裏）
 *     - ピン: 0.2,0.3（読み始めピン・相対座標）
 *     - 隠す場所: 0.1,0.1,0.2,0.2（相対座標）
 *
 * 約束:
 * - 保存前に新規・重複・警告の件数と理由を出す（planHokudaiImport）。
 * - 素材は科目棚（field=科目）へ入る。小さい単位は本登録せず候補箱
 *   （agentInbox の small-unit 提案）へ行き、承認済み単位だけが
 *   期限で今日の分に出る（既存の selectSmallUnitsForReview が正）。
 * - 重複素材・重複候補は取り込まない。却下済み指紋は再取り込みしない。
 * - 素材ID・候補IDは内容から決定的に作るので、同じMarkdownを
 *   何度貼っても増えない。
 */
import type {
  FilePayload, MathProblem, ScienceSubject, SmallUnitDirection, SmallUnitKind, SubjectPayload,
} from '../types';
import {
  sanitizeProposalFigureRect, smallUnitCandidateCap, smallUnitProposalFingerprint,
  type AgentProposal, type ProposalFigurePoint, type ProposalFigureRect,
} from './agentInbox';
import { sanitizeSubjectPayload } from './subjectPayload';
import { problemSubject, sanitizeReadingStartPin, sanitizeRequiredPieces, sanitizeSmallUnitKind, SMALL_UNIT_KINDS } from './smallUnits';

// ---------------------------------------------------------------------------
// 型
// ---------------------------------------------------------------------------

export interface HokudaiUnitCandidateDraft {
  prompt: string;
  answer: string;
  trap: string;
  kindLabel?: string;
  directionLabel?: string;
  /** 科目別任意項目の生入力（ラベル→値）。検証は計画時に行う */
  payloadValues: Record<string, string>;
  pinText?: string;
  rectText?: string;
  requiredPiecesText?: string;
  guidanceOrderText?: string;
  conditionChange?: string;
  warnings: string[];
}

export interface HokudaiMaterialDraft {
  subject?: ScienceSubject;
  year?: number;
  /** 大問番号（1, 2, ...） */
  question?: number;
  problemText: string;
  figureFile?: FilePayload;
  figureNote?: string;
  units: HokudaiUnitCandidateDraft[];
  warnings: string[];
  /** 見出し行（表示用） */
  heading: string;
}

export type HokudaiMaterialStatus = 'new' | 'duplicate' | 'invalid';
export type HokudaiUnitStatus = 'new' | 'duplicate' | 'rejected' | 'invalid';

export interface PlannedHokudaiUnit {
  draft: HokudaiUnitCandidateDraft;
  status: HokudaiUnitStatus;
  reasons: string[];
  fingerprint: string;
  kind?: SmallUnitKind;
  direction?: SmallUnitDirection;
  subjectPayload?: SubjectPayload;
  figureRect?: ProposalFigureRect;
  readingStartPin?: ProposalFigurePoint;
  requiredPieces?: string[];
  guidanceOrder?: number;
  conditionChange?: string;
}

export interface PlannedHokudaiMaterial {
  draft: HokudaiMaterialDraft;
  status: HokudaiMaterialStatus;
  reasons: string[];
  /** 新規なら決定的ID、重複なら既存素材のID、無効なら決定的ID（表示用） */
  problemId: string;
  title: string;
  units: PlannedHokudaiUnit[];
}

export interface HokudaiImportPlan {
  materials: PlannedHokudaiMaterial[];
  counts: {
    newMaterials: number;
    duplicateMaterials: number;
    invalidMaterials: number;
    newUnitCandidates: number;
    duplicateUnitCandidates: number;
    rejectedUnitCandidates: number;
    invalidUnitCandidates: number;
    warnings: number;
  };
  /** 件数と理由をそのまま画面に出せる1行ずつの一覧 */
  lines: string[];
}

// ---------------------------------------------------------------------------
// 指紋・ID
// ---------------------------------------------------------------------------

function normalizeText(text: string): string {
  return (text || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** 内容から決定的な短いハッシュ（cyrb53）。同じ内容では必ず同じ値。 */
export function hokudaiHash(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
}

export function hokudaiMaterialFingerprint(draft: Pick<HokudaiMaterialDraft, 'subject' | 'year' | 'question' | 'problemText'>): string {
  return [
    draft.subject || '', draft.year || '', draft.question || '',
    normalizeText(draft.problemText),
  ].join('|');
}

export function hokudaiProblemId(draft: Pick<HokudaiMaterialDraft, 'subject' | 'year' | 'question' | 'problemText'>): string {
  return `hokudai_${hokudaiHash(hokudaiMaterialFingerprint(draft))}`;
}

export function hokudaiMaterialTitle(draft: Pick<HokudaiMaterialDraft, 'subject' | 'year' | 'question'>): string {
  return `北大 ${draft.year || '年度不明'} ${draft.subject || '科目不明'} 第${draft.question || '?'}問`;
}

// ---------------------------------------------------------------------------
// Markdown パース
// ---------------------------------------------------------------------------

const SUBJECTS: ScienceSubject[] = ['化学', '生物', '物理', '地学'];

function parseSubject(text: string): ScienceSubject | undefined {
  const t = text.trim();
  return SUBJECTS.find((s) => t === s || t.startsWith(s));
}

function parseYear(text: string): number | undefined {
  const m = text.match(/(19|20)\d{2}/);
  return m ? Number(m[0]) : undefined;
}

function parseQuestion(text: string): number | undefined {
  const m = text.match(/第\s*(\d{1,2})\s*問/) || text.trim().match(/^(\d{1,2})$/);
  return m ? Number(m[1]) : undefined;
}

const META_KEYS: Record<string, 'subject' | 'year' | 'question'> = {
  '科目': 'subject', '教科': 'subject', 'subject': 'subject',
  '年度': 'year', '年': 'year', 'year': 'year',
  '大問': 'question', '問題': 'question', 'question': 'question',
};

/** 単位候補の任意項目ラベル → SubjectPayload のキー */
const PAYLOAD_LABELS: Record<string, keyof SubjectPayload> = {
  '反応': 'reaction', '条件': 'condition', '生成物': 'product',
  '手順': 'procedure', '検算': 'verification',
  '部位': 'part', '用語': 'term', '対照': 'control',
  '対照との差': 'difference', '論述キーワード': 'discourseKeywords',
  '骨組み': 'skeleton', '採点観点': 'scoringPoints', '模範解答': 'modelAnswer',
  '字数': 'charLimit', '分野': 'bioField', '章': 'bioChapter', 'テーマ': 'bioTheme',
  '試薬': 'reagent', '沈殿': 'precipitate', '色変化': 'colorChange',
  '装置の部位': 'apparatusPart', '読み取り点': 'graphPoint',
  '法則': 'law', '適用条件': 'applicability', '崩れる場面': 'breakdownScene',
  '白図の型': 'whiteDiagramType', '単位・次元の検算': 'dimensionCheck', '次元の検算': 'dimensionCheck',
  '図': 'figure', '図表': 'chart', '軸': 'axis', '軸・凡例の罠': 'axisTrap', '軸の罠': 'axisTrap',
};

const MAX_FIGURE_BASE64_CHARS = 6_000_000;

function parseFigureSection(body: string, draft: HokudaiMaterialDraft): void {
  const imageMatch = body.match(/!\[[^\]]*\]\(\s*(data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+))\s*\)/i);
  if (imageMatch) {
    const data = imageMatch[3].replace(/\s+/g, '');
    if (data.length > MAX_FIGURE_BASE64_CHARS) {
      draft.warnings.push('図が大きすぎるため図本体は取り込まない（素材詳細から追加できる）');
    } else {
      const ext = imageMatch[2].toLowerCase() === 'jpg' ? 'jpeg' : imageMatch[2].toLowerCase();
      draft.figureFile = {
        name: `hokudai-figure.${ext === 'jpeg' ? 'jpg' : ext}`,
        mimeType: `image/${ext}`,
        data,
      };
    }
  } else if (/!\[[^\]]*\]\(https?:\/\//i.test(body)) {
    // 外部URL依存にしない（切れたら図が消える）。本体は取り込まず警告だけ出す。
    draft.warnings.push('図の外部URLは取り込まない（図本体を data URI で入れるか、素材詳細から追加する）');
  }
  const note = body
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .trim();
  if (note) draft.figureNote = note;
}

function parseUnitLine(line: string): HokudaiUnitCandidateDraft | null {
  const body = line.replace(/^\s*[-*]\s*/, '').trim();
  if (!body) return null;
  const draft: HokudaiUnitCandidateDraft = {
    prompt: '', answer: '', trap: '', payloadValues: {}, warnings: [],
  };
  // 「問い: ○○ | 答え: ○○ | ...」形式。区切りが無ければ全体を問いとして扱い、
  // 答え不足として計画時に警告・除外する（黙って本登録しない）。
  const parts = body.split('|').map((p) => p.trim()).filter(Boolean);
  let sawKey = false;
  for (const part of parts) {
    const m = part.match(/^([^:：]{1,12})[:：]\s*(.*)$/);
    if (!m) {
      if (!draft.prompt) draft.prompt = part;
      continue;
    }
    const key = m[1].trim();
    const value = m[2].trim();
    if (key === '問い' || key === '表' || key === 'prompt') { draft.prompt = value; sawKey = true; }
    else if (key === '答え' || key === '裏' || key === 'answer') { draft.answer = value; sawKey = true; }
    else if (key === '落とし方' || key === '罠' || key === 'trap') { draft.trap = value; sawKey = true; }
    else if (key === '種類' || key === 'kind') { draft.kindLabel = value; sawKey = true; }
    else if (key === '向き' || key === 'direction') { draft.directionLabel = value; sawKey = true; }
    else if (key === 'ピン' || key === '読み始めピン') { draft.pinText = value; sawKey = true; }
    else if (key === '隠す場所' || key === '座標') { draft.rectText = value; sawKey = true; }
    else if (key === '必須ピース' || key === 'ピース') { draft.requiredPiecesText = value; sawKey = true; }
    else if (key === '順序' || key === '設問順') { draft.guidanceOrderText = value; sawKey = true; }
    else if (key === '条件変化') { draft.conditionChange = value; sawKey = true; }
    else if (PAYLOAD_LABELS[key]) { draft.payloadValues[key] = value; sawKey = true; }
    else if (!draft.prompt) draft.prompt = part;
  }
  if (!sawKey && parts.length === 1) draft.prompt = body;
  return draft;
}

/**
 * 北大過去問Markdownを素材ドラフトへ切る。
 * `## ` 見出しごとに1素材。見出しが無くても科目・年度・大問の行があれば1素材として読む。
 * 実際の問題の中身は含まない（空の取り込み口）。
 */
export function parseHokudaiMarkdown(markdown: string): HokudaiMaterialDraft[] {
  const text = (markdown || '').replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  // コードフェンスで丸ごと包まれていたら外す
  const unwrapped = /^```(?:markdown|md|txt)?\n/i.test(text) && /\n```\s*$/.test(text)
    ? text.replace(/^```(?:markdown|md|txt)?\n/i, '').replace(/\n```\s*$/, '')
    : text;

  const chunks: { heading: string; body: string }[] = [];
  const lines = unwrapped.split('\n');
  let current: { heading: string; bodyLines: string[] } | null = null;
  for (const line of lines) {
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2 && !/^###/.test(line)) {
      if (current) chunks.push({ heading: current.heading, body: current.bodyLines.join('\n') });
      current = { heading: h2[1].trim(), bodyLines: [] };
      continue;
    }
    if (!current) {
      // 先頭の `# 北大過去問` のような題名行は読み飛ばす
      if (/^#\s+/.test(line) && !line.trim().match(/科目|年度|大問/)) continue;
      current = { heading: '', bodyLines: [] };
    }
    current.bodyLines.push(line);
  }
  if (current && (current.heading || current.bodyLines.join('').trim())) {
    chunks.push({ heading: current.heading, body: current.bodyLines.join('\n') });
  }

  return chunks.map(({ heading, body }) => {
    const draft: HokudaiMaterialDraft = {
      problemText: '', units: [], warnings: [], heading,
    };
    // 見出しからも科目・年度・大問を引く（例: 化学 2025 第1問）
    draft.subject = parseSubject(heading) || SUBJECTS.find((s) => heading.includes(s));
    draft.year = parseYear(heading);
    draft.question = parseQuestion(heading);

    type Section = 'meta' | 'problem' | 'figure' | 'units';
    let section: Section = 'meta';
    const problemLines: string[] = [];
    const figureLines: string[] = [];
    let lastUnit: HokudaiUnitCandidateDraft | null = null;

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trimEnd();
      const h3 = line.match(/^###\s*(.+)$/);
      if (h3) {
        const name = h3[1].trim();
        if (/問題文|素材/.test(name)) section = 'problem';
        else if (/^図/.test(name)) section = 'figure';
        else if (/小さい単位|単位候補|候補/.test(name)) section = 'units';
        else {
          section = 'problem';
          problemLines.push(line);
        }
        continue;
      }
      if (section === 'meta') {
        const m = line.match(/^\s*[-*]?\s*([^:：]{1,8})[:：]\s*(.+)$/);
        const key = m ? META_KEYS[m[1].trim().toLowerCase()] || META_KEYS[m[1].trim()] : undefined;
        if (m && key) {
          if (key === 'subject') draft.subject = parseSubject(m[2]) || draft.subject;
          if (key === 'year') draft.year = parseYear(m[2]) || draft.year;
          if (key === 'question') draft.question = parseQuestion(m[2]) || draft.question;
          continue;
        }
        if (line.trim()) {
          // 見出し・メタ以外の本文は問題文として扱う
          section = 'problem';
          problemLines.push(line);
        }
        continue;
      }
      if (section === 'problem') { problemLines.push(line); continue; }
      if (section === 'figure') { figureLines.push(line); continue; }
      // units
      const indent = rawLine.match(/^(\s*)[-*]\s+(.*)$/);
      if (!indent) continue;
      const isChild = indent[1].length >= 2;
      const content = indent[2].trim();
      if (isChild && lastUnit) {
        const m = content.match(/^([^:：]{1,12})[:：]\s*(.*)$/);
        if (m) {
          const key = m[1].trim();
          const value = m[2].trim();
          if (key === '落とし方' || key === '罠') lastUnit.trap = value;
          else if (key === '種類') lastUnit.kindLabel = value;
          else if (key === '向き') lastUnit.directionLabel = value;
          else if (key === 'ピン' || key === '読み始めピン') lastUnit.pinText = value;
          else if (key === '隠す場所' || key === '座標') lastUnit.rectText = value;
          else if (key === '必須ピース' || key === 'ピース') lastUnit.requiredPiecesText = value;
          else if (key === '順序' || key === '設問順') lastUnit.guidanceOrderText = value;
          else if (key === '条件変化') lastUnit.conditionChange = value;
          else if (PAYLOAD_LABELS[key]) lastUnit.payloadValues[key] = value;
          else lastUnit.warnings.push(`読めない項目「${key}」は取り込まない`);
        }
        continue;
      }
      const unit = parseUnitLine(line);
      if (unit) {
        draft.units.push(unit);
        lastUnit = unit;
      }
    }

    draft.problemText = problemLines.join('\n').trim();
    if (figureLines.join('').trim()) parseFigureSection(figureLines.join('\n'), draft);
    return draft;
  }).filter((d) => d.heading || d.problemText || d.subject || d.year || d.question || d.units.length);
}

// ---------------------------------------------------------------------------
// 計画（保存前の新規・重複・警告）
// ---------------------------------------------------------------------------

function existingHokudaiKey(problem: MathProblem): string | null {
  const subject = problemSubject(problem);
  const text = `${problem.title || ''} ${problem.university || ''}`;
  if (!/北大|北海道大学/.test(text) || !subject) return null;
  const year = parseYear(text);
  const question = parseQuestion(text);
  return year && question ? `${subject}|${year}|${question}` : null;
}

function parseDirection(label: string | undefined): SmallUnitDirection | undefined {
  if (!label) return undefined;
  const t = label.trim();
  if (['両方向', 'both', '双方向'].includes(t)) return 'both';
  if (['前向き', 'forward', '順方向'].includes(t)) return 'forward';
  if (['逆向き', 'reverse', '逆方向'].includes(t)) return 'reverse';
  return undefined;
}

function parseKind(
  label: string | undefined,
  subject: ScienceSubject | undefined,
): { kind?: SmallUnitKind; warning?: string } {
  if (!label?.trim()) return {};
  const t = label.trim();
  const defs = subject ? SMALL_UNIT_KINDS[subject] : Object.values(SMALL_UNIT_KINDS).flat();
  const byLabel = defs.find((d) => d.label === t);
  const kind = byLabel?.value || sanitizeSmallUnitKind(t, subject);
  if (!kind) return { warning: `種類「${t}」は${subject || ''}の種類に合わないため付けない` };
  return { kind };
}

function parsePin(text: string | undefined): { pin?: ProposalFigurePoint; warning?: string } {
  if (!text?.trim()) return {};
  const nums = text.split(/[,、\s]+/).filter(Boolean).map(Number);
  const pin = nums.length === 2 ? sanitizeReadingStartPin({ x: nums[0], y: nums[1] }) : undefined;
  return pin ? { pin } : { warning: `読み始めピン「${text.trim()}」は相対座標0-1でないため付けない` };
}

function parseRect(text: string | undefined): { rect?: ProposalFigureRect; warning?: string } {
  if (!text?.trim()) return {};
  const nums = text.split(/[,、\s]+/).filter(Boolean).map(Number);
  const rect = nums.length === 4
    ? sanitizeProposalFigureRect({ x: nums[0], y: nums[1], w: nums[2], h: nums[3] })
    : undefined;
  return rect ? { rect } : { warning: `隠す場所「${text.trim()}」は図の中の相対座標でないため付けない` };
}

/**
 * 保存前の計画。既存素材・候補箱（承認待ち／承認済み／却下済み）と
 * 突き合わせて、新規・重複・却下済み・警告を理由付きで分ける。
 * ここでは何も保存しない。
 */
export function planHokudaiImport(
  markdown: string,
  existingProblems: readonly MathProblem[],
  existingProposals: readonly AgentProposal[],
): HokudaiImportPlan {
  const drafts = parseHokudaiMarkdown(markdown);

  const existingById = new Map(existingProblems.map((p) => [p.id, p]));
  const existingByText = new Map<string, MathProblem>();
  const existingByKey = new Map<string, MathProblem>();
  for (const p of existingProblems) {
    const subject = problemSubject(p);
    if (subject && p.problemText?.trim()) {
      existingByText.set(`${subject}|${normalizeText(p.problemText)}`, p);
    }
    const key = existingHokudaiKey(p);
    if (key && !existingByKey.has(key)) existingByKey.set(key, p);
  }

  const rejectedFingerprints = new Set<string>();
  const settledFingerprints = new Set<string>(); // 承認済み・承認待ち
  for (const proposal of existingProposals) {
    if (proposal.kind !== 'small-unit' || !proposal.unitFingerprint) continue;
    if (proposal.status === 'rejected') rejectedFingerprints.add(proposal.unitFingerprint);
    else if (proposal.status === 'applied' || proposal.status === 'pending') {
      settledFingerprints.add(proposal.unitFingerprint);
    }
  }

  const existingPendingByProblem = new Map<string, number>();
  for (const proposal of existingProposals) {
    if (proposal.kind === 'small-unit' && proposal.status === 'pending' && proposal.problemId) {
      existingPendingByProblem.set(proposal.problemId, (existingPendingByProblem.get(proposal.problemId) || 0) + 1);
    }
  }
  const seenMaterialFingerprints = new Set<string>();
  const seenUnitFingerprints = new Set<string>();
  const materials: PlannedHokudaiMaterial[] = [];

  for (const draft of drafts) {
    const reasons: string[] = [...draft.warnings];
    const title = hokudaiMaterialTitle(draft);
    const deterministicId = hokudaiProblemId(draft);

    const missing: string[] = [];
    if (!draft.subject) missing.push('科目');
    if (!draft.year) missing.push('年度');
    if (!draft.question) missing.push('大問');
    if (!draft.problemText.trim()) missing.push('問題文');

    let status: HokudaiMaterialStatus;
    let problemId = deterministicId;
    let existing: MathProblem | undefined;

    if (missing.length) {
      status = 'invalid';
      reasons.push(`${missing.join('・')}が無いため取り込まない`);
    } else {
      const fingerprint = hokudaiMaterialFingerprint(draft);
      existing =
        existingById.get(deterministicId) ||
        existingByText.get(`${draft.subject}|${normalizeText(draft.problemText)}`) ||
        existingByKey.get(`${draft.subject}|${draft.year}|${draft.question}`);
      if (seenMaterialFingerprints.has(fingerprint)) {
        status = 'duplicate';
        reasons.push('同じ貼り付けの中に同じ素材があるため取り込まない');
      } else if (existing) {
        status = 'duplicate';
        problemId = existing.id;
        reasons.push(`既にある素材「${existing.title}」と重なるため素材は取り込まない（新しい単位候補だけ候補箱へ）`);
      } else {
        status = 'new';
      }
      seenMaterialFingerprints.add(fingerprint);
    }

    let newCandidateCount = existingPendingByProblem.get(problemId) || 0;
    const candidateCap = smallUnitCandidateCap(draft.subject);
    const units: PlannedHokudaiUnit[] = draft.units.map((unitDraft) => {
      const unitReasons: string[] = [...unitDraft.warnings];
      const fingerprint = smallUnitProposalFingerprint({
        problemId, unitPrompt: unitDraft.prompt, unitAnswer: unitDraft.answer,
      });
      const { kind, warning: kindWarning } = parseKind(unitDraft.kindLabel, draft.subject);
      if (kindWarning) unitReasons.push(kindWarning);
      const direction = parseDirection(unitDraft.directionLabel);
      if (unitDraft.directionLabel && !direction) {
        unitReasons.push(`向き「${unitDraft.directionLabel}」は読めないため付けない`);
      }
      const { pin, warning: pinWarning } = parsePin(unitDraft.pinText);
      if (pinWarning) unitReasons.push(pinWarning);
      const { rect, warning: rectWarning } = parseRect(unitDraft.rectText);
      if (rectWarning) unitReasons.push(rectWarning);

      const payloadRaw: Record<string, unknown> = { subject: draft.subject };
      for (const [label, value] of Object.entries(unitDraft.payloadValues)) {
        const key = PAYLOAD_LABELS[label];
        if (key) payloadRaw[key] = value;
      }
      const subjectPayload = sanitizeSubjectPayload(payloadRaw);

      let unitStatus: HokudaiUnitStatus;
      if (status === 'invalid') {
        unitStatus = 'invalid';
        unitReasons.push('素材が取り込めないため候補も入れない');
      } else if (!unitDraft.prompt.trim() || !unitDraft.answer.trim()) {
        unitStatus = 'invalid';
        unitReasons.push('問いと答えの両方が無いため候補に入れない');
      } else if (
        draft.subject === '化学' && kind === 'calculation' &&
        (!unitDraft.trap.trim() || !subjectPayload?.procedure?.trim() || !subjectPayload?.verification?.trim())
      ) {
        // 化学計算は裏3段（手順・検算・落とし方）が揃わないと候補箱へ入れない（既存の約束）
        unitStatus = 'invalid';
        unitReasons.push('化学計算は手順・検算・落とし方の3段が揃わないため候補に入れない');
      } else if (
        draft.subject === '物理' && kind === 'physics-calculation' &&
        (!unitDraft.trap.trim() || !subjectPayload?.procedure?.trim() || !subjectPayload?.dimensionCheck?.trim())
      ) {
        unitStatus = 'invalid';
        unitReasons.push('物理計算は手順・単位と次元の検算・落とし方が揃わないため候補に入れない');
      } else if (
        draft.subject === '生物' && kind === 'experiment' &&
        !subjectPayload?.control?.trim() && !subjectPayload?.difference?.trim()
      ) {
        // 対照が無い実験候補は候補箱に出す前に止める（v22）
        unitStatus = 'invalid';
        unitReasons.push('対照が無い実験候補のため候補に入れない（対照か対照との差を入れる）');
      } else if (rejectedFingerprints.has(fingerprint)) {
        unitStatus = 'rejected';
        unitReasons.push('前に却下した候補と同じため再取り込みしない');
      } else if (
        settledFingerprints.has(fingerprint) ||
        seenUnitFingerprints.has(fingerprint) ||
        (existing?.smallUnits || []).some((u) => !u.deletedAt &&
          smallUnitProposalFingerprint({ problemId: existing!.id, unitPrompt: u.prompt, unitAnswer: u.answer }) === fingerprint)
      ) {
        unitStatus = 'duplicate';
        unitReasons.push('既にある単位・候補と同じため取り込まない');
      } else if (newCandidateCount >= candidateCap) {
        unitStatus = 'invalid';
        unitReasons.push(`素材ごとの候補上限（${draft.subject || '科目不明'}は${candidateCap}件）に達したため候補に入れない。承認・却下して空いたら次回入れる`);
      } else {
        unitStatus = 'new';
      }
      if (unitStatus === 'new') { seenUnitFingerprints.add(fingerprint); newCandidateCount += 1; }

      return {
        draft: unitDraft,
        status: unitStatus,
        reasons: unitReasons,
        fingerprint,
        ...(kind ? { kind } : {}),
        ...(direction ? { direction } : {}),
        ...(subjectPayload ? { subjectPayload } : {}),
        ...(rect ? { figureRect: rect } : {}),
        ...(pin ? { readingStartPin: pin } : {}),
        ...(sanitizeRequiredPieces(unitDraft.requiredPiecesText)
          ? { requiredPieces: sanitizeRequiredPieces(unitDraft.requiredPiecesText) } : {}),
        ...(unitDraft.guidanceOrderText && Number(unitDraft.guidanceOrderText.replace(/[^0-9]/g, '')) >= 1
          ? { guidanceOrder: Number(unitDraft.guidanceOrderText.replace(/[^0-9]/g, '')) } : {}),
        ...(unitDraft.conditionChange?.trim() ? { conditionChange: unitDraft.conditionChange.trim() } : {}),
      };
    });

    materials.push({ draft, status, reasons, problemId, title, units });
  }

  const counts = {
    newMaterials: materials.filter((m) => m.status === 'new').length,
    duplicateMaterials: materials.filter((m) => m.status === 'duplicate').length,
    invalidMaterials: materials.filter((m) => m.status === 'invalid').length,
    newUnitCandidates: 0,
    duplicateUnitCandidates: 0,
    rejectedUnitCandidates: 0,
    invalidUnitCandidates: 0,
    warnings: 0,
  };
  const lines: string[] = [];
  for (const material of materials) {
    const label = material.status === 'new' ? '新規素材'
      : material.status === 'duplicate' ? '重複素材' : '取り込めない素材';
    lines.push(`${label}: ${material.title}`);
    for (const reason of material.reasons) {
      counts.warnings += 1;
      lines.push(`  警告: ${reason}`);
    }
    for (const unit of material.units) {
      if (unit.status === 'new') counts.newUnitCandidates += 1;
      if (unit.status === 'duplicate') counts.duplicateUnitCandidates += 1;
      if (unit.status === 'rejected') counts.rejectedUnitCandidates += 1;
      if (unit.status === 'invalid') counts.invalidUnitCandidates += 1;
      const unitLabel = unit.status === 'new' ? '新規候補'
        : unit.status === 'duplicate' ? '重複候補'
        : unit.status === 'rejected' ? '却下済み候補' : '取り込めない候補';
      lines.push(`  ${unitLabel}: ${unit.draft.prompt || '（問いなし）'}`);
      for (const reason of unit.reasons) {
        counts.warnings += 1;
        lines.push(`    警告: ${reason}`);
      }
    }
  }

  return { materials, counts, lines };
}

// ---------------------------------------------------------------------------
// 反映（新規素材＋候補箱行きの提案を作るだけ。保存は呼び出し側）
// ---------------------------------------------------------------------------

export interface HokudaiImportResult {
  /** 科目棚へ入る新規素材（小さい単位はまだ付いていない） */
  problems: MathProblem[];
  /** 候補箱へ行く小さい単位候補（承認するまで本登録しない） */
  proposals: AgentProposal[];
}

export function buildHokudaiImport(
  plan: HokudaiImportPlan,
  now: string = new Date().toISOString(),
): HokudaiImportResult {
  const problems: MathProblem[] = [];
  const proposals: AgentProposal[] = [];

  for (const material of plan.materials) {
    if (material.status === 'new') {
      const { draft } = material;
      const problemText = draft.figureNote
        ? `${draft.problemText}\n\n【図】\n${draft.figureNote}`
        : draft.problemText;
      problems.push({
        id: material.problemId,
        title: material.title,
        university: `北海道大学 ${draft.year}`,
        // 科目棚は subjectPayload.subject → 分野タグで引く。field=科目で棚に入る。
        field: draft.subject || 'その他',
        problemText,
        problemFile: draft.figureFile || null,
        folderId: null,
        folderIds: [],
        createdAt: now,
        updatedAt: now,
        isWeak: false,
        isFavorite: false,
        masteryStatus: 'unattempted',
        analysisResult: '',
        breakthroughPoint: '',
        strategyAndBreakthrough: '',
        metaSolutionRule: '',
        chatHistory: [],
        smallUnits: [],
        ...(material.units.some((u) => u.guidanceOrder)
          ? {
              guidanceChain: material.units
                .filter((u) => u.guidanceOrder)
                .map((u) => ({
                  id: `step_hokudai_${hokudaiHash(u.fingerprint)}`,
                  order: u.guidanceOrder as number,
                  label: `(${u.guidanceOrder})`,
                  ...(u.conditionChange ? { conditionChange: u.conditionChange } : {}),
                  unitId: `unit_hokudai-unit-${hokudaiHash(u.fingerprint)}`,
                  updatedAt: now,
                })),
              guidanceChainUpdatedAt: now,
            }
          : {}),
      });
    }
    if (material.status === 'invalid') continue;
    for (const unit of material.units) {
      if (unit.status !== 'new') continue;
      proposals.push({
        id: `hokudai-unit-${hokudaiHash(unit.fingerprint)}`,
        kind: 'small-unit',
        proposer: '北大過去問の取り込み',
        createdAt: now,
        status: 'pending',
        reason: `${material.title} の小さい単位候補`,
        problemId: material.problemId,
        problemTitle: material.title,
        ...(material.draft.subject ? { unitSubject: material.draft.subject } : {}),
        ...(unit.kind ? { unitKind: unit.kind } : {}),
        unitPrompt: unit.draft.prompt.trim(),
        unitAnswer: unit.draft.answer.trim(),
        ...(unit.draft.trap.trim() ? { unitTrap: unit.draft.trap.trim() } : {}),
        ...(unit.direction ? { unitDirection: unit.direction } : {}),
        ...(unit.figureRect ? { figureRect: unit.figureRect } : {}),
        ...(unit.subjectPayload ? { unitSubjectPayload: unit.subjectPayload } : {}),
        ...(unit.readingStartPin ? { readingStartPin: unit.readingStartPin } : {}),
        ...(unit.requiredPieces ? { unitRequiredPieces: unit.requiredPieces } : {}),
        ...(unit.guidanceOrder ? { unitGuidanceOrder: unit.guidanceOrder } : {}),
        ...(unit.conditionChange ? { unitConditionChange: unit.conditionChange } : {}),
        unitFingerprint: unit.fingerprint,
      });
    }
  }

  return { problems, proposals };
}

/** 取り込み形式の空の雛形（実際の問題の中身は入れない）。 */
export const HOKUDAI_IMPORT_TEMPLATE = [
  '## 化学 20XX 第1問',
  '- 科目: 化学',
  '- 年度: 20XX',
  '- 大問: 第1問',
  '### 問題文',
  '（問題文をここへ）',
  '### 図',
  '（図の説明。図本体は ![図](data:image/png;base64,...) の形）',
  '### 小さい単位候補',
  '- 問い: ○○ | 答え: ○○ | 落とし方: ○○ | 種類: 反応 | 向き: 両方向',
].join('\n');
