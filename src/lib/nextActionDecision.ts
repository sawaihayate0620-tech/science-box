/** 「次にどうする？」で決めた行き先（v256〜。ボタンの表示用） */
export interface NextActionDecision {
  /** メモ演習の予約ボックスに入っている */
  memo: boolean;
  /** 本番セット（実戦演習）の予約ボックスに入っている */
  exam: boolean;
  /** 単問演習の予約ボックスに入っている */
  single: boolean;
  /** 復習ボックス（自分の復習リスト）に入っている */
  review: boolean;
}

export type NextActionDecisionMap = Map<string, NextActionDecision>;

/** 決めた行き先の短い名前（ボタンの文言用） */
export function nextActionDecisionParts(decision: NextActionDecision | undefined): string[] {
  if (!decision) return [];
  const parts: string[] = [];
  if (decision.memo) parts.push('設計図演習');
  if (decision.exam) parts.push('本番セット');
  if (decision.single) parts.push('1問演習');
  // 復習リスト入りは出さない（v259。本人の言葉: 復習リストに入ってるのは
  // 知ってるから表示しなくていい。演習に入れたかどうか・どの演習かだけ出す）
  return parts;
}

/**
 * 「次にどうする」ボタンの文言。
 * 決めていない問題は従来通り、決めた問題は中身まで分かる形にする。
 */
export function nextActionButtonLabel(decision: NextActionDecision | undefined): string {
  const parts = nextActionDecisionParts(decision);
  if (parts.length === 0) return '次にどうする';
  return `決めた：${parts.join('・')}`;
}
