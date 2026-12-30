import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 43 old math wording / auxiliary front', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(50));

  it('演習の入口は設計図演習・1問演習でそろい、旧称が前面に無い', () => {
    const app = source('src/App.tsx');
    expect(app).toContain('1問演習');
    expect(app).not.toContain('<span>単問演習</span>');
    expect(app).not.toContain("errorReason: '素材が見つかりません'");
    const single = source('src/components/SingleExerciseTab.tsx');
    expect(single).toContain('読み始め・解説・正解図は出しません');
    expect(single).not.toContain('単問演習');
    const memo = source('src/components/MemoExerciseTab.tsx');
    expect(memo).toContain('設計図演習（15・20分）');
    expect(memo).not.toContain('15・20分メモ演習');
    expect(memo).not.toContain('思考の突破口');
  });

  it('北大取り込みは問題として入り、今日のおすすめの決まり方を誤って言わない', () => {
    const modal = source('src/components/HokudaiImportModal.tsx');
    expect(modal).toContain('問題は問題一覧へ');
    expect(modal).toContain('今日のおすすめは巡回のおすすめと自分の復習リストで決まる');
    expect(modal).not.toContain('期限で今日の分に出る');
    expect(modal).not.toContain('新規素材');
  });

  it('クイズと合図カードは問題・読み始めの言葉で、数学の例が無い', () => {
    const quiz = source('src/components/QuizModal.tsx');
    expect(quiz).toContain('問題の図・条件から');
    expect(quiz).not.toContain('素材の図');
    const trigger = source('src/components/TriggerCardTab.tsx');
    expect(trigger).toContain('合図と読み始め');
    expect(trigger).not.toContain('初手トリガー単語帳');
    expect(trigger).not.toContain('変域');
    expect(trigger).not.toContain('等号成立条件');
    // 貼り付け取り込みの見出しは新しい形。旧見出しの読み戻しは stage49 で確認
    expect(trigger).toContain('### 💎 読み始め・手順（まず〜せよ）');
    const editor = source('src/components/CrossNoteEditor.tsx');
    expect(editor).not.toContain('変域');
    expect(editor).toContain('対照との差を見ずに結論を言うな');
  });

  it('手順メモへの移行とデータ管理の主タブ説明が理科の形', () => {
    const cross = source('src/components/CrossNoteTab.tsx');
    expect(cross).toContain('手順メモへ移行');
    expect(cross).not.toContain('解法辞典へ');
    const data = source('src/components/DataManagementModal.tsx');
    expect(data).toContain('主タブは問題一覧・今日のおすすめ・候補箱・保管庫の4つ');
    expect(data).not.toContain('主タブは今日・素材・復習');
  });

  it('ノート前面は理科演習が先で、型メモ類は補助と分かる', () => {
    const hub = source('src/components/NotesHubSwitcher.tsx');
    expect(hub.indexOf("label: '理科演習'")).toBeLessThan(hub.indexOf("label: '補助：型メモ'"));
    expect(hub).toContain('data-testid="notes-hub-guide"');
    expect(hub).toContain('まず理科演習で問題を解き、解説と比べてミスを残す');
  });
});
