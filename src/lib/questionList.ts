import type { SideMemo } from './sideMemos';
import type { ChatMessage } from '../types';

/**
 * 質問の横一覧（v253〜）。
 * 付箋メモ（Museに聞く・後で見てもらう）と、解説の下に保存された
 * 外部AIとの質疑応答（今聞く）を、1つの一覧に並べるための整形。
 * 既存の記録はそのまま使い、保存形式は変えない。
 */
export type QuestionListItem =
  | { kind: 'muse'; id: string; createdAt: string; memo: SideMemo }
  | {
      kind: 'external';
      id: string;
      createdAt: string;
      question: string;
      answer: string;
      aiModelName?: string;
    };

/** 外部AIの質疑応答を「質問＋答え」の組にまとめる（答えが無い質問も残す） */
export function pairExternalExchanges(chatHistory: ChatMessage[]): QuestionListItem[] {
  const items: QuestionListItem[] = [];
  let pending: ChatMessage | null = null;
  const flush = (answer: ChatMessage | null) => {
    if (!pending) return;
    items.push({
      kind: 'external',
      id: pending.id,
      createdAt: pending.timestamp || '',
      question: pending.text || '',
      answer: answer?.text || '',
      ...(answer?.aiModelName || pending.aiModelName
        ? { aiModelName: answer?.aiModelName || pending.aiModelName }
        : {}),
    });
    pending = null;
  };
  for (const msg of chatHistory || []) {
    if (msg.role === 'user') {
      flush(null);
      pending = msg;
    } else if (msg.role === 'model') {
      if (pending) flush(msg);
      else {
        // 質問が無い答えだけの記録も落とさない
        items.push({
          kind: 'external',
          id: msg.id,
          createdAt: msg.timestamp || '',
          question: '',
          answer: msg.text || '',
          ...(msg.aiModelName ? { aiModelName: msg.aiModelName } : {}),
        });
      }
    }
  }
  flush(null);
  return items;
}

/** 付箋メモと外部AI質疑応答を新しい順に混ぜる */
export function buildQuestionListItems(
  memos: SideMemo[],
  chatHistory: ChatMessage[]
): QuestionListItem[] {
  const museItems: QuestionListItem[] = (memos || []).map((memo) => ({
    kind: 'muse',
    id: memo.id,
    createdAt: memo.createdAt || '',
    memo,
  }));
  return [...museItems, ...pairExternalExchanges(chatHistory)].sort((a, b) =>
    a.createdAt > b.createdAt ? -1 : a.createdAt < b.createdAt ? 1 : 0
  );
}
