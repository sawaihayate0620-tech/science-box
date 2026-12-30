import { describe, it, expect } from 'vitest';
import {
  resolveExplanationAnchor,
  hasExplanationAnchor,
  vaultEntriesForProblem,
  decideVaultJump,
} from '../../src/lib/explanationAnchor';
import {
  sanitizeMusePatrolDoc,
  mergeMusePatrolDocs,
  createEmptyMusePatrolDoc,
} from '../../src/lib/musePatrol';
import { parsePatrolImport } from '../../src/lib/musePatrolImport';

const ANALYSIS = [
  '### 1. 問題の再掲',
  'すべての整数 k について成り立つ z を求めよ。',
  '',
  '### 2. 本番戦略・突破口',
  'まず k=0 を代入して 1=r^2 cos2θ を得る。',
  '',
  '### 3. 脳内実況',
  'sin2θ=0 の場合と、sin2θ≠0 の場合に分ける。',
  '後者ではすべての k で sin6kθ=0、特に k=1 で sin6θ=0。',
].join('\n');

describe('解説の該当箇所への目印（v417）', () => {
  it('引用が一致すればその章を返す', () => {
    const r = resolveExplanationAnchor(ANALYSIS, {
      explanationSectionTitle: '3. 脳内実況',
      explanationQuote: '特に k=1 で sin6θ=0',
    });
    expect(r.status).toBe('quote');
    expect(r.sectionIndex).toBe(2);
  });

  it('引用が消えていれば章見出しで探す', () => {
    const r = resolveExplanationAnchor(ANALYSIS, {
      explanationSectionTitle: '3. 脳内実況',
      explanationQuote: '上書きで消えた引用文',
    });
    expect(r.status).toBe('section');
    expect(r.sectionIndex).toBe(2);
  });

  it('どちらも無ければ not-found（黙って成功しない）', () => {
    const r = resolveExplanationAnchor(ANALYSIS, {
      explanationSectionTitle: '存在しない章',
      explanationQuote: '存在しない引用',
    });
    expect(r.status).toBe('not-found');
    expect(r.sectionIndex).toBe(-1);
  });

  it('目印なし旧記録は目印なしとして扱う', () => {
    expect(hasExplanationAnchor({})).toBe(false);
    expect(hasExplanationAnchor({ explanationQuote: '  ' })).toBe(false);
    expect(hasExplanationAnchor({ explanationQuote: '引用' })).toBe(true);
    expect(hasExplanationAnchor({ explanationSectionTitle: '3. 脳内実況' })).toBe(true);
  });
});

const note = (extra: Record<string, unknown> = {}) => ({
  id: 'mpn_1',
  problemId: 'p1',
  createdAt: '2026-12-22T01:20:00.000Z',
  body: '見出し。\n本文。',
  author: 'muse',
  ...extra,
});
const docWith = (notes: unknown[], updatedAt = '2026-12-29T00:00:00.000Z') => ({
  ...createEmptyMusePatrolDoc('2026-12-01T00:00:00.000Z'),
  updatedAt,
  problemNotes: notes,
});

describe('目印の保存・合体・往復（v417）', () => {
  it('sanitize で目印が残り、目印なし旧記録もそのまま読める', () => {
    const doc = sanitizeMusePatrolDoc(
      docWith([
        note({ explanationSectionTitle: '3. 脳内実況', explanationQuote: '特に k=1 で sin6θ=0' }),
        { ...note(), id: 'mpn_2' },
      ])
    );
    expect(doc?.problemNotes[0].explanationSectionTitle).toBe('3. 脳内実況');
    expect(doc?.problemNotes[0].explanationQuote).toBe('特に k=1 で sin6θ=0');
    expect(doc?.problemNotes[1].explanationQuote).toBeUndefined();
  });

  it('JSON往復（同期ファイルの形）で目印が消えない', () => {
    const raw = JSON.parse(
      JSON.stringify(
        docWith([note({ explanationSectionTitle: '3. 脳内実況', explanationQuote: '引用文' })])
      )
    );
    const doc = sanitizeMusePatrolDoc(raw);
    expect(doc?.problemNotes[0].explanationQuote).toBe('引用文');
    const again = sanitizeMusePatrolDoc(JSON.parse(JSON.stringify(doc)));
    expect(again?.problemNotes[0].explanationSectionTitle).toBe('3. 脳内実況');
  });

  it('合体で、目印なしの古い写しが目印ありを上書きしない（両方向）', () => {
    const anchored = docWith([
      note({ explanationSectionTitle: '3. 脳内実況', explanationQuote: '引用文' }),
    ]);
    const plain = docWith([note()]);
    for (const merged of [
      mergeMusePatrolDocs(anchored as never, plain as never),
      mergeMusePatrolDocs(plain as never, anchored as never),
    ]) {
      expect(merged?.problemNotes).toHaveLength(1);
      expect(merged?.problemNotes[0].explanationQuote).toBe('引用文');
    }
  });

  it('一括取り込みでも目印が計画に残る', () => {
    const plan = parsePatrolImport(
      JSON.stringify({
        problemNotes: [
          {
            problemId: 'p1',
            body: '本文',
            explanationSectionTitle: '3. 脳内実況',
            explanationQuote: '特に k=1 で sin6θ=0',
          },
        ],
      }),
      {
        recordIds: new Set(),
        recordProblemIds: new Map(),
        problemIds: new Set(['p1']),
        problemTitleById: new Map([['p1', '問題1']]),
      }
    );
    expect(plan.errors).toEqual([]);
    expect(plan.problemNotes[0].explanationSectionTitle).toBe('3. 脳内実況');
    expect(plan.problemNotes[0].explanationQuote).toBe('特に k=1 で sin6θ=0');
  });
});

describe('解説から保管庫へ（v417）', () => {
  const rec = (id: string, kind: string, createdAt: string, problemIds: string[]) =>
    ({ id, kind, createdAt, updatedAt: createdAt, problemIds }) as never;

  it('保管庫記録が無ければボタンは出ない（none）', () => {
    const entries = vaultEntriesForProblem([rec('r1', 'single', '2026-12-01T00:00:00Z', ['p9'])], 'p1');
    expect(entries).toEqual([]);
    expect(decideVaultJump(entries).type).toBe('none');
  });

  it('1件なら直接その記録へ', () => {
    const entries = vaultEntriesForProblem(
      [rec('r1', 'memo-exercise', '2026-12-01T00:00:00Z', ['p1', 'p2'])],
      'p1'
    );
    const d = decideVaultJump(entries);
    expect(d.type).toBe('direct');
    if (d.type === 'direct') expect(d.entry.recordId).toBe('r1');
    expect(entries[0].label).toContain('設計図演習');
  });

  it('複数なら種類と日付の一覧で選ばせる（新しい順）', () => {
    const entries = vaultEntriesForProblem(
      [
        rec('r1', 'memo-exercise', '2026-11-22T00:00:00Z', ['p1']),
        rec('r2', 'exam-set', '2026-12-10T00:00:00Z', ['p1']),
        rec('r3', 'single', '2026-12-20T00:00:00Z', ['p1']),
      ],
      'p1'
    );
    expect(entries.map((e) => e.recordId)).toEqual(['r3', 'r2', 'r1']);
    expect(entries.map((e) => e.label)).toEqual([
      expect.stringContaining('単問'),
      expect.stringContaining('本番セット'),
      expect.stringContaining('設計図演習'),
    ]);
    expect(decideVaultJump(entries).type).toBe('choose');
  });
});
