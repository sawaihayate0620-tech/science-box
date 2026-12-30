import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 50 main route tap targets and wording', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(58));

  it('ホームと問題一覧の主入口は44px以上で、検索対象は解説・読み始め', () => {
    const home = source('src/components/HomeTab.tsx');
    expect(home).toContain('min-h-[44px] justify-center flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-900');
    expect(home).toContain('min-h-[44px] rounded-xl border border-slate-200 bg-slate-50');
    const catalog = source('src/components/ProblemCatalogTab.tsx');
    expect(catalog).toContain('min-h-[44px] rounded-2xl border px-2.5 py-2 text-left');
    expect(catalog).toContain('min-h-[44px] rounded-full px-3 py-1.5 text-xs font-black');
    expect(catalog).not.toContain('min-h-[34px]');
    const list = source('src/components/ProblemList.tsx');
    expect(list).toContain("label: '解説・読み始め'");
    expect(list).not.toContain('解説・突破口');
    expect(list).toContain('min-h-[44px] px-3 py-0.5 rounded-lg text-xs font-bold');
  });

  it('今日・候補箱・問題詳細の畳み入口は44px以上', () => {
    expect(source('src/components/ReviewTab.tsx')).toContain('flex min-h-[44px] cursor-pointer items-center text-xs font-bold text-slate-500">補助：試験日の設定');
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain('flex min-h-[44px] cursor-pointer items-center text-sm font-extrabold text-amber-900">補助：まとめて承認');
    expect(inbox).toContain('補助：隠す場所をずらす');
    expect(inbox).toContain('補助：読み始めピンをずらす');
    const app = source('src/App.tsx');
    expect(app).toContain('flex min-h-[44px] cursor-pointer items-center justify-center text-xs font-bold text-slate-500">補助：正解図の入れ替え');
    expect(app).toContain('補助（小さい単位・論述）');
  });

  it('保管庫まわりと問題詳細の旧称が前面に出ない', () => {
    expect(source('src/components/ExamSetTab.tsx')).toContain('title="本番セットの予約ボックス"');
    expect(source('src/components/ExamSetTab.tsx')).not.toContain('title="実戦演習の予約ボックス"');
    expect(source('src/components/SectionJumpNav.tsx')).toContain("label: '読み始めトレーニング'");
    const chat = source('src/components/ChatSection.tsx');
    expect(chat).toContain("label: '別分野の法則・考え方'");
    expect(chat).not.toContain('別単元の公式・定理');
  });
});
