import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../../src/lib/appVersion';

const source = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

describe('science stage 59 exercise vault controls', () => {
  it('版番号は59', () => expect(APP_VERSION).toBe(60));

  it('本番セットと設計図演習のタイマー操作は44px以上', () => {
    for (const path of ['src/components/ExamSetTab.tsx', 'src/components/MemoExerciseTab.tsx']) {
      const s = source(path);
      expect(s, path).toContain('min-w-[44px] min-h-[44px] flex items-center justify-center');
      expect(s, path).toContain('px-2.5 py-1.5 min-h-[44px] min-w-[44px] rounded font-bold');
      expect(s, path).not.toContain('className="w-7 h-7 flex items-center justify-center');
      expect(s, path).not.toContain('px-1.5 py-0.5 rounded font-bold');
    }
  });

  it('演習の小さい操作は44px以上', () => {
    const exam = source('src/components/ExamSetTab.tsx');
    const memo = source('src/components/MemoExerciseTab.tsx');
    expect(exam).toContain('px-3.5 py-1.5 min-h-[44px] rounded-xl bg-white/15');
    expect(exam).toContain('px-2.5 py-1.5 min-h-[44px] rounded-xl bg-blue-50');
    expect(memo).toContain('px-2.5 sm:px-3 py-1.5 min-h-[44px] rounded-lg');
    expect(memo).toContain('px-2 sm:px-2.5 py-1.5 min-h-[44px] text-xs rounded-lg');
  });

  it('予約ボックスの操作は44px以上', () => {
    const box = source('src/components/ReservationBox.tsx');
    expect(box).toContain('ml-auto px-3 py-1.5 min-h-[44px] rounded-lg bg-white');
    expect(box).toContain('flex-1 min-w-0 min-h-[44px] flex items-center gap-1 text-left');
    expect(box).toContain('w-full min-h-[44px] flex items-center justify-center');
    expect(box).not.toContain('min-h-[40px]');
  });

  it('保管庫の返信・写真操作と設計図評価の表示', () => {
    const history = source('src/components/CorrectionHistory.tsx');
    const intake = source('src/components/ExamSetIntakeModal.tsx');
    expect(history).toContain('px-3 py-1.5 min-h-[44px] rounded-lg bg-indigo-600');
    expect(history).toContain('px-2.5 py-1.5 min-h-[44px] rounded-full');
    expect(history).not.toContain('min-h-[28px]');
    expect(history).toContain('設計図評価は設計図の記録に分けてあります（開く）');
    expect(history).not.toContain('メモ評価はメモの保管庫');
    expect(intake).toContain("'APIで設計図評価する'");
    expect(intake).toContain("['memo', '設計図評価']");
    expect(intake).not.toContain('メモの保管庫の記録には');
  });
});
