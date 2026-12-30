import React, { createContext, useContext } from 'react';
import {
  nextActionButtonLabel,
  type NextActionDecisionMap,
} from '../lib/nextActionDecision';

/**
 * 「次にどうする？」で決めた行き先を全画面のボタンへ渡す（v256〜）。
 * ボタンは問題カード・復習リスト・保管庫・演習など多くの画面に散らばって
 * いるため、props の配線を増やさず context で配る。App が1か所で組み立てる。
 */
export const NextActionDecisionContext = createContext<NextActionDecisionMap>(new Map());

/** 「次にどうする」ボタンの文言。決めた問題は「決めた：メモ演習・本番セット」等（演習の予約だけ。復習リストは出さない） */
export function NextActionLabel({ problemId }: { problemId: string }) {
  const decisions = useContext(NextActionDecisionContext);
  return <>{nextActionButtonLabel(decisions.get(problemId))}</>;
}
