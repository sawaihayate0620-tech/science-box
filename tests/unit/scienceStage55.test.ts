import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 55 auxiliary', () => {
  it('版番号は55', () => expect(APP_VERSION).toBe(58));

  it('小さい単位の操作は44px以上', () => {
    const s = source('src/components/SmallUnitsSection.tsx');
    expect(s).toContain('min-h-[44px] rounded-full px-3 py-1');
    expect(s).toContain('min-h-[44px] w-20 rounded-lg');
    expect(s).not.toContain('className={`rounded-full px-3 py-1');
  });

  it('論述と図の道具は44px以上', () => {
    const bio = source('src/components/BioDiscourseShelf.tsx');
    expect(bio).toContain('min-h-[44px] mt-1 text-xs font-extrabold text-teal-700');
    expect(bio).toContain('min-h-[44px] shrink-0 px-3 py-1.5 rounded-full bg-indigo-600');
    const fig = source('src/components/FigureMaskImage.tsx');
    expect(fig).toContain("const btn = 'min-h-[44px] px-3 py-1");
    expect(fig).toContain('min-h-[44px] mt-1 text-xs font-bold text-rose-600');
  });

  it('手書きと合図まわりの旧称を読み始め・手順にそろえた', () => {
    const hand = source('src/components/HandwrittenCanvasModal.tsx');
    expect(hand).toContain('読み始め・ヒントをチラ見する');
    expect(hand).toContain('読み始め立案トレーニング');
    expect(hand).not.toContain('突破口・ヒント');
    const sub = source('src/components/SubconsciousMemoTab.tsx');
    expect(sub).toContain('思考の手順を追加');
    expect(sub).toContain('刷り込み手順');
    const cross = source('src/components/CrossNoteEditor.tsx');
    expect(cross).toContain('手順の定型句:');
    expect(cross).not.toContain('鉄則定型句');
  });

  it('補助まわりの表示旧称をそろえた', () => {
    expect(source('src/components/SyncStatusBar.tsx')).toContain('手順メモ:');
    expect(source('src/components/StuckPointsView.tsx')).toContain('判定には問題文・読み始め・');
    expect(source('src/components/CorrectionIntakeModal.tsx')).toContain('5問の問題文・読み始めは');
  });
});
