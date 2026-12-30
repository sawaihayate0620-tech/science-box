import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 57 proposal today mistake controls', () => {
  it('版番号は57', () => expect(APP_VERSION).toBe(58));

  it('候補箱の中身と競合の中身の開閉は44px以上', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain('flex min-h-[44px] items-center text-sm font-extrabold text-indigo-700 cursor-pointer');
    expect(inbox).not.toContain('<summary className="text-sm font-extrabold text-indigo-700 cursor-pointer">');
  });

  it('今日の復習リストと解き直し提案の操作は44px以上', () => {
    const review = source('src/components/ReviewTab.tsx');
    expect(review).toContain('min-h-[44px] px-3 py-1.5 rounded-lg bg-teal-600');
    expect(review).toContain('flex min-h-[44px] items-center cursor-pointer font-black');
    expect(review).not.toContain('className="px-3 py-1.5 rounded-lg bg-teal-600');
    expect(review).not.toContain('<summary className="cursor-pointer font-black');
  });

  it('ミス記録の開閉と削除は44px以上', () => {
    const card = source('src/components/MistakeRecordCard.tsx');
    expect(card).toContain('min-h-[44px] w-full flex items-center');
    expect(card).toContain('min-h-[44px] px-2 py-0.5 rounded-full');
    expect(card).toContain('min-h-[44px] px-2 py-1 bg-white hover:bg-rose-50');
  });

  it('ミス記録一覧の編集・追加・取り込み操作は44px以上', () => {
    const stuck = source('src/components/StuckPointsView.tsx');
    expect(stuck).toContain('min-h-[44px] px-2.5 py-1.5 bg-white hover:bg-amber-50');
    expect(stuck).toContain('min-h-[44px] inline-flex items-center gap-1 px-3 py-2 bg-rose-600');
    expect(stuck).not.toContain('className="px-2.5 py-1.5 bg-white hover:bg-amber-50');
    expect(stuck).not.toContain('className="inline-flex items-center gap-1 px-3 py-2 bg-rose-600');
  });
});
