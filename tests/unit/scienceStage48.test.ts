import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 48 patrol candidate today mistake', () => {
  it('版番号は48', () => expect(APP_VERSION).toBe(48));

  it('候補箱で取り込めない提案は判断できる提案の後ろへ回る', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain("Number(a.status === 'error') - Number(b.status === 'error')");
    expect(inbox).toContain('取り込めない ${errorCount}件は後ろ');
    expect(inbox).toContain('承認するまで本登録しない');
    expect(inbox).toContain('min-w-[44px] min-h-[44px]');
  });

  it('今日とミス記録の切り替えは44px以上で残りと件数が見える', () => {
    const tab = source('src/components/ReviewTab.tsx');
    expect(tab).toContain('今日のおすすめ問題（残り');
    expect(tab).toContain('ミス記録（{(mistakeRecords?.length ?? 0)');
    expect(tab.match(/flex-1 min-h-\[44px\]/g)?.length).toBe(2);
  });

  it('ミス記録の絞り込みは44px以上で、空なら絞り込みを外せる', () => {
    const view = source('src/components/StuckPointsView.tsx');
    expect(view).toContain('mistake-record-filter-empty');
    expect(view).toContain('絞り込みを外して全部見る');
    expect(view).toContain("setRecordFilter('all')");
    expect(view).toContain('min-h-[44px] px-3 py-1.5 rounded-full border');
  });
});
