/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from 'react';
import { confirmDialog } from './ui/confirm-dialog';
import {
  RefreshCw,
  LogOut,
  UploadCloud,
  DownloadCloud,
  Search,
  ExternalLink,
  Check,
  Copy,
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  Clock,
  ShieldCheck,
  Zap,
  Activity,
  FileText,
  BookOpen,
  Folder,
  Eye,
  EyeOff,
  X,
} from 'lucide-react';
import { GistSyncStatus } from '../hooks/useGistSync';
import { GistSyncLogEntry, PROBLEMS_PER_FILE } from '../lib/githubGistSync';
import { isPatrolSessionActive, subscribePatrolSessionChanges } from '../lib/patrolSession';
import type { CfIntegrityCheckResult } from '../lib/cloudflareSync';
import { getStoredCfSyncApiBase, setStoredCfSyncApiBase } from '../lib/cloudflareSync';
import { formatSyncBytes, getSyncTraffic, subscribeSyncTraffic, SYNC_TRAFFIC_HEAVY_SENT_BYTES } from '../lib/syncTraffic';

interface SyncStatusBarProps {
  token: string | null;
  gistId: string | null;
  username: string | null;
  avatarUrl: string | null;
  syncStatus: GistSyncStatus;
  syncLogs: GistSyncLogEntry[];
  lastSyncedAt: Date | null;
  syncErrorMessage: string | null;
  autoSyncEnabled: boolean;
  hasCloudUpdate?: boolean;
  hasUnsyncedChanges?: boolean;
  totalParts?: number;
  cloudStats: {
    problemsCount: number;
    crossNotesCount: number;
    solutionThemesCount: number;
  };
  localStats: {
    problemsCount: number;
    crossNotesCount: number;
    solutionThemesCount: number;
    foldersCount: number;
    triggerCardsCount: number;
  };
  onConnect: (token: string) => Promise<boolean>;
  onDisconnect: () => void;
  syncBackend?: 'gist' | 'cloudflare';
  cfConnected?: boolean;
  onConnectCloudflare?: (key: string) => Promise<boolean>;
  onSetSyncBackend?: (backend: 'gist' | 'cloudflare') => void;
  onBackupToGist?: () => Promise<boolean>;
  onPushToCloud: (options?: { force?: boolean }) => Promise<boolean>;
  onPullFromCloud: () => Promise<boolean>;
  /** クラウド点検（v304、Cloudflare同期の時だけ表示） */
  onCheckCloudIntegrity?: () => Promise<CfIntegrityCheckResult>;
  onRepairCloudFiles?: (check: CfIntegrityCheckResult) => Promise<number>;
  onAutoDetectGist: () => Promise<string | null>;
  /** この端末だけに残っている保管庫写真の件数（v315） */
  localOnlyPhotoCount?: number;
  /** この端末のみの写真をGistへ送る（v315）。進捗は (済んだ件数, 全件数) */
  onUploadLocalOnlyPhotos?: (
    onProgress?: (done: number, total: number) => void
  ) => Promise<{ sent: number; failed: number; error?: string }>;
  onToggleAutoSync: (enabled: boolean) => void;
  onClearLogs?: () => void;
  /** 左下の浮きボタンとして置く場合に true（パネルを上向きに開く。v157） */
  dropUp?: boolean;
  /** トリガーを隠し、「その他」シートの合図（shisou:open-sync）でパネルだけ開く使い方（v158） */
  invisibleTrigger?: boolean;
  /** ホーム表示中だけ右上に大きめの同期ボタンを出す（v182）。押すとパネルがボタンの下に開く */
  showHomeTrigger?: boolean;
}

export default function SyncStatusBar({
  token,
  gistId,
  username,
  avatarUrl,
  syncStatus,
  syncLogs = [],
  lastSyncedAt,
  syncErrorMessage,
  autoSyncEnabled,
  hasCloudUpdate = false,
  hasUnsyncedChanges = false,
  totalParts,
  cloudStats,
  localStats,
  onConnect,
  onDisconnect,
  syncBackend = 'gist',
  cfConnected = false,
  onConnectCloudflare,
  onSetSyncBackend,
  onBackupToGist,
  onPushToCloud,
  onPullFromCloud,
  onCheckCloudIntegrity,
  onRepairCloudFiles,
  onAutoDetectGist,
  localOnlyPhotoCount = 0,
  onUploadLocalOnlyPhotos,
  onToggleAutoSync,
  onClearLogs,
  dropUp = false,
  invisibleTrigger = false,
  showHomeTrigger = false,
}: SyncStatusBarProps) {
  const [isOpen, setIsOpen] = useState(false);
  // パネルを開く場所: 'bar' = 従来の左下（その他シートの合図・通常トリガー） / 'home' = ホーム右上ボタンの下（v182）
  const [openAnchor, setOpenAnchor] = useState<'bar' | 'home'>('bar');
  const [tokenInput, setTokenInput] = useState('');
  const [cfKeyInput, setCfKeyInput] = useState('');
  const [cfApiBaseInput, setCfApiBaseInput] = useState(() => getStoredCfSyncApiBase());
  const [showCfKey, setShowCfKey] = useState(false);
  const [isCfSubmitting, setIsCfSubmitting] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [showTrafficHistory, setShowTrafficHistory] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);
  // クラウド点検（v304）: 点検中・修理中と結果表示
  // 保管庫の写真用Gist接続（v315）: 貼り直しフォームの開閉・端末のみ写真の送信状態
  const [showPhotoTokenForm, setShowPhotoTokenForm] = useState(false);
  const [photoUploadBusy, setPhotoUploadBusy] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [photoUploadMessage, setPhotoUploadMessage] = useState<string | null>(null);
  const [autoDetectBusy, setAutoDetectBusy] = useState(false);
  const [cloudCheckBusy, setCloudCheckBusy] = useState<'checking' | 'repairing' | null>(null);
  const [cloudCheckMessage, setCloudCheckMessage] = useState<string | null>(null);
  const handleCloudCheck = async () => {
    if (!onCheckCloudIntegrity || cloudCheckBusy) return;
    setCloudCheckBusy('checking');
    setCloudCheckMessage(null);
    try {
      const result = await onCheckCloudIntegrity();
      if (result.repairableFiles.length === 0 && result.divergedFiles.length === 0) {
        setCloudCheckMessage(`クラウドは正常です（${result.checkedCount}ファイル点検）`);
        return;
      }
      if (result.repairableFiles.length === 0) {
        setCloudCheckMessage(
          `クラウド実物はmanifest通りですが、この端末の内容とmanifestが違うファイルが${result.divergedFiles.length}本あります。通常の送信・受信でそろえてください`
        );
        return;
      }
      const divergedNote =
        result.divergedFiles.length > 0
          ? `（ほかに、この端末の内容とmanifestが違う分が${result.divergedFiles.length}本あります。そちらは通常の送信・受信でそろえてください）`
          : '';
      if (
        await confirmDialog(
          `クラウドのファイル${result.repairableFiles.length}本が目次（manifest）と食い違っています。この端末の内容でその分だけ送り直しますか？${divergedNote}`
        )
      ) {
        if (!onRepairCloudFiles) return;
        setCloudCheckBusy('repairing');
        const sent = await onRepairCloudFiles(result);
        setCloudCheckMessage(`修理完了: ${sent}ファイルを送り直しました`);
      } else {
        setCloudCheckMessage(
          `食い違いが${result.repairableFiles.length}ファイルあります（修理はしていません）`
        );
      }
    } catch (err: any) {
      setCloudCheckMessage(err?.message || 'クラウド点検に失敗しました');
    } finally {
      setCloudCheckBusy(null);
    }
  };
  // 巡回モード中は同期操作をロックする（v125, Issue #10）
  const [patrolLocked, setPatrolLocked] = useState<boolean>(() => isPatrolSessionActive());
  useEffect(() => subscribePatrolSessionChanges(() => setPatrolLocked(isPatrolSessionActive())), []);
  // 今日の同期通信量（v272）。計測のたびに更新し、日付が変わったら0に戻る
  const [syncTraffic, setSyncTraffic] = useState(() => getSyncTraffic());
  useEffect(() => {
    const refresh = () => setSyncTraffic(getSyncTraffic());
    refresh();
    const unsubscribe = subscribeSyncTraffic(refresh);
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, []);

  // Copy the whole sync log as plain text (one "[time] message" line per
  // entry) so it can be pasted elsewhere instead of screenshotted.
  // Falls back to a temporary textarea + execCommand when the async
  // Clipboard API is unavailable (e.g. inside an iframe).
  const handleCopyLogs = async () => {
    const text = syncLogs.map((l) => `[${l.timestamp}] ${l.message}`).join('\n');
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopiedLogs(true);
      setTimeout(() => setCopiedLogs(false), 2000);
    }
  };
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tokenInput.trim()) return;
    setIsSubmitting(true);
    const success = await onConnect(tokenInput.trim());
    setIsSubmitting(false);
    if (success) {
      setTokenInput('');
    }
  };

  const handleCfConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfKeyInput.trim() || !onConnectCloudflare) return;
    // 理科用WorkerのURLを先に保存する。使えない入力なら接続を始めない
    if (!setStoredCfSyncApiBase(cfApiBaseInput)) return;
    setIsCfSubmitting(true);
    const success = await onConnectCloudflare(cfKeyInput.trim());
    setIsCfSubmitting(false);
    if (success) {
      setCfKeyInput('');
      onSetSyncBackend?.('cloudflare');
    }
  };

  // Cloudflare の合言葉入力フォーム（未接続パネルと同期先セクションで共用）
  const cfConnectForm = (
    <form onSubmit={handleCfConnectSubmit} className="space-y-2">
      <input
        type="url"
        value={cfApiBaseInput}
        onChange={(e) => setCfApiBaseInput(e.target.value)}
        placeholder="理科用WorkerのURL（https://science-box-sync.…workers.dev）"
        className="w-full min-h-[44px] text-xs font-mono px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 focus:bg-white"
        disabled={isCfSubmitting}
      />
      <div className="relative">
        <input
          type={showCfKey ? 'text' : 'password'}
          value={cfKeyInput}
          onChange={(e) => setCfKeyInput(e.target.value)}
          placeholder="Cloudflareの合言葉"
          className="w-full text-xs font-mono px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 focus:bg-white pr-9"
          disabled={isCfSubmitting}
        />
        <button
          type="button"
          onClick={() => setShowCfKey(!showCfKey)}
          className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-600 cursor-pointer"
        >
          {showCfKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
        </button>
      </div>
      <button
        type="submit"
        disabled={isCfSubmitting || !cfKeyInput.trim() || !cfApiBaseInput.trim()}
        className="w-full py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
      >
        {isCfSubmitting ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>確認中...</span>
          </>
        ) : (
          <span>Cloudflareに接続</span>
        )}
      </button>
      <p className="text-[10px] text-slate-500 leading-relaxed">
        理科用WorkerのURLと書き込み合言葉を入れてください。合言葉は Cloudflare の画面での登録が別途必要です。接続すると同期先も Cloudflare に切り替わります。
      </p>
    </form>
  );


  // Gistトークン入力フォーム（未接続パネルと写真用Gist接続で共用。v315）
  const gistTokenForm = (buttonLabel: string, testIdPrefix?: string) => (
    <form onSubmit={handleConnectSubmit} className="space-y-2.5">
      <div>
        <label className="block text-[10.5px] font-bold text-slate-700 mb-1">
          Personal Access Token (ghp_... / github_pat_...)
        </label>
        <div className="relative">
          <input
            type={showToken ? 'text' : 'password'}
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
            className="w-full text-xs font-mono px-3 py-2 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:border-blue-500 focus:bg-white pr-9"
            disabled={isSubmitting}
            data-testid={testIdPrefix ? `${testIdPrefix}-input` : undefined}
          />
          <button
            type="button"
            onClick={() => setShowToken(!showToken)}
            className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-600 cursor-pointer"
            aria-label={showToken ? 'トークンを隠す' : 'トークンを表示'}
          >
            {showToken ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {syncErrorMessage && (
        <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-[10.5px] text-rose-800 font-bold flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
          <span className="flex-1 break-words">{syncErrorMessage}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={isSubmitting || !tokenInput.trim()}
        className="w-full py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs"
        data-testid={testIdPrefix ? `${testIdPrefix}-connect` : undefined}
      >
        {isSubmitting ? (
          <>
            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            <span>認証中...</span>
          </>
        ) : (
          <>
            <GitHubIcon className="w-4 h-4 text-white" />
            <span>{buttonLabel}</span>
          </>
        )}
      </button>
    </form>
  );

  const gistUrl = username && gistId ? `https://gist.github.com/${username}/${gistId}` : null;

  // GitHub Octocat SVG
  const GitHubIcon = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );

  // 「その他」シートの同期行から開くための合図（v158）。左下アンカーで開く
  useEffect(() => {
    if (!invisibleTrigger) return;
    const open = () => {
      setOpenAnchor('bar');
      setIsOpen(true);
    };
    window.addEventListener('shisou:open-sync', open);
    return () => window.removeEventListener('shisou:open-sync', open);
  }, [invisibleTrigger]);

  // ホーム右上ボタン（v182）: 押したらボタンの下にパネルを開く。開いていたら閉じる
  const toggleHomePanel = () => {
    if (isOpen && openAnchor === 'home') {
      setIsOpen(false);
    } else {
      setOpenAnchor('home');
      setIsOpen(true);
    }
  };
  // パネルの位置クラス: どこから開いても画面右上に固定する（v302）。
  // 以前は「その他」シート等から開くと absolute で上向きに開き、画面に収まらず
  // スクロールも効きにくかった（本人報告）。高さ上限は下の max-h 側で
  // この top と下タブ（64px＋safe-area下）＋余白を合わせて画面内に収める（v303:
  // v302では下端が画面下端近くまで来て下タブ／ホームインジケータ側に隠れた）。
  // ホームの同期ボタンは「ホーム」見出しと同じ高さ（v263。ホーム画面起動時にステータスバーと重ならないよう safe-area 分を足す）
  const panelPositionClass =
    'fixed right-4 top-[calc(env(safe-area-inset-top,0px)+5.75rem)] sm:right-6 sm:top-[calc(env(safe-area-inset-top,0px)+9.125rem)]';

  // --------------------------------------------------------------------------
  // Unconnected State Trigger & Modal
  // --------------------------------------------------------------------------
  if (!token && !cfConnected) {
    return (
      <div className="relative" ref={dropdownRef}>
        {showHomeTrigger && (
          <button
            type="button"
            data-testid="home-sync-btn"
            onClick={toggleHomePanel}
            className="fixed top-[calc(env(safe-area-inset-top,0px)+2.625rem)] right-4 sm:top-[calc(env(safe-area-inset-top,0px)+6rem)] sm:right-6 z-30 no-print flex items-center gap-2 min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-full text-sm font-extrabold shadow-md transition-all cursor-pointer active:scale-95"
            aria-expanded={isOpen && openAnchor === 'home'}
            title="クラウド同期（未接続）"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-slate-300 shrink-0" />
            <span>未接続</span>
          </button>
        )}
        <button
          type="button"
          id="github-sync-connect-btn"
          onClick={() => {
            setOpenAnchor('bar');
            setIsOpen(!isOpen);
          }}
          className={`px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-extrabold shadow-2xs ${invisibleTrigger ? 'hidden' : 'flex'} items-center gap-1.5 transition-all active:scale-95 cursor-pointer shrink-0`}
          title="GitHub Gist連携: 長文解説や大量の問題を完全無料・安全に端末間同期"
        >
          <GitHubIcon className="w-4 h-4 text-white" />
          <span className="hidden sm:inline">GitHubで同期</span>
          <span className="sm:hidden">同期</span>
        </button>

        {isOpen && (
          <div className={`${panelPositionClass} w-96 max-w-[95vw] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-10.25rem)] sm:max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-13.625rem)] overflow-y-auto overscroll-contain touch-pan-y bg-white rounded-2xl shadow-2xl border border-slate-200 p-4 z-50 animate-fadeIn text-slate-800 space-y-3.5 whitespace-normal break-words`}>
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-100">
              <div className="p-1.5 bg-slate-900 text-white rounded-xl">
                <GitHubIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-xs font-black text-slate-900 leading-tight">
                  GitHub Gist クラウド同期
                </h4>
                <p className="text-[10px] text-slate-500">
                  長文解説・数百問も完全無料＆大容量で安全同期
                </p>
              </div>
            </div>

            {/* Step-by-step 1-minute guide */}
            <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80 text-[11px] space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-800 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>1分で発行（無料・安心）</span>
                </span>
                <a
                  href="https://github.com/settings/tokens/new?scopes=gist&description=ScienceBoxSync"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10.5px] font-black text-blue-600 hover:text-blue-800 underline"
                >
                  <span>トークン発行ページを開く</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
              <ol className="text-[10.5px] text-slate-600 space-y-1 list-decimal list-inside pl-1">
                <li>上記リンクを開き、GitHubにログイン</li>
                <li>
                  権限の <strong className="text-slate-900 bg-amber-100 px-1 rounded font-mono">gist</strong> にチェック
                </li>
                <li>「Generate token」を押し、生成された文字列をコピー</li>
              </ol>
            </div>

            {/* Token input form */}
            {gistTokenForm('接続して同期を開始')}

            {/* Cloudflare connect (v135) */}
            {onConnectCloudflare && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <p className="text-[11px] font-black text-slate-800">Cloudflareで同期（高速）</p>
                {cfConnectForm}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // --------------------------------------------------------------------------
  // Connected State
  // --------------------------------------------------------------------------
  const isConflict = syncStatus === 'conflict';
  const isUpdateAvailable = syncStatus === 'update_available' || hasCloudUpdate;
  const isUnsynced =
    hasUnsyncedChanges &&
    !isConflict &&
    !isUpdateAvailable &&
    (syncStatus === 'idle' || syncStatus === 'synced');

  // 状態アイコンと言葉（従来トリガーとホーム右上ボタン v182 で共用。判定・文言は従来通り）
  const statusIcon =
    syncStatus === 'syncing' ? (
      <RefreshCw className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
    ) : isConflict ? (
      <AlertTriangle className="w-4 h-4 text-amber-600 animate-bounce shrink-0" />
    ) : isUpdateAvailable ? (
      <span className="relative flex h-2.5 w-2.5">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-500"></span>
      </span>
    ) : syncStatus === 'pending' ? (
      <Clock className="w-4 h-4 text-amber-500 animate-pulse shrink-0" />
    ) : syncStatus === 'error' ? (
      <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
    ) : isUnsynced ? (
      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse shrink-0" />
    ) : (
      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
    );
  const statusLabel =
    syncStatus === 'syncing'
      ? '同期中...'
      : isConflict
      ? '競合・保留中'
      : isUpdateAvailable
      ? 'クラウド更新あり'
      : syncStatus === 'pending'
      ? '保存待機'
      : syncStatus === 'error'
      ? '同期エラー'
      : isUnsynced
      ? '未同期あり'
      : syncBackend === 'cloudflare'
      ? 'CF同期'
      : 'Gist同期';

  return (
    <div className="relative" ref={dropdownRef}>
      {showHomeTrigger && (
        <button
          type="button"
          data-testid="home-sync-btn"
          onClick={toggleHomePanel}
          className={`fixed top-[calc(env(safe-area-inset-top,0px)+2.625rem)] right-4 sm:top-[calc(env(safe-area-inset-top,0px)+6rem)] sm:right-6 z-30 no-print flex items-center gap-2 min-h-[44px] px-4 py-2 bg-white hover:bg-slate-50 border rounded-full text-sm font-extrabold shadow-md transition-all cursor-pointer active:scale-95 ${
            isConflict
              ? 'border-amber-400 bg-amber-50/70 text-amber-900 ring-2 ring-amber-300'
              : isUpdateAvailable
              ? 'border-orange-300 bg-orange-50/50 text-orange-900'
              : isUnsynced
              ? 'border-amber-300 bg-amber-50/60 text-amber-900'
              : 'border-slate-300 text-slate-700'
          }`}
          aria-expanded={isOpen && openAnchor === 'home'}
          title="クラウド同期ステータス"
        >
          {statusIcon}
          <span>{statusLabel}</span>
          <span className="text-[11px] px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded-full font-mono">
            {localStats.problemsCount}問
          </span>
        </button>
      )}
      <button
        type="button"
        id="github-sync-menu-trigger"
        onClick={() => {
          setOpenAnchor('bar');
          setIsOpen(!isOpen);
        }}
        className={`relative overflow-hidden ${invisibleTrigger ? 'hidden' : 'flex'} items-center gap-1.5 px-2 py-1.5 sm:px-3 sm:py-2 bg-white hover:bg-slate-50 border rounded-lg text-xs font-bold text-slate-700 transition-all cursor-pointer shadow-2xs active:scale-95 ${
          isConflict
            ? 'border-amber-400 bg-amber-50/70 text-amber-900 ring-2 ring-amber-300'
            : isUpdateAvailable
            ? 'border-orange-300 bg-orange-50/50 text-orange-900'
            : isUnsynced
            ? 'border-amber-300 bg-amber-50/60 text-amber-900'
            : 'border-slate-200'
        }`}
        title="GitHub Gist クラウド同期ステータス"
      >
        {/* User avatar or GitHub icon */}
        {avatarUrl ? (
          <img
            src={avatarUrl}
            alt={username || 'GitHub'}
            className="w-5 h-5 rounded-full object-cover shrink-0 ring-1 ring-slate-300"
          />
        ) : (
          <div className="w-5 h-5 rounded-full bg-slate-900 text-white flex items-center justify-center shrink-0">
            <GitHubIcon className="w-3 h-3" />
          </div>
        )}

        {/* Sync Status Badge Icon & Text */}
        <span className="flex items-center gap-1">
          {statusIcon}

          <span className="inline font-extrabold text-xs">{statusLabel}</span>
          <span className="text-[10.5px] px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded-full font-mono flex items-center gap-0.5">
            <span>{localStats.problemsCount}問</span>
          </span>
        </span>

        <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />

        {/* Bottom edge progress bar while syncing */}
        {syncStatus === 'syncing' && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-100 overflow-hidden">
            <div className="h-full bg-blue-600 animate-pulse w-full" />
          </div>
        )}
      </button>

      {/* Popover Dropdown */}
      {isOpen && (
        <div className={`${panelPositionClass} w-92 max-w-[95vw] max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-10.25rem)] sm:max-h-[calc(100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px)-13.625rem)] overflow-y-auto overscroll-contain touch-pan-y bg-white rounded-2xl shadow-2xl border border-slate-200 p-3.5 z-50 animate-fadeIn text-slate-800 space-y-3 whitespace-normal break-words`}>
          {/* Account Profile Header */}
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-100">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={username || 'GitHub'}
                className="w-8 h-8 rounded-full object-cover ring-2 ring-slate-200"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center">
                <GitHubIcon className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-xs font-black truncate text-slate-900">
                  @{username || 'GitHubユーザー'}
                </p>
                <span className="text-[9px] px-1.5 py-0.2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full font-extrabold">
                  連携中
                </span>
              </div>
              <p className="text-[10px] text-slate-500 font-mono truncate flex items-center gap-1">
                <span>Gist:</span>
                {gistId ? (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(gistId);
                      setCopiedId(true);
                      setTimeout(() => setCopiedId(false), 2000);
                    }}
                    className="hover:underline text-slate-600 hover:text-slate-900 cursor-pointer flex items-center gap-0.5"
                    title="Gist IDをコピー"
                  >
                    <span>{gistId.slice(0, 10)}...</span>
                    {copiedId ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
                  </button>
                ) : (
                  <span className="text-amber-600">未作成（送信時に作成）</span>
                )}
              </p>
            </div>
            {gistUrl && (
              <a
                href={gistUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                title="GitHubでGistバックアップと履歴を確認"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </div>

          {/* v283（UI整理 段階4）: 主操作（送信・受信）をパネルの上へ */}
          {/* Primary Action Buttons: Push & Pull */}
          <div className="space-y-1.5">
            {patrolLocked && (
              <p className="p-2 bg-indigo-50 border border-indigo-200 rounded-lg text-[10.5px] text-indigo-900 font-bold" data-testid="sync-patrol-locked">
                🔒 巡回中はロックしています。送信・受信は Muse タブの「巡回を終了」から行ってください。
              </p>
            )}
            <button
              type="button"
              onClick={() => onPushToCloud()}
              disabled={syncStatus === 'syncing' || patrolLocked}
              className="w-full py-2 px-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shadow-2xs disabled:opacity-50"
              title="端末の全データをプライベートGistへバックアップ保存"
            >
              <UploadCloud className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-bounce' : ''}`} />
              <span>☁️ クラウドへ全データを送信 (Push)</span>
            </button>

            <button
              type="button"
              onClick={() => onPullFromCloud()}
              disabled={syncStatus === 'syncing' || patrolLocked}
              className="w-full py-2 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-xl text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50"
              title="Gistから最新の全データを受信して復元・合体（スマートマージ）"
            >
              <DownloadCloud className={`w-3.5 h-3.5 ${syncStatus === 'syncing' ? 'animate-bounce' : ''}`} />
              <span>📥 クラウドから最新データを受信 (Pull)</span>
            </button>
          </div>

          {/* Sync Backend Switcher (v135) */}
          <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2 text-[11px]">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-slate-800">同期先</span>
              <div className="flex rounded-lg overflow-hidden border border-slate-300">
                <button
                  type="button"
                  onClick={() => onSetSyncBackend?.('gist')}
                  className={`px-2.5 py-1 text-[10.5px] font-black cursor-pointer ${
                    syncBackend === 'gist'
                      ? 'bg-slate-900 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Gist
                </button>
                <button
                  type="button"
                  onClick={() => onSetSyncBackend?.('cloudflare')}
                  className={`px-2.5 py-1 text-[10.5px] font-black cursor-pointer ${
                    syncBackend === 'cloudflare'
                      ? 'bg-blue-600 text-white'
                      : 'bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Cloudflare
                </button>
              </div>
            </div>
            {syncBackend === 'cloudflare' ? (
              cfConnected ? (
                <>
                  <p className="text-[10.5px] text-slate-600 leading-relaxed">
                    Cloudflareへ同期します（巡回ファイルも含め、すべてCloudflare経由です）。
                  </p>
                  {onBackupToGist && token && (
                    <button
                      type="button"
                      onClick={() => onBackupToGist()}
                      disabled={syncStatus === 'syncing' || patrolLocked}
                      className="w-full py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[10.5px] font-black cursor-pointer disabled:opacity-50"
                    >
                      Gistに控えを保存
                    </button>
                  )}
                </>
              ) : (
                cfConnectForm
              )
            ) : (
              <p className="text-[10.5px] text-slate-600 leading-relaxed">
                Gistへ同期します。Cloudflareに切り替えると送信・受信が速くなります（Gistは控えとして残ります）。
              </p>
            )}
          </div>


          {/* 保管庫の写真用Gist接続（v315）: 写真だけGistで読み書きする。
              Cloudflare接続中でもトークンを入れる場所が常にあるようにする。
              ここで接続しても同期先は変わらない。 */}
          <div
            className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-200/80 space-y-2 text-[11px]"
            data-testid="photo-gist-section"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-slate-800">保管庫の写真用Gist接続</span>
              {token && gistId ? (
                <span className="text-[9px] px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full font-extrabold shrink-0">
                  接続済み
                </span>
              ) : (
                <span className="text-[9px] px-1.5 py-0.5 bg-amber-50 text-amber-700 border border-amber-200 rounded-full font-extrabold shrink-0">
                  未接続
                </span>
              )}
            </div>
            <p className="text-[10.5px] text-slate-600 leading-relaxed">
              保管庫の写真だけGistで読み書きします。通常の同期は今の同期先のまま変わりません。
            </p>
            {token && gistId ? (
              <>
                <p className="text-[10.5px] text-slate-600">
                  @{username || 'GitHubユーザー'}
                  <span className="font-mono text-slate-500"> / Gist: {gistId.slice(0, 10)}...</span>
                </p>
                {localOnlyPhotoCount > 0 && onUploadLocalOnlyPhotos && (
                  <button
                    type="button"
                    disabled={photoUploadBusy}
                    onClick={async () => {
                      setPhotoUploadBusy(true);
                      setPhotoUploadMessage(null);
                      setPhotoUploadProgress({ done: 0, total: localOnlyPhotoCount });
                      try {
                        const result = await onUploadLocalOnlyPhotos((done, total) =>
                          setPhotoUploadProgress({ done, total })
                        );
                        setPhotoUploadMessage(
                          result.failed === 0
                            ? `この端末のみの写真${result.sent}件を送りました`
                            : `${result.sent}件送りました。${result.failed}件は送れなかったので、この端末に残しています${result.error ? `。理由: ${result.error}` : ''}`
                        );
                      } catch {
                        setPhotoUploadMessage('送信に失敗しました。写真はこの端末に残しています');
                      } finally {
                        setPhotoUploadBusy(false);
                        setPhotoUploadProgress(null);
                      }
                    }}
                    className="w-full py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[10.5px] font-black cursor-pointer disabled:opacity-50"
                    data-testid="photo-gist-upload-local"
                  >
                    {photoUploadBusy
                      ? `送信中... ${photoUploadProgress?.done ?? 0}/${photoUploadProgress?.total ?? localOnlyPhotoCount}件`
                      : `この端末のみの写真を送る（${localOnlyPhotoCount}件）`}
                  </button>
                )}
                {photoUploadMessage && (
                  <p className="text-[10.5px] text-slate-600 leading-relaxed" data-testid="photo-gist-upload-result">
                    {photoUploadMessage}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setShowPhotoTokenForm((v) => !v)}
                  className="text-[10px] text-blue-600 hover:text-blue-800 font-bold hover:underline cursor-pointer"
                  aria-expanded={showPhotoTokenForm}
                >
                  トークンを貼り直す
                </button>
                {showPhotoTokenForm && gistTokenForm('写真用Gistに接続', 'photo-gist-token')}
              </>
            ) : (
              <>
                {localOnlyPhotoCount > 0 && (
                  <p className="text-[10.5px] text-amber-700 font-bold leading-relaxed">
                    この端末のみの写真が{localOnlyPhotoCount}件あります。接続すると送れます。
                  </p>
                )}
                {token && !gistId && (
                  <>
                    <p className="text-[10.5px] text-slate-600 leading-relaxed">
                      トークンはありますが、Gistが紐付いていません。
                    </p>
                    <button
                      type="button"
                      disabled={autoDetectBusy}
                      onClick={async () => {
                        setAutoDetectBusy(true);
                        try {
                          await onAutoDetectGist();
                        } finally {
                          setAutoDetectBusy(false);
                        }
                      }}
                      className="w-full py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[10.5px] font-black cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1"
                      data-testid="photo-gist-autodetect"
                    >
                      <Search className="w-3 h-3" />
                      <span>{autoDetectBusy ? '探しています...' : '既存のGistを探す'}</span>
                    </button>
                  </>
                )}
                <a
                  href="https://github.com/settings/tokens/new?scopes=gist&description=ScienceBoxSync"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[10.5px] font-black text-blue-600 hover:text-blue-800 underline"
                >
                  <span>トークン発行ページを開く（gist権限だけ）</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
                {gistTokenForm('写真用Gistに接続', 'photo-gist-token')}
              </>
            )}
          </div>

          {/* 今日の同期通信量 (v272、履歴はv273) */}
          <div className="p-2.5 bg-slate-50/80 rounded-xl border border-slate-200/80 text-[11px] space-y-1" data-testid="sync-traffic">
            <button
              type="button"
              onClick={() => setShowTrafficHistory((v) => !v)}
              aria-expanded={showTrafficHistory}
              data-testid="sync-traffic-toggle"
              className="w-full flex items-center justify-between gap-2 cursor-pointer text-left"
            >
              <span className="font-extrabold text-slate-800 flex items-center gap-1">
                今日の通信量（この端末）
                <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${showTrafficHistory ? 'rotate-180' : ''}`} />
              </span>
              <span className="font-mono font-black text-slate-900" data-testid="sync-traffic-total">
                合計 {formatSyncBytes(syncTraffic.sentBytes + syncTraffic.receivedBytes)}
              </span>
            </button>
            <p className="font-mono text-slate-600" data-testid="sync-traffic-today">
              送信 {formatSyncBytes(syncTraffic.sentBytes)}／受信 {formatSyncBytes(syncTraffic.receivedBytes)}
            </p>
            <p className="font-mono text-slate-500" data-testid="sync-traffic-last">
              前回：送信{formatSyncBytes(syncTraffic.lastSentBytes)}・受信{formatSyncBytes(syncTraffic.lastReceivedBytes)}
            </p>
            <p className="text-[9.5px] text-slate-500">同期で送受信した量です。大きい通信は圧縮後の量で数えます。</p>
            {showTrafficHistory && (
              <div className="pt-1.5 border-t border-slate-200/80" data-testid="sync-traffic-history">
                {syncTraffic.history.length === 0 ? (
                  <p className="text-[10.5px] text-slate-500">まだ履歴がありません</p>
                ) : (
                  <ul className="space-y-0.5 max-h-56 overflow-y-auto pr-0.5">
                    {syncTraffic.history.map((entry, i) => {
                      const heavy = entry.sentBytes >= SYNC_TRAFFIC_HEAVY_SENT_BYTES;
                      const time = new Date(entry.at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
                      return (
                        <li
                          key={`${entry.at}-${i}`}
                          data-testid="sync-traffic-history-row"
                          data-heavy={heavy ? '1' : undefined}
                          className={`flex items-baseline justify-between gap-2 font-mono text-[10.5px] ${heavy ? 'font-black text-slate-900' : 'text-slate-500'}`}
                        >
                          <span className="shrink-0">{time}</span>
                          <span className="flex-1 truncate">{entry.label}</span>
                          <span className="shrink-0">送信{formatSyncBytes(entry.sentBytes)}・受信{formatSyncBytes(entry.receivedBytes)}</span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                <p className="text-[9.5px] text-slate-500 pt-1">今日の分を新しい順に最大50回まで。送信100KB以上は太字です。</p>
              </div>
            )}
          </div>

          {/* Conflict Guard Notice Box */}
          {isConflict && (
            <div className="p-3 bg-amber-50 border-2 border-amber-300 rounded-xl space-y-2 text-xs shadow-xs">
              <div className="flex items-start gap-1.5 text-amber-900 font-black">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>クラウド側に別端末からの更新があります</span>
              </div>
              <p className="text-[11px] text-amber-800 leading-relaxed font-sans">
                誤上書きを防ぐため、自動Pushを一時停止しました。まずは最新データを受信して変更を合体（スマートマージ）してください。
              </p>
              <div className="flex flex-col gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => onPullFromCloud()}
                  disabled={patrolLocked}
                  className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95 transition-all disabled:opacity-50"
                >
                  <DownloadCloud className="w-3.5 h-3.5" />
                  <span>📥 最新データを受信して合体（スマートマージ）</span>
                </button>
                {!patrolLocked && (
                <button
                  type="button"
                  onClick={async () => {
                    if (
                      await confirmDialog(
                        'クラウド上の最新データを上書きし、この端末のデータで置き換えますか？（※別端末で更新された内容が消える可能性があります）'
                      )
                    ) {
                      onPushToCloud({ force: true });
                    }
                  }}
                  className="text-[10px] text-amber-700 hover:text-rose-700 underline text-right cursor-pointer pt-0.5"
                >
                  この端末の内容で強制上書き (Force Push)
                </button>
                )}
              </div>
            </div>
          )}

          {/* Update Available Banner */}
          {!isConflict && isUpdateAvailable && (
            <div className="p-2.5 bg-orange-50 border border-orange-200 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-orange-950 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-orange-500 animate-ping" />
                  <span>別端末での最新データがあります</span>
                </span>
                <button
                  type="button"
                  onClick={() => onPullFromCloud()}
                  disabled={patrolLocked}
                  className="px-2 py-0.5 bg-orange-700 hover:bg-orange-800 text-white rounded-md text-[10px] font-black cursor-pointer shadow-2xs disabled:opacity-50"
                >
                  今すぐPull
                </button>
              </div>
            </div>
          )}

          {/* Unsynced local changes notice */}
          {isUnsynced && (
            <div className="p-2.5 bg-amber-50 border border-amber-300 rounded-xl text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-extrabold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>この端末に未送信の変更があります</span>
                </span>
                <button
                  type="button"
                  onClick={() => onPushToCloud()}
                  disabled={patrolLocked}
                  className="px-2 py-0.5 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[10px] font-black cursor-pointer shadow-2xs shrink-0 disabled:opacity-50"
                >
                  今すぐ送信
                </button>
              </div>
              <p className="text-[10.5px] text-amber-800 leading-relaxed">
                一括取り込みなど自動送信されない変更が含まれている可能性があります。クラウドへ送信するまで他の端末には反映されません。
              </p>
            </div>
          )}

          {/* Pending auto-save notice */}
          {syncStatus === 'pending' && (
            <div className="p-2 bg-amber-50 border border-amber-200/80 rounded-xl text-[11px] text-amber-900 font-bold flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-600 animate-pulse" />
                <span>編集を検知しました（自動保存待機中）</span>
              </span>
              <span className="text-[10px] bg-amber-200/80 text-amber-950 px-1.5 py-0.5 rounded font-mono font-black">
                手が止まって30秒後
              </span>
            </div>
          )}

          {/* Stats Card with Multi-file Partitioning Info */}
          <div className="space-y-1.5 p-2.5 bg-slate-50/80 rounded-xl border border-slate-200/80 text-[10.5px] font-bold">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex items-center gap-1 text-slate-700">
                <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>
                  問題: <strong>{localStats.problemsCount}問</strong>
                  <span className="text-[9.5px] text-blue-600 font-mono ml-0.5">
                    ({totalParts || Math.max(1, Math.ceil(localStats.problemsCount / PROBLEMS_PER_FILE))}パート)
                  </span>
                </span>
              </div>
              <div className="flex items-center gap-1 text-slate-700">
                <Folder className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <span>フォルダ: <strong>{localStats.foldersCount}個</strong></span>
              </div>
              <div className="flex items-center gap-1 text-slate-700">
                <Zap className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span>型メモ: <strong>{localStats.crossNotesCount}件</strong></span>
              </div>
              <div className="flex items-center gap-1 text-slate-700">
                <BookOpen className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>手順メモ: <strong>{localStats.solutionThemesCount}件</strong></span>
              </div>
            </div>
            <div className="pt-1 border-t border-slate-200/60 flex items-center gap-1 text-[9.5px] text-emerald-800">
              <ShieldCheck className="w-3 h-3 text-emerald-600 shrink-0" />
              <span>マルチファイル分割保存（1パート{PROBLEMS_PER_FILE}問）</span>
            </div>
          </div>

          {/* Error Banner */}
          {syncErrorMessage && !isConflict && (
            <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-[10px] text-rose-800 font-bold flex items-start gap-1.5 shadow-xs">
              <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-extrabold text-rose-900 break-words">{syncErrorMessage}</p>
                <div className="mt-1 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(syncErrorMessage);
                      setCopiedError(true);
                      setTimeout(() => setCopiedError(false), 2000);
                    }}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 hover:bg-rose-200 text-rose-900 text-[9px] font-bold cursor-pointer"
                  >
                    {copiedError ? <Check className="w-2.5 h-2.5 text-emerald-700" /> : <Copy className="w-2.5 h-2.5" />}
                    <span>{copiedError ? 'コピー完了' : 'エラーコピー'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLogs(true)}
                    className="text-rose-700 hover:text-rose-900 underline text-[9.5px] cursor-pointer"
                  >
                    診断ログを確認
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Secondary Actions & Auto-Sync Switch */}
          <div className="space-y-2 pt-1 border-t border-slate-100 text-xs">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => onToggleAutoSync(e.target.checked)}
                  disabled={patrolLocked}
                  className="rounded text-slate-900 focus:ring-0 cursor-pointer disabled:opacity-50"
                  data-testid="sync-autosync-toggle"
                />
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  <span>編集が止まって30秒で自動Push{patrolLocked ? '（巡回中はロック）' : ''}</span>
                </span>
              </label>

              <button
                type="button"
                onClick={onAutoDetectGist}
                className="text-[10px] text-blue-600 hover:text-blue-800 font-bold hover:underline flex items-center gap-0.5 cursor-pointer"
                title="別端末で作成したGistを自動検索して紐付けます"
              >
                <Search className="w-2.5 h-2.5" />
                <span>Gist自動検出</span>
              </button>
            </div>

            {lastSyncedAt && (
              <p className="text-[10px] text-slate-500 font-mono text-right">
                最終同期: {lastSyncedAt.toLocaleDateString([], { month: 'numeric', day: 'numeric' })}{' '}
                {lastSyncedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </p>
            )}
          </div>

          {/* Diagnostics Logs Accordion */}
          <div className="border border-slate-200/80 rounded-xl overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setShowLogs(!showLogs)}
              className="w-full px-2.5 py-1.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between font-bold text-slate-700 text-[11px] cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-500" />
                <span>同期ログ ({syncLogs.length}件)</span>
              </span>
              <ChevronDown className={`w-3 h-3 text-slate-500 transition-transform ${showLogs ? 'rotate-180' : ''}`} />
            </button>
            {showLogs && (
              <div className="bg-white">
                <div className="flex items-center justify-end px-2 pt-1.5">
                  <button
                    type="button"
                    onClick={handleCopyLogs}
                    disabled={syncLogs.length === 0}
                    className="text-[10px] font-bold text-blue-600 hover:text-blue-800 disabled:text-slate-300 flex items-center gap-1 cursor-pointer"
                    title="同期ログ全体をテキストでコピーします"
                  >
                    {copiedLogs ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-600" />
                        <span className="text-emerald-600">コピーしました</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>ログをコピー</span>
                      </>
                    )}
                  </button>
                </div>
                <div className="p-2 pt-1 max-h-36 overflow-y-auto space-y-1 font-mono text-[9.5px] divide-y divide-slate-100 select-text">
                {syncLogs.length === 0 ? (
                  <p className="text-slate-500 py-1 text-center font-sans">ログはまだありません</p>
                ) : (
                  syncLogs.map((log) => (
                    <div key={log.id} className="pt-1 first:pt-0 flex items-start gap-1.5 leading-tight">
                      <span className="text-slate-500 shrink-0">[{log.timestamp}]</span>
                      <span
                        className={`flex-1 break-words ${
                          log.type === 'error'
                            ? 'text-rose-600 font-bold'
                            : log.type === 'success'
                            ? 'text-emerald-700 font-bold'
                            : log.type === 'warn'
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {log.message}
                      </span>
                    </div>
                  ))
                )}
                </div>
              </div>
            )}
          </div>

          {/* クラウド点検・修理（v304）: 新旧混在を検出し食い違う分だけ送り直す */}
          {syncBackend === 'cloudflare' && cfConnected && !patrolLocked && onCheckCloudIntegrity && (
            <div className="pt-1 border-t border-slate-100 space-y-1.5">
              <button
                type="button"
                onClick={handleCloudCheck}
                disabled={syncStatus === 'syncing' || cloudCheckBusy !== null}
                className="w-full py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-lg text-[11px] font-black cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                data-testid="sync-cloud-check-btn"
                title="クラウドの実ファイルと目次（manifest）を比べて、食い違う分だけこの端末の内容で送り直します"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>
                  {cloudCheckBusy === 'checking'
                    ? 'クラウドを点検中...'
                    : cloudCheckBusy === 'repairing'
                      ? '修理中（送り直し中）...'
                      : 'クラウドを点検して直す'}
                </span>
              </button>
              {cloudCheckMessage && (
                <p
                  className="text-[10.5px] text-slate-600 leading-relaxed"
                  data-testid="sync-cloud-check-result"
                >
                  {cloudCheckMessage}
                </p>
              )}
            </div>
          )}

          {/* Footer: Force Push (repair entry, always available outside conflict) & Disconnect */}
          <div className="pt-1 border-t border-slate-100 flex items-center justify-between text-xs">
            {!isConflict && !patrolLocked && (
              <button
                type="button"
                onClick={async () => {
                  if (
                    await confirmDialog(
                      'クラウド上の最新データを上書きし、この端末のデータで置き換えますか？（※別端末で更新された内容が消える可能性があります）'
                    )
                  ) {
                    onPushToCloud({ force: true });
                  }
                }}
                className="py-1 px-2 text-[10px] text-slate-500 hover:text-rose-600 underline cursor-pointer"
                data-testid="sync-force-push-footer"
              >
                この端末の内容でクラウドを上書き（強制送信）
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                if (await confirmDialog({ message: 'GitHub Gistの連携を解除しますか？ローカルのデータは削除されません。', confirmText: '解除する' })) {
                  setIsOpen(false);
                  onDisconnect();
                }
              }}
              className="py-1 px-2 text-slate-500 hover:text-rose-600 font-bold transition-colors flex items-center gap-1 cursor-pointer ml-auto"
              title="トークンとGistの紐付けを解除"
            >
              <LogOut className="w-3 h-3" />
              <span>連携解除</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
