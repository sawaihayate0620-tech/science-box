/** 下タブバー＋「その他」シート（v145で追加、v146で全画面化、v147で App.tsx から切り出し）。
 * タブの定義（5枠・グループ分け）は lib/tabOrder.ts に集約。
 * App からは activeTab / tabOrder / hiddenTabs / onTabChange、診断パネルを開く onOpenDiagnostics と、
 * v156 でヘッダーから移設したアクション類（外部AI取り込み・初手クイズ・ランダム出題・管理画面）を開く関数を受け取る。 */
import { useState } from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import { APP_VERSION } from '../lib/appVersion';
import NotificationSettings from './NotificationSettings';
import ThemeSettings from './ThemeSettings';
import { useTheme } from '../lib/theme';
import PixelIcon from './PixelIcon';
import {
  TAB_LABELS,
  type AppTab,
} from '../lib/tabOrder';

/**
 * 下タブのアイコン（v373 ドット絵、v387 テーマ対応）。
 * 28px枠に収め、選択中は背景だけ主役色にする。シンプルテーマでは線画になる。
 */
function PixelTabIcon({ tabId }: { tabId: string }) {
  return <PixelIcon name={tabId} size={28} />;
}

/** バー上の短いラベル（TAB_LABELS の正式名とは別に、バー幅に収まる短縮名を使う） */
const BOTTOM_BAR_LABELS: Record<string, string> = {
  home: 'ホーム',
  review: '復習',
  catalog: '一覧',
  problems: '解説',
  memoExercise: '演習',
  myRules: 'ルール',
  crossNotes: '経験則',
  examSet: '本番',
  examVault: '本番庫',
  vault: '保管庫',
  museNote: 'Muse',
  metaRules: 'メタ解法',
  principles: '定石',
  triggerCards: '単語帳',
  solutionDict: '解法',
  subconsciousMemo: '刷り込み',
};

// バーの顔ぶれはユーザーが選んだ bottomBarTabs（保存した順）で決まる（v161）。

type Props = {
  activeTab: AppTab;
  tabOrder: string[];
  hiddenTabs: string[];
  /** 下タブバーに出すタブ（ユーザーが選んだもの。ホームは常時固定で含めない） */
  bottomBarTabs: string[];
  onTabChange: (tab: AppTab) => void;
  /** 診断パネルを開く（v148: 起動ボタンを左下の常駐から、このシート末尾へ移した） */
  onOpenDiagnostics: () => void;
  /** v156: ヘッダーから移設したアクション類（シート末尾の項目から開く） */
  onOpenExternalAiImport: () => void;
  onStartQuizButton: () => void;
  onOpenQuizConfig: () => void;
  onOpenDataManagement: () => void;
  onOpenSyncPanel: () => void;
  syncSummary: {
    syncStatus: string;
    hasCloudUpdate: boolean;
    hasUnsyncedChanges: boolean;
    syncBackend: 'gist' | 'cloudflare';
    connected: boolean;
    problemsCount: number;
  };
};

export default function BottomNav({ activeTab, tabOrder, hiddenTabs, onTabChange, onOpenDiagnostics, onOpenExternalAiImport, onStartQuizButton, onOpenQuizConfig, onOpenDataManagement, onOpenSyncPanel, syncSummary, bottomBarTabs }: Props) {
  // 同期行の状態表示（SyncStatusBar のトリガー表示と同じ判定。v158）
  // v366: 正常時（同期済み・同期中・保存待機）は小さい点だけにし、異常時（alert）だけ文字を出す。
  // label 自体は title / aria-label 用に正常時も保持する。タップで開く同期パネルは従来通り。
  const syncView = (() => {
    const s = syncSummary;
    if (!s.connected) return { label: '未接続', dot: 'bg-slate-300', spin: false, alert: true };
    if (s.syncStatus === 'syncing') return { label: '同期中...', dot: 'bg-blue-500', spin: true, alert: false };
    if (s.syncStatus === 'conflict') return { label: '競合・保留中', dot: 'bg-amber-500', spin: false, alert: true };
    if (s.syncStatus === 'update_available' || s.hasCloudUpdate) return { label: 'クラウド更新あり', dot: 'bg-amber-500', spin: false, alert: true };
    if (s.syncStatus === 'pending') return { label: '保存待機', dot: 'bg-amber-400', spin: false, alert: false };
    if (s.syncStatus === 'error') return { label: '同期エラー', dot: 'bg-rose-500', spin: false, alert: true };
    if (s.hasUnsyncedChanges && (s.syncStatus === 'idle' || s.syncStatus === 'synced')) return { label: '未同期あり', dot: 'bg-amber-500', spin: false, alert: true };
    return { label: s.syncBackend === 'cloudflare' ? 'CF同期' : 'Gist同期', dot: 'bg-emerald-500', spin: false, alert: false };
  })();
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const theme = useTheme();
  const pillRadius = theme === 'simple' ? 'rounded-lg' : 'rounded-full';

  // 「その他」シート用データ：表示中のタブを tabOrder の順そのままで全部並べる（v163: グループ分けを廃止し、決めた順番＝シートの順番にした）。
  const visibleOrderedTabIds = tabOrder.filter((id) => !hiddenTabs.includes(id));
  // バーに出すタブ：ホーム（固定）＋ユーザーが選んだタブ（保存した順・非表示は除く）
  const barTabIds: AppTab[] = [
    'home',
    ...(bottomBarTabs.filter((id) => visibleOrderedTabIds.includes(id)) as AppTab[]),
  ];
  // 「その他」が光るのは、バーに出ていないタブを開いている時だけ（v280）。
  // 以前は表示中タブ全部と照らしていたため、ホーム以外では常時光っていた。
  const isActiveTabInBottomMore = !barTabIds.includes(activeTab);
  const barItems = barTabIds.map((id) => ({
    id,
    label: BOTTOM_BAR_LABELS[id] ?? TAB_LABELS[id] ?? id,
  }));

  return (
    <>
        {/* 下タブバー分の余白（v145・v146で全画面化）：本文の末尾がバーに隠れないようにする */}
        <div
          aria-hidden="true"
          className="block shrink-0"
          style={{ height: 'calc(66px + env(safe-area-inset-bottom))' }}
        />

        {/* 下タブバー（v145・v146で全画面化）：ホーム／復習／一覧／解説／メモ演習／その他。
            v146 からは横画面・タブレットでも常時表示し、ヘッダーのタブ帯は使わない。モーダル類（z-50以上）より下の z-30。 */}
        <nav
          id="bottom-tab-bar"
          className="flex fixed bottom-0 inset-x-0 z-30 bg-white border-t border-slate-200 shadow-[0_-1px_6px_rgba(15,23,42,0.05)] no-print"
          style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
        >
          {barItems.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              id={`bottom-tab-${id}`}
              onClick={() => onTabChange(id)}
              className="flex-1 flex items-center justify-center py-2 cursor-pointer active:scale-95 transition-all"
              title={id === 'home' ? 'ホーム' : TAB_LABELS[id]}
            >
              <span
                className={`flex flex-col items-center gap-0 px-3 py-1 ${pillRadius} ${
                  activeTab === id
                    ? 'bg-orange-700 text-white shadow-2xs font-extrabold'
                    : 'text-slate-500 font-bold'
                }`}
              >
                <PixelTabIcon tabId={id} />
                <span className="text-[10px] leading-tight whitespace-nowrap">{label}</span>
              </span>
            </button>
          ))}
          <button
            type="button"
            id="bottom-tab-more"
            data-mockup-lite-open="bottom-more-sheet"
            onClick={() => setIsMoreOpen(true)}
            className="flex-1 flex items-center justify-center py-2 cursor-pointer active:scale-95 transition-all"
            title="その他のタブ"
          >
            <span
              className={`flex flex-col items-center gap-0 px-3 py-1 ${pillRadius} ${
                isMoreOpen || isActiveTabInBottomMore
                  ? 'bg-orange-700 text-white shadow-2xs font-extrabold'
                  : 'text-slate-500 font-bold'
              }`}
            >
              <span className="w-7 h-7 shrink-0 flex items-center justify-center gap-[3px]" aria-hidden="true">
                <span className="w-[5px] h-[5px] bg-current" />
                <span className="w-[5px] h-[5px] bg-current" />
                <span className="w-[5px] h-[5px] bg-current" />
              </span>
              <span className="text-[10px] leading-tight whitespace-nowrap">その他</span>
            </span>
          </button>
        </nav>

        {/* 下タブバー「その他」シート（v145・v146で全画面化）：残りのタブをグループ分けで縦に並べる。
            バー（z-30）より上、モーダル類（z-50以上）より下の z-40。 */}
        {isMoreOpen && (
          <div id="bottom-more-sheet" className="block fixed inset-0 z-40 no-print">
            <div
              className="absolute inset-0 bg-slate-900/40"
              onClick={() => setIsMoreOpen(false)}
            />
            <div
              className="absolute inset-x-0 bottom-0 bg-white rounded-t-2xl shadow-xl max-h-[75vh] overflow-y-auto animate-fadeIn"
              style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
            >
              <div className="flex items-center justify-between px-4 pt-3 pb-1">
                <span className="text-sm font-extrabold text-slate-800">ぜんぶのタブ</span>
                <button
                  type="button"
                  id="bottom-more-close-btn"
                  onClick={() => setIsMoreOpen(false)}
                  className="p-1.5 rounded-full bg-slate-100 text-slate-500 hover:text-slate-800 cursor-pointer active:scale-95 transition-all"
                  title="閉じる" aria-label="閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="px-4 pb-2">
                {visibleOrderedTabIds.map((id) => (
                    <button
                      key={id}
                      type="button"
                      id={`bottom-more-tab-${id}`}
                      onClick={() => {
                        onTabChange(id as AppTab);
                        setIsMoreOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm cursor-pointer active:scale-[0.99] transition-all ${
                        activeTab === id
                          ? 'bg-orange-700 text-white font-extrabold shadow-2xs'
                          : 'text-slate-700 font-bold hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5"><PixelTabIcon tabId={id} />{TAB_LABELS[id] ?? id}</span>
                      {activeTab === id ? (
                        <Check className="w-4 h-4 text-white shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                      )}
                    </button>
                ))}
              </div>
              {/* アクション類（v156: ヘッダーから移設）と診断ログ（v148） */}
              <div className="px-4 pb-3">
                <div className="border-t border-slate-100 pt-2">
                  {/* 同期 (v158: 左下の浮きボタンから移設。押すとシートが閉じて同期パネルが開く) */}
                  <button
                    type="button"
                    id="bottom-more-sync-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onOpenSyncPanel();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-700 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                    title={`同期（${syncView.label}）`}
                    aria-label={`同期（${syncView.label}）`}
                  >
                    <span className="flex items-center gap-2.5">
                      <span className={syncView.spin ? 'animate-pulse' : ''}>
                        <PixelIcon name="cloudsync" size={24} tile />
                      </span>
                      同期
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0">
                      <span className={`w-2 h-2 rounded-full ${syncView.dot}`} />
                      {syncView.alert && (
                        <span className="text-[11px] font-bold text-slate-500">{syncView.label}</span>
                      )}
                      <span className="text-[10px] px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded-full font-mono">{syncSummary.problemsCount}問</span>
                      <ChevronRight className="w-4 h-4 text-slate-300" />
                    </span>
                  </button>
                  <button
                    type="button"
                    id="bottom-more-external-ai-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onOpenExternalAiImport();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-700 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <span className="flex items-center gap-2.5">
                      <PixelIcon name="chat" size={24} tile />
                      外部AI取り込み
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                  </button>
                  <button
                    type="button"
                    id="bottom-more-quiz-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onStartQuizButton();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-700 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <span className="flex items-center gap-2.5">
                      <PixelIcon name="flame" size={24} tile />
                      初手クイズ
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                  </button>
                  <button
                    type="button"
                    id="bottom-more-random-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onOpenQuizConfig();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-700 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <span className="flex items-center gap-2.5">
                      <PixelIcon name="dice" size={24} tile />
                      ランダム出題
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                  </button>
                  <button
                    type="button"
                    id="bottom-more-admin-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onOpenDataManagement();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-700 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <span className="flex items-center gap-2.5">
                      <PixelIcon name="settings" size={24} tile />
                      管理画面（データ管理）
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                  </button>
                  <button
                    type="button"
                    id="bottom-more-diagnostics-btn"
                    onClick={() => {
                      setIsMoreOpen(false);
                      onOpenDiagnostics();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm text-slate-500 font-bold hover:bg-slate-50 cursor-pointer active:scale-[0.99] transition-all"
                  >
                    <span className="flex items-center gap-2.5">
                      <PixelIcon name="notebook" size={24} tile />
                      診断ログ
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-300 shrink-0" />
                  </button>
                  {/* テーマの切り替え（v387） */}
                  <div className="border-t border-slate-100 mt-2 pt-2">
                    <ThemeSettings />
                  </div>
                  {/* 通知の設定（v264） */}
                  <div className="border-t border-slate-100 mt-2 pt-2">
                    <NotificationSettings />
                  </div>
                  <p id="bottom-more-version" className="text-center text-[10px] font-mono text-slate-500 pt-1">v{APP_VERSION}</p>
                </div>
              </div>
            </div>
          </div>
        )}
    </>
  );
}
