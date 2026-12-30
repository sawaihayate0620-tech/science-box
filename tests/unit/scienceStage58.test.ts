import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 58 home catalog detail controls', () => {
  it('版番号は59', () => expect(APP_VERSION).toBe(61));

  it('ホームの問題追加入口は44px以上', () => {
    const home = source('src/components/HomeTab.tsx');
    expect(home).toContain('min-h-[44px] flex-1 min-w-0 justify-center flex items-center gap-2 px-2 sm:px-4 py-3 rounded-xl bg-orange-700');
    expect(home).toContain('min-h-[44px] w-full mt-2.5 justify-center');
    expect(home).not.toContain('className="flex-1 min-w-0 justify-center');
  });

  it('問題一覧の絞り込みと気づきメモ操作は44px以上', () => {
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    expect(catalog).toContain('min-h-[44px] px-2.5 text-[11px] font-bold text-slate-700');
    expect(catalog).toContain('min-h-[44px] px-3.5 py-1.5 text-xs');
    expect(catalog).not.toContain('min-h-[32px]');
  });

  it('問題カードの選択と問題詳細の小さい操作は44px以上', () => {
    const card = source('src/components/ProblemCardItem.tsx');
    const app = source('src/App.tsx');
    expect(card).toContain('min-w-[44px] min-h-[44px]');
    expect(card).not.toContain('min-h-[40px]');
    expect(app).toContain('min-h-[44px] text-[11px] bg-slate-100 hover:bg-blue-100');
    expect(app).toContain('min-h-[44px] px-4 py-2.5 bg-teal-700');
  });
});
