/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ChevronRight } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { APP_VERSION } from '../lib/appVersion';
import { loadActiveMemoExerciseSession } from '../lib/memoExerciseStorage';
import { loadActiveExamSetSession } from '../lib/examSetStorage';
import { loadActiveSingleExerciseSession } from '../lib/singleExerciseStorage';
import { EXERCISE_REMOTE_APPLIED_EVENT } from '../lib/exerciseSyncSignal';
import { SearchInputBar } from './SearchInputBar';
import ExplanationInboxCard from './ExplanationInboxCard';
import PixelIcon from './PixelIcon';
import type { MuseExplanationInboxItem } from '../lib/musePatrol';

/** ホームから移動できるタブ（ホーム自身は含まない） */
export type HomeNavTab =
  | 'problems'
  | 'catalog'
  | 'review'
  | 'principles'
  | 'myRules'
  | 'crossNotes'
  | 'triggerCards'
  | 'solutionDict'
  | 'subconsciousMemo'
  | 'metaRules'
  | 'memoExercise'
  | 'examSet'
  | 'singleExercise'
  | 'examVault'
  | 'singleVault'
  | 'vault'
  | 'museNote';

interface HomeTabProps {
  /** 巡回のおすすめの件数（今日の復習の中心） */
  recommendationCount: number;
  /** 今日の復習の先頭に出る小さい単位の件数（最大10。件数だけ出す） */
  smallUnitReviewCount?: number;
  /** 君の問題ぜんぶの件数 */
  problemCount: number;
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

interface IndexEntry {
  tab: HomeNavTab;
  title: string;
  icon: React.ReactNode;
  badge?: string;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

export default function HomeTab({
  recommendationCount,
  smallUnitReviewCount = 0,
  problemCount,
  myRulesCount,
  crossNotesCount,
  vaultCount,
  examVaultCount,
  singleVaultCount = 0,
  hiddenTabs,
  onNavigate,
  onOpenDataManagement,
  lastProblem,
  onOpenLastProblem,
  onSearchCatalog,
  museInboxUnread = 0,
  sideMemoUnreadCount = 0,
  patrolStatusText,
  patrolDone = true,
  showMuseNewArrivalCard = true,
  onMarkMuseNewArrivalSeen,
  explanationAppliedSeenAt,
  onMarkExplanationAppliedSeen,
  explanationInboxItems = [],
  onApproveExplanationInbox,
  onOverwriteExplanationInbox,
  onOverwriteAllExplanationInbox,
  onRejectExplanationInbox,
  onOpenExplanationInboxProblem,
  onOpenProblemIntake,
  onOpenExplanationImport,
  intakeWaitingCount = 0,
  pendingProposalCount = 0,
  onOpenNoteProposals,
  agentProposalCount = 0,
  onOpenAgentProposals,
  agentTaskCount = 0,
  agentTaskBreakdown,
}: HomeTabProps) {
  // 統合した旧タブ（本番セット／本番保管庫）の見え方は、統合先タブの非表示設定に従う
  const isVisible = (tab: HomeNavTab) =>
    !hiddenTabs.includes(
      tab === 'examSet' || tab === 'singleExercise'
        ? 'memoExercise'
        : tab === 'examVault' || tab === 'singleVault'
          ? 'vault'
          : tab
    );

  // 他端末から演習状態が届いたら再描画して再開カードを最新にする
  const [, setExerciseReloadTick] = useState(0);
  useEffect(() => {
    const handler = () => setExerciseReloadTick((n) => n + 1);
    window.addEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
    return () => window.removeEventListener(EXERCISE_REMOTE_APPLIED_EVENT, handler);
  }, []);

  // 途中の演習は端末内の保存からそのまま読む（開くたびに最新の状態になる）
  const memoSession = loadActiveMemoExerciseSession();
  const examSession = loadActiveExamSetSession();
  const singleSession = loadActiveSingleExerciseSession();
  const hasMemoSession = !!memoSession && memoSession.problemIds.length > 0 && isVisible('memoExercise');
  const hasExamSession = !!examSession && examSession.problemIds.length > 0 && isVisible('examSet');
  const hasSingleSession = !!singleSession && isVisible('singleExercise');
  const hasAnySession = hasMemoSession || hasExamSession || hasSingleSession;

  const now = new Date();
  const dateLabel = `${now.getMonth() + 1}月${now.getDate()}日（${WEEKDAYS[now.getDay()]}）`;

  const groups: { heading: string; entries: IndexEntry[] }[] = [
    {
      heading: '解く',
      entries: [
        {
          tab: 'problems',
          title: '問題解説',
          icon: <PixelIcon name="problems" size={24} tile />,
        },
        {
          tab: 'catalog',
          title: '問題一覧',
          icon: <PixelIcon name="catalog" size={24} tile />,
          badge: problemCount > 0 ? `${problemCount}問` : undefined,
        },
        {
          tab: 'memoExercise',
          title: '演習',
          icon: <PixelIcon name="memoExercise" size={24} tile />,
        },
        {
          tab: 'examSet',
          title: '本番セット',
          icon: <PixelIcon name="examSet" size={24} tile />,
        },
        {
          tab: 'singleExercise',
          title: '単問演習',
          icon: <PixelIcon name="alarmclock" size={24} tile />,
        },
      ],
    },
    {
      heading: '復習する',
      entries: [
        {
          tab: 'review',
          title: '今日の復習',
          icon: <PixelIcon name="review" size={24} tile />,
          badge:
            recommendationCount > 0 || smallUnitReviewCount > 0
              ? [
                  recommendationCount > 0 ? `おすすめ${recommendationCount}件` : null,
                  smallUnitReviewCount > 0 ? `小さい単位${smallUnitReviewCount}件` : null,
                ]
                  .filter(Boolean)
                  .join('・')
              : undefined,
        },
        {
          tab: 'museNote',
          title: 'Muse',
          icon: <PixelIcon name="museNote" size={24} tile />,
        },
        {
          tab: 'vault',
          title: '保管庫',
          icon: <PixelIcon name="vault" size={24} tile />,
          badge: vaultCount > 0 ? `${vaultCount}件` : undefined,
        },
        {
          tab: 'examVault',
          title: '本番保管庫',
          icon: <PixelIcon name="trophy" size={24} tile />,
          badge: examVaultCount > 0 ? `${examVaultCount}件` : undefined,
        },
        {
          tab: 'singleVault',
          title: '単問の記録',
          icon: <PixelIcon name="archivebox" size={24} tile />,
          badge: singleVaultCount > 0 ? `${singleVaultCount}件` : undefined,
        },
      ],
    },
    {
      heading: '調べる・残す',
      entries: [
        {
          tab: 'myRules',
          title: 'マイルール',
          icon: <PixelIcon name="myRules" size={24} tile />,
          badge: myRulesCount > 0 ? `${myRulesCount}件` : undefined,
        },
        {
          tab: 'crossNotes',
          title: '経験則ノート',
          icon: <PixelIcon name="crossNotes" size={24} tile />,
          badge: crossNotesCount > 0 ? `${crossNotesCount}件` : undefined,
        },
        {
          tab: 'metaRules',
          title: 'メタ解法',
          icon: <PixelIcon name="metaRules" size={24} tile />,
        },
        {
          tab: 'principles',
          title: '定石カード集',
          icon: <PixelIcon name="principles" size={24} tile />,
        },
        {
          tab: 'solutionDict',
          title: '解法メモ',
          icon: <PixelIcon name="solutionDict" size={24} tile />,
        },
        {
          tab: 'triggerCards',
          title: '単語帳',
          icon: <PixelIcon name="triggerCards" size={24} tile />,
        },
        {
          tab: 'subconsciousMemo',
          title: '刷り込みメモ',
          icon: <PixelIcon name="subconsciousMemo" size={24} tile />,
        },
      ],
    },
  ];

  return (
    <div id="home-tab-root" className="w-full max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <div className="flex items-baseline gap-2 flex-wrap">
        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-600"><PixelIcon name="calendar" size={20} />{dateLabel}</p>
        <span className="text-[10px] font-mono font-bold text-slate-500">v{APP_VERSION}</span>
      </div>
      <h1 className="flex items-center gap-2.5 text-lg sm:text-xl font-extrabold text-slate-800 mt-1 mb-6"><PixelIcon name="home" size={28} tile />ホーム</h1>

      {/* 問題を検索（問題一覧へ語を渡して結果を表示する） */}
      <div data-home-search="" className="mb-8">
        <SearchInputBar
          id="home-search-input"
          placeholder="問題文、大学名、分野で探す..."
          buttonText="探す"
          size="lg"
          containerClassName="w-full"
          className="w-full"
          inputClassName="w-full shadow-2xs focus:bg-white"
          onSearch={(v) => {
            if (v.trim()) onSearchCatalog(v);
          }}
        />
      </div>

      {/* 今日の分 */}
      <section aria-label="今日の分" className="mb-10">
        <h2 className="flex items-center gap-2 text-[13px] font-extrabold text-slate-700 mb-3"><span className="w-2 h-2 bg-orange-500" aria-hidden="true" />今日の分</h2>
        <div className="space-y-3">
          {(pendingProposalCount > 0 || agentProposalCount > 0) &&
            (onOpenNoteProposals || onOpenAgentProposals) &&
            isVisible('crossNotes') && (
              <button
                type="button"
                data-testid="home-pending-proposals"
                onClick={() => {
                  // エージェント提案がある時はその承認画面を先に開く（v368）
                  if (agentProposalCount > 0 && onOpenAgentProposals) onOpenAgentProposals();
                  else onOpenNoteProposals?.();
                }}
                className="w-full flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-5 py-3.5 text-left shadow-2xs hover:border-amber-300 transition-all cursor-pointer active:scale-[0.99]"
              >
                <PixelIcon name="inbox" size={28} tile />
                <span className="flex-1 min-w-0 text-base font-extrabold text-slate-800">
                  対応待ち
                  <span className="block text-sm font-bold text-amber-800 mt-0.5">
                    {[
                      pendingProposalCount > 0
                        ? `ノート提案の承認待ち ${pendingProposalCount}件`
                        : '',
                      agentProposalCount > 0
                        ? `エージェント提案の承認待ち ${agentProposalCount}件`
                        : '',
                    ]
                      .filter(Boolean)
                      .join('・')}
                  </span>
                </span>
                <ChevronRight className="w-4 h-4 text-amber-500 shrink-0" />
              </button>
            )}
          {agentTaskCount > 0 && (
            <div
              data-testid="home-agent-tasks"
              className="w-full flex items-center gap-3 bg-white border border-slate-200 rounded-2xl px-5 py-3 text-left shadow-2xs"
            >
              <PixelIcon name="chat" size={24} tile />
              <span className="flex-1 min-w-0 text-sm font-extrabold text-slate-600">
                エージェント待ち {agentTaskCount}件
                {agentTaskBreakdown && (
                  <span className="block text-xs font-bold text-slate-500 mt-0.5">
                    {agentTaskBreakdown}
                  </span>
                )}
              </span>
            </div>
          )}
          {isVisible('museNote') && showMuseNewArrivalCard && (
            <div className="w-full flex items-center gap-2 bg-white border border-orange-200 rounded-2xl pl-5 pr-3 py-4 shadow-2xs hover:border-orange-300 hover:shadow-sm transition-all">
            <button
              type="button"
              data-home-muse-inbox=""
              onClick={() => onNavigate('museNote')}
              className="flex-1 min-w-0 flex items-center gap-4 text-left cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="museNote" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="flex items-center gap-2 flex-wrap text-base font-extrabold text-slate-800">
                  Museからの新着
                  {museInboxUnread > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-orange-700 text-white text-[11px] font-black" data-testid="home-muse-inbox-badge">
                      {museInboxUnread}件
                    </span>
                  )}
                  {sideMemoUnreadCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[11px] font-black" data-testid="home-side-memo-unread-badge">
                      付箋メモ未読{sideMemoUnreadCount}件
                    </span>
                  )}
                </span>
                {patrolStatusText && (
                  <span
                    className={`block text-sm mt-0.5 ${patrolDone ? 'text-slate-500' : 'text-amber-700 font-bold'}`}
                    data-testid="home-patrol-status"
                  >
                    {patrolStatusText}
                  </span>
                )}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
            </button>
            {onMarkMuseNewArrivalSeen && (
              <button
                type="button"
                data-testid="home-muse-inbox-mark-seen"
                onClick={onMarkMuseNewArrivalSeen}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-extrabold hover:bg-slate-100 transition-all active:scale-95 cursor-pointer"
              >
                既読にする
              </button>
            )}
            </div>
          )}
          {onApproveExplanationInbox && onOverwriteExplanationInbox && onRejectExplanationInbox && (
            <ExplanationInboxCard
              items={explanationInboxItems}
              onApprove={onApproveExplanationInbox}
              onOverwrite={onOverwriteExplanationInbox}
              onOverwriteAll={onOverwriteAllExplanationInbox}
              onReject={onRejectExplanationInbox}
              onOpenProblem={onOpenExplanationInboxProblem}
              appliedSeenAt={explanationAppliedSeenAt}
              onMarkAppliedSeen={onMarkExplanationAppliedSeen}
            />
          )}
          {(onOpenProblemIntake || onOpenExplanationImport) && (
            <div className="bg-white border border-slate-200 rounded-2xl px-5 py-5 shadow-2xs">
              <div className="flex items-center gap-4">
                <PixelIcon name="inbox" size={28} tile />
                <span className="flex-1 min-w-0">
                  <span className="block text-base sm:text-lg font-extrabold text-slate-800">
                    問題を入れる／解説を取り込む
                    {(intakeWaitingCount > 0 ||
                      explanationInboxItems.some(
                        (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
                      )) && (
                      <span
                        className="ml-2 align-middle text-[11px] font-black text-white bg-orange-700 rounded-full px-2 py-0.5"
                        data-testid="home-intake-badge"
                      >
                        待ち
                        {intakeWaitingCount +
                          explanationInboxItems.filter(
                            (i) => i.status === 'pending' || i.status === 'duplicate' || i.status === 'error'
                          ).length}
                        件
                      </span>
                    )}
                  </span>
                  <span className="block text-sm text-slate-500 mt-0.5">
                    写真・PDF・貼り付けから自動生成、または解説の貼り付け取り込み
                  </span>
                </span>
              </div>
              {/* v377: スマホでも2つを同じ行に半分ずつ（mockup-lite要望） */}
              <div className="flex gap-2.5 mt-4">
                {onOpenProblemIntake && (
                  <button
                    type="button"
                    data-testid="home-problem-intake-btn"
                    onClick={onOpenProblemIntake}
                    className="flex-1 sm:flex-none min-w-0 justify-center flex items-center gap-2 px-2 sm:px-4 py-2.5 rounded-xl bg-orange-700 hover:bg-orange-800 text-white text-[13px] sm:text-sm font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-all"
                  >
                    問題を放り込む
                    {intakeWaitingCount > 0 && <span className="hidden sm:inline">（待ち{intakeWaitingCount}件）</span>}
                  </button>
                )}
                {onOpenExplanationImport && (
                  <button
                    type="button"
                    data-testid="home-explanation-import-btn"
                    onClick={onOpenExplanationImport}
                    className="flex-1 sm:flex-none min-w-0 justify-center flex items-center gap-2 px-2 sm:px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-[13px] sm:text-sm font-extrabold whitespace-nowrap cursor-pointer active:scale-95 transition-all"
                  >
                    <span className="sm:hidden">解説を取り込む</span><span className="hidden sm:inline">解説を貼り付けて取り込む</span>
                  </button>
                )}
              </div>
            </div>
          )}
          {isVisible('review') && (
            <button
              type="button"
              data-home-nav="review"
              onClick={() => onNavigate('review')}
              className="w-full flex items-center gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 text-left shadow-2xs hover:border-teal-300 hover:shadow-sm transition-all cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="review" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="block text-base sm:text-lg font-extrabold text-slate-800">
                  {recommendationCount > 0 ? `今日の復習：巡回のおすすめ${recommendationCount}件` : '今日の復習'}
                </span>
                <span className="block text-sm text-slate-500 mt-0.5">
                  {recommendationCount > 0
                    ? '巡回 Muse が君の記録を読んで選んだ問題'
                    : '巡回がおすすめを選ぶとここに出ます'}
                  {smallUnitReviewCount > 0 && `・小さい単位${smallUnitReviewCount}件`}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-teal-700 bg-teal-50 border border-teal-200 rounded-lg px-3 py-2">
                開く
              </span>
            </button>
          )}

          {hasMemoSession && (
            <button
              type="button"
              data-home-nav="memoExercise"
              onClick={() => onNavigate('memoExercise')}
              className="w-full flex items-center gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 text-left shadow-2xs hover:border-amber-300 hover:shadow-sm transition-all cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="memoExercise" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="block text-base sm:text-lg font-extrabold text-slate-800">15・20分メモの続きがある</span>
                <span className="block text-sm text-slate-500 mt-0.5">
                  {memoSession!.problemIds.length}問・{memoSession!.isConfirmed ? '確定済み' : 'まだ確定前'}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">続きを開く</span>
            </button>
          )}

          {hasExamSession && (
            <button
              type="button"
              data-home-nav="examSet"
              onClick={() => onNavigate('examSet')}
              className="w-full flex items-center gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 text-left shadow-2xs hover:border-rose-300 hover:shadow-sm transition-all cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="examSet" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="block text-base sm:text-lg font-extrabold text-slate-800">本番セットの続きがある</span>
                <span className="block text-sm text-slate-500 mt-0.5">
                  {examSession!.problemIds.length}問・{examSession!.isConfirmed ? '確定済み' : 'まだ確定前'}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">続きを開く</span>
            </button>
          )}

          {hasSingleSession && (
            <button
              type="button"
              data-home-nav="singleExercise"
              onClick={() => onNavigate('singleExercise')}
              className="w-full flex items-center gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 text-left shadow-2xs hover:border-violet-300 hover:shadow-sm transition-all cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="alarmclock" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="block text-base sm:text-lg font-extrabold text-slate-800">単問演習の続きがある</span>
                <span className="block text-sm text-slate-500 mt-0.5">
                  {singleSession!.mode === 'memo' ? 'メモだけ' : '答案まで'}・{singleSession!.durationMinutes}分
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-violet-700 bg-violet-50 border border-violet-200 rounded-lg px-3 py-2">続きを開く</span>
            </button>
          )}

          {!hasAnySession && (isVisible('memoExercise') || isVisible('examSet') || isVisible('singleExercise')) && (
            <div className="bg-white border border-slate-200 rounded-2xl px-5 py-5 shadow-2xs">
              <p className="text-sm font-bold text-slate-600 mb-3">途中の演習はない。始めるなら：</p>
              <div className="flex flex-wrap gap-2.5">
                {isVisible('memoExercise') && (
                  <button
                    type="button"
                    data-home-nav="memoExercise"
                    onClick={() => onNavigate('memoExercise')}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-extrabold hover:bg-amber-100 transition-all cursor-pointer active:scale-95"
                  >
                    <PixelIcon name="memoExercise" size={20} />
                    15・20分メモを始める
                  </button>
                )}
                {isVisible('examSet') && (
                  <button
                    type="button"
                    data-home-nav="examSet"
                    onClick={() => onNavigate('examSet')}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-extrabold hover:bg-rose-100 transition-all cursor-pointer active:scale-95"
                  >
                    <PixelIcon name="examSet" size={20} />
                    本番セットを始める
                  </button>
                )}
                {isVisible('singleExercise') && (
                  <button
                    type="button"
                    data-home-nav="singleExercise"
                    onClick={() => onNavigate('singleExercise')}
                    className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-violet-50 border border-violet-200 text-violet-800 text-sm font-extrabold hover:bg-violet-100 transition-all cursor-pointer active:scale-95"
                  >
                    <PixelIcon name="alarmclock" size={20} />
                    単問演習を始める
                  </button>
                )}
              </div>
            </div>
          )}

          {lastProblem && isVisible('problems') && (
            <button
              type="button"
              data-home-last-problem=""
              onClick={onOpenLastProblem}
              className="w-full flex items-center gap-4 bg-white border border-slate-200 rounded-2xl px-5 py-5 text-left shadow-2xs hover:border-blue-300 hover:shadow-sm transition-all cursor-pointer active:scale-[0.99]"
            >
              <PixelIcon name="problems" size={28} tile />
              <span className="flex-1 min-w-0">
                <span className="block text-base sm:text-lg font-extrabold text-slate-800">前回の問題</span>
                <span className="block text-sm text-slate-500 mt-0.5 truncate">
                  {lastProblem.university ? `${lastProblem.university}：` : ''}
                  {lastProblem.title}
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-3 py-2">
                続きを読む
              </span>
            </button>
          )}
        </div>
      </section>

      {/* 目次（v364: 説明なしの1行リスト。グループごとに1枚のカード＋区切り線） */}
      {groups.map((group) => {
        const visibleEntries = group.entries.filter((e) => isVisible(e.tab));
        if (visibleEntries.length === 0) return null;
        return (
          <section key={group.heading} aria-label={group.heading} className="mb-6">
            <h2 className="flex items-center gap-2 text-[13px] font-extrabold text-slate-700 mb-2"><span className="w-2 h-2 bg-orange-500" aria-hidden="true" />{group.heading}</h2>
            <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden divide-y divide-slate-100">
              {visibleEntries.map((entry) => (
                <button
                  key={entry.tab}
                  type="button"
                  data-home-nav={entry.tab}
                  onClick={() => onNavigate(entry.tab)}
                  className="w-full h-[52px] flex items-center gap-3 px-4 text-left hover:bg-orange-50 active:bg-orange-100 transition-colors cursor-pointer"
                >
                  <span className="shrink-0">{entry.icon}</span>
                  <span className="flex-1 min-w-0 truncate text-[15px] font-extrabold text-slate-800">{entry.title}</span>
                  {entry.badge && (
                    <span className="shrink-0 text-[11px] font-bold text-orange-800 bg-orange-50 border border-orange-100 rounded-full px-2 py-0.5">{entry.badge}</span>
                  )}
                  <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                </button>
              ))}
            </div>
          </section>
        );
      })}

      {/* 管理（タブではなく、データ管理・バックアップモーダルへの入口） */}
      <section aria-label="管理" className="mb-6">
        <h2 className="flex items-center gap-2 text-[13px] font-extrabold text-slate-700 mb-2"><span className="w-2 h-2 bg-orange-500" aria-hidden="true" />管理</h2>
        <div className="bg-white border border-slate-200 rounded-2xl shadow-2xs overflow-hidden">
          <button
            type="button"
            data-home-backup=""
            data-mockup-lite-open="data-management-modal"
            onClick={onOpenDataManagement}
            className="w-full h-[52px] flex items-center gap-3 px-4 text-left hover:bg-orange-50 active:bg-orange-100 transition-colors cursor-pointer"
          >
            <PixelIcon name="database" size={24} tile />
            <span className="flex-1 min-w-0 truncate text-[15px] font-extrabold text-slate-800">バックアップ・データ管理</span>
            <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
          </button>
        </div>
      </section>
    </div>
  );
}
