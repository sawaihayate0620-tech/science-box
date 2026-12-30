import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';
import { composeIfThenMarkdown, extractIfThenFromText } from '../../src/lib/principleExtractor';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 49 old math wording', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(58));

  it('合図カードの新しい見出しで書き、旧見出しも読める', () => {
    const md = composeIfThenMarkdown({ trigger: '対照との差を見たら', action: '変数を分ける', pitfall: '結論を先に書かない' });
    expect(md).toContain('### 💎 読み始め・手順（まず〜せよ）');
    expect(extractIfThenFromText(md).action).toBe('変数を分ける');
    const old = '### 🎯 トリガー（もし〜なら）\n条件を見たら\n\n### 💎 初手・鉄則（まず〜せよ）\n表を作る';
    expect(extractIfThenFromText(old).action).toBe('表を作る');
    expect(source('src/components/TriggerCardTab.tsx')).not.toContain('初手・鉄則（まず〜せよ）');
  });

  it('手順カードと類題・ノート推薦に突破口と素材が前面に出ない', () => {
    const card = source('src/components/PrincipleCardItem.tsx');
    expect(card).toContain('手順・読み始め・メモ');
    expect(card).toContain('min-h-[44px]');
    expect(card).not.toContain('原則・突破口・メモ');
    const rec = source('src/components/ProblemRecommendations.tsx');
    expect(rec).toContain('この問題に効きそうな読み方の型');
    expect(rec).not.toContain('この素材に効きそうな');
    const note = source('src/components/NoteProblemRecommendations.tsx');
    expect(note).toContain('設計図演習・本番セットの予約ボックス');
    expect(note).not.toContain('突破口の内容が');
  });

  it('ミス記録の表示は本番ミスにそろい、手順メモの旧称が前面に出ない', () => {
    for (const path of ['src/components/StuckPointsView.tsx', 'src/components/MistakeRecordCard.tsx', 'src/components/MistakeRecordsSection.tsx']) {
      expect(source(path)).not.toContain('実戦ミス');
      expect(source(path)).toContain('本番ミス');
    }
    expect(source('src/components/MetaRuleCardItem.tsx')).toContain('手順メモに保存');
    expect(source('src/components/SolutionDictChatSection.tsx')).not.toContain('解法辞典');
    expect(source('src/components/CrossNoteTab.tsx')).toContain('合図、手順で検索');
  });
});
