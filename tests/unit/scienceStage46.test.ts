import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 46 main-route sticking points', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(61));

  it('問題一覧の空表示は科目の棚など全部の絞り込みを外せる', () => {
    const tab = source('src/components/ProblemCatalogTab.tsx');
    expect(tab).toContain('hasAnyCatalogFilter');
    expect(tab).toContain("subjectShelf !== 'all'");
    expect(tab).toContain('recordFilters.length > 0');
    expect(tab).toContain("filterMastery !== 'all'");
    expect(tab).toContain('data-testid="catalog-empty-reset-filters"');
    expect(tab).toContain('絞り込みを全部外して問題一覧へ');
    expect(tab).toContain("handleSetSubjectShelf('all')");
    expect(tab).not.toContain('このフォルダには問題が登録されていません');
  });

  it('今日のおすすめ・復習から開く窓に問題の図が出て、入口は開いて解く', () => {
    const peek = source('src/components/ProblemPeekModal.tsx');
    expect(peek).toContain('data-testid="problem-peek-figure"');
    expect(peek).toContain('problem.problemFile?.data');
    expect(peek).toContain('開いて解く');
    expect(peek).not.toContain('解説を開く <ArrowRight');
    const rec = source('src/components/RecommendationCard.tsx');
    expect(rec).toContain('本番セットの予約ボックス');
    expect(rec).not.toContain('実戦演習の予約ボックス');
  });

  it('問題カードに開いて解くがあり、解説なしを正直に出す', () => {
    const card = source('src/components/ProblemCardItem.tsx');
    expect(card).toContain('problem-card-open-${prob.id}');
    expect(card).toContain('開いて解く');
    expect(card).toContain('解説なし');
    expect(card).not.toContain('解説作成中');
    expect(card).toContain('min-w-[44px] min-h-[44px]');
  });

  it('問題詳細は解説なしでも次の一手がずれず、主ボタンは44px以上', () => {
    const app = source('src/App.tsx');
    expect(app).toContain('解いたら、詰まった所をミスに残す（解説は後から足せる）');
    expect(app).toContain('この問題にはまだ解説が登録されていません');
    expect(app).not.toContain('この問題にはまだAI解説が登録されていません');
    const at = app.indexOf('data-testid="problem-header-actions"');
    expect(app.slice(at, at + 6000)).toContain('min-h-[44px]');
  });

  it('次にどうする窓は本番セットの名前で、開いて解くが前面にある', () => {
    const dialog = source('src/components/NextActionDialog.tsx');
    expect(dialog).toContain('本番セットに回す');
    expect(dialog).toContain('開いて解く');
    expect(dialog).not.toContain('実戦演習に回す');
    expect(dialog).toContain('min-h-[44px]');
  });

  it('候補箱のまとめて承認・競合・座標調整も44px以上', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain('min-h-[44px] px-4 py-2.5 rounded-full bg-amber-600');
    expect(inbox).toContain('min-w-[44px] min-h-[44px]');
    expect(inbox).toContain('min-h-[44px] px-4 py-2.5 rounded-full bg-slate-700');
  });
});
