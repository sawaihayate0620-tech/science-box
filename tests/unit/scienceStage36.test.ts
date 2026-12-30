import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('v36 ホームと版番号', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(55));

  it('起動直後の最前面にホームの入口と版番号を出す', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    const home = catalog.indexOf('data-testid="catalog-home"');
    expect(home).toBeGreaterThan(-1);
    expect(home).toBeLessThan(catalog.indexOf('data-testid="catalog-subject-shelves"'));
    expect(catalog).toContain('data-testid="catalog-home-version"');
    expect(catalog).toContain('v{APP_VERSION}');
    expect(catalog).toContain('今日解く問題');
    expect(catalog).toContain('data-testid="catalog-home-problems"');
    expect(catalog).toContain('問題一覧');
    expect(catalog).toContain('data-testid="catalog-candidates-strip"');
    expect(catalog).toContain('候補箱');
    expect(catalog).toContain('data-testid="catalog-home-vault"');
    expect(catalog).toContain('保管庫');
    expect(catalog).toContain('問題を解く → 解説を読む → ミスを残す → 巡回が提案する');
  });

  it('候補箱は承認待ち0件でもホームから開ける', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    expect(catalog).not.toContain('onOpenCandidates && candidateWaitingCount > 0');
    expect(catalog).toContain('巡回の提案はここに入る');
  });

  it('下タブにも版番号を常に出し、保管庫入口を配線する', () => {
    const nav = source('src/components/BottomNav.tsx');
    expect(nav).toContain('data-testid="bottom-tab-version"');
    expect(nav).toContain('v{APP_VERSION}');
    const app = source('src/App.tsx');
    expect(app).toContain("onOpenVault={() => { setVisitedVaultSingle(true); setVaultMode('single'); handleTabChange('vault'); }}");
  });
});
