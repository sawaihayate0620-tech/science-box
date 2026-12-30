/**
 * 解説の取り込み箱カード（v238〜）。
 * ホームと問題一覧の両方に置く、取り込み承認の入口。
 * 状態は muse_patrol.json の explanationInbox 1つだけを見て描くので、
 * どちらで判断しても食い違わない。
 * - duplicate（重複で確認待ち）: 既存を上書き／別問題として追加／やめる（v279）
 * - error（形式が合わず取り込めない）: 理由を表示、やめるだけ
 * - pending（自動取り込み待ち）: 件数だけ知らせる
 * - applied（取り込み済み）: 直近分を問題への入口として出す
 */
import React from 'react';
import { BookOpenCheck, AlertTriangle, CopyCheck } from 'lucide-react';
import PixelIcon from './PixelIcon';
import {
  shouldShowAppliedExplanationNotice,
  type MuseExplanationInboxItem,
} from '../lib/musePatrol';

interface ExplanationInboxCardProps {
  items: MuseExplanationInboxItem[];
  /** 重複の確認待ちを「別問題として追加」と決めた時 */
  onApprove: (itemId: string) => void;
  /** 重複の確認待ちを「既存を上書き」と決めた時（v279） */
  onOverwrite: (itemId: string) => void;
  /** 重複の確認待ちをまとめて「既存を上書き」と決めた時（v354） */
  onOverwriteAll?: (itemIds: string[]) => void;
  /** 確認待ち・エラー分を「やめる」と決めた時 */
  onReject: (itemId: string) => void;
  /** 取り込み済みの問題を開く（任意） */
  onOpenProblem?: (problemId: string) => void;
  /** 取り込み済み分の既読時刻（v287〜。渡された時だけ既読で消える） */
  appliedSeenAt?: string;
  /** 取り込み済み分を既読にする（v287〜。確認待ちは残る） */
  onMarkAppliedSeen?: () => void;
}

export default function ExplanationInboxCard({
  items,
  onApprove,
  onOverwrite,
  onOverwriteAll,
  onReject,
  onOpenProblem,
  appliedSeenAt,
  onMarkAppliedSeen,
}: ExplanationInboxCardProps) {
  const waiting = (items || []).filter(
    (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
  );
  const needsDecision = waiting.filter((i) => i.status === 'duplicate' || i.status === 'error');
  const pendingCount = waiting.filter((i) => i.status === 'pending').length;
  const duplicateIds = waiting.filter((i) => i.status === 'duplicate').map((i) => i.id);
  const appliedAll = (items || []).filter((i) => i.status === 'applied');
  // 既読管理が渡されている時は、既読より新しい取り込みがある時だけ済み分を出す（v287〜）
  const showApplied =
    !onMarkAppliedSeen || shouldShowAppliedExplanationNotice(items, appliedSeenAt);
  const applied = showApplied ? appliedAll.slice(-3).reverse() : [];
  if (waiting.length === 0 && applied.length === 0) return null;

  return (
    <section
      aria-label="解説の取り込み箱"
      data-testid="explanation-inbox-card"
      className="w-full bg-white border border-orange-200 rounded-2xl px-5 py-4 shadow-2xs"
    >
      <div className="flex items-center gap-2 flex-wrap">
        <PixelIcon name="inbox" size={28} tile />
        <h3 className="text-base font-extrabold text-slate-800">
          {waiting.length > 0
            ? `解説が${waiting.length}問届きました`
            : `解説が${applied.length}問届きました`}
        </h3>
        {needsDecision.length > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-black">
            確認待ち{needsDecision.length}件
          </span>
        )}
        {onMarkAppliedSeen && applied.length > 0 && (
          <button
            type="button"
            data-testid="explanation-inbox-mark-seen"
            onClick={onMarkAppliedSeen}
            className="ml-auto min-h-[44px] px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-extrabold hover:bg-slate-100 transition-all active:scale-95 cursor-pointer"
          >
            既読にする
          </button>
        )}
      </div>

      {onOverwriteAll && duplicateIds.length >= 2 && (
        <button
          type="button"
          data-testid="explanation-inbox-overwrite-all"
          onClick={() => onOverwriteAll(duplicateIds)}
          className="mt-3 min-h-[44px] w-full px-4 py-2.5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-extrabold transition-all active:scale-95 cursor-pointer"
        >
          まとめて既存を上書き（{duplicateIds.length}件）
        </button>
      )}

      {pendingCount > 0 && (
        <p className="text-sm text-slate-500 mt-1">
          {pendingCount}問は自動で取り込みます。重なった分だけ、ここで確認をお願いします。
        </p>
      )}

      {needsDecision.length > 0 && (
        <ul className="mt-3 space-y-2.5">
          {needsDecision.map((item) => (
            <li
              key={item.id}
              data-testid="explanation-inbox-item"
              data-status={item.status}
              className="border border-slate-200 rounded-xl px-4 py-3 bg-slate-50/60"
            >
              <p className="text-sm font-extrabold text-slate-800 break-words">
                {item.title || '（無題の解説）'}
                {item.source ? (
                  <span className="ml-2 text-xs font-bold text-slate-500">{item.source}</span>
                ) : null}
              </p>
              {item.status === 'duplicate' && (
                <p className="flex items-start gap-1.5 text-sm text-amber-800 mt-1">
                  <CopyCheck className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    同じ問題文の問題「{item.duplicateTitle || '既存の問題'}」が既にあります。
                    どうしますか？上書きしても、記録・メモ・印はそのまま残ります。タイトルも元のままです。
                  </span>
                </p>
              )}
              {item.status === 'error' && (
                <p className="flex items-start gap-1.5 text-sm text-rose-700 mt-1">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{item.errorReason || '形式が合わず取り込めませんでした'}</span>
                </p>
              )}
              <div className="flex flex-wrap gap-2 mt-2.5">
                {item.status === 'duplicate' && (
                  <>
                    <button
                      type="button"
                      data-testid="explanation-inbox-overwrite"
                      onClick={() => onOverwrite(item.id)}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg bg-orange-700 hover:bg-orange-800 text-white text-sm font-extrabold transition-all active:scale-95 cursor-pointer"
                    >
                      既存を上書き
                    </button>
                    <button
                      type="button"
                      data-testid="explanation-inbox-approve"
                      onClick={() => onApprove(item.id)}
                      className="min-h-[44px] px-3.5 py-2 rounded-lg bg-white border border-orange-300 text-orange-700 text-sm font-extrabold hover:bg-orange-50 transition-all active:scale-95 cursor-pointer"
                    >
                      別問題として追加
                    </button>
                  </>
                )}
                <button
                  type="button"
                  data-testid="explanation-inbox-reject"
                  onClick={() => onReject(item.id)}
                  className="min-h-[44px] px-3.5 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-sm font-extrabold hover:bg-slate-100 transition-all active:scale-95 cursor-pointer"
                >
                  やめる
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {applied.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {applied.map((item) => (
            <li key={item.id} className="flex items-center gap-2 text-sm">
              <BookOpenCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-slate-600">取り込み済み：</span>
              {onOpenProblem && item.appliedProblemId ? (
                <button
                  type="button"
                  data-testid="explanation-inbox-applied-open"
                  onClick={() => onOpenProblem(item.appliedProblemId as string)}
                  className="font-bold text-indigo-700 hover:underline text-left break-words cursor-pointer"
                >
                  {item.title || '（無題の解説）'}
                </button>
              ) : (
                <span className="font-bold text-slate-700 break-words">
                  {item.title || '（無題の解説）'}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
