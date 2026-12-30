/**
 * 理科版大改造3段目（v14）: 小さい単位の科目・種類と問い文、
 * 生物の実験単位の裏（対照との差・論述キーワード）、正解図の合体。
 * 旧データ（科目・種類・正解図なし）がそのまま読めることを固定する。
 */
import { describe, expect, it } from 'vitest';
import {
  createSmallUnit,
  problemSubject,
  sanitizeSmallUnits,
  setSmallUnitKind,
  smallUnitQuestion,
} from '../../src/lib/smallUnits';
import { sanitizeSubjectPayload, subjectPayloadEntries } from '../../src/lib/subjectPayload';
import { mergeProblemAnswerFigure, sanitizeAnswerFigureFile } from '../../src/lib/figureAnnotations';

describe('small unit subject/kind', () => {
  it('旧単位（科目・種類なし）はそのまま読め、親から科目だけ引ける', () => {
    const units = sanitizeSmallUnits(
      [{ id: 'u1', prompt: '問い', answer: '答え', trap: '', status: 'vague' }],
      'p1',
    );
    expect(units).toHaveLength(1);
    expect(units![0].subject).toBeUndefined();
    expect(units![0].kind).toBeUndefined();
    expect(smallUnitQuestion(units![0], undefined, '生物')).toBe('部位か、対照との差か？');
    expect(smallUnitQuestion(units![0])).toBe('');
  });

  it('科目と食い違う種類・不正な種類は落として単位は残す', () => {
    const units = sanitizeSmallUnits(
      [
        { id: 'u1', prompt: 'a', subject: '生物', kind: 'reaction' },
        { id: 'u2', prompt: 'b', subject: '物理', kind: 'bogus' },
        { id: 'u3', prompt: 'c', subject: '地学', kind: 'axis-trap' },
      ],
      'p1',
    );
    expect(units!.map((u) => u.kind)).toEqual([undefined, undefined, 'axis-trap']);
    expect(units!.map((u) => u.subject)).toEqual(['生物', '物理', '地学']);
  });

  it('科目ごとの問い文（化学は方向で変わる）', () => {
    expect(smallUnitQuestion({ subject: '化学', kind: 'reaction' }, 'forward')).toBe('この条件で何ができる？');
    expect(smallUnitQuestion({ subject: '化学', kind: 'reaction' }, 'reverse')).toBe('これを作るには何を加える？');
    expect(smallUnitQuestion({ subject: '化学', kind: 'calculation' })).toBe('量・単位・限界はどこで決まる？');
    expect(smallUnitQuestion({ subject: '生物', kind: 'experiment' })).toBe('対照と比べて何が違い、なぜ？');
    expect(smallUnitQuestion({ subject: '生物', kind: 'discourse' })).toBe('論述に入れるキーワードは？');
    expect(smallUnitQuestion({ subject: '物理', kind: 'modeling' })).toBe('最初に何を置き、どの向きに取る？');
    expect(smallUnitQuestion({ subject: '物理', kind: 'law-condition' })).toBe('この法則が使える条件は？崩れるのはいつ？');
    expect(smallUnitQuestion({ subject: '地学', kind: 'reading-start' })).toBe('どこから読む？');
    expect(smallUnitQuestion({ subject: '地学', kind: 'axis-trap' })).toBe('軸・凡例の罠はどこ？');
  });

  it('作成・種類変更で科目と種類が付き、種類なしに戻せる', () => {
    const unit = createSmallUnit('p1', '問い', '答え', '', undefined, undefined, { subject: '生物', kind: 'experiment' });
    expect(unit.subject).toBe('生物');
    expect(unit.kind).toBe('experiment');
    const cleared = setSmallUnitKind([unit], unit.id, undefined, '生物');
    expect(cleared[0].kind).toBeUndefined();
    expect(cleared[0].subject).toBe('生物');
  });

  it('親の科目は subjectPayload → 分野タグの順で引く', () => {
    expect(problemSubject({ field: '["化学・反応と計算"]' })).toBe('化学');
    expect(problemSubject({ field: '["化学"]', subjectPayload: { subject: '生物', part: '葉緑体' } })).toBe('生物');
    expect(problemSubject({ field: '["その他"]' })).toBeUndefined();
  });
});

describe('biology experiment payload', () => {
  it('対照との差・論述キーワードが裏に残り、表示に出る', () => {
    const payload = sanitizeSubjectPayload({
      subject: '生物',
      control: '酵素なし',
      difference: '気泡が増えた',
      discourseKeywords: '基質濃度・飽和',
      unknown: '落とす',
    });
    expect(payload).toEqual({
      subject: '生物',
      control: '酵素なし',
      difference: '気泡が増えた',
      discourseKeywords: '基質濃度・飽和',
    });
    expect(subjectPayloadEntries(payload).map((e) => e.label)).toEqual(['対照', '対照との差', '論述キーワード']);
  });
});

describe('answer figure (正解図)', () => {
  const fig = { name: 'a.jpg', mimeType: 'image/jpeg', data: 'data:image/jpeg;base64,AAAA' };

  it('壊れた図は落とし、null（消去）は通す', () => {
    expect(sanitizeAnswerFigureFile(fig)).toEqual(fig);
    expect(sanitizeAnswerFigureFile({ data: 'not-an-image' })).toBeUndefined();
    expect(sanitizeAnswerFigureFile(null)).toBeNull();
    expect(sanitizeAnswerFigureFile(undefined)).toBeUndefined();
  });

  it('合体は新しい方が勝ち、消去が古い図を復活させない', () => {
    const withFig = { answerFigureFile: fig, answerFigureUpdatedAt: '2026-12-30T00:00:00.000Z' };
    const deleted = { answerFigureFile: null, answerFigureUpdatedAt: '2026-12-30T01:00:00.000Z' };
    expect(mergeProblemAnswerFigure(withFig, deleted).answerFigureFile).toBeNull();
    expect(mergeProblemAnswerFigure(deleted, withFig).answerFigureFile).toBeNull();
    // 時刻なし旧データ同士は図がある方を残す
    expect(mergeProblemAnswerFigure({}, { answerFigureFile: fig }).answerFigureFile).toEqual(fig);
    expect(mergeProblemAnswerFigure({}, {}).answerFigureFile).toBeUndefined();
  });
});
