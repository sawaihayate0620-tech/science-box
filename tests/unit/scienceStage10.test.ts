/**
 * 理科版大改造10段目（v21）: 北大過去問の取り込み口。
 * 実際の問題の中身は入れず、空の取り込み口と検証だけを固定する。
 * - 保存前に新規・重複・警告の件数と理由が出る
 * - 素材は科目棚へ、単位は候補箱へ（承認済みだけ今日の分に期限で出る）
 * - 重複は取り込まない、却下済み指紋は再取り込みしない
 * - 旧データ（取り込み口が無い頃の素材・提案）がそのまま読める
 */
import { describe, expect, it } from 'vitest';
import {
  buildHokudaiImport, parseHokudaiMarkdown, planHokudaiImport,
} from '../../src/lib/hokudaiImport';
import { smallUnitProposalFingerprint, type AgentProposal } from '../../src/lib/agentInbox';
import { problemSubject, selectSmallUnitsForReview } from '../../src/lib/smallUnits';
import type { MathProblem } from '../../src/types';

const SAMPLE = [
  '## 化学 2025 第1問',
  '- 科目: 化学',
  '- 年度: 2025',
  '- 大問: 第1問',
  '### 問題文',
  '架空の反応について答えよ。',
  '### 図',
  '反応の流れ図（説明だけ）',
  '### 小さい単位候補',
  '- 問い: 条件Xで何ができる？ | 答え: 生成物Y | 落とし方: 過不足 | 種類: 反応 | 向き: 両方向',
  '- 問い: 量の決め方は？ | 答え: 限界試薬で決まる | 種類: 計算',
  '',
  '## 生物 2024 第2問',
  '- 科目: 生物',
  '- 年度: 2024',
  '- 大問: 第2問',
  '### 問題文',
  '架空の実験について答えよ。',
  '### 小さい単位候補',
  '- 問い: 対照との差は？ | 答え: 条件Zだけが違う | 落とし方: 対照分離 | 種類: 実験差',
  '  - 対照との差: 条件Z',
  '  - 論述キーワード: 条件Zが増えるため',
].join('\n');

const existingProblem = (extra: Partial<MathProblem> = {}): MathProblem => ({
  id: 'old-1',
  title: '旧素材',
  university: '出典不明',
  field: '化学',
  problemText: '旧の問題文',
  problemFile: null,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  isWeak: false,
  chatHistory: [],
  ...extra,
});

describe('北大過去問Markdownのパース', () => {
  it('科目・年度・大問・問題文・図の説明・単位候補を切れる', () => {
    const drafts = parseHokudaiMarkdown(SAMPLE);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({ subject: '化学', year: 2025, question: 1 });
    expect(drafts[0].problemText).toContain('架空の反応');
    expect(drafts[0].figureNote).toContain('反応の流れ図');
    expect(drafts[0].units).toHaveLength(2);
    expect(drafts[1]).toMatchObject({ subject: '生物', year: 2024, question: 2 });
    expect(drafts[1].units[0].payloadValues['対照との差']).toBe('条件Z');
  });

  it('空・題名だけでは素材を作らない（中身はまだ入れない）', () => {
    expect(parseHokudaiMarkdown('')).toEqual([]);
    expect(parseHokudaiMarkdown('# 北大過去問')).toEqual([]);
  });

  it('図の外部URLは取り込まず警告にする', () => {
    const md = SAMPLE.replace('反応の流れ図（説明だけ）', '![図](https://example.invalid/fig.png)');
    const plan = planHokudaiImport(md, [], []);
    expect(plan.lines.join('\n')).toContain('外部URLは取り込まない');
    expect(buildHokudaiImport(plan).problems[0].problemFile).toBeNull();
  });
});

describe('保存前の計画（新規・重複・警告）', () => {
  it('新規・警告の件数と理由が出る。化学計算は裏3段不足で候補に入れない', () => {
    const plan = planHokudaiImport(SAMPLE, [], []);
    expect(plan.counts.newMaterials).toBe(2);
    expect(plan.counts.duplicateMaterials).toBe(0);
    // 反応候補と実験差候補は新規、計算候補は手順・検算・落とし方不足で除外
    expect(plan.counts.newUnitCandidates).toBe(2);
    expect(plan.counts.invalidUnitCandidates).toBe(1);
    expect(plan.counts.warnings).toBeGreaterThan(0);
    expect(plan.lines.join('\n')).toContain('化学計算は手順・検算・落とし方');
  });

  it('科目・年度・大問・問題文が欠けたら理由付きで取り込まない', () => {
    const plan = planHokudaiImport('## 素材\n### 問題文\n本文だけ', [], []);
    expect(plan.counts.invalidMaterials).toBe(1);
    expect(plan.lines.join('\n')).toContain('科目・年度・大問が無い');
    expect(buildHokudaiImport(plan)).toEqual({ problems: [], proposals: [] });
  });

  it('既存素材と重なれば素材は取り込まず、新しい候補だけ候補箱へ行く', () => {
    const first = buildHokudaiImport(planHokudaiImport(SAMPLE, [], []));
    const plan = planHokudaiImport(SAMPLE, first.problems, first.proposals);
    expect(plan.counts.newMaterials).toBe(0);
    expect(plan.counts.duplicateMaterials).toBe(2);
    // 候補は承認待ちと同じ指紋なので重複として取り込まない
    expect(plan.counts.newUnitCandidates).toBe(0);
    expect(plan.counts.duplicateUnitCandidates).toBe(2);
    expect(buildHokudaiImport(plan)).toEqual({ problems: [], proposals: [] });
  });

  it('同じ貼り付けの中の重複も取り込まない', () => {
    const plan = planHokudaiImport(`${SAMPLE}\n\n${SAMPLE}`, [], []);
    expect(plan.counts.newMaterials).toBe(2);
    expect(plan.counts.duplicateMaterials).toBe(2);
    expect(plan.counts.newUnitCandidates).toBe(2);
  });

  it('却下済み指紋は再取り込みしない', () => {
    const first = buildHokudaiImport(planHokudaiImport(SAMPLE, [], []));
    const rejected: AgentProposal[] = first.proposals.map((p) => ({
      ...p, status: 'rejected' as const, unitPrompt: undefined, unitAnswer: undefined,
    }));
    // 素材は既にある状態で、却下した候補だけをもう一度貼る
    const plan = planHokudaiImport(SAMPLE, first.problems, rejected);
    expect(plan.counts.newUnitCandidates).toBe(0);
    expect(plan.counts.rejectedUnitCandidates).toBe(2);
    expect(plan.lines.join('\n')).toContain('前に却下した候補と同じため再取り込みしない');
    expect(buildHokudaiImport(plan).proposals).toEqual([]);
  });

  it('承認済み単位と同じ候補は重複として取り込まない', () => {
    const first = buildHokudaiImport(planHokudaiImport(SAMPLE, [], []));
    const chem = first.problems[0];
    const approved: MathProblem = {
      ...chem,
      smallUnits: [{
        id: 'unit-approved', parentProblemId: chem.id,
        prompt: '条件Xで何ができる？', answer: '生成物Y', trap: '過不足',
        status: 'unseen', subject: '化学', kind: 'reaction', direction: 'both',
        createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
      }],
    };
    const plan = planHokudaiImport(SAMPLE, [approved, first.problems[1]], []);
    expect(plan.counts.duplicateUnitCandidates).toBe(1);
    expect(plan.counts.newUnitCandidates).toBe(1); // 生物分だけ
    expect(smallUnitProposalFingerprint({
      problemId: chem.id, unitPrompt: '条件Xで何ができる？', unitAnswer: '生成物Y',
    })).toBe(first.proposals[0].unitFingerprint);
  });
});

describe('取り込んだ素材と候補の行き先', () => {
  it('素材は科目棚に入り、単位は候補箱行きで本登録されない', () => {
    const result = buildHokudaiImport(planHokudaiImport(SAMPLE, [], []), '2026-12-30T00:00:00.000Z');
    expect(result.problems.map((p) => p.title)).toEqual([
      '北大 2025 化学 第1問', '北大 2024 生物 第2問',
    ]);
    // 科目棚は field=科目で引ける
    expect(result.problems.map((p) => problemSubject(p))).toEqual(['化学', '生物']);
    expect(result.problems[0].problemText).toContain('【図】');
    // 単位は素材に付かず、候補箱の承認待ちとしてだけ出る
    expect(result.problems.every((p) => (p.smallUnits || []).length === 0)).toBe(true);
    expect(result.proposals).toHaveLength(2);
    expect(result.proposals.every((p) => p.kind === 'small-unit' && p.status === 'pending')).toBe(true);
    // 候補のままでは今日の分に出ない
    expect(selectSmallUnitsForReview(result.problems, 20, new Date(2026, 11, 30))).toEqual([]);
  });

  it('承認済み単位だけが期限で今日の分に出る', () => {
    const result = buildHokudaiImport(planHokudaiImport(SAMPLE, [], []), '2026-12-30T00:00:00.000Z');
    const chem = result.problems[0];
    const approved: MathProblem = {
      ...chem,
      smallUnits: [{
        id: 'unit-approved', parentProblemId: chem.id,
        prompt: '条件Xで何ができる？', answer: '生成物Y', trap: '過不足',
        status: 'unseen', subject: '化学', kind: 'reaction',
        createdAt: '2026-12-30T00:00:00.000Z', updatedAt: '2026-12-30T00:00:00.000Z',
      }],
    };
    const today = selectSmallUnitsForReview([approved], 20, new Date(2026, 11, 30, 12));
    expect(today.map((e) => e.unit.id)).toEqual(['unit-approved']);
  });

  it('旧データ（科目棚の手がかりが分野タグだけ・提案なし）でも計画が壊れない', () => {
    const plan = planHokudaiImport(SAMPLE, [existingProblem()], []);
    expect(plan.counts.newMaterials).toBe(2);
    expect(planHokudaiImport('', [existingProblem()], []).materials).toEqual([]);
  });
});
