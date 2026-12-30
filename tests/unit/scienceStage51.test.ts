import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 51 exercise tap targets and wording', () => {
  it('版番号は54', () => expect(APP_VERSION).toBe(56));

  it('1問演習の抽選条件・習得状況は44px以上で、設計図の言葉にそろう', () => {
    const single = source('src/components/SingleExerciseTab.tsx');
    expect(single).toContain('ml-auto px-2.5 py-1.5 min-h-[44px] rounded-lg');
    expect(single).toContain('px-2 py-1 min-h-[44px] min-w-[44px] rounded text-[10px]');
    expect(single).toContain('flex-1 py-1.5 min-h-[44px] rounded-lg font-bold');
    expect(single).toContain('px-2.5 py-1.5 min-h-[44px] rounded-lg border text-[11px]');
    expect(single).not.toContain('min-h-[40px]');
    expect(single).toContain('設計図済み状態');
    expect(single).toContain('>APIで設計図評価</button>');
    expect(single).not.toContain('メモ済み状態');
  });

  it('本番セットと設計図演習の主ボタンは44px以上', () => {
    const exam = source('src/components/ExamSetTab.tsx');
    expect(exam).not.toContain('min-h-[36px]');
    expect(exam).not.toContain('min-h-[40px]');
    expect(exam).toContain('設計図評価用データをコピー');
    expect(exam).toContain("openIntake('memo', 'APIで設計図評価'");
    const memo = source('src/components/MemoExerciseTab.tsx');
    expect(memo).not.toContain('min-h-[30px]');
    expect(memo).not.toContain('min-h-[40px]');
    expect(memo).toContain('設計図済み状態による絞り込み');
    expect(memo).toContain('設計図済みのみ');
    expect(memo).not.toContain('メモ済み状態による絞り込み');
  });

  it('問題詳細の主ボタンも44px以上', () => {
    expect(source('src/App.tsx')).not.toContain('min-h-[38px]');
  });
});
