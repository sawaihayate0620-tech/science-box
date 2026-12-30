import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 42 patrol / candidate / today / mistake sticking points', () => {
  it('版番号は50', () => expect(APP_VERSION).toBe(52));

  it('候補箱は開閉でフック数が変わらず、開いた瞬間に落ちない', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    const hook = inbox.indexOf('useState<Record<string, ProposalFigureRect>>');
    expect(hook).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(inbox.indexOf('if (!open) return null;'));
    // フックの二重宣言が残っていない
    expect(inbox.match(/useState<Record<string, ProposalFigureRect>>/g)).toHaveLength(1);
    expect(inbox.match(/useState<Record<string, ProposalFigurePoint>>/g)).toHaveLength(1);
  });

  it('候補箱は根拠が無い提案も未記載と出し、取り込めない提案の次の一手を示す', () => {
    const inbox = source('src/components/AgentProposalInbox.tsx');
    expect(inbox).toContain("根拠：{[p.problemTitle");
    expect(inbox).toContain("|| '未記載（中身を見て判断）'}");
    expect(inbox).toContain('agent-proposal-error-next-');
    expect(inbox).toContain('直した提案は巡回が新しく出し直します');
    // 中身が承認ボタンより前（v41の形を維持）
    expect(inbox.indexOf('agent-proposal-preview-')).toBeLessThan(
      inbox.indexOf('agent-proposal-approve-${p.id}'),
    );
  });

  it('今日のおすすめは未完了を先に並べ、全部やったら次の一手を出す', () => {
    const review = source('src/components/ReviewTab.tsx');
    expect(review).toContain('const sortedRecommendations');
    expect(review).toContain('{sortedRecommendations.map((r) => (');
    expect(review).toContain('const todayAllDone');
    expect(review).toContain('data-testid="review-all-done-next"');
    expect(review).toContain('今日のおすすめと復習リストはやった');
    expect(review).toContain('data-testid="review-all-done-open-problems"');
    // 空の時の入口（v41）も残る
    expect(review).toContain('data-testid="review-empty-next"');
  });

  it('おすすめの理由が無い時は未記載と出す', () => {
    const card = source('src/components/RecommendationCard.tsx');
    expect(card).toContain('理由：未記載（問題を開いて判断）');
    expect(card).toContain('-reason-${r.problemId}');
  });

  it('ミス記録から問題を開くボタンは44px以上で行き先が分かる', () => {
    const card = source('src/components/MistakeRecordCard.tsx');
    expect(card).toContain('data-testid="mistake-record-open"');
    expect(card).toContain('min-h-[44px]');
    expect(card).toContain('問題を開く');
  });
});
