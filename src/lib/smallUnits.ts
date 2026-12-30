import type {
  FigureRect, MathProblem, ReadingStartPin, ReadingStartPinHistoryEntry, ScienceSubject, SmallUnit, SmallUnitDirection, SmallUnitKind, SmallUnitReviewHistoryEntry,
  SmallUnitStatus, SubjectPayload,
} from '../types';
import { earthReadingPattern, isScienceSubject, sanitizeSubjectPayload, subjectFromFields } from './subjectPayload';
import { parseProblemFields } from './tagUtils';
import { capDueAt, storedExamDate } from './examSchedule';

/** 科目ごとの小さい単位の種類と、今日の分で出す問い文（v14）。 */
export interface SmallUnitKindDef {
  value: SmallUnitKind;
  label: string;
  question: string;
}

export const SMALL_UNIT_KINDS: Record<ScienceSubject, SmallUnitKindDef[]> = {
  '化学': [
    { value: 'reaction', label: '反応', question: 'この条件で何ができる？' },
    { value: 'calculation', label: '計算', question: '量・単位・限界はどこで決まる？' },
    { value: 'separation', label: '系統分離', question: 'この試薬で何が沈む？色はどう変わる？' },
    { value: 'apparatus', label: '装置図', question: '隠れた部位の名前と役割は？' },
    { value: 'graph-reading', label: 'グラフ読み取り', question: '終点・半中和点はどこ？近似は使える？' },
    { value: 'structure-isomer', label: '構造式・異性体', question: '官能基はどこ？異性体は何種類で、どこが違う？' },
  ],
  '生物': [
    { value: 'part', label: '部位', question: 'この部位はどこで、働きは？' },
    { value: 'experiment', label: '実験差', question: '対照と比べて何が違い、なぜ？' },
    { value: 'discourse', label: '論述', question: '論述に入れるキーワードは？' },
    { value: 'pathway-arrow', label: '代謝経路の矢印', question: 'この矢印で何ができ、止まると何がたまる？' },
  ],
  '物理': [
    { value: 'modeling', label: 'モデル化', question: '最初に何を置き、どの向きに取る？' },
    { value: 'law-condition', label: '法則条件', question: 'この法則が使える条件は？崩れるのはいつ？' },
    { value: 'physics-calculation', label: '計算', question: '手順は？単位と次元は合う？' },
  ],
  '地学': [
    { value: 'reading-start', label: '読み始め', question: 'どこから読む？' },
    { value: 'axis-trap', label: '軸の罠', question: '軸・凡例の罠はどこ？' },
    { value: 'earth-chart', label: '図表の型', question: 'この図表はどこから読み、軸の罠はどこ？' },
  ],
};

const ALL_KINDS = Object.values(SMALL_UNIT_KINDS).flat();

export function isSmallUnitKind(value: unknown): value is SmallUnitKind {
  return typeof value === 'string' && ALL_KINDS.some((k) => k.value === value);
}

export function smallUnitKindDef(kind: SmallUnitKind | undefined): SmallUnitKindDef | undefined {
  return ALL_KINDS.find((k) => k.value === kind);
}

/** 科目に合う種類だけ通す。科目不明なら既知の種類はそのまま、科目と食い違う種類は落とす。 */
export function sanitizeSmallUnitKind(
  kind: unknown,
  subject: ScienceSubject | undefined,
): SmallUnitKind | undefined {
  if (!isSmallUnitKind(kind)) return undefined;
  if (subject && !SMALL_UNIT_KINDS[subject].some((k) => k.value === kind)) return undefined;
  return kind;
}

/**
 * 単位の科目。明示の subject → subjectPayload.subject → 親の科目（引数）の順。
 * 旧単位（subject 無し）でも親から読める。どれも無ければ undefined。
 */
export function effectiveSmallUnitSubject(
  unit: Pick<SmallUnit, 'subject' | 'subjectPayload'>,
  parentSubject?: ScienceSubject,
): ScienceSubject | undefined {
  if (isScienceSubject(unit.subject)) return unit.subject;
  if (isScienceSubject(unit.subjectPayload?.subject)) return unit.subjectPayload.subject;
  return parentSubject;
}

/** 親問題から科目を引く（subjectPayload.subject → 分野タグ）。 */
export function problemSubject(
  problem: Pick<MathProblem, 'field' | 'subjectPayload'> | undefined,
): ScienceSubject | undefined {
  if (!problem) return undefined;
  if (isScienceSubject(problem.subjectPayload?.subject)) return problem.subjectPayload.subject;
  return subjectFromFields(parseProblemFields(problem.field));
}

/**
 * 図の道具の置き場所（v29、計画順7・9）。
 * 主役は全科目とも問題を解くことで、図の道具は問題画面の中の補助。
 * 科目で主役を変えず、補助の中身だけ科目に合わせる。
 */
export function figureToolGuidance(subject: ScienceSubject | undefined): string {
  switch (subject) {
    case '化学':
      return '補助：反応マップと系統分離は、解説と下の小さい単位で条件と生成物をめくって確かめる。';
    case '物理':
      return '補助：白図に力・軸・電流を描いてから、正解図を重ねて解説と比べる。';
    case '生物':
      return '補助：小さい単位は、解けなかった問題の図からだけ切る。解いていない図からは作らない。';
    case '地学':
      return '補助：小さい単位は、解けなかった問題の図表からだけ切る。読み始めと軸の罠を残す。';
    default:
      return '補助：図の道具は、問題を解いて解説を読むための補助として使う。';
  }
}

/** 図から切る種類か（生物の部位・経路矢印、地学の読み始め・図表の型）。 */
export function isFigureDerivedSmallUnitKind(
  subject: ScienceSubject | undefined,
  kind: SmallUnitKind | undefined,
): boolean {
  if (subject === '生物') return kind === 'part' || kind === 'pathway-arrow';
  if (subject === '地学') return kind === 'reading-start' || kind === 'earth-chart';
  return false;
}

/**
 * 生物・地学で図から切る小さい単位の承認条件（v29）。
 * 解けなかった問題の図からだけ作る。図が無い、または解けなかった
 * 証拠（出来なかった印・ミス記録・根拠ミス）が無い候補は本登録しない。
 * 論述キーワードや繰り返した軸の罠のようなミス由来の単位は図切りでは
 * ないため、ここでは止めない。既存単位の読み取り・仕分けにも影響しない。
 */
export function figureSmallUnitApproval(input: {
  subject: ScienceSubject | undefined;
  kind?: SmallUnitKind;
  hasFigureRect?: boolean;
  hasReadingStartPin?: boolean;
  problem: Pick<MathProblem, 'problemFile' | 'masteryStatus'> | undefined;
  hasMistakeRecord?: boolean;
  sourceMistakeId?: string;
}): { ok: boolean; reason?: string } {
  const { subject, kind } = input;
  if (subject !== '生物' && subject !== '地学') return { ok: true };
  const figureDerived = Boolean(input.hasFigureRect || input.hasReadingStartPin)
    || isFigureDerivedSmallUnitKind(subject, kind);
  if (!figureDerived) return { ok: true };
  if (!input.problem?.problemFile?.data) {
    return { ok: false, reason: '解けなかった問題の図が無いため、図から切る小さい単位は本登録しません。問題に図を入れてから承認してください。' };
  }
  const unsolved = input.problem.masteryStatus === 'failed'
    || Boolean(input.hasMistakeRecord)
    || Boolean(input.sourceMistakeId);
  if (!unsolved) {
    return { ok: false, reason: '解けなかった証拠（出来なかった印・ミス記録）が無いため、図から切る小さい単位は本登録しません。解いてミスを残してから承認してください。' };
  }
  return { ok: true };
}

/**
 * 手で足す小さい単位（v29）。生物・地学は図の座標を持たない手入力では
 * 作らず、解けなかった問題の図から切った候補を候補箱で承認して作る。
 * 化学・物理は補助の中で従来どおり手で足せる。
 */
export function canManuallyAddSmallUnit(subject: ScienceSubject | undefined): boolean {
  return subject !== '生物' && subject !== '地学';
}

/**
 * 今日の分で出す科目ごとの問い文。
 * 化学はめくる方向で問いが変わる。種類が無い旧単位は科目だけの問い。
 * 科目も分からなければ空（従来表示のまま）。
 */
export function smallUnitQuestion(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload'>,
  direction?: 'forward' | 'reverse',
  parentSubject?: ScienceSubject,
): string {
  const subject = effectiveSmallUnitSubject(unit, parentSubject);
  if (!subject) return '';
  if (subject === '化学' && unit.kind === 'separation') {
    return direction === 'reverse'
      ? 'この沈殿・色にするには、どの試薬を加える？'
      : 'この試薬で何が沈む？色はどう変わる？';
  }
  if (subject === '化学' && direction === 'reverse') return 'これを作るには何を加える？';
  if (subject === '物理' && unit.subjectPayload?.whiteDiagramType) {
    const t = unit.subjectPayload.whiteDiagramType;
    if (t === '波') return '白図に波形・節腹・向きを描ける？';
    if (t === '回路') return '白図に電流の向きと電位の落差を描ける？';
    if (t === '力学') return '白図に力と軸を落とさず描ける？';
    if (t === 'グラフ') return '白図に傾きと面積の意味を描ける？';
    if (t === '熱') return '白図にP-Vの向きと面積（仕事）を描ける？';
  }
  if (subject === '地学' && unit.subjectPayload?.earthChartType) {
    const t = unit.subjectPayload.earthChartType;
    if (t === '走時曲線') return '折れ点と切片のどちらから読む？';
    if (t === 'H-R図') return '左が高温の軸で、位置関係を言える？';
    if (t === '天気図') return '前線と低気圧中心から風向きを読める？';
    if (t === '地質柱状図') return '鍵層と不整合はどこ？新旧はどちら？';
  }
  if (subject === '化学' && unit.kind === 'structure-isomer') {
    return unit.subjectPayload?.isomerKind
      ? `${unit.subjectPayload.isomerKind}は何種類で、どこが違う？`
      : '官能基はどこ？異性体は何種類で、どこが違う？';
  }
  if (subject === '生物' && unit.kind === 'pathway-arrow') {
    const a = unit.subjectPayload?.pathwayArrow;
    return a ? `この矢印の${a}は？止まると何がたまる？` : 'この矢印で何ができ、止まると何がたまる？';
  }
  const kind = sanitizeSmallUnitKind(unit.kind, subject);
  if (kind) return smallUnitKindDef(kind)?.question || '';
  switch (subject) {
    case '化学': return direction === 'forward' ? 'この条件で何ができる？' : '条件と生成物はどうつながる？';
    case '生物': return '部位か、対照との差か？';
    case '物理': return '手順と適用条件は？';
    case '地学': return '読み始めと軸の罠は？';
  }
}

/** 地学の読み始めピン（相対座標0-1）の検証。壊れた座標は項目だけ落とす。 */
export function sanitizeReadingStartPin(raw: unknown): ReadingStartPin | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.x !== 'number' || typeof r.y !== 'number') return undefined;
  if (!Number.isFinite(r.x) || !Number.isFinite(r.y) || r.x < 0 || r.x > 1 || r.y < 0 || r.y > 1) return undefined;
  return { x: r.x, y: r.y };
}

/** 単位の隠す場所（相対座標0-1）の検証。図の外へ出る矩形は項目だけ落とす。 */
export function sanitizeFigureRect(raw: unknown): FigureRect | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const nums = [r.x, r.y, r.w, r.h];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
  const [x, y, w, h] = nums as number[];
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1 || y + h > 1) return undefined;
  return { x, y, w, h };
}

export function sanitizeReadingStartPinHistory(raw: unknown): ReadingStartPinHistoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const out: ReadingStartPinHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const pin = sanitizeReadingStartPin(item);
    const at = (item as Record<string, unknown>).at;
    if (!pin || typeof at !== 'string' || Number.isNaN(Date.parse(at))) continue;
    const key = `${at}|${pin.x}|${pin.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...pin, at });
  }
  out.sort((a, b) => a.at.localeCompare(b.at));
  return out.length ? out.slice(-50) : undefined;
}

/** 読み始めピンを置く・移す。移した跡は履歴に積み、前の位置を消さない。 */
export function setReadingStartPin(
  units: SmallUnit[] | undefined,
  id: string,
  pin: ReadingStartPin,
  now: Date = new Date(),
): SmallUnit[] {
  const clean = sanitizeReadingStartPin(pin);
  if (!clean) return units || [];
  const at = now.toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const history = sanitizeReadingStartPinHistory([
      ...(u.readingStartPinHistory || []),
      // 履歴が無い旧単位は、今のピンを最初の1件として残してから移す
      ...(u.readingStartPin && !(u.readingStartPinHistory || []).length
        ? [{ ...u.readingStartPin, at: u.updatedAt || u.createdAt || at }] : []),
      { ...clean, at },
    ]);
    return { ...u, readingStartPin: clean, ...(history ? { readingStartPinHistory: history } : {}), updatedAt: at };
  });
}

/**
 * 同じ軸の罠を2回以上踏んだ地学単位（曖昧・無理の仕分けが2回以上）。
 * 罠の文言でまとめ、候補箱に「罠だけの単位」を出す対象にする。
 */
export function repeatedAxisTraps(
  problems: readonly Pick<MathProblem, 'id' | 'smallUnits'>[],
): { problemId: string; trap: string; count: number }[] {
  const groups = new Map<string, { problemId: string; trap: string; count: number }>();
  for (const problem of problems) {
    for (const unit of visibleSmallUnits(problem.smallUnits)) {
      if (unit.kind !== 'axis-trap' && unit.kind !== 'reading-start') continue;
      const trap = (unit.subjectPayload?.axisTrap?.trim() || unit.trap?.trim() || '');
      if (!trap) continue;
      const stepped = (sanitizeSmallUnitReviewHistory(unit.reviewHistory) || [])
        .filter((e) => e.status !== 'ok').length;
      if (!stepped) continue;
      const key = `${problem.id}|${trap.replace(/\s+/g, ' ').toLowerCase()}`;
      const cur = groups.get(key);
      groups.set(key, { problemId: problem.id, trap: cur?.trap || trap, count: (cur?.count || 0) + stepped });
    }
  }
  return Array.from(groups.values()).filter((g) => g.count >= 2);
}

export function isChemistryCalculationUnit(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload'>,
  parentSubject?: ScienceSubject,
): boolean {
  return effectiveSmallUnitSubject(unit, parentSubject) === '化学' && unit.kind === 'calculation';
}

/** 化学計算の裏3段（手順・検算・落とし方）が揃っているか。 */
export function chemistryCalculationBack(
  unit: Pick<SmallUnit, 'trap' | 'subjectPayload'>,
): { procedure: string; verification: string; trap: string } | null {
  const procedure = unit.subjectPayload?.procedure?.trim() || '';
  const verification = unit.subjectPayload?.verification?.trim() || '';
  const trap = unit.trap?.trim() || '';
  return procedure && verification && trap ? { procedure, verification, trap } : null;
}

/** 物理計算の裏（手順・単位と次元の検算・落とし方）。検算が空なら今日に出さない。 */
export function isPhysicsCalculationUnit(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload'>,
  parentSubject?: ScienceSubject,
): boolean {
  return effectiveSmallUnitSubject(unit, parentSubject) === '物理' && unit.kind === 'physics-calculation';
}

export function physicsCalculationBack(
  unit: Pick<SmallUnit, 'trap' | 'subjectPayload'>,
): { procedure: string; dimensionCheck: string; trap: string } | null {
  const procedure = unit.subjectPayload?.procedure?.trim() || '';
  const dimensionCheck = unit.subjectPayload?.dimensionCheck?.trim() || '';
  const trap = unit.trap?.trim() || '';
  return procedure && dimensionCheck && trap ? { procedure, dimensionCheck, trap } : null;
}

export function isPhysicsCalculationReady(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload' | 'trap'>,
  parentSubject?: ScienceSubject,
): boolean {
  return !isPhysicsCalculationUnit(unit, parentSubject) || !!physicsCalculationBack(unit);
}

/** 系統分離の分岐が双方向にめくれる形か（試薬と沈殿・色変化の両側がある）。 */
export function separationBranch(
  unit: Pick<SmallUnit, 'subjectPayload'>,
): { reagent: string; outcome: string } | null {
  const reagent = unit.subjectPayload?.reagent?.trim() || '';
  const outcome = [unit.subjectPayload?.precipitate?.trim(), unit.subjectPayload?.colorChange?.trim()]
    .filter(Boolean).join('・');
  return reagent && outcome ? { reagent, outcome } : null;
}

export function hasSmallUnitBack(unit: Pick<SmallUnit, 'answer' | 'trap' | 'subjectPayload' | 'requiredPieces'>): boolean {
  if (unit.answer?.trim() || unit.trap?.trim() || sanitizeRequiredPieces(unit.requiredPieces)) return true;
  return !!unit.subjectPayload && Object.values(unit.subjectPayload).some((v) => typeof v === 'string' && v.trim());
}

export function isChemistryCalculationReady(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload' | 'trap'>,
  parentSubject?: ScienceSubject,
): boolean {
  return !isChemistryCalculationUnit(unit, parentSubject) || !!chemistryCalculationBack(unit);
}

/** 必須ピース（v24）: 2〜4個の短い文。1個以下・壊れた値は項目だけ落とす。 */
export function sanitizeRequiredPieces(raw: unknown): string[] | undefined {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[\n、,／/・|]+/) : [];
  const out: string[] = [];
  for (const item of list) {
    const text = String(item || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 4) break;
  }
  return out.length >= 2 ? out : undefined;
}

export function sanitizeMissedPieces(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  for (const item of raw) {
    const text = String(item || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 4) break;
  }
  return out.length ? out : undefined;
}

/** 必須ピースが無い旧単位への既定（科目・種類ごと2〜4個）。 */
export function defaultRequiredPieces(
  subject: ScienceSubject | undefined,
  kind?: SmallUnitKind,
): string[] {
  if (subject === '化学') {
    if (kind === 'calculation') return ['反応式の骨格', '物質量の表', '単位・有効数字', '検算'];
    if (kind === 'structure-isomer') return ['官能基の位置', '骨格の数え方', '異性体の種類'];
    if (kind === 'separation') return ['加える試薬', '沈殿・色変化', 'ろ液に残るもの'];
    if (kind === 'graph-reading') return ['読み取る点', '近似が使える条件', '単位'];
    return ['反応・条件', '生成物', '係数・過不足'];
  }
  if (subject === '生物') {
    if (kind === 'experiment' || kind === 'discourse') return ['対照との差', '因果の向き', '必須キーワード'];
    if (kind === 'pathway-arrow') return ['酵素・場所', '生成物', '止まるとたまるもの'];
    return ['部位の名前', '働き', '隣との違い'];
  }
  if (subject === '物理') {
    if (kind === 'physics-calculation') return ['変数・軸の定義', '立式', '単位・次元の検算'];
    if (kind === 'law-condition') return ['法則の適用条件', '崩れる場面', '向き・符号'];
    return ['図（力・軸・向き）', '法則の選び方', '適用条件'];
  }
  if (subject === '地学') return ['読み始め', '軸・凡例の向き', '根拠になる値・位置'];
  return ['問いへの答え', '落とし方'];
}

/** 地学の3連鎖（v25）: 読み始め→罠→結論に限る。型が無ければ既定の型で読む。 */
export interface EarthReadingStep { key: 'start' | 'trap' | 'conclusion'; label: string; text: string }
export function earthReadingChain(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload' | 'trap' | 'answer'>,
  parentSubject?: ScienceSubject,
): EarthReadingStep[] | undefined {
  if (effectiveSmallUnitSubject(unit, parentSubject) !== '地学') return undefined;
  const pattern = earthReadingPattern(unit.subjectPayload?.earthChartType);
  return [
    { key: 'start', label: '読み始め', text: pattern?.start || '題・軸・凡例を見て、読む起点を決める' },
    { key: 'trap', label: '罠', text: unit.subjectPayload?.axisTrap?.trim() || unit.trap?.trim() || pattern?.trap || '軸・凡例の向きを確かめる' },
    { key: 'conclusion', label: '結論', text: pattern?.conclusion || unit.answer?.trim() || '根拠になる値・位置から結論を言う' },
  ];
}

/** 地学で直近に間違えた段（v25）。仕分け履歴の抜けたピースから引く。無ければ undefined。 */
export function earthFailedStep(
  unit: Pick<SmallUnit, 'subject' | 'kind' | 'subjectPayload' | 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  parentSubject?: ScienceSubject,
): EarthReadingStep['key'] | undefined {
  if (effectiveSmallUnitSubject(unit, parentSubject) !== '地学') return undefined;
  const history = relevantHistory(unit).filter((e) => e.status !== 'ok');
  for (let i = history.length - 1; i >= 0; i--) {
    for (const piece of history[i].missedPieces || []) {
      if (/読み始め|起点/.test(piece)) return 'start';
      if (/軸|凡例|罠/.test(piece)) return 'trap';
      if (/根拠|結論|値・位置/.test(piece)) return 'conclusion';
    }
  }
  return undefined;
}

/**
 * 化学・物理で同じ必須ピースを2回以上抜かした単位（v25）。
 * 候補箱に「そのピースだけの単位」を出す対象。承認するまで本登録しない。
 */
export function repeatedMissedRequiredPieces(
  problem: Pick<MathProblem, 'id' | 'smallUnits' | 'field' | 'subjectPayload'>,
): { unitId: string; piece: string; count: number; subject: '化学' | '物理'; kind?: SmallUnitKind }[] {
  const parent = problemSubject(problem);
  const out: { unitId: string; piece: string; count: number; subject: '化学' | '物理'; kind?: SmallUnitKind }[] = [];
  for (const unit of visibleSmallUnits(problem.smallUnits)) {
    const subject = effectiveSmallUnitSubject(unit, parent);
    if (subject !== '化学' && subject !== '物理') continue;
    const counts = new Map<string, number>();
    for (const entry of relevantHistory(unit)) {
      for (const piece of new Set(entry.missedPieces || [])) {
        counts.set(piece, (counts.get(piece) || 0) + 1);
      }
    }
    for (const [piece, count] of counts) {
      if (count >= 2) out.push({ unitId: unit.id, piece, count, subject, ...(unit.kind ? { kind: unit.kind } : {}) });
    }
  }
  return out.sort((a, b) => b.count - a.count || a.piece.localeCompare(b.piece, 'ja'));
}

export function effectiveRequiredPieces(
  unit: Pick<SmallUnit, 'requiredPieces' | 'subject' | 'kind' | 'subjectPayload'>,
  parentSubject?: ScienceSubject,
): string[] {
  return sanitizeRequiredPieces(unit.requiredPieces)
    || defaultRequiredPieces(effectiveSmallUnitSubject(unit, parentSubject), sanitizeSmallUnitKind(unit.kind, effectiveSmallUnitSubject(unit, parentSubject)));
}

// ----------------------------------------------------------------------------
// 仕分け履歴と期限（v16）
// 分かった=7日後（連続2回目14日・3回目以降30日）、曖昧=2日後、無理=当日。
// 履歴の無い旧単位は status と updatedAt（無ければ createdAt）から期限を引く。
// ----------------------------------------------------------------------------

export type SmallUnitSortStatus = Exclude<SmallUnitStatus, 'unseen'>;

export function localDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addLocalDays(date: Date, days: number): string {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
  return localDateKey(next);
}

function dateKeyFromIso(value: string | undefined, fallback: Date): string {
  const parsed = value ? new Date(value) : fallback;
  return Number.isNaN(parsed.getTime()) ? localDateKey(fallback) : localDateKey(parsed);
}

function addDaysToDateKey(key: string, days: number): string {
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return key;
  return addLocalDays(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), days);
}

const SORT_STATUSES: readonly string[] = ['ok', 'vague', 'impossible'];

export function sanitizeSmallUnitReviewHistory(raw: unknown): SmallUnitReviewHistoryEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seen = new Set<string>();
  const entries: SmallUnitReviewHistoryEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<SmallUnitReviewHistoryEntry>;
    if (typeof e.id !== 'string' || !e.id || seen.has(e.id)) continue;
    if (!SORT_STATUSES.includes(e.status as string)) continue;
    if (typeof e.at !== 'string' || Number.isNaN(Date.parse(e.at))) continue;
    if (typeof e.dueAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(e.dueAt)) continue;
    seen.add(e.id);
    entries.push({
      id: e.id,
      at: e.at,
      status: e.status as SmallUnitSortStatus,
      dueAt: e.dueAt,
      ...(e.direction === 'forward' || e.direction === 'reverse' ? { direction: e.direction } : {}),
      ...(sanitizeMissedPieces(e.missedPieces) ? { missedPieces: sanitizeMissedPieces(e.missedPieces) } : {}),
    });
  }
  entries.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  return entries.length ? entries : undefined;
}

function sanitizeDeletedHistoryIds(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const ids = Array.from(new Set(raw.filter((id): id is string => typeof id === 'string' && !!id)));
  return ids.length ? ids.slice(-200) : undefined;
}

/** その向きに効く履歴（向き指定なしの旧履歴は両向き共通）。 */
function relevantHistory(
  unit: Pick<SmallUnit, 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  direction?: 'forward' | 'reverse',
): SmallUnitReviewHistoryEntry[] {
  const deleted = new Set(unit.reviewHistoryDeletedIds || []);
  return (sanitizeSmallUnitReviewHistory(unit.reviewHistory) || [])
    .filter((e) => !deleted.has(e.id))
    .filter((e) => !direction || !e.direction || e.direction === direction);
}

export function latestSmallUnitReview(
  unit: Pick<SmallUnit, 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  direction?: 'forward' | 'reverse',
): SmallUnitReviewHistoryEntry | undefined {
  const history = relevantHistory(unit, direction);
  return history[history.length - 1];
}

/** 化学の双方向めくりで、向きごとの仕分け状態（片方だけ弱い所を見せるため）。 */
export interface SmallUnitDirectionState {
  direction: 'forward' | 'reverse';
  status: SmallUnitStatus;
  dueAt: string;
  /** その向きで仕分けた回数（向きなし旧履歴は数えない） */
  historyCount: number;
}

export function smallUnitDirectionStates(
  unit: Pick<SmallUnit, 'direction' | 'status' | 'createdAt' | 'updatedAt' | 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  now: Date = new Date(),
): SmallUnitDirectionState[] {
  const directions: ('forward' | 'reverse')[] =
    unit.direction === 'both' ? ['forward', 'reverse']
    : unit.direction === 'forward' || unit.direction === 'reverse' ? [unit.direction]
    : [];
  const all = relevantHistory(unit);
  return directions.map((direction) => {
    const latest = latestSmallUnitReview(unit, direction);
    return {
      direction,
      // 履歴があるのにこの向きが未仕分けなら未確認（もう片向きの状態を写さない）
      status: latest?.status || (all.length > 0 ? 'unseen' : unit.status),
      dueAt: smallUnitDueAt(unit, direction, now),
      historyCount: all.filter((e) => e.direction === direction).length,
    };
  });
}

/** 次に出す日。履歴があれば直近の dueAt、無い旧単位は状態から引く。 */
export function smallUnitDueAt(
  unit: Pick<SmallUnit, 'status' | 'createdAt' | 'updatedAt' | 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  direction?: 'forward' | 'reverse',
  now: Date = new Date(),
  examDate: string | undefined = storedExamDate(),
): string {
  const latest = latestSmallUnitReview(unit, direction);
  // 直前期は残り日数で上限を切る（旧履歴の長い期限も試験前に出す）
  if (latest) return capDueAt(latest.dueAt, examDate, localDateKey(now));
  // 履歴はあるがこの向きだけ未仕分け（化学の両方向）→ その向きは今日出す
  if (direction && relevantHistory(unit).length > 0) {
    return dateKeyFromIso(unit.createdAt, now);
  }
  // 日付が無い・壊れた旧単位は未来へ送らず今日出す
  const baseRaw = unit.updatedAt || unit.createdAt;
  if (!baseRaw || Number.isNaN(Date.parse(baseRaw))) return localDateKey(now);
  const base = dateKeyFromIso(baseRaw, now);
  const due = unit.status === 'ok' ? addDaysToDateKey(base, 7)
    : unit.status === 'vague' ? addDaysToDateKey(base, 2) : base;
  return capDueAt(due, examDate, localDateKey(now));
}

export function isSmallUnitDue(
  unit: Pick<SmallUnit, 'status' | 'createdAt' | 'updatedAt' | 'reviewHistory' | 'reviewHistoryDeletedIds'>,
  direction?: 'forward' | 'reverse',
  now: Date = new Date(),
): boolean {
  return smallUnitDueAt(unit, direction, now) <= localDateKey(now);
}

function intervalDaysFor(status: SmallUnitSortStatus, prior: SmallUnitReviewHistoryEntry[]): number {
  if (status === 'impossible') return 0;
  if (status === 'vague') return 2;
  let streak = 0;
  for (let i = prior.length - 1; i >= 0; i--) {
    if (prior[i].status !== 'ok') break;
    streak++;
  }
  return streak >= 2 ? 30 : streak === 1 ? 14 : 7;
}

export function createSmallUnit(
  parentProblemId: string,
  prompt: string,
  answer: string,
  trap: string,
  subjectPayload?: SubjectPayload,
  direction?: SmallUnitDirection,
  meta?: { subject?: ScienceSubject; kind?: SmallUnitKind; readingStartPin?: ReadingStartPin; figureRect?: FigureRect; requiredPieces?: string[]; guidanceOrder?: number; conditionChange?: string },
): SmallUnit {
  const now = new Date().toISOString();
  const subject = isScienceSubject(meta?.subject)
    ? meta.subject
    : (isScienceSubject(subjectPayload?.subject) ? subjectPayload.subject : undefined);
  const kind = sanitizeSmallUnitKind(meta?.kind, subject);
  return {
    id: `unit_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    parentProblemId,
    prompt: prompt.trim(),
    answer: answer.trim(),
    trap: trap.trim(),
    status: 'unseen',
    ...(subject ? { subject } : {}),
    ...(kind ? { kind } : {}),
    ...(direction ? { direction } : {}),
    ...(sanitizeSubjectPayload(subjectPayload) ? { subjectPayload: sanitizeSubjectPayload(subjectPayload) } : {}),
    ...(sanitizeFigureRect(meta?.figureRect) ? { figureRect: sanitizeFigureRect(meta?.figureRect) } : {}),
    ...(sanitizeRequiredPieces(meta?.requiredPieces) ? { requiredPieces: sanitizeRequiredPieces(meta?.requiredPieces) } : {}),
    ...(typeof meta?.guidanceOrder === 'number' && Number.isFinite(meta.guidanceOrder) && meta.guidanceOrder >= 1
      ? { guidanceOrder: Math.floor(meta.guidanceOrder) } : {}),
    ...(meta?.conditionChange?.trim() ? { conditionChange: meta.conditionChange.trim().slice(0, 120) } : {}),
    ...(sanitizeReadingStartPin(meta?.readingStartPin)
      ? {
          readingStartPin: sanitizeReadingStartPin(meta?.readingStartPin),
          readingStartPinHistory: [{ ...sanitizeReadingStartPin(meta?.readingStartPin)!, at: now }],
        }
      : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function visibleSmallUnits(units: SmallUnit[] | undefined): SmallUnit[] {
  return (units || []).filter((u) => u && !u.deletedAt);
}

/**
 * 仕分けを履歴に積む。unseen は「直近の仕分けの取り消し」として扱う
 * （履歴を1件外し、そのIDを印に残して同期で復活させない）。
 */
export function setSmallUnitStatus(
  units: SmallUnit[] | undefined,
  id: string,
  status: SmallUnitStatus,
  options?: { direction?: 'forward' | 'reverse'; now?: Date; examDate?: string; missedPieces?: string[] },
): SmallUnit[] {
  if (status === 'unseen') return undoSmallUnitSort(units, id, options);
  const nowDate = options?.now || new Date();
  const now = nowDate.toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const prior = relevantHistory(u, options?.direction);
    const entry: SmallUnitReviewHistoryEntry = {
      id: `sort_${nowDate.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      at: now,
      status,
      dueAt: capDueAt(addLocalDays(nowDate, intervalDaysFor(status, prior)), options?.examDate ?? storedExamDate(), localDateKey(nowDate)),
      ...(options?.direction ? { direction: options.direction } : {}),
      ...(sanitizeMissedPieces(options?.missedPieces) ? { missedPieces: sanitizeMissedPieces(options?.missedPieces) } : {}),
    };
    const deleted = new Set(u.reviewHistoryDeletedIds || []);
    const history = [...(sanitizeSmallUnitReviewHistory(u.reviewHistory) || []).filter((e) => !deleted.has(e.id)), entry];
    return { ...u, status, reviewHistory: history, dueAt: entry.dueAt, updatedAt: now };
  });
}

export function undoSmallUnitSort(
  units: SmallUnit[] | undefined,
  id: string,
  options?: { direction?: 'forward' | 'reverse'; now?: Date },
): SmallUnit[] {
  const now = (options?.now || new Date()).toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const deleted = new Set(u.reviewHistoryDeletedIds || []);
    const history = (sanitizeSmallUnitReviewHistory(u.reviewHistory) || []).filter((e) => !deleted.has(e.id));
    const relevant = history.filter((e) => !options?.direction || !e.direction || e.direction === options.direction);
    const removed = relevant[relevant.length - 1];
    if (!removed) {
      const { dueAt: _due, ...rest } = u;
      return { ...rest, status: 'unseen' as const, updatedAt: now };
    }
    const nextHistory = history.filter((e) => e.id !== removed.id);
    const latest = nextHistory[nextHistory.length - 1];
    const { reviewHistory: _h, dueAt: _due, ...rest } = u;
    return {
      ...rest,
      status: latest?.status || 'unseen',
      ...(nextHistory.length ? { reviewHistory: nextHistory } : {}),
      reviewHistoryDeletedIds: Array.from(new Set([...(u.reviewHistoryDeletedIds || []), removed.id])).slice(-200),
      ...(latest ? { dueAt: latest.dueAt } : {}),
      updatedAt: now,
    };
  });
}

export function deleteSmallUnit(units: SmallUnit[] | undefined, id: string): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => (u.id === id ? { ...u, deletedAt: now, updatedAt: now } : u));
}

export function setSmallUnitSubjectPayload(units: SmallUnit[] | undefined, id: string, subjectPayload: SubjectPayload | undefined): SmallUnit[] {
  const now = new Date().toISOString();
  const clean = sanitizeSubjectPayload(subjectPayload);
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const { subjectPayload: _old, ...rest } = u;
    return { ...rest, ...(clean ? { subjectPayload: clean } : {}), updatedAt: now };
  });
}

export function setSmallUnitDirection(units: SmallUnit[] | undefined, id: string, direction: SmallUnitDirection | undefined): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const { direction: _old, ...rest } = u;
    return { ...rest, ...(direction ? { direction } : {}), updatedAt: now };
  });
}

export function setSmallUnitKind(
  units: SmallUnit[] | undefined,
  id: string,
  kind: SmallUnitKind | undefined,
  subject?: ScienceSubject,
): SmallUnit[] {
  const now = new Date().toISOString();
  return (units || []).map((u) => {
    if (u.id !== id) return u;
    const nextSubject = isScienceSubject(subject) ? subject : effectiveSmallUnitSubject(u);
    const nextKind = sanitizeSmallUnitKind(kind, nextSubject);
    const { kind: _old, subject: _oldSubject, ...rest } = u;
    return {
      ...rest,
      ...(nextSubject ? { subject: nextSubject } : {}),
      ...(nextKind ? { kind: nextKind } : {}),
      updatedAt: now,
    };
  });
}

/**
 * 同期合体: 子ごとに新しい方を土台にし、仕分け履歴はIDの和集合で残す
 * （別端末で同時に仕分けても履歴が消えない。取り消し印も和集合）。
 */
export function mergeSmallUnits(a: SmallUnit[] | undefined, b: SmallUnit[] | undefined): SmallUnit[] | undefined {
  if (!a?.length && !b?.length) return a || b;
  const map = new Map<string, SmallUnit>();
  for (const u of [...(a || []), ...(b || [])]) {
    if (!u?.id) continue;
    const cur = map.get(u.id);
    if (!cur) { map.set(u.id, u); continue; }
    const base = (u.updatedAt || '') >= (cur.updatedAt || '') ? u : cur;
    const deletedIds = sanitizeDeletedHistoryIds([
      ...(cur.reviewHistoryDeletedIds || []), ...(u.reviewHistoryDeletedIds || []),
    ]);
    const deleted = new Set(deletedIds || []);
    const historyById = new Map<string, SmallUnitReviewHistoryEntry>();
    for (const e of [
      ...(sanitizeSmallUnitReviewHistory(cur.reviewHistory) || []),
      ...(sanitizeSmallUnitReviewHistory(u.reviewHistory) || []),
    ]) {
      if (!deleted.has(e.id)) historyById.set(e.id, e);
    }
    const history = Array.from(historyById.values())
      .sort((x, y) => x.at.localeCompare(y.at) || x.id.localeCompare(y.id));
    const latest = history[history.length - 1];
    const pinHistory = sanitizeReadingStartPinHistory([
      ...(cur.readingStartPinHistory || []), ...(u.readingStartPinHistory || []),
    ]);
    const { reviewHistory: _h, reviewHistoryDeletedIds: _d, dueAt: _due, readingStartPinHistory: _p, ...rest } = base;
    map.set(u.id, {
      ...rest,
      ...(base.deletedAt ? {} : latest ? { status: latest.status, dueAt: latest.dueAt } : {}),
      ...(history.length ? { reviewHistory: history } : {}),
      ...(deletedIds ? { reviewHistoryDeletedIds: deletedIds } : {}),
      ...(pinHistory ? { readingStartPinHistory: pinHistory } : {}),
    });
  }
  return Array.from(map.values()).sort((x, y) => (x.createdAt || '').localeCompare(y.createdAt || ''));
}

export function sanitizeSmallUnits(raw: unknown, parentProblemId: string): SmallUnit[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const units = raw.filter((u): u is SmallUnit => !!u && typeof u === 'object' && typeof (u as SmallUnit).id === 'string')
    .map((u) => {
      const payload = sanitizeSubjectPayload(u.subjectPayload);
      const subject = isScienceSubject(u.subject)
        ? u.subject
        : (isScienceSubject(payload?.subject) ? payload.subject : undefined);
      const kind = sanitizeSmallUnitKind(u.kind, subject);
      const reviewHistoryDeletedIds = sanitizeDeletedHistoryIds(u.reviewHistoryDeletedIds);
      const deletedHistory = new Set(reviewHistoryDeletedIds || []);
      const reviewHistory = sanitizeSmallUnitReviewHistory(u.reviewHistory)
        ?.filter((e) => !deletedHistory.has(e.id));
      const latestReview = reviewHistory?.[reviewHistory.length - 1];
      return {
      id: u.id,
      parentProblemId,
      prompt: String(u.prompt || ''),
      answer: String(u.answer || ''),
      trap: String(u.trap || ''),
      status: (['unseen','ok','vague','impossible'].includes(u.status) ? u.status : 'unseen') as SmallUnitStatus,
      ...(subject ? { subject } : {}),
      ...(kind ? { kind } : {}),
      ...(['forward','reverse','both'].includes(u.direction as string) ? { direction: u.direction } : {}),
      ...(payload ? { subjectPayload: payload } : {}),
      ...(sanitizeReadingStartPin(u.readingStartPin) ? { readingStartPin: sanitizeReadingStartPin(u.readingStartPin) } : {}),
      ...(sanitizeFigureRect(u.figureRect) ? { figureRect: sanitizeFigureRect(u.figureRect) } : {}),
      ...(sanitizeRequiredPieces(u.requiredPieces) ? { requiredPieces: sanitizeRequiredPieces(u.requiredPieces) } : {}),
      ...(typeof u.guidanceOrder === 'number' && Number.isFinite(u.guidanceOrder) && u.guidanceOrder >= 1
        ? { guidanceOrder: Math.floor(u.guidanceOrder) } : {}),
      ...(typeof u.conditionChange === 'string' && u.conditionChange.trim()
        ? { conditionChange: u.conditionChange.trim().slice(0, 120) } : {}),
      ...(sanitizeReadingStartPinHistory(u.readingStartPinHistory)
        ? { readingStartPinHistory: sanitizeReadingStartPinHistory(u.readingStartPinHistory) } : {}),
      ...(reviewHistory?.length ? { reviewHistory } : {}),
      ...(reviewHistoryDeletedIds ? { reviewHistoryDeletedIds } : {}),
      ...(latestReview ? { dueAt: latestReview.dueAt }
        : typeof u.dueAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(u.dueAt) ? { dueAt: u.dueAt } : {}),
      createdAt: String(u.createdAt || new Date().toISOString()),
      updatedAt: String(u.updatedAt || u.createdAt || new Date().toISOString()),
      ...(u.deletedAt ? { deletedAt: String(u.deletedAt) } : {}),
      };
    });
  return units.length ? units : undefined;
}

export interface SmallUnitReviewEntry {
  problemId: string;
  unit: SmallUnit;
  dueAt: string;
  /** 化学の双方向めくり。both の単位は forward / reverse の2件として出る。方向なし旧単位は undefined */
  direction?: 'forward' | 'reverse';
  parentSubject?: ScienceSubject;
}

const REVIEW_STATUS_ORDER: Record<SmallUnitStatus, number> = {
  impossible: 0,
  vague: 1,
  unseen: 2,
  ok: 3,
};

/**
 * 「今日の仕分け」に出す小さい単位の選出（純関数、v16）。
 * 期限到来分だけを、期限の古い順→無理→曖昧→未確認→分かった の順に
 * 最大20件。化学の両方向は向きごとに期限を持ち、別々に数える。
 * 論述単位は論述棚で回すため出さない。
 */
export function selectSmallUnitsForReview(
  problems: readonly (Pick<MathProblem, 'id' | 'smallUnits'> & Partial<Pick<MathProblem, 'field' | 'subjectPayload'>>)[],
  limit = 20,
  now: Date = new Date(),
  options?: { allowedProblemIds?: ReadonlySet<string> },
): SmallUnitReviewEntry[] {
  const entries: SmallUnitReviewEntry[] = [];
  for (const problem of problems) {
    // v28: 今日の復習は巡回のおすすめと本人の復習リストで決める。
    // allowedProblemIds が渡されたら期限だけでは出さない。
    if (options?.allowedProblemIds && !options.allowedProblemIds.has(problem.id)) continue;
    const parentSubject = problem.field !== undefined || problem.subjectPayload !== undefined
      ? problemSubject(problem as Pick<MathProblem, 'field' | 'subjectPayload'>)
      : undefined;
    for (const unit of visibleSmallUnits(problem.smallUnits)) {
      // 論述棚（論述・実験差）は提出記録で回し、今日の仕分け上限に入れない（v25）
      if (unit.kind === 'discourse' || unit.kind === 'experiment') continue;
      if (!hasSmallUnitBack(unit)) continue;
      // 化学計算は裏3段（手順・検算・落とし方）が空なら今日の仕分けに出さない
      if (!isChemistryCalculationReady(unit, parentSubject)) continue;
      // 物理計算は単位・次元の検算が裏に無いと今日の仕分けに出さない
      if (!isPhysicsCalculationReady(unit, parentSubject)) continue;
      const directions: ('forward' | 'reverse' | undefined)[] =
        unit.direction === 'both' ? ['forward', 'reverse']
        : unit.direction === 'forward' || unit.direction === 'reverse' ? [unit.direction]
        : [undefined];
      for (const direction of directions) {
        // 卒業済み（分かったが4回連続。卒業承認で4回目が積まれる）は
        // 直前期の期限上限で戻ってこないよう、今日の仕分けから外す（v34）
        const history = relevantHistory(unit, direction);
        let okStreakCount = 0;
        for (let i = history.length - 1; i >= 0; i--) {
          if (history[i].status !== 'ok') break;
          okStreakCount++;
        }
        if (okStreakCount >= 4) continue;
        if (!isSmallUnitDue(unit, direction, now)) continue;
        entries.push({
          problemId: problem.id,
          unit,
          dueAt: smallUnitDueAt(unit, direction, now),
          ...(direction ? { direction } : {}),
          ...(parentSubject ? { parentSubject } : {}),
        });
      }
    }
  }
  entries.sort((a, b) => {
    const byDue = a.dueAt.localeCompare(b.dueAt);
    if (byDue !== 0) return byDue;
    const statusOf = (e: SmallUnitReviewEntry) =>
      latestSmallUnitReview(e.unit, e.direction)?.status || e.unit.status;
    const byStatus = REVIEW_STATUS_ORDER[statusOf(a)] - REVIEW_STATUS_ORDER[statusOf(b)];
    if (byStatus !== 0) return byStatus;
    // 地学は間違えた段がある単位を次回優先する（その段だけ先に出す。v25）
    const earthPriority = (e: SmallUnitReviewEntry) => (earthFailedStep(e.unit, e.parentSubject) ? 0 : 1);
    const byEarth = earthPriority(a) - earthPriority(b);
    if (byEarth !== 0) return byEarth;
    const byUpdated = (a.unit.updatedAt || '').localeCompare(b.unit.updatedAt || '');
    if (byUpdated !== 0) return byUpdated;
    const byCreated = (a.unit.createdAt || '').localeCompare(b.unit.createdAt || '');
    if (byCreated !== 0) return byCreated;
    const byId = a.unit.id.localeCompare(b.unit.id);
    if (byId !== 0) return byId;
    return (a.direction || '').localeCompare(b.direction || '');
  });
  return entries.slice(0, Math.max(0, limit));
}
