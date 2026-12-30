import { useState } from 'react';
import { ChevronDown, ChevronRight, ChevronUp, Inbox, Trash2 } from 'lucide-react';
import { RenderMarkdown } from '../lib/math';
import { sortReservationItems, type ExerciseReservationItem } from '../lib/exerciseReservations';

interface ReservationBoxProps {
  /** 見出し（例：メモ演習の予約ボックス） */
  title: string;
  accent: 'sky' | 'rose' | 'violet';
  /** 取りに行くボタンの文言（既定「セットに入れる」） */
  takeLabel?: string;
  items: ExerciseReservationItem[];
  titleFor: (problemId: string) => string;
  /** 問題文（行をタップした時にその場で広げて見せる。v159） */
  statementFor: (problemId: string) => string | undefined;
  /** セットに入れられる状態か（確定後・満杯などは親が判定する） */
  canTake: boolean;
  /** 入れられない理由（ボタン下に小さく出す。任意） */
  takeNote?: string | null;
  onTake: (item: ExerciseReservationItem) => void;
  onRemove: (itemId: string) => void;
  /** 押した順番で優先順位を確定する（v334）。無い画面では順位付けを出さない */
  onSetPriorities?: (orderedItemIds: string[]) => void;
  testidPrefix: string;
}

/**
 * 演習の予約ボックス（2026-11-28 ユーザー設計・v140）。
 * 「次にどうする？」で予約した問題が置かれる場所。予約は演習へ
 * 勝手には入らず、本人がここで「セットに入れる」を押した時だけ
 * 今のセットに入り、ボックスからは消える（消化）。
 * 抽選は予約と無関係にいつも通り回せる。
 */
export default function ReservationBox({
  title,
  accent,
  takeLabel = 'セットに入れる',
  items,
  titleFor,
  statementFor,
  canTake,
  takeNote,
  onTake,
  onRemove,
  onSetPriorities,
  testidPrefix,
}: ReservationBoxProps) {
  // 問題文を広げている予約（1件だけ。別の行を開くと前のは閉じる。v159）
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // 最初の3問だけ見せて、残りは開いた時だけ出す（v310）。開閉は保存しない
  const [showAll, setShowAll] = useState(false);
  // 順位付けモード（v334・本人決定「順位は押す順番で決めたい」）。
  // 押した順に1,2,3…が付き、もう一度押すと外れて後ろが詰まる。
  const [ranking, setRanking] = useState(false);
  const [draftOrder, setDraftOrder] = useState<string[]>([]);
  const sortedItems = sortReservationItems(items);
  const visibleItems = ranking || showAll ? sortedItems : sortedItems.slice(0, 3);
  const startRanking = () => {
    setDraftOrder(
      sortedItems
        .filter((it) => typeof it.priority === 'number' && it.priority >= 1)
        .map((it) => it.id)
    );
    setExpandedId(null);
    setShowAll(true);
    setRanking(true);
  };
  const toggleRank = (itemId: string) => {
    setDraftOrder((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  };
  const confirmRanking = () => {
    onSetPriorities?.(draftOrder);
    setRanking(false);
    setShowAll(false);
  };
  const hiddenCount = sortedItems.length - visibleItems.length;
  const borderClass = accent === 'rose' ? 'border-rose-200' : accent === 'violet' ? 'border-violet-200' : 'border-sky-200';
  const iconClass = accent === 'rose' ? 'text-rose-600' : accent === 'violet' ? 'text-violet-600' : 'text-sky-600';
  const takeBtnClass =
    accent === 'rose'
      ? 'bg-rose-600 hover:bg-rose-700'
      : accent === 'violet'
        ? 'bg-violet-600 hover:bg-violet-700'
        : 'bg-sky-600 hover:bg-sky-700';
  return (
    <div
      className={`bg-white rounded-xl border ${borderClass} shadow-2xs p-4 space-y-2.5`}
      data-testid={`${testidPrefix}-box`}
    >
      <div className="flex items-center gap-2 flex-wrap">
        <h3 className="flex items-center gap-1.5 font-extrabold text-slate-900 text-sm">
          <Inbox className={`w-4.5 h-4.5 ${iconClass}`} />
          {title}
        </h3>
        <span className="text-[10px] font-black text-slate-500" data-testid={`${testidPrefix}-count`}>
          {items.length}問
        </span>
        <span className="text-[10px] font-bold text-slate-500">
          予約は勝手には入りません。やりたい時に取りに行く場所です
        </span>
        {onSetPriorities && items.length > 1 && !ranking && (
          <button
            type="button"
            onClick={startRanking}
            className="ml-auto px-3 py-1.5 min-h-[44px] rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-black cursor-pointer active:scale-95"
            data-testid={`${testidPrefix}-rank-start`}
          >
            順位を付ける
          </button>
        )}
      </div>
      {ranking && (
        <div
          className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2.5 space-y-2"
          data-testid={`${testidPrefix}-rank-bar`}
        >
          <p className="text-xs font-bold text-amber-900 leading-relaxed">
            優先したい順に問題をタップしてください。押した順に1、2、3…と番号が付きます。もう一度タップで外れます。番号の付いていない問題は後ろに残ります。
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={confirmRanking}
              className="px-4 py-2 min-h-[44px] rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer active:scale-95"
              data-testid={`${testidPrefix}-rank-confirm`}
            >
              確定（{draftOrder.length}問に順位）
            </button>
            <button
              type="button"
              onClick={() => { setRanking(false); setShowAll(false); }}
              className="px-4 py-2 min-h-[44px] rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-black cursor-pointer active:scale-95"
              data-testid={`${testidPrefix}-rank-cancel`}
            >
              やめる
            </button>
          </div>
        </div>
      )}
      {items.length === 0 ? (
        <p className="text-xs text-slate-500 leading-relaxed">
          まだ何も入っていません。問題を開いた所で「次にどうする」を押すと、ここへ予約できます。
        </p>
      ) : (
        <div className="space-y-2">
          {visibleItems.map((it) => {
            const isOpen = !ranking && expandedId === it.id;
            const statement = statementFor(it.problemId);
            const draftRank = ranking ? draftOrder.indexOf(it.id) + 1 : 0;
            const savedRank =
              typeof it.priority === 'number' && it.priority >= 1 ? it.priority : 0;
            return (
            <div
              key={it.id}
              className="rounded-lg border border-slate-200"
              data-testid={`${testidPrefix}-item-${it.id}`}
            >
              <div className="flex items-center gap-2 flex-wrap px-3 py-2">
                {ranking ? (
                  <span
                    className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-base font-black ${
                      draftRank > 0
                        ? 'bg-amber-500 text-white'
                        : 'bg-slate-100 text-slate-300 border border-dashed border-slate-300'
                    }`}
                    data-testid={`${testidPrefix}-rank-badge-${it.id}`}
                  >
                    {draftRank > 0 ? draftRank : '・'}
                  </span>
                ) : savedRank > 0 ? (
                  <span
                    className="w-7 h-7 shrink-0 rounded-full bg-amber-500 text-white flex items-center justify-center text-sm font-black"
                    data-testid={`${testidPrefix}-rank-badge-${it.id}`}
                    title={`優先順位 ${savedRank}位`}
                  >
                    {savedRank}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() =>
                    ranking ? toggleRank(it.id) : setExpandedId(isOpen ? null : it.id)
                  }
                  className="flex-1 min-w-0 min-h-[44px] flex items-center gap-1 text-left cursor-pointer"
                  data-testid={`${testidPrefix}-toggle-${it.id}`}
                  aria-expanded={isOpen}
                  title={ranking ? 'タップで順位を付ける／外す' : 'タップで問題文を表示'}
                  data-testid-rank={ranking ? `${testidPrefix}-rank-toggle-${it.id}` : undefined}
                >
                  {ranking ? null : isOpen ? (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                  <span className="flex-1 min-w-0 text-sm font-bold text-slate-800 truncate">
                    {titleFor(it.problemId)}
                  </span>
                </button>
                {!ranking && (
                <span className="text-[10px] font-bold text-slate-500">
                  {new Date(it.createdAt).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })}に予約
                </span>
                )}
                {!ranking && (
                <>
                <button
                  type="button"
                  onClick={() => onTake(it)}
                  disabled={!canTake}
                  className={`px-3 py-1.5 min-h-[44px] rounded-lg text-white text-[11px] font-black cursor-pointer active:scale-95 disabled:opacity-40 disabled:cursor-default ${takeBtnClass}`}
                  data-testid={`${testidPrefix}-take-${it.id}`}
                >
                  {takeLabel}
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(it.id)}
                  className="px-2.5 py-1.5 min-h-[44px] rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-300 text-[11px] font-bold cursor-pointer active:scale-95 flex items-center gap-1"
                  data-testid={`${testidPrefix}-remove-${it.id}`}
                  title="予約ボックスから外す"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  外す
                </button>
                </>
                )}
              </div>
              {isOpen && (
                <div
                  className="border-t border-slate-100 px-3 py-2.5"
                  data-testid={`${testidPrefix}-statement-${it.id}`}
                >
                  <p className="text-[10px] font-black text-slate-500 mb-1">問題文</p>
                  {statement ? (
                    <div className="text-sm text-slate-700 leading-relaxed">
                      <RenderMarkdown text={statement} />
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">問題文が登録されていません</p>
                  )}
                </div>
              )}
            </div>
            );
          })}
          {!ranking && items.length > 3 && (
            <button
              type="button"
              onClick={() => {
                if (showAll) {
                  // 畳んだ時に、隠れる行の問題文が開いたまま残らないようにする
                  setExpandedId((prev) =>
                    prev && sortedItems.slice(0, 3).some((it) => it.id === prev) ? prev : null
                  );
                }
                setShowAll((prev) => !prev);
              }}
              aria-expanded={showAll}
              data-testid={`${testidPrefix}-show-all`}
              className="w-full min-h-[44px] flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-black cursor-pointer active:scale-[0.99]"
            >
              {showAll ? (
                <>
                  閉じる
                  <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  残り{hiddenCount}問を見る
                  <ChevronDown className="w-4 h-4" />
                </>
              )}
            </button>
          )}
          {takeNote && <p className="text-[11px] font-bold text-amber-600">{takeNote}</p>}
        </div>
      )}
    </div>
  );
}
