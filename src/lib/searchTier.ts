/**
 * 検索の当たり具合（段）の共通ロジック。
 * 問題解説の左リスト（ProblemList）と問題一覧（ProblemCatalogTab）で
 * 同じ段付け・同じ並び順を使うために切り出したもの（v245）。
 *
 * 段: 1 = そのまま一致 / 2 = 略称・「する」落としで一致 /
 *     3 = 2文字の片の近い一致 / 4 = MiniSearch 補助のみ
 *     （4 は miniSearchIndex の mergeSupplementIntoTierMap が付ける）
 */

// Helper: Fast Normalize string
export function normalizeSearchText(str?: string | null): string {
  if (!str) return '';
  return str.normalize('NFKC').toLowerCase();
}

// 大学名の略称と正式名の対応表（検索語を広げるため）
// 「北大」で探しても「北海道大学」と書かれた問題に当たるようにする
const UNIVERSITY_ALIAS_PAIRS: [string, string][] = [
  ['北大', '北海道大学'],
  ['東大', '東京大学'],
  ['京大', '京都大学'],
  ['阪大', '大阪大学'],
  ['名大', '名古屋大学'],
  ['東北大', '東北大学'],
  ['九大', '九州大学'],
  ['神大', '神戸大学'],
  ['広大', '広島大学'],
  ['岡大', '岡山大学'],
  ['一橋', '一橋大学'],
  ['東工大', '東京工業大学'],
  ['早稲田', '早稲田大学'],
  ['慶應', '慶應義塾大学'],
  ['慶応', '慶應義塾大学'],
];

const UNIVERSITY_ALIASES = new Map<string, string[]>();
for (const [a, b] of UNIVERSITY_ALIAS_PAIRS) {
  const na = normalizeSearchText(a);
  const nb = normalizeSearchText(b);
  UNIVERSITY_ALIASES.set(na, [...(UNIVERSITY_ALIASES.get(na) || []), nb]);
  UNIVERSITY_ALIASES.set(nb, [...(UNIVERSITY_ALIASES.get(nb) || []), na]);
}

// 意味を持たない文字（「する」や助詞など）を落とした形にする
// 「通過する領域」→「通過領域」となり、間に入った言葉で切れなくなる
const LIGHT_CHARS_RE = /[するさされしすたてでのをにはがとへも\s、。・「」『』（）(){}:：;；!?！？]/g;

export function stripLightChars(str: string): string {
  return str.replace(LIGHT_CHARS_RE, '');
}

// 検索語を2文字ずつの片に割り、本文の近くに片が集まっていれば「近い一致」とみなす
function bigramNearMatch(token: string, text: string): boolean {
  if (token.length < 4 || text.length < 2) return false;
  const grams: string[] = [];
  for (let i = 0; i + 2 <= token.length; i++) {
    const g = token.slice(i, i + 2);
    if (!grams.includes(g)) grams.push(g);
  }
  if (grams.length < 2) return false;
  const positions: number[] = [];
  for (const g of grams) {
    const idx = text.indexOf(g);
    if (idx >= 0) positions.push(idx);
  }
  const need = Math.max(2, Math.ceil(grams.length * 0.6));
  if (positions.length < need) return false;
  const span = Math.max(...positions) - Math.min(...positions);
  return span <= token.length * 3 + 8;
}

// 検索語1つが本文群にどう当たるか
// 1 = そのまま一致 / 2 = 略称・「する」落としで一致 / 3 = 2文字の片の近い一致 / 0 = 不一致
export function tokenMatchTier(
  token: string,
  normTexts: string[],
  strippedTexts: string[]
): 0 | 1 | 2 | 3 {
  if (!token) return 0;
  for (const t of normTexts) {
    if (t.includes(token)) return 1;
  }
  const variants = UNIVERSITY_ALIASES.get(token) || [];
  for (const v of variants) {
    for (const t of normTexts) {
      if (t.includes(v)) return 2;
    }
  }
  const strippedToken = stripLightChars(token);
  if (strippedToken.length >= 2) {
    for (const t of strippedTexts) {
      if (t.includes(strippedToken)) return 2;
    }
    for (const v of variants) {
      const sv = stripLightChars(v);
      if (sv.length >= 2) {
        for (const t of strippedTexts) {
          if (t.includes(sv)) return 2;
        }
      }
    }
  }
  if (token.length >= 4) {
    for (const t of normTexts) {
      if (bigramNearMatch(token, t)) return 3;
    }
    if (strippedToken.length >= 4) {
      for (const t of strippedTexts) {
        if (bigramNearMatch(strippedToken, t)) return 3;
      }
    }
  }
  return 0;
}

/**
 * 問題1件の段。全ての検索語が当たった時だけ、一番弱い当たりの段
 * （1〜3）を返す。当たらない語があれば 0。
 * normTexts は normalizeSearchText 済みの検索対象テキスト群。
 */
export function problemSearchTier(searchTokens: string[], normTexts: string[]): 0 | 1 | 2 | 3 {
  if (searchTokens.length === 0) return 0;
  const strippedTexts = normTexts.map(t => stripLightChars(t));
  let worst: 1 | 2 | 3 = 1;
  for (const token of searchTokens) {
    const tier = tokenMatchTier(token, normTexts, strippedTexts);
    if (tier === 0) return 0;
    if (tier > worst) worst = tier;
  }
  return worst;
}

/**
 * 検索中の並び順の比較。段が良い（小さい）方を前に置く。
 * 段が同じ・段が無い同士は 0 を返し、呼び出し側の従来の並び順に任せる。
 */
export function compareSearchTier(
  tierMap: Map<string, number>,
  aId: string,
  bId: string
): number {
  const tierA = tierMap.get(aId) ?? 99;
  const tierB = tierMap.get(bId) ?? 99;
  return tierA - tierB;
}
