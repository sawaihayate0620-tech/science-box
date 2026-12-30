import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 53 registration, intake and mistake input', () => {
  it('版番号は54', () => expect(APP_VERSION).toBe(57));

  it('問題登録・編集の保存と科目項目は44px以上で、出典例も理科', () => {
    const form = source('src/components/ProblemEditForm.tsx');
    expect(form).toContain('北海道大学 2025年 化学第1問');
    expect(form).not.toContain('東京大学 2025年 理系第1問');
    expect(form).not.toContain('min-h-[38px]');
    expect(form).toContain('min-h-[44px] flex items-center text-xs font-bold text-slate-700 cursor-pointer');
    expect(form).toContain('min-h-[44px] flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-blue-600');
  });

  it('取り込みと北大取り込みの主操作は44px以上', () => {
    const intake = source('src/components/ProblemIntakeModal.tsx');
    expect(intake).toContain('className="w-11 h-11 rounded-xl text-slate-500');
    expect(intake).toContain('min-h-[44px] w-full px-3 py-2.5 bg-blue-600');
    expect(intake).not.toContain('shrink-0 w-8 h-8');
    const hokudai = source('src/components/HokudaiImportModal.tsx');
    expect(hokudai).toContain('min-h-[44px] px-5 py-2.5 rounded-full bg-teal-700');
  });

  it('解説取り込みの表示は読み始めで、保存まわりは44px以上', () => {
    const modal = source('src/components/MarkdownExplanationImportModal.tsx');
    expect(modal).toContain('2.読み始め');
    expect(modal).not.toContain('2.突破口');
    expect(modal).toContain('読み始めクイズ結果');
    expect(modal).toContain('min-h-[44px] px-4 py-2 rounded-xl text-xs font-extrabold bg-amber-600');
    const inbox = source('src/components/ExplanationInboxCard.tsx');
    expect(inbox).toContain('min-h-[44px] px-3.5 py-2 rounded-lg bg-orange-700');
  });

  it('ミス記録入力の合図と閉じる・削除は44px以上', () => {
    const dialog = source('src/components/StuckMemoDialog.tsx');
    expect(dialog).toContain('min-h-[44px] px-3 py-2 rounded-full bg-amber-50');
    expect(dialog).toContain('shrink-0 w-11 h-11 flex items-center justify-center');
    expect(dialog).toContain('min-h-[44px] px-3 py-2 bg-white hover:bg-rose-50');
  });
});
