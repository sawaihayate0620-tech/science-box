/**
 * 理科版大改造8段目（v19）: 物理の白図描画（画の保存・合体・削除の印）と
 * 化学双方向めくりの向きごとの仕分け状態。
 * 旧データ（書き込みなし・方向なし）がそのまま読めることを固定する。
 */
import { describe, expect, it } from 'vitest';
import {
  mergeFigureStrokes, sanitizeFigureStrokes, visibleFigureStrokes,
} from '../../src/lib/figureAnnotations';
import { setSmallUnitStatus, smallUnitDirectionStates } from '../../src/lib/smallUnits';
import type { FigureStroke, SmallUnit } from '../../src/types';

const stroke = (id: string, extra: Partial<FigureStroke> = {}): FigureStroke => ({
  id,
  points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }],
  color: 'black',
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
  ...extra,
});

describe('白図への書き込み', () => {
  it('旧データ（書き込みなし）は空として読める', () => {
    expect(sanitizeFigureStrokes(undefined)).toBeUndefined();
    expect(visibleFigureStrokes(undefined)).toEqual([]);
    expect(mergeFigureStrokes(undefined, undefined)).toBeUndefined();
  });

  it('壊れた点・画だけ落とし、残りは残る', () => {
    const cleaned = sanitizeFigureStrokes([
      stroke('a'),
      { id: 'b', points: [{ x: 2, y: 0.5 }, { x: 0.5, y: 0.5 }], color: 'purple' },
      { id: 'c', points: [{ x: -1, y: 0 }] },
      { points: [{ x: 0.1, y: 0.1 }] },
      'junk',
    ]);
    expect(cleaned?.map((s) => s.id)).toEqual(['a', 'b']);
    expect(cleaned?.[1].points).toEqual([{ x: 0.5, y: 0.5 }]);
    expect(cleaned?.[1].color).toBeUndefined();
  });

  it('全消し・1手戻しの削除の印が同期合体で復活しない', () => {
    const alive = [stroke('a'), stroke('b')];
    const cleared = alive.map((s) => ({
      ...s, deletedAt: '2026-12-30T01:00:00.000Z', updatedAt: '2026-12-30T01:00:00.000Z',
    }));
    const merged = mergeFigureStrokes(alive, cleared);
    expect(visibleFigureStrokes(merged)).toEqual([]);
    // 別端末で描いた新しい画は合体で残る
    const merged2 = mergeFigureStrokes(cleared, [stroke('c', {
      createdAt: '2026-12-30T02:00:00.000Z', updatedAt: '2026-12-30T02:00:00.000Z',
    })]);
    expect(visibleFigureStrokes(merged2).map((s) => s.id)).toEqual(['c']);
  });
});

const chemUnit = (extra: Partial<SmallUnit> = {}): SmallUnit => ({
  id: 'u1',
  parentProblemId: 'p1',
  prompt: '条件X',
  answer: '生成物Y',
  trap: '過不足',
  status: 'unseen',
  subject: '化学',
  kind: 'reaction',
  direction: 'both',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...extra,
});

describe('化学の双方向めくり', () => {
  it('片向きだけ仕分けると、もう片向きは未確認のまま見える', () => {
    const now = new Date(2026, 11, 30, 12, 0, 0);
    const [unit] = setSmallUnitStatus([chemUnit()], 'u1', 'ok', { direction: 'forward', now });
    const states = smallUnitDirectionStates(unit, now);
    expect(states).toHaveLength(2);
    expect(states[0]).toMatchObject({ direction: 'forward', status: 'ok', historyCount: 1 });
    expect(states[1]).toMatchObject({ direction: 'reverse', status: 'unseen', historyCount: 0 });
  });

  it('向きごとに弱さが分かれて残る', () => {
    const now = new Date(2026, 11, 30, 12, 0, 0);
    let units = setSmallUnitStatus([chemUnit()], 'u1', 'ok', { direction: 'forward', now });
    units = setSmallUnitStatus(units, 'u1', 'impossible', { direction: 'reverse', now });
    const states = smallUnitDirectionStates(units[0], now);
    expect(states[0].status).toBe('ok');
    expect(states[0].dueAt > states[1].dueAt).toBe(true);
    expect(states[1].status).toBe('impossible');
    expect(states[1].historyCount).toBe(1);
  });

  it('方向なし旧単位は向き状態を持たない', () => {
    const { direction: _d, ...rest } = chemUnit();
    expect(smallUnitDirectionStates(rest as SmallUnit)).toEqual([]);
  });
});
