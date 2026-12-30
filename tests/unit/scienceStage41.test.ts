import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 41 main route sticking points', () => {
  it('版番号は49', () => expect(APP_VERSION).toBe(49));

  it('問題詳細は解説の直後でミスを残せ、上まで戻らなくてよい', () => {
    const app = source('src/App.tsx');
    const strip = app.indexOf('data-testid="problem-main-route-next"');
    expect(strip).toBeGreaterThan(app.indexOf('data-testid="problem-explanation-section"'));
    expect(strip).toBeLessThan(app.indexOf('<SelectedMistakesSection'));
    expect(app).toContain('data-testid="problem-main-route-mistake"');
    expect(app).toContain("handleWriteStuckMemo(activeProblem, 'manual')");
    expect(app).toContain('data-testid="problem-main-route-review"');
    // 補助は主導線より後ろのまま
    expect(strip).toBeLessThan(app.indexOf('data-testid="problem-auxiliary-section"'));
  });

  it('候補箱は中身が承認ボタンより前にあり、空でも今日へ戻れる', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox.indexOf('agent-proposal-preview-')).toBeLessThan(
      inbox.indexOf('agent-proposal-approve-${p.id}'),
    );
    expect(inbox).toContain('data-testid="agent-proposal-empty"');
    expect(inbox).toContain('問題を解いてミスを残すと、巡回がここへ提案する');
    expect(inbox).toContain('data-testid="agent-proposal-empty-to-today"');
    // 重複確認のボタンも44px以上
    expect(inbox).toContain('min-w-[140px] min-h-[44px] px-4 py-2.5 rounded-full bg-amber-600');
  });

  it('今日のおすすめが空でも問題一覧・問題追加へ進める', () => {
    const review = source('src/components/ReviewTab.tsx');
    expect(review).toContain('data-testid="review-empty-next"');
    expect(review).toContain('recommendations.length === 0 && ownReviewItems.length === 0');
    expect(review).toContain('data-testid="review-empty-open-problems"');
    expect(review).toContain('解いて解説を読んでミスを残すと、巡回がおすすめと提案を付ける');
    const app = source('src/App.tsx');
    expect(app).toContain("onOpenProblemList={() => handleTabChange('materials')}");
  });

  it('保管庫は1問の記録が前面で、ホームからもそこへ入る', () => {
    const app = source('src/App.tsx');
    expect(app.indexOf('id="vault-mode-single-btn"')).toBeLessThan(
      app.indexOf('id="vault-mode-memo-btn"'),
    );
    expect(app).toContain("saved === 'exam' || saved === 'memo' ? saved : 'single'");
    expect(app).toContain(
      "onOpenVault={() => { setVisitedVaultSingle(true); setVaultMode('single'); handleTabChange('vault'); }}",
    );
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    expect(catalog).toContain('保管庫（1問の記録）');
    expect(catalog).toContain('答案写真・採点を見返す');
  });

  it('ホームは問題が無い時も入れる入口を前面に出す', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    const home = catalog.indexOf('data-testid="catalog-home"');
    const zero = catalog.indexOf('data-testid="catalog-home-zero-next"');
    expect(zero).toBeGreaterThan(home);
    expect(zero).toBeLessThan(catalog.indexOf('data-testid="catalog-subject-shelves"'));
    expect(catalog).toContain('data-testid="catalog-home-create-problem"');
    expect(catalog).toContain('設定なしで問題を入れる');
  });
});
