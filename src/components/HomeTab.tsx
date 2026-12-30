/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChevronRight } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';
import PixelIcon from './PixelIcon';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';

/** ホームから移動できるタブ（ホーム自身は含まない） */
export type HomeNavTab =
  | 'today'
  | 'materials'
  | 'notes'
  | 'problems'
  | 'catalog'
  | 'review'
  | 'principles'
  | 'myRules'
  | 'crossNotes'
  | 'solutionDict'
  | 'metaRules'
  | 'examVault'
  | 'singleVault'
  | 'vault'
  | 'museNote';

interface HomeTabProps {
  /** 巡回のおすすめの件数（今日の復習の中心） */
  recommendationCount: number;
  /** 今日の復習の先頭に出る小さい単位の件数（期限到来分・最大20。件数だけ出す） */
  smallUnitReviewCount?: number;
  /** 君の問題ぜんぶの件数 */
  problemCount: number;
  subjectCounts?: Record<'化学'|'生物'|'物理'|'地学', number>;
  onOpenSubject?: (subject: '化学'|'生物'|'物理'|'地学') => void;
  myRulesCount: number;
  crossNotesCount: number;
  /** 保管庫（メモの添削）の件数 */
  vaultCount: number;
  /** 本番保管庫の件数 */
  examVaultCount: number;
  /** 単問の記録の件数 */
  singleVaultCount?: number;
  /** 非表示に設定されているタブ（目次に出さない） */
  hiddenTabs: string[];
  onNavigate: (tab: HomeNavTab) => void;
  /** データ管理・バックアップモーダルを開く */
  onOpenDataManagement: () => void;
  /** 前回開いていた問題（なければ null） */
  lastProblem: { id: string; title: string; university: string } | null;
  /** 「前回の問題」カードのタップで、その問題を開く */
  onOpenLastProblem: () => void;
  /** ホームの検索窓から問題一覧（カタログ）で検索する */
  onSearchCatalog: (term: string) => void;
  /** Museからの新着（受信箱の未読合計。v208〜） */
  museInboxUnread?: number;
  /** 付箋メモの未読返信の合計（全問題。v226〜） */
  sideMemoUnreadCount?: number;
  /** 巡回ステータスの表示文（v208〜） */
  patrolStatusText?: string;
  /** 巡回が予定通り回ったか（false なら注意色。v208〜） */
  patrolDone?: boolean;
  /** 「Museからの新着」カードを出すか（v287〜。既読にしたら消え、新着で再表示） */
  showMuseNewArrivalCard?: boolean;
  /** 「Museからの新着」カードを既読にする（v287〜） */
  onMarkMuseNewArrivalSeen?: () => void;
  /** 解説到着カードの取り込み済み分の既読時刻（v287〜） */
  explanationAppliedSeenAt?: string;
  /** 解説到着カードの取り込み済み分を既読にする（v287〜） */
  onMarkExplanationAppliedSeen?: () => void;
  /** 解説の取り込み箱（v238〜。確認待ちの承認はここでも問題一覧でもできる） */
  explanationInboxItems?: MuseExplanationInboxItem[];
  onApproveExplanationInbox?: (itemId: string) => void;
  onOverwriteExplanationInbox?: (itemId: string) => void;
  onOverwriteAllExplanationInbox?: (itemIds: string[]) => void;
  onRejectExplanationInbox?: (itemId: string) => void;
  onOpenExplanationInboxProblem?: (problemId: string) => void;
  /** 問題を放り込む箱を開く（v296） */
  onOpenProblemIntake?: () => void;
  /** 従来の貼り付け取り込みを開く（v296） */
  onOpenExplanationImport?: () => void;
  /** 北大過去問の取り込み口を開く（v21） */
  onOpenHokudaiImport?: () => void;
  /** 放り込む箱の取り込み待ち件数（v296） */
  intakeWaitingCount?: number;
  /** ノート提案の承認待ち件数（本人の判断が要る分だけ。v365「対応待ち」） */
  pendingProposalCount?: number;
  /** 対応待ちの行タップで、経験則ノートの提案の場所を開く（v365） */
  onOpenNoteProposals?: () => void;
  /** エージェント提案の承認待ち件数（v368「対応待ち」に含める） */
  agentProposalCount?: number;
  /** 対応待ちの行タップでエージェント提案の承認画面を開く（v368） */
  onOpenAgentProposals?: () => void;
  /** エージェント待ち（タスク箱の未処理）件数。0件なら行を出さない（v368） */
  agentTaskCount?: number;
  /** エージェント待ちの内訳（1行表示用。任意） */
  agentTaskBreakdown?: string;
}


const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

/**
 * 理科版ホーム（v26 数学アプリへ寄せ直し）。
 * 前面は「今日のおすすめ問題」「問題一覧」「問題追加」。
 * 小さい単位の仕分けは今日のおすすめ側の補助で、演習・単語帳・刷り込みの入口は前面に無い。
 * 対応待ち・Muse新着はノート側、データ管理は下タブ「その他」から開く。
 * props は App 側の配線を変えないため従来の形のまま受け取り、使う分だけ使う。
 */
export default function HomeTab({
  recommendationCount,
  smallUnitReviewCount = 0,
  problemCount,
  subjectCounts,
  onOpenSubject,
  hiddenTabs,
  onNavigate,
  onOpenProblemIntake,
  onOpenExplanationImport,
  onOpenHokudaiImport,
  intakeWaitingCount = 0,
  explanationInboxItems = [],
}: HomeTabProps) {
  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAYS[now.getDay()]}）`;
  const waitingCount = intakeWaitingCount + explanationInboxItems.filter(
    (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
  ).length;
  const todayCount = smallUnitReviewCount + recommendationCount;

  return (
    <div id="home-tab-root" className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-600"><PixelIcon name="calendar" size={20} />{dateLabel}</p>
        <span className="text-[10px] font-mono font-bold text-slate-500">v{APP_VERSION}</span>
      </div>
      <h1 className="flex items-center gap-2.5 text-lg sm:text-xl font-extrabold text-slate-800 mt-1 mb-8"><PixelIcon name="home" size={28} tile />理科の箱</h1>

      {/* 今日のおすすめ問題 */}
      {!hiddenTabs.includes('today') && (
        <section aria-label="今日のおすすめ問題" className="mb-6">
          <button
            type="button"
            data-home-nav="today"
            data-testid="home-today-recommendations"
            onClick={() => onNavigate('today')}
            className="w-full flex items-center gap-4 bg-teal-700 border border-teal-700 rounded-3xl px-6 py-7 text-left shadow-sm hover:bg-teal-800 transition-all cursor-pointer active:scale-[0.99]"
          >
            <PixelIcon name="today" size={36} tile />
            <span className="flex-1 min-w-0">
              <span className="block text-xl sm:text-2xl font-black text-white">今日のおすすめ問題</span>
              <span className="block text-sm font-bold text-teal-100 mt-1">
                {todayCount > 0
                  ? [
                      recommendationCount > 0 ? `巡回のおすすめ問題 ${recommendationCount}件` : '',
                      smallUnitReviewCount > 0 ? `補助の仕分け ${smallUnitReviewCount}件` : '',
                    ].filter(Boolean).join('・')
                  : '問題を解いて、解説を読んで、ミスを残す'}
              </span>
            </span>
            <ChevronRight className="w-6 h-6 text-teal-100 shrink-0" />
          </button>
        </section>
      )}

      {/* 問題一覧（化学・生物・物理・地学の問題が主役） */}
      <section aria-label="問題一覧" className="mb-6 bg-white border border-slate-200 rounded-3xl px-6 py-6 shadow-2xs">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h2 className="flex items-center gap-2 text-lg font-black text-slate-800">
            <PixelIcon name="materials" size={28} tile />
            問題一覧
          </h2>
          <span className="text-sm font-black text-slate-500">{problemCount}問</span>
        </div>
        <p className="text-sm text-slate-500 mt-1">化学・生物・物理・地学の問題を開いて解く。図は問題の一部として触れる。</p>
        <button
          type="button"
          data-testid="home-problem-list-btn"
          onClick={() => onNavigate('materials')}
          className="w-full mt-4 min-h-[44px] justify-center flex items-center gap-2 px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-extrabold cursor-pointer active:scale-95 transition-all"
        >
          問題一覧を開く
          <ChevronRight className="w-4 h-4" />
        </button>
        {subjectCounts && onOpenSubject && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
            {(['化学', '生物', '物理', '地学'] as const).map((subject) => (
              <button
                key={subject}
                type="button"
                data-testid={`home-subject-${subject}`}
                onClick={() => onOpenSubject(subject)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 hover:bg-teal-50 px-3 py-2.5 text-sm font-extrabold text-slate-800 cursor-pointer active:scale-95 transition-all"
              >
                {subject}
                <span className="block text-[11px] font-bold text-slate-500">{subjectCounts[subject]}問</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 問題追加 */}
      {(onOpenProblemIntake || onOpenExplanationImport || onOpenHokudaiImport) && (
        <section aria-label="問題追加" className="bg-white border border-slate-200 rounded-3xl px-6 py-6 shadow-2xs">
          <h2 className="flex items-center gap-2 text-lg font-black text-slate-800">
            <PixelIcon name="inbox" size={28} tile />
            問題を追加
            {waitingCount > 0 && (
              <span className="text-[11px] font-black text-white bg-orange-700 rounded-full px-2 py-0.5" data-testid="home-intake-badge">
                待ち{waitingCount}件
              </span>
            )}
          </h2>
          <p className="text-sm text-slate-500 mt-1">問題と図を放り込む。解説は貼り付けて取り込む。</p>
          <div className="flex gap-2.5 mt-4">
            {onOpenProblemIntake && (
              <button
                type="button"
                data-testid="home-problem-intake-btn"
                onClick={onOpenProblemIntake}
                className="min-h-[44px] flex-1 min-w-0 justify-center flex items-center gap-2 px-2 sm:px-4 py-3 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-sm font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-all"
              >
                問題を放り込む
              </button>
            )}
            {onOpenExplanationImport && (
              <button
                type="button"
                data-testid="home-explanation-import-btn"
                onClick={onOpenExplanationImport}
                className="min-h-[44px] flex-1 min-w-0 justify-center flex items-center gap-2 px-2 sm:px-4 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-sm font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-all"
              >
                解説を取り込む
              </button>
            )}
          </div>
          {onOpenHokudaiImport && (
            <button
              type="button"
              data-testid="home-hokudai-import-btn"
              onClick={onOpenHokudaiImport}
              className="min-h-[44px] w-full mt-2.5 justify-center flex items-center gap-2 px-2 sm:px-4 py-3 rounded-xl bg-white hover:bg-teal-50 border border-teal-700 text-teal-800 text-sm font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-all"
            >
              北大過去問を取り込む
            </button>
          )}
        </section>
      )}
    </div>
  );
}
