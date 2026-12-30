import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 60 picker controls and old names', () => {
  it('版番号は60', () => expect(APP_VERSION).toBe(60));

  it('気づきメモの操作は44px以上', () => {
    const s = source('src/components/InsightMemoSection.tsx');
    expect(s).toContain('px-2.5 py-1 min-h-[44px] rounded-full');
    expect(s).toContain('px-2.5 py-1 min-h-[44px] rounded-md');
    expect(s).toContain('px-3 py-1.5 min-h-[44px] rounded-xl');
  });

  it('分野・フォルダ選択の操作は44px以上', () => {
    const tag = source('src/components/MultiSelectTagPicker.tsx');
    const folder = source('src/components/MultiSelectFolderPicker.tsx');
    expect(tag).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full');
    expect(tag).not.toContain('min-h-[42px]');
    expect(tag).not.toContain('mínimo-h');
    expect(folder).toContain('w-full min-h-[44px]');
    expect(folder).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center rounded cursor-pointer');
    expect(folder).not.toContain('min-h-[42px]');
  });

  it('出典選択・出典管理の操作は44px以上', () => {
    const picker = source('src/components/SourcePicker.tsx');
    const modal = source('src/components/SourceManagementModal.tsx');
    expect(picker).toContain('min-h-[44px] min-w-[44px] rounded-md');
    expect(picker).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center');
    expect(picker).not.toContain('py-0.8');
    expect(modal).toContain('flex-1 min-h-[44px] text-xs p-2 rounded-xl');
    expect(modal).not.toContain('className="p-1 ');
  });

  it('書き出し画面の表示は読み始め・次に見る合図（キーは不変）', () => {
    const s = source('src/components/AiStudioExportModal.tsx');
    expect(s).toContain('「読み始め・落とし方」');
    expect(s).toContain('「💎 6. 次に見る合図（型メモ候補）」');
    expect(s).toContain('strategyAndBreakthrough');
    expect(s).toContain('metaSolutionRule');
    expect(s).not.toContain('本番戦略と突破口：合否を分ける初手の一歩');
    expect(s).not.toContain('②実戦攻略 ③実戦例');
  });
});
