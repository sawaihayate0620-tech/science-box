/**
 * 理科版大改造7段目（v18）: 解説生成プロンプトの骨格
 * （見る所 → 落とし方 → 次に見る合図）と手順メモの見出し。
 * 旧見出し・編集済みプロンプトがそのまま読めることを固定する。
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROMPT_SECTIONS,
  assemblePromptFromSections,
  migrateStoredPromptSections,
} from '../../src/lib/externalAiPromptUtils';
import {
  composeSolutionMarkdown,
  extractSolutionFromMarkdown,
} from '../../src/lib/solutionMarkdownUtils';

describe('science explanation prompt skeleton', () => {
  it('科目ごとの見る所→落とし方→次に見る合図の骨格になっている', () => {
    const all = Object.values(DEFAULT_PROMPT_SECTIONS).join('\n');
    for (const word of ['反応', '図', '対照', '軸', '落とし方', '次に見る合図']) {
      expect(all).toContain(word);
    }
    expect(DEFAULT_PROMPT_SECTIONS.section2).toContain('見る所と落とし方');
    expect(DEFAULT_PROMPT_SECTIONS.section6).toContain('次に見る合図（型メモ候補）');
    expect(all).not.toContain('抽象化メタ解法');
    expect(all).not.toContain('本番戦略と突破口');
    expect(all).not.toContain('解法候補を想起');
    const assembled = assemblePromptFromSections(DEFAULT_PROMPT_SECTIONS, '【対象の問題】');
    expect(assembled).toContain('### 💡 2. 【見る所と落とし方');
    expect(assembled).toContain('### 💎 6. 【次に見る合図（型メモ候補）】');
  });

  it('編集済みセクションは移行で上書きされず、欠けた項目は新標準で補う', () => {
    const edited = migrateStoredPromptSections({ section2: '自分の編集' });
    expect(edited.section2).toBe('自分の編集');
    expect(edited.section6).toBe(DEFAULT_PROMPT_SECTIONS.section6);
    expect(migrateStoredPromptSections(null)).toEqual(DEFAULT_PROMPT_SECTIONS);
    expect(migrateStoredPromptSections(undefined)).toEqual(DEFAULT_PROMPT_SECTIONS);
  });
});

describe('procedure memo headings', () => {
  it('新見出しで書き出し、読み戻せる', () => {
    const md = composeSolutionMarkdown({
      questionOverview: '軸と凡例から読む',
      algorithmFlow: '1. 見る所を確かめる',
      typeBranches: '保存量が使える条件',
      pointAndTraps: '軸の向きの読み違い',
    });
    expect(md).toContain('見る所と図の読み順');
    expect(md).toContain('条件で変わる所');
    expect(md).toContain('落とし方');
    expect(extractSolutionFromMarkdown(md)).toEqual({
      questionOverview: '軸と凡例から読む',
      algorithmFlow: '1. 見る所を確かめる',
      typeBranches: '保存量が使える条件',
      pointAndTraps: '軸の向きの読み違い',
    });
  });

  it('旧見出しの手順メモもそのまま読み戻せる', () => {
    const old = [
      '### 📝 典型的な問題文・式の形\n旧の概要',
      '### 💎 解法定石・ステップ手順（アルゴリズム）\n旧の手順',
      '### 🌿 出題タイプの分岐・場合分け\n旧の分岐',
      '### ⚠️ 答案の減点防止チェック・落とし穴\n旧の注意',
    ].join('\n\n');
    expect(extractSolutionFromMarkdown(old)).toEqual({
      questionOverview: '旧の概要',
      algorithmFlow: '旧の手順',
      typeBranches: '旧の分岐',
      pointAndTraps: '旧の注意',
    });
  });
});
