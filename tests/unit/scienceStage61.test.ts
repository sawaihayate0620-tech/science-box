import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 61 type memo names and small controls', () => {
  it('版番号は61', () => expect(APP_VERSION).toBe(61));

  it('型メモまわりの表示は経験則でなく型メモ', () => {
    for (const path of [
      'src/components/CrossNoteTab.tsx',
      'src/components/HeuristicCardItem.tsx',
      'src/components/HeuristicCardDetailModal.tsx',
      'src/components/HeuristicCardFormModal.tsx',
      'src/components/BulletToCardModal.tsx',
      'src/components/NoteProblemRecommendations.tsx',
      'src/components/SopPasteNoteModal.tsx',
    ]) {
      const s = source(path);
      expect(s).not.toContain('経験則');
      expect(s).toContain('型メモ');
    }
  });

  it('問題選択と型メモカードの操作は44px以上', () => {
    const picker = source('src/components/ProblemPickerModal.tsx');
    const card = source('src/components/HeuristicCardItem.tsx');
    expect(picker).toContain('min-h-[44px] px-3 py-1.5 bg-blue-600');
    expect(picker).not.toContain('min-h-[36px]');
    expect(card).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center');
    expect(card).not.toContain('min-w-10 min-h-10');
  });

  it('次に見る合図の分野チップとクイズ選択は44px以上', () => {
    const meta = source('src/components/MetaSolutionRulesTab.tsx');
    const quiz = source('src/components/QuizModal.tsx');
    expect(meta).toContain('min-h-[44px] max-w-full px-3 py-1 rounded-xl');
    expect(meta).not.toContain('min-h-[40px]');
    expect(quiz).toContain('min-w-[44px] min-h-[44px] p-2 rounded-xl');
    expect(quiz).not.toContain('min-w-[40px] min-h-[40px]');
  });

  it('ノート注釈と付箋メモの操作は44px以上', () => {
    const note = source('src/components/NoteBodyAnnotations.tsx');
    const drawer = source('src/components/SideMemoDrawer.tsx');
    expect(note).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-indigo-400');
    expect(note).not.toContain('min-w-[28px]');
    expect(note).not.toContain('min-w-[32px]');
    expect(note).not.toContain('min-w-[36px]');
    expect(drawer).toContain('w-11 h-11 min-w-[44px] min-h-[44px] rounded-full bg-slate-100');
  });
});
