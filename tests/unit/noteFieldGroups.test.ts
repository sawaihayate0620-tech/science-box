import { describe, it, expect } from 'vitest';
import {
  NOTE_FIELD_GROUPS,
  autoNoteFieldGroup,
  resolveNoteFieldGroup,
  groupNotesByFieldGroup,
  applyApprovedNoteFieldGroups,
} from '../../src/lib/noteFieldGroups';

const note = (partial: Record<string, unknown>) =>
  ({ title: '', content: '', relatedProblemIds: [], createdAt: '', updatedAt: '', ...partial }) as never;

describe('autoNoteFieldGroup（理科版）', () => {
  it('タイトルの科目キーワードで判定する', () => {
    expect(autoNoteFieldGroup(note({ title: '北大の化学' }))).toBe('化学');
    expect(autoNoteFieldGroup(note({ title: '反応式と物質量' }))).toBe('化学');
    expect(autoNoteFieldGroup(note({ title: '系統分離の試薬' }))).toBe('化学');
    expect(autoNoteFieldGroup(note({ title: '北大の生物' }))).toBe('生物');
    expect(autoNoteFieldGroup(note({ title: '対照実験の変数表' }))).toBe('生物');
    expect(autoNoteFieldGroup(note({ title: '北大の物理' }))).toBe('物理');
    expect(autoNoteFieldGroup(note({ title: '運動方程式の立て方' }))).toBe('物理');
    expect(autoNoteFieldGroup(note({ title: '北大の地学' }))).toBe('地学');
    expect(autoNoteFieldGroup(note({ title: '走時曲線の読み始め' }))).toBe('地学');
  });

  it('細かいテーマの言葉でも判定する', () => {
    expect(autoNoteFieldGroup(note({ title: '構造決定と異性体' }))).toBe('化学');
    expect(autoNoteFieldGroup(note({ title: '代謝の経路で止まる所' }))).toBe('生物');
    expect(autoNoteFieldGroup(note({ title: '回路とコンデンサー' }))).toBe('物理');
    expect(autoNoteFieldGroup(note({ title: 'H-R図と恒星' }))).toBe('地学');
    expect(autoNoteFieldGroup(note({ title: '天気図の前線' }))).toBe('地学');
  });

  it('科目に属さない横断ノートは共通に落ちる', () => {
    expect(autoNoteFieldGroup(note({ title: '条件の見落とし' }))).toBe('共通');
    expect(autoNoteFieldGroup(note({ title: '単位と有効数字の確認' }))).toBe('共通');
    expect(autoNoteFieldGroup(note({ title: '読み始めの決め方' }))).toBe('共通');
  });

  it('定石一覧は科目名を含んでも定石フォルダへ', () => {
    expect(autoNoteFieldGroup(note({ title: '化学 定石一覧' }))).toBe('定石');
    expect(autoNoteFieldGroup(note({ title: '生物 定石一覧' }))).toBe('定石');
    expect(autoNoteFieldGroup(note({ title: '定石一覧' }))).toBe('定石');
    expect(autoNoteFieldGroup(note({ title: '北大の化学' }))).toBe('化学');
    expect(autoNoteFieldGroup(note({ title: '定石' }))).toBe('共通');
  });

  it('分類タグは判定に使わない', () => {
    expect(autoNoteFieldGroup(note({ title: 'メモ', categories: ['化学'] }))).toBe('共通');
    expect(autoNoteFieldGroup(note({ title: 'メモ', categories: ['生物'] }))).toBe('共通');
  });
});

describe('resolveNoteFieldGroup（理科版）', () => {
  it('明示指定が自動判定より優先される', () => {
    expect(resolveNoteFieldGroup(note({ title: '北大の化学', fieldGroup: '共通' }))).toBe('共通');
    expect(resolveNoteFieldGroup(note({ title: 'メモ', fieldGroup: '生物' }))).toBe('生物');
    expect(resolveNoteFieldGroup(note({ title: '化学 定石一覧', fieldGroup: '化学' }))).toBe('化学');
    expect(resolveNoteFieldGroup(note({ title: 'メモ', fieldGroup: '定石' }))).toBe('定石');
  });

  it('旧数学の分野名など不正な明示指定は自動判定に落ちる', () => {
    expect(resolveNoteFieldGroup(note({ title: '北大の化学', fieldGroup: '確率' }))).toBe('化学');
    expect(resolveNoteFieldGroup(note({ title: 'メモ', fieldGroup: '存在しない' }))).toBe('共通');
  });
});

describe('groupNotesByFieldGroup（理科版）', () => {
  it('定義順（化学・生物・物理・地学・定石・共通）に並び、空グループは出ない', () => {
    const groups = groupNotesByFieldGroup([
      note({ title: '条件の見落とし' }),
      note({ title: '北大の化学' }),
      note({ title: '北大の生物' }),
      note({ title: '化学' }),
    ]);
    expect(groups.map((g) => g.group)).toEqual(['化学', '生物', '共通']);
    const withTeisei = groupNotesByFieldGroup([
      note({ title: '条件の見落とし' }),
      note({ title: '化学 定石一覧' }),
      note({ title: '北大の地学' }),
    ]);
    expect(withTeisei.map((g) => g.group)).toEqual(['地学', '定石', '共通']);
    expect(groups[0].notes).toHaveLength(2);
    expect(groups.every((g) => NOTE_FIELD_GROUPS.includes(g.group))).toBe(true);
  });

  it('空配列なら空', () => {
    expect(groupNotesByFieldGroup([])).toEqual([]);
  });
});

describe('applyApprovedNoteFieldGroups（理科版は移行対応表を持たない）', () => {
  it('未設定・設定済み・マイルールのどれも触らない', () => {
    const input = [
      note({ title: '北大の化学' }),
      note({ title: '対照実験の変数表', fieldGroup: '共通' }),
      note({ title: '化学', isPinned: true }),
    ];
    const { notes, changed } = applyApprovedNoteFieldGroups(input);
    expect(changed).toBe(false);
    expect(notes).toBe(input);
  });

  it('冪等: 何回適用しても変更なし', () => {
    const first = applyApprovedNoteFieldGroups([note({ title: '走時曲線の読み始め' })]);
    const second = applyApprovedNoteFieldGroups(first.notes);
    expect(first.changed).toBe(false);
    expect(second.changed).toBe(false);
    expect(second.notes).toBe(first.notes);
  });
});
