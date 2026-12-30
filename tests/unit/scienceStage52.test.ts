import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 52 notes, data and settings', () => {
  it('版番号は54', () => expect(APP_VERSION).toBe(59));

  it('ノート切り替えは44px以上', () => {
    const hub = source('src/components/NotesHubSwitcher.tsx');
    expect(hub).toContain('shrink-0 min-h-[44px] rounded-xl px-3 py-2 text-xs font-extrabold');
    expect(hub).not.toContain('className="shrink-0 rounded-xl px-3 py-2');
  });

  it('用語・図の型と読み方の型の旧称が手順・読み始めにそろう', () => {
    const principles = source('src/components/PrinciplesDictionary.tsx');
    expect(principles).toContain('手順・読み始め・メモを一括展開');
    expect(principles).not.toContain('原則・突破口・メモ');
    expect(principles).toContain('用語・図の型・問題・キーワードで検索');
    const meta = source('src/components/MetaSolutionRulesTab.tsx');
    expect(meta).toContain('手順メモに登録しました');
    expect(meta).not.toContain('解法辞典に登録');
    expect(meta).toContain('読み方の型・問題・大学名');
  });

  it('データ取り込みと上書き確認は44px以上で、例も読み始め・手順', () => {
    const data = source('src/components/DataManagementModal.tsx');
    expect(data).toContain('読み始め・手順の着眼点');
    expect(data).not.toContain('突破口・初手の着眼点');
    expect(data).toContain('flex-1 min-h-[44px] py-1.5 px-3 rounded-lg font-bold');
    expect(data).toContain('min-h-[44px] px-3.5 py-1.5 text-xs font-black text-white bg-amber-600');
  });

  it('設定の入力とボタンは44px以上', () => {
    expect(source('src/components/ApiKeySettings.tsx')).toContain('min-h-[44px] px-4 py-2 rounded-xl bg-slate-800');
    expect(source('src/components/ReadingTextSettings.tsx')).toContain('flex-1 min-h-[44px] py-1.5 rounded-lg border font-bold');
    expect(source('src/components/NotificationSettings.tsx')).toContain('w-full min-h-[44px] flex items-center justify-between');
  });
});
