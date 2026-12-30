import type {
  MusePatrolRecommendation,
  RecommendationDoneInfo,
} from '../lib/musePatrol';
import { NextActionLabel } from './NextActionLabel';

/**
 * 巡回のおすすめ1件の表示（Museのミスノート／今日の復習で共用）。
 * - 問題名（タップでその場に問題文が開く）
 * - Muse が付け直したテーマ（どういう問題かの一言。タイトルの補足）
 * - 理由1行
 * - 関連：根拠になった問題（複数可。いつの・どの記録か明記。タップで開ける）
 * - やった情報（任意）: 保管庫の記録から自動判定した「やった」を緑で出す
 */
export function RecommendationCard({
  recommendation: r,
  titleFor,
  onOpen,
  accent = 'indigo',
  testidPrefix,
  done = null,
  actionState = null,
  onNextAction,
}: {
  recommendation: MusePatrolRecommendation;
  titleFor: (problemId: string) => string;
  onOpen?: (problemId: string) => void;
  accent?: 'indigo' | 'teal';
  testidPrefix: string;
  done?: RecommendationDoneInfo | null;
  /** 「次にどうする？」の登録状態（メモ予約／実戦予約／復習ボックス） */
  actionState?: { memo: boolean; exam: boolean; single?: boolean; review: boolean } | null;
  /** 「次にどうする」ボタン（窓は App 側が開く） */
  onNextAction?: (problemId: string) => void;
}) {
  const titleClass =
    accent === 'teal'
      ? 'text-teal-800 hover:text-teal-950'
      : 'text-indigo-700 hover:text-indigo-900';
  return (
    <div className="flex items-start gap-2.5" data-testid={`${testidPrefix}-${r.problemId}`}>
      <div className="mt-0.5 shrink-0 flex flex-col items-start gap-1">
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
            r.kind === 'similar' ? 'bg-teal-100 text-teal-700' : 'bg-rose-100 text-rose-700'
          }`}
        >
          {r.kind === 'similar' ? '類題' : '弱点'}
        </span>
        {done && (
          <span
            className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-700"
            data-testid={`${testidPrefix}-done-badge-${r.problemId}`}
          >
            やった
          </span>
        )}
      </div>
      <div className={`min-w-0 flex-1 ${done ? 'opacity-70' : ''}`}>
        {onOpen ? (
          <button
            type="button"
            onClick={() => onOpen(r.problemId)}
            className={`min-h-[44px] py-1 text-sm font-black ${titleClass} underline decoration-dotted underline-offset-2 cursor-pointer text-left`}
            data-testid={`${testidPrefix}-open-${r.problemId}`}
          >
            {titleFor(r.problemId)}
          </button>
        ) : (
          <div className="text-sm font-black text-slate-800">{titleFor(r.problemId)}</div>
        )}
        {r.displayTitle && (
          <div
            className="text-[13px] font-extrabold text-slate-800 leading-snug mt-0.5"
            data-testid={`${testidPrefix}-theme-${r.problemId}`}
          >
            {r.displayTitle}
          </div>
        )}
        <div className="text-xs text-slate-600 leading-relaxed mt-0.5" data-testid={`${testidPrefix}-reason-${r.problemId}`}>
          {r.reason?.trim() ? r.reason : '理由：未記載（問題を開いて判断）'}
        </div>
        {done && (
          <div
            className="text-[11px] font-bold text-emerald-600 mt-0.5"
            data-testid={`${testidPrefix}-done-${r.problemId}`}
          >
            やった：{done.dateLabel}の{done.kindLabel}
          </div>
        )}
        {onNextAction && (
          <div className="mt-2 flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => onNextAction(r.problemId)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white border border-indigo-300 text-indigo-700 hover:bg-indigo-50 text-xs font-black cursor-pointer active:scale-95"
              data-testid={`${testidPrefix}-next-action-${r.problemId}`}
            >
              <NextActionLabel problemId={r.problemId} />
            </button>
            {actionState?.memo && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-sky-100 text-sky-700">
                設計図演習の予約ボックス
              </span>
            )}
            {actionState?.exam && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-rose-100 text-rose-700">
                本番セットの予約ボックス
              </span>
            )}
            {actionState?.single && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-violet-100 text-violet-700">
                1問演習の予約ボックス
              </span>
            )}
            {actionState?.review && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-teal-100 text-teal-700">
                復習ボックス
              </span>
            )}
          </div>
        )}
        {(r.related || []).length > 0 && (
          <div className="mt-1.5 space-y-1" data-testid={`${testidPrefix}-related-${r.problemId}`}>
            <div className="text-[10px] font-black text-slate-500">関連（選んだ根拠）</div>
            {(r.related || []).map((rel) => (
              <div key={rel.problemId} className="flex items-start gap-1.5 flex-wrap">
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(rel.problemId)}
                    className="min-h-[44px] py-1 text-xs font-extrabold text-slate-700 underline decoration-dotted underline-offset-2 cursor-pointer text-left"
                    data-testid={`${testidPrefix}-related-open-${r.problemId}-${rel.problemId}`}
                  >
                    {titleFor(rel.problemId)}
                  </button>
                ) : (
                  <span className="text-[11px] font-extrabold text-slate-700">{titleFor(rel.problemId)}</span>
                )}
                {rel.note && <span className="text-[11px] text-slate-500 leading-relaxed">{rel.note}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
