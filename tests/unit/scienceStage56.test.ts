import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 56 old names and small controls', () => {
  it('版番号は56', () => expect(APP_VERSION).toBe(60));

  it('手順メモと型メモの表示旧称をそろえた', () => {
    const dict = source('src/components/SolutionDictionaryTab.tsx');
    expect(dict).toContain('>手順メモ</h2>');
    expect(dict).toContain('分野別フォーカス');
    expect(dict).not.toContain('解法インデックス辞典');
    expect(dict).not.toContain('単元別フォーカス');
    const cross = source('src/components/CrossNoteTab.tsx');
    expect(cross).toContain('分野別フォーカス');
    expect(cross).toContain('新規型メモを書く');
    expect(source('src/components/NotesTabSwitcher.tsx')).toContain('<span>型メモ</span>');
  });

  it('次に見る合図まわりの表示旧称をそろえた', () => {
    expect(source('src/components/MetaRuleCardItem.tsx')).toContain('次に見る合図（型メモ候補）');
    expect(source('src/components/MetaRuleCardItem.tsx')).toContain('型メモに保存');
    expect(source('src/components/MetaSolutionRulesTab.tsx')).toContain('該当する型メモ候補が見つかりませんでした');
    const prompt = source('src/components/BreakthroughPromptManagerModal.tsx');
    expect(prompt).toContain('読み始め・落とし方＆次に見る合図');
    expect(prompt).not.toContain('初手トリガー');
  });

  it('書き出し画面の表示旧称をそろえた', () => {
    const exp = source('src/components/AiStudioExportModal.tsx');
    expect(exp).toContain('「問題文」「読み始め・落とし方」');
    expect(exp).toContain('プロンプト管理＆本番設定');
    expect(exp).not.toContain('思考の突破口（初手）');
  });

  it('残っていた小さい操作は44px以上', () => {
    for (const path of [
      'src/components/CrossNoteTab.tsx',
      'src/components/ProblemCatalogTab.tsx',
      'src/components/CorrectionIntakeModal.tsx',
      'src/components/DriveOriginalsSection.tsx',
      'src/components/ExamSetIntakeModal.tsx',
      'src/components/CorrectionHistory.tsx',
      'src/components/TransferPracticeSection.tsx',
    ]) {
      const s = source(path);
      expect(s, path).not.toContain('min-h-[36px]');
      expect(s, path).not.toContain('min-h-[40px]');
      expect(s, path).toContain('min-h-[44px]');
    }
  });
});
