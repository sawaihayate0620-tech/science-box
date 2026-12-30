import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 54 problem detail, explanation and question', () => {
  it('版番号は54', () => expect(APP_VERSION).toBe(61));

  it('質問まわりの操作は44px以上', () => {
    const chat = source('src/components/ChatSection.tsx');
    expect(chat).toContain('min-h-[44px] px-2 py-1 text-[11px] font-bold text-slate-500');
    expect(chat).toContain('min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-black');
    expect(chat).toContain('min-h-[44px] px-4 py-2 bg-emerald-600');
  });

  it('添削質問の候補とコピーは44px以上', () => {
    const qa = source('src/components/CorrectionQASection.tsx');
    expect(qa).not.toContain('min-h-[36px]');
    expect(qa).not.toContain('min-h-[28px]');
    expect(qa).toContain('min-h-[44px]');
  });

  it('問題の全画面と解説の畳み・章ジャンプは44px以上', () => {
    const full = source('src/components/ProblemFullscreenModal.tsx');
    expect(full).toContain('min-h-[44px] px-2 py-1 rounded-lg');
    expect(full).toContain('min-h-[44px] px-5 py-1.5 bg-slate-100');
    const collapsible = source('src/components/CollapsibleMarkdown.tsx');
    expect(collapsible).toContain('min-h-[44px] mt-1.5 inline-flex items-center');
    const jump = source('src/components/SectionJumpNav.tsx');
    expect(jump).toContain('min-h-[44px] w-full flex items-center');
  });

  it('問題詳細の補助と巡回への質問は44px以上', () => {
    const app = source('src/App.tsx');
    expect(app).toContain('<label className="min-h-[44px] inline-flex items-center px-3 py-1');
    expect(app).toContain('min-h-[44px] px-4 py-2 bg-indigo-600');
    expect(app).toContain('補助（小さい単位・論述）');
    expect(app).toContain('巡回のMuseへ質問');
  });
});
