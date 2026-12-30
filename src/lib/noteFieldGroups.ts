import type { CrossProblemNote } from '../types';

/**
 * 経験則ノート一覧の「分野グループ」（v205〜）。
 *
 * ノートを探すときの軸は分野（確率／微積・極限／…）。分野に属さない
 * 手順・チェック系の横断ノートは「共通」に束ねる。
 * 1ノート = 1グループ。明示指定（note.fieldGroup）があればそれを使い、
 * 無ければタイトルの言葉からの自動判定で補う（自動判定は表示上の既定値で、
 * 編集画面で明示指定に変えられる）。分類タグ（categories/category）は
 * v317 で廃止し、判定には使わない（データ自体は残す）。
 */
export const NOTE_FIELD_GROUPS = [
  '確率',
  '微積・極限',
  '数列',
  'ベクトル',
  '軌跡・領域',
  '複素数平面',
  '整数',
  '図形・その他',
  '定石',
  '共通',
] as const;

export type NoteFieldGroup = (typeof NOTE_FIELD_GROUPS)[number];

export const DEFAULT_NOTE_FIELD_GROUP: NoteFieldGroup = '共通';

export function isNoteFieldGroup(value: unknown): value is NoteFieldGroup {
  return typeof value === 'string' && (NOTE_FIELD_GROUPS as readonly string[]).includes(value);
}

/**
 * タイトルからの自動判定ルール（上から順に最初に当たったもの）。
 * あくまで初期割り当て用で、実態と違うものは編集画面で直す前提。
 */
const TITLE_RULES: Array<{ keywords: string[]; group: NoteFieldGroup }> = [
  // 定石一覧は分野名を含んでも定石フォルダへ（2026-12-18 本人決定）
  { keywords: ['定石一覧'], group: '定石' },
  // 偏角・共役など複素数平面の言葉は「絶対値」（微積・極限）より先に拾う（2026-12-19 本人指摘）
  {
    keywords: ['複素数', '偏角', '共役', 'ド・モアブル', 'n乗根', '回転・相似', '実数条件'],
    group: '複素数平面',
  },
  {
    keywords: ['ベクトル', '空間', '内積', '共線', '共面', '垂線'],
    group: 'ベクトル',
  },
  { keywords: ['軌跡', '領域'], group: '軌跡・領域' },
  { keywords: ['確率', '期待値', '二項定理'], group: '確率' },
  { keywords: ['数列'], group: '数列' },
  { keywords: ['整数', '格子点'], group: '整数' },
  {
    keywords: [
      '微積', '積分', '極限', 'はさみうち', '不等式評価', '接線', '平均値の定理',
      '単調性', '絶対値', '最大・最小', '解の配置', '解と係数', '係数比較', 'パラメータ',
    ],
    group: '微積・極限',
  },
  { keywords: ['2次曲線', 'なす角', 'アポロニウス', '三角関数'], group: '図形・その他' },
];

export function autoNoteFieldGroup(note: Pick<CrossProblemNote, 'title'>): NoteFieldGroup {
  const title = String(note.title || '');
  for (const rule of TITLE_RULES) {
    if (rule.keywords.some((k) => title.includes(k))) return rule.group;
  }
  return DEFAULT_NOTE_FIELD_GROUP;
}

/** ノートの実効グループ（明示指定 > 自動判定） */
export function resolveNoteFieldGroup(note: Pick<CrossProblemNote, 'title' | 'fieldGroup'>): NoteFieldGroup {
  if (isNoteFieldGroup(note.fieldGroup)) return note.fieldGroup;
  return autoNoteFieldGroup(note);
}

/** 一覧表示用にグループ化する（グループ順は NOTE_FIELD_GROUPS の並び、空グループは出さない） */
export function groupNotesByFieldGroup<T extends Pick<CrossProblemNote, 'title' | 'fieldGroup'>>(
  notes: T[],
): Array<{ group: NoteFieldGroup; notes: T[] }> {
  const byGroup = new Map<NoteFieldGroup, T[]>();
  for (const note of notes) {
    const group = resolveNoteFieldGroup(note);
    const bucket = byGroup.get(group);
    if (bucket) bucket.push(note);
    else byGroup.set(group, [note]);
  }
  return NOTE_FIELD_GROUPS.filter((g) => byGroup.has(g)).map((group) => ({
    group,
    notes: byGroup.get(group) as T[],
  }));
}

/**
 * 承認済みフォルダ分類の一回限りの移行（2026-12-17 本人承認「この分類で入れて」）。
 * 経験則ノート60件のタイトル→所属グループ対応表。fieldGroup 未設定の
 * ノートにだけ明示指定として書き込み、通常の保存・同期で伝播させる。
 * 既に fieldGroup があるノートとマイルール（isPinned）は触らない。
 * 対応表に無いタイトルも触らない（自動判定のまま）。
 */
const APPROVED_FIELD_GROUP_BY_TITLE: Record<string, NoteFieldGroup> = {
  // ベクトル
  'ベクトル': 'ベクトル',
  '北大のベクトル': 'ベクトル',
  '北大のベクトル（分析）': 'ベクトル',
  // 図形・その他
  '2次曲線': '図形・その他',
  'アポロニウスの円': '図形・その他',
  'なす角': '図形・その他',
  '北大の図形': '図形・その他',
  '北大の図形（分析）': '図形・その他',
  // 確率
  '確率': '確率',
  '期待値': '確率',
  '二項定理': '確率',
  '北大の確率': '確率',
  '北大の確率（分析）': '確率',
  '数え上げの詰め': '確率',
  '最大・最小の数え方（固定と累積）': '確率',
  // 軌跡・領域
  '軌跡・領域': '軌跡・領域',
  '北大の軌跡・領域': '軌跡・領域',
  '北大の軌跡・領域（分析）': '軌跡・領域',
  '軌跡の同値性（逆の確認・除外点）': '軌跡・領域',
  // 数列
  '数列・極限': '数列',
  '北大の数列': '数列',
  '北大の数列（分析）': '数列',
  '数学的帰納法': '数列',
  '漸化式の型判定': '数列',
  // 整数
  '整数': '整数',
  '格子点の数え方': '整数',
  // 微積・極限
  '微積分': '微積・極限',
  '接線': '微積・極限',
  '積分で評価する': '微積・極限',
  '絶対値': '微積・極限',
  '不動点・単調性': '微積・極限',
  '平均値の定理': '微積・極限',
  '北大の微積・極限': '微積・極限',
  '北大の微積・極限（分析）': '微積・極限',
  '不等式評価・はさみうち': '微積・極限',
  '部分積分・置換積分の変形': '微積・極限',
  '増減表の書き方と極値判定の詰め': '微積・極限',
  '微分できない点は定義式に戻る': '微積・極限',
  '面積・体積の立式（回転体・断面の切り方）': '微積・極限',
  // 複素数平面
  '複素数平面': '複素数平面',
  '北大の複素数平面': '複素数平面',
  '北大の複素数平面（分析）': '複素数平面',
  // 共通
  '背理法': '共通',
  '存在を示す': '共通',
  '式変形の同値チェック': '共通',
  '対称性の使い方': '共通',
  '場合分けの軸の決め方': '共通',
  '境界と等号の確認': '共通',
  '小問のつながりの見極め（使う／使わない）': '共通',
  '条件の翻訳カタログ（言葉→式）': '共通',
  '答案の書き方（根拠の1文・断り書きの型）': '共通',
  '北大のその他': '共通',
  '北大のその他（分析）': '共通',
  '特殊化・実験の仕方（小さいnで予想を立てる）': '共通',
  // 2026-12-17 本人承認「境界の6件を共通へ移して」で微積・極限から移動
  '解の配置': '共通',
  '解と係数の関係': '共通',
  'パラメータについて解く': '共通',
  'パラメータ消去・逆像法': '共通',
  '係数比較': '共通',
  '最大・最小への帰着': '共通',
  // 2026-12-18 追加の細かいテーマ10件（2026-12-19 本人指摘「偏角が微積とかのとこに入ってた」）。
  // 取り込み時に所属グループが付かず、タイトル自動判定で8件が違うフォルダに入っていた。
  '内積の翻訳': 'ベクトル',
  '位置ベクトルの原点の選び方': 'ベクトル',
  '共線・共面条件の使い方': 'ベクトル',
  '空間図形の断面の切り方': 'ベクトル',
  '垂線・最短距離の立式': 'ベクトル',
  '回転・相似の翻訳': '複素数平面',
  '絶対値と偏角の読み替え': '複素数平面',
  // タイトルは「軌跡」だが中身は複素数の絶対値・実数条件の読み替え
  '軌跡の読み替え（円・直線になる形）': '複素数平面',
  '共役と実数条件': '複素数平面',
  'ド・モアブルとn乗根の扱い': '複素数平面',
};

/**
 * v318 の移行で「微積・極限」と明示指定済みになっているため、
 * 設定済みでも「共通」へ上書きする6件（2026-12-17 本人承認）。
 * 既に「共通」なら何もしない（冪等）。本人が手で別のグループへ
 * 移した場合はその指定を尊重し、上書きしない。
 */
const FORCE_COMMON_TITLES = new Set([
  '解の配置',
  '解と係数の関係',
  'パラメータについて解く',
  'パラメータ消去・逆像法',
  '係数比較',
  '最大・最小への帰着',
]);

/**
 * 対応表にある未設定ノートへ fieldGroup を書き込む。冪等。
 * 変更があった時だけ新しい配列を返し、無ければ元の配列をそのまま返す。
 */
export function applyApprovedNoteFieldGroups<T extends Pick<CrossProblemNote, 'title' | 'fieldGroup' | 'isPinned'>>(
  notes: T[],
): { notes: T[]; changed: boolean } {
  let changed = false;
  const next = notes.map((note) => {
    if (note.isPinned) return note;
    const title = String(note.title || '');
    // 境界の6件は、v318で付いた「微積・極限」の明示指定を「共通」へ上書きする
    if (FORCE_COMMON_TITLES.has(title)) {
      if (note.fieldGroup === '共通') return note;
      if (isNoteFieldGroup(note.fieldGroup) && note.fieldGroup !== '微積・極限') return note;
      changed = true;
      return { ...note, fieldGroup: '共通' as NoteFieldGroup };
    }
    if (isNoteFieldGroup(note.fieldGroup)) return note;
    const group = APPROVED_FIELD_GROUP_BY_TITLE[title];
    if (!group) return note;
    changed = true;
    return { ...note, fieldGroup: group };
  });
  return changed ? { notes: next, changed } : { notes, changed };
}
